import { FieldValue } from 'firebase-admin/firestore';
import { db, refs } from '../firebase.js';
import { isValidQrSignature, normalizePassRef } from '../lib/codes.js';
import { formatTime } from '../lib/format.js';
import { queueScanNotice } from './adminNotify.js';

const INVALID_MESSAGE = 'Pass not found. Please check the reference code.';
const FEED_SIZE = 50;

/**
 * Verifies a scanned QR payload or typed reference code, admits the holder
 * once, and writes a log entry tied to the staff member who scanned it.
 *
 * Accepts either a scanned QR payload ({"ref","sig"} JSON, signature required)
 * or a reference code typed by staff.
 *
 * @param {string} code  raw scanner/typed input
 * @param {{ uid: string, name: string, role: string }} staff
 * @param {{ method?: 'camera' | 'manual' }} [meta]
 */
export async function checkInPass(code, staff, meta = {}) {
  let ref;
  let parsed = null;
  try {
    parsed = JSON.parse(code);
  } catch {
    // Plain reference code typed by staff.
  }

  let result;
  if (parsed && typeof parsed === 'object') {
    ref = normalizePassRef(parsed.ref);
    if (!ref || !isValidQrSignature(ref, parsed.sig)) {
      result = {
        status: 'invalid',
        code: ref || null,
        message: 'Not a genuine GPM pass (QR signature check failed). Do not admit.',
      };
    }
  } else {
    ref = normalizePassRef(code);
  }

  if (!result && !/^#TK-[A-Z0-9]{4,12}$/.test(ref)) {
    result = { status: 'invalid', code: ref || null, message: INVALID_MESSAGE };
  }

  if (!result) {
    result = await db.runTransaction(async (tx) => {
      const snap = await tx.get(refs.pass(ref));
      if (!snap.exists) return { status: 'invalid', code: ref, message: INVALID_MESSAGE };

      const pass = snap.data();
      const summary = {
        refCode: pass.refCode,
        attendee: pass.attendee,
        tierName: pass.tierName,
        membership: pass.membership,
      };

      if (pass.checkedInAt) {
        const by = pass.checkedInBy?.name;
        return {
          status: 'duplicate',
          pass: {
            ...summary,
            checkedIn: true,
            checkedInAt: formatTime(pass.checkedInAt),
            checkedInBy: by || null,
          },
          message: `Already checked in at ${formatTime(pass.checkedInAt)}${by ? ` by ${by}` : ''}. Do not admit again.`,
        };
      }

      const now = new Date();
      tx.update(snap.ref, {
        checkedInAt: now,
        checkedInBy: { uid: staff.uid, name: staff.name },
      });
      return {
        status: 'valid',
        pass: { ...summary, checkedIn: true, checkedInAt: formatTime(now), checkedInBy: staff.name },
        message: 'Valid pass. Admit.',
      };
    });
  }

  // Every attempt is logged, including invalid and duplicate scans.
  const log = {
    status: result.status,
    refCode: result.pass?.refCode || result.code || null,
    attendee: result.pass?.attendee || null,
    tierName: result.pass?.tierName || null,
    scannerUid: staff.uid,
    scannerName: staff.name,
    scannerRole: staff.role,
    method: meta.method === 'manual' ? 'manual' : 'camera',
    at: FieldValue.serverTimestamp(),
  };
  const logRef = refs.scanLogs().doc();
  const feedEntry = {
    id: logRef.id,
    status: log.status,
    refCode: log.refCode,
    attendee: log.attendee,
    tierName: log.tierName,
    method: log.method,
    at: Date.now(),
  };

  await Promise.all([
    logRef.set(log),
    // The scanner's own feed: same history and counts on every device they use.
    // A transaction so two devices scanning at once don't overwrite each other.
    db.runTransaction(async (tx) => {
      const feedRef = refs.scanFeed(staff.uid);
      const feed = (await tx.get(feedRef)).data() || {};
      tx.set(feedRef, {
        name: staff.name,
        recent: [feedEntry, ...(feed.recent || [])].slice(0, FEED_SIZE),
        scanCount: (feed.scanCount || 0) + 1,
        admittedCount: (feed.admittedCount || 0) + (result.status === 'valid' ? 1 : 0),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }),
    staff.role === 'scanner'
      ? refs.staffMember(staff.uid).set(
          {
            lastScanAt: FieldValue.serverTimestamp(),
            scanCount: FieldValue.increment(1),
            admittedCount: FieldValue.increment(result.status === 'valid' ? 1 : 0),
          },
          { merge: true }
        )
      : null,
  ]);

  queueScanNotice(result, staff); // live gate notices for organisers, if switched on
  return result;
}

import { FieldValue } from 'firebase-admin/firestore';
import { db, refs } from '../firebase.js';

/** The admin must type exactly this to confirm a reset. */
export const RESET_PHRASE = 'RESET';

/**
 * What an admin can reset, from Admin → Config → Reset data.
 * Never touched: event details, ticket types and prices, admin and gate-staff
 * logins, and the audit log itself. Nothing is refunded on Paystack.
 */
export const RESET_TARGETS = ['sales', 'scans', 'analytics', 'bot', 'images', 'settings'];

async function updateAll(querySnap, patch) {
  // Firestore batches hold at most 500 writes.
  for (let i = 0; i < querySnap.docs.length; i += 450) {
    const batch = db.batch();
    querySnap.docs.slice(i, i + 450).forEach((d) => batch.update(d.ref, patch));
    await batch.commit();
  }
}

const countOf = async (query) => (await query.count().get()).data().count;

const resetters = {
  /** Orders, passes (they stop scanning), sold counts, recovery limits, bot carts. */
  async sales() {
    const counts = { orders: await countOf(refs.orders()), passes: await countOf(refs.passes()) };
    await Promise.all([
      db.recursiveDelete(refs.orders()),
      db.recursiveDelete(refs.passes()),
      db.recursiveDelete(db.collection('recoveryRequests')),
    ]);
    const [tiers, sessions] = await Promise.all([refs.tiers().get(), refs.telegramSessions().get()]);
    await Promise.all([
      updateAll(tiers, { sold: 0, reservations: {} }),
      // Bot chats forget any order in progress (their users are kept).
      updateAll(sessions, {
        state: 'idle',
        cart: {},
        pendingReference: FieldValue.delete(),
        lastTicketsAt: FieldValue.delete(),
        lastRecoveryAt: FieldValue.delete(),
      }),
    ]);
    return counts;
  },

  /** Gate scan log, each scanner's history, and staff scan counts (logins kept). */
  async scans() {
    const counts = { scanLogs: await countOf(refs.scanLogs()) };
    await Promise.all([db.recursiveDelete(refs.scanLogs()), db.recursiveDelete(db.collection('scanFeeds'))]);
    await updateAll(await refs.staff().get(), { scanCount: 0, admittedCount: 0, lastScanAt: FieldValue.delete() });
    return counts;
  },

  /** Page visits, clicks and the funnel. */
  async analytics() {
    const counts = { analyticsEvents: await countOf(refs.analyticsEvents()) };
    await Promise.all([
      db.recursiveDelete(refs.analyticsEvents()),
      db.recursiveDelete(refs.analyticsVisitors()),
      refs.analyticsSummary().delete(),
    ]);
    return counts;
  },

  /** Telegram bot chats: bot user count and saved buyer details. */
  async bot() {
    const counts = { botUsers: await countOf(refs.telegramSessions()) };
    await db.recursiveDelete(refs.telegramSessions());
    return counts;
  },

  /** Website banner and logo back to the originals. */
  async images() {
    await Promise.all([db.recursiveDelete(db.collection('media')), refs.mediaInfo().delete()]);
    return { images: 'restored' };
  },

  /** Service fee, scanner sleep and pass recovery back to their defaults. */
  async settings() {
    await refs.settings().delete();
    return { settings: 'defaults' };
  },
};

export async function resetData(targets, adminEmail) {
  const chosen = RESET_TARGETS.filter((t) => targets.includes(t));
  const result = {};
  // One at a time: each is independent, and it keeps Firestore write bursts small.
  for (const target of chosen) result[target] = await resetters[target]();

  // Kept outside everything that can be reset, so there's always a record of who did it.
  await db.collection('adminAudit').add({
    action: 'reset',
    targets: chosen,
    by: adminEmail || null,
    result,
    at: FieldValue.serverTimestamp(),
  });
  console.warn(`[admin] RESET ${chosen.join(', ')} by ${adminEmail}:`, result);
  return result;
}

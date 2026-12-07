import crypto from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { db, refs } from '../firebase.js';
import { escapeHtml, sendMessage, telegramEnabled } from '../lib/telegram.js';
import { getEvent, getSettings, getTiers } from './catalog.js';
import { formatTime } from '../lib/format.js';

/**
 * Order notices for organisers on Telegram.
 *
 * An admin creates a one-time invite link in the dashboard
 * (t.me/<bot>?start=notify_<code>). Whoever opens it and taps Start becomes a
 * notice contact, and gets a message for every paid order from then on.
 * Bots can only message people who started them, which is why it works this way.
 */

const INVITE_TTL_MS = 24 * 60 * 60 * 1000;
const contacts = () => db.collection('notifyContacts');
const invites = () => db.collection('notifyInvites');

// ---- Invites and contacts (used by the admin API and the bot) ----------------------

export async function createInvite(adminEmail) {
  const code = crypto.randomBytes(12).toString('base64url');
  const expiresAt = Date.now() + INVITE_TTL_MS;
  await invites().doc(code).set({ createdBy: adminEmail || null, expiresAt, createdAt: FieldValue.serverTimestamp() });
  return { code, expiresAt };
}

/** Redeems an invite for this chat. Returns 'added' | 'already' | 'invalid'. */
export function redeemInvite(code, chat, from) {
  if (!/^[A-Za-z0-9_-]{8,40}$/.test(code)) return Promise.resolve('invalid');
  return db.runTransaction(async (tx) => {
    const inviteRef = invites().doc(code);
    const contactRef = contacts().doc(String(chat.id));
    const [invite, existing] = await Promise.all([tx.get(inviteRef), tx.get(contactRef)]);
    if (!invite.exists || invite.data().usedAt || invite.data().expiresAt < Date.now()) return 'invalid';
    tx.update(inviteRef, { usedAt: Date.now(), usedByChat: String(chat.id) });
    if (existing.exists) return 'already';
    const name = [from?.first_name, from?.last_name].filter(Boolean).join(' ') || 'Telegram user';
    tx.set(contactRef, {
      name,
      username: from?.username || null,
      addedBy: invite.data().createdBy || null,
      addedAt: FieldValue.serverTimestamp(),
    });
    return 'added';
  });
}

export async function listContacts() {
  const snap = await contacts().orderBy('addedAt', 'asc').get();
  return snap.docs.map((d) => ({ chatId: d.id, ...d.data() }));
}

export async function removeContact(chatId) {
  const ref = contacts().doc(String(chatId));
  const snap = await ref.get();
  if (!snap.exists) return false;
  await ref.delete();
  return true;
}

export async function isContact(chatId) {
  return (await contacts().doc(String(chatId)).get()).exists;
}

/** Sends to every contact. Contacts who blocked the bot are removed. Returns how many got it. */
export async function notifyContacts(text) {
  if (!telegramEnabled()) return 0;
  const list = await listContacts();
  let sent = 0;
  for (const c of list) {
    try {
      await sendMessage(c.chatId, text);
      sent += 1;
    } catch (err) {
      if (err.telegramCode === 403 || err.telegramCode === 400) {
        await removeContact(c.chatId).catch(() => {});
        console.warn(`[notify] removed contact ${c.chatId} (bot blocked or chat gone)`);
      } else {
        console.error('[notify] send failed', err.message);
      }
    }
  }
  return sent;
}

// ---- Paid-order notices ------------------------------------------------------------

/** Marks the order as announced; false if it already was (webhook + polling both call this). */
function claimNotice(reference) {
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(refs.order(reference));
    if (!snap.exists || snap.data().status !== 'paid' || snap.data().adminNoticeAt) return false;
    tx.update(snap.ref, { adminNoticeAt: Date.now() });
    return true;
  });
}

const money = (currency, pesewas) => `${currency} ${(pesewas / 100).toFixed(2)}`;

async function orderNoticeText(order) {
  const [event, tiers] = await Promise.all([getEvent(), getTiers()]);
  const sold = tiers.reduce((sum, t) => sum + (t.sold || 0), 0);
  const capacity = tiers.reduce((sum, t) => sum + (t.capacity || 0), 0);
  const items = (order.items || []).map((i) => `${i.quantity} × ${escapeHtml(i.tierName)}`).join(', ');
  return [
    '<b>New paid order</b>',
    `${items}: <b>${money(order.currency, order.totalPesewas)}</b>`,
    '',
    `Name: ${escapeHtml(order.fullName)}`,
    `Phone: ${escapeHtml(order.phone)}`,
    `Email: ${escapeHtml(order.email)}`,
    `Membership: ${order.membership === 'member' ? 'Member' : 'Non-member'}`,
    `Paid via: ${escapeHtml(order.paymentLabel || 'Paystack')} · ${order.source === 'telegram' ? 'Telegram bot' : 'Website'}`,
    `Ref: <code>${escapeHtml(order.reference)}</code>`,
    '',
    `${escapeHtml(event.title)}: ${sold} of ${capacity} tickets sold`,
  ].join('\n');
}

/** Announces a newly paid order to the notice contacts, once. Never throws. */
export function queueOrderNotice(order) {
  if (!telegramEnabled() || !order || order.status !== 'paid' || order.adminNoticeAt) return;
  (async () => {
    if (!(await claimNotice(order.reference))) return;
    const fresh = (await refs.order(order.reference).get()).data();
    await notifyContacts(await orderNoticeText(fresh));
  })().catch((err) => console.error('[notify] order notice failed', err.message));
}

// ---- Live gate scans -----------------------------------------------------------------

/**
 * Sends gate scans to the notice contacts, depending on settings.scanNotices:
 * 'off' (default), 'problems' (repeat and rejected scans only) or 'all'.
 * Runs in the background so scanning is never slowed down. Never throws.
 */
export function queueScanNotice(result, staff) {
  if (!telegramEnabled() || !result) return;
  (async () => {
    const { scanNotices } = await getSettings();
    if (scanNotices !== 'all' && scanNotices !== 'problems') return;
    if (scanNotices === 'problems' && result.status === 'valid') return;

    const [inSnap, totalSnap] = await Promise.all([
      refs.passes().where('checkedInAt', '!=', null).count().get(),
      refs.passes().count().get(),
    ]);
    const checkedIn = `Checked in: ${inSnap.data().count} of ${totalSnap.data().count}`;
    const by = `Scanned by ${escapeHtml(staff?.name || 'staff')} at ${formatTime(new Date())}`;
    const p = result.pass;

    const text =
      result.status === 'valid'
        ? [`<b>Admitted</b>: ${escapeHtml(p.attendee)} · ${escapeHtml(p.tierName)}`, by, checkedIn]
        : result.status === 'duplicate'
          ? [
              `<b>Repeat scan</b>: ${escapeHtml(p.attendee)} · ${escapeHtml(p.tierName)}`,
              `Already checked in at ${escapeHtml(p.checkedInAt || 'earlier')}${p.checkedInBy ? ` by ${escapeHtml(p.checkedInBy)}` : ''}`,
              by,
            ]
          : [
              `<b>Rejected scan</b>: ${escapeHtml(result.code || 'unreadable code')}`,
              escapeHtml(result.message || ''),
              by,
            ];
    await notifyContacts(text.join('\n'));
  })().catch((err) => console.error('[notify] scan notice failed', err.message));
}

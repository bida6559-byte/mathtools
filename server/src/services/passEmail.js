import crypto from 'node:crypto';
import QRCode from 'qrcode';
import { config } from '../config.js';
import { db, refs } from '../firebase.js';
import { qrPayloadFor, signRef } from '../lib/codes.js';
import { asDate } from '../lib/format.js';
import { sendEmail } from '../lib/mailer.js';
import { getEvent } from './catalog.js';

const MAX_ORDER_EMAIL_ATTEMPTS = 3;
const SENDING_STALE_MS = 5 * 60 * 1000; // a send that never finished (crash) can be retried after this
const RECOVERY_COOLDOWN_MS = 2 * 60 * 1000; // one recovery email per address every 2 minutes…
const RECOVERY_DAILY_LIMIT = 5; // …and at most 5 a day, so nobody can flood someone's inbox

const escapeHtml = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** "#TK-7KQ2M9X" → "TK-7KQ2M9X" (safe in URLs and file names). */
const bareCode = (refCode) => refCode.replace(/^#/, '');

export const passQrPng = (refCode) =>
  QRCode.toBuffer(qrPayloadFor(refCode), { type: 'png', width: 360, margin: 2, errorCorrectionLevel: 'M' });

function qrImageUrl(refCode) {
  if (!config.publicApiUrl) return null;
  return `${config.publicApiUrl}/api/qr/${encodeURIComponent(bareCode(refCode))}.png?s=${signRef(refCode)}`;
}

const viewOrderUrl = (reference) => `${config.publicFrontendUrl}/?reference=${encodeURIComponent(reference)}`;

/**
 * Builds the email for a list of passes. Each pass's QR code is shown inline
 * (when the API's public URL is known) and also attached as a PNG, so it
 * still works in mail apps that block images.
 */
export async function buildPassEmail({ event, passes, kind }) {
  const title = event?.title || 'GPM Dinner';
  const count = passes.length;
  const plural = count === 1 ? 'pass' : 'passes';
  const subject =
    kind === 'recovery' ? `Your ${title} ${plural}` : `Your ${title} ${plural} (${count} ${count === 1 ? 'ticket' : 'tickets'})`;

  const intro =
    kind === 'recovery'
      ? `You asked us to resend your ${plural}. Here ${count === 1 ? 'it is' : `are all ${count}`}.`
      : `Thank you for your payment. Your ${plural} ${count === 1 ? 'is' : 'are'} below.`;

  const details = [event?.date, event?.gatesOpen, event?.venue].filter(Boolean).map(escapeHtml).join(' &middot; ');
  const orderRefs = [...new Set(passes.map((p) => p.orderReference).filter(Boolean))];

  const cards = passes
    .map((p) => {
      const img = qrImageUrl(p.refCode);
      return `
      <tr><td style="padding:0 0 16px">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #d9deca;border-radius:12px;background:#ffffff">
          <tr><td style="padding:20px;text-align:center;font-family:Arial,Helvetica,sans-serif">
            <div style="display:inline-block;padding:3px 10px;border-radius:999px;background:#e7f9dd;color:#26a200;font-size:11px;font-weight:bold;text-transform:uppercase;letter-spacing:.5px">${escapeHtml(p.tierName)}</div>
            <div style="margin:10px 0 2px;font-size:18px;font-weight:bold;color:#273f2b">${escapeHtml(p.attendee)}</div>
            <div style="font-size:15px;font-family:'Courier New',monospace;color:#30322a;letter-spacing:1px">${escapeHtml(p.refCode)}</div>
            ${
              img
                ? `<img src="${img}" width="220" height="220" alt="QR code for ${escapeHtml(p.refCode)}" style="display:block;margin:14px auto 0;border:0">`
                : `<div style="margin-top:12px;font-size:12px;color:#7e8371">QR code attached: ${escapeHtml(bareCode(p.refCode))}.png</div>`
            }
          </td></tr>
        </table>
      </td></tr>`;
    })
    .join('');

  const links = orderRefs
    .map(
      (ref) =>
        `<a href="${viewOrderUrl(ref)}" style="display:inline-block;margin:4px;padding:12px 22px;border-radius:8px;background:#68ef3f;color:#273f2b;font-weight:bold;text-decoration:none;font-family:Arial,Helvetica,sans-serif;font-size:14px">Open ${orderRefs.length > 1 ? `order ${escapeHtml(ref)}` : 'my passes'} online</a>`
    )
    .join('');

  const html = `<!DOCTYPE html><html><body style="margin:0;padding:0;background:#f2f5eb">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f2f5eb"><tr><td align="center" style="padding:24px 12px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px">
      <tr><td style="padding:0 0 16px;font-family:Arial,Helvetica,sans-serif;color:#273f2b">
        <div style="font-size:22px;font-weight:bold;text-transform:uppercase">${escapeHtml(title)}</div>
        ${details ? `<div style="margin-top:4px;font-size:13px;color:#7e8371">${details}</div>` : ''}
        <p style="margin:16px 0 0;font-size:14px;line-height:1.5;color:#30322a">${escapeHtml(intro)} Show the QR code at the gate. Each code admits one person and can be scanned only once.</p>
      </td></tr>
      ${cards}
      <tr><td align="center" style="padding:4px 0 16px">${links}</td></tr>
      <tr><td style="font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.5;color:#7e8371;text-align:center">
        Keep this email: it's your backup if the ticket disappears from your phone.<br>
        Lost it? Tap “Recover Pass” on the ticket page to get it emailed again.
      </td></tr>
    </table>
  </td></tr></table></body></html>`;

  const text = [
    title,
    [event?.date, event?.gatesOpen, event?.venue].filter(Boolean).join(' · '),
    '',
    intro,
    '',
    ...passes.map((p) => `${p.refCode} — ${p.tierName} — ${p.attendee}`),
    '',
    ...orderRefs.map((ref) => `View online: ${viewOrderUrl(ref)}`),
    '',
    'Show the attached QR code at the gate. Keep this email as a backup.',
  ].join('\n');

  const attachments = await Promise.all(
    passes.map(async (p) => ({ filename: `${bareCode(p.refCode)}.png`, content: await passQrPng(p.refCode) }))
  );

  return { subject, html, text, attachments };
}

async function loadPasses(refCodes) {
  if (!refCodes?.length) return [];
  const snaps = await db.getAll(...refCodes.map((c) => refs.pass(c)));
  return snaps.filter((s) => s.exists).map((s) => s.data());
}

/** Marks the order as "sending" if it still needs its email. Returns the order, or null if not. */
function claimOrderEmail(reference) {
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(refs.order(reference));
    if (!snap.exists) return null;
    const order = snap.data();
    const state = order.passEmail || {};
    if (order.status !== 'paid' || state.status === 'sent') return null;
    if (state.status === 'sending' && Date.now() - (state.startedAt || 0) < SENDING_STALE_MS) return null;
    if ((state.attempts || 0) >= MAX_ORDER_EMAIL_ATTEMPTS) return null;
    tx.update(snap.ref, {
      passEmail: { status: 'sending', attempts: (state.attempts || 0) + 1, startedAt: Date.now() },
    });
    return order;
  });
}

async function sendOrderEmail(reference) {
  const order = await claimOrderEmail(reference);
  if (!order) return;
  const attempts = (order.passEmail?.attempts || 0) + 1;
  try {
    const [event, passes] = await Promise.all([getEvent(), loadPasses(order.passRefs)]);
    if (!passes.length) throw new Error('order has no passes');
    const message = await buildPassEmail({ event, passes, kind: 'purchase' });
    await sendEmail({ to: order.email, ...message });
    await refs.order(reference).update({ passEmail: { status: 'sent', attempts, sentAt: new Date() } });
    console.log(`[email] passes for ${reference} sent`);
  } catch (err) {
    console.error(`[email] passes for ${reference} failed (attempt ${attempts})`, err.message);
    await refs
      .order(reference)
      .update({ passEmail: { status: 'failed', attempts, error: String(err.message).slice(0, 300) } })
      .catch(() => {});
  }
}

/**
 * Emails a paid order's passes once. Safe to call many times (webhook, status
 * polling): only the first call sends. Runs in the background and never throws,
 * so a mail problem can't break payment confirmation.
 */
export function queueOrderEmail(order) {
  if (!config.email.provider || !order || order.status !== 'paid') return;
  if (order.passEmail?.status === 'sent') return;
  if ((order.passEmail?.attempts || 0) >= MAX_ORDER_EMAIL_ATTEMPTS) return;
  sendOrderEmail(order.reference).catch((err) => console.error('[email] unexpected error', err));
}

/** Records a recovery request; false when this address was mailed too recently. */
function claimRecoverySlot(email) {
  const key = crypto.createHash('sha256').update(email).digest('hex');
  const today = new Date().toISOString().slice(0, 10);
  return db.runTransaction(async (tx) => {
    const ref = refs.recoveryRequest(key);
    const snap = await tx.get(ref);
    const prev = snap.exists ? snap.data() : {};
    const countToday = prev.day === today ? prev.countToday || 0 : 0;
    if (Date.now() - (prev.lastSentAt || 0) < RECOVERY_COOLDOWN_MS) return false;
    if (countToday >= RECOVERY_DAILY_LIMIT) return false;
    tx.set(ref, { lastSentAt: Date.now(), day: today, countToday: countToday + 1 });
    return true;
  });
}

/**
 * Emails every pass bought with this address to that address. Only the owner
 * of the inbox sees them, so no other proof is needed. Returns what happened
 * for logging; callers must NOT reveal it to the browser (that would let
 * anyone check whether an address bought tickets).
 */
export async function sendRecoveryEmail(email) {
  if (!config.email.provider) return 'email_not_configured';
  const snap = await refs.passes().where('email', '==', email).get();
  if (snap.empty) return 'no_passes';
  if (!(await claimRecoverySlot(email))) return 'rate_limited';

  const passes = snap.docs
    .map((d) => d.data())
    .sort((a, b) => (asDate(a.createdAt)?.getTime() || 0) - (asDate(b.createdAt)?.getTime() || 0));
  const event = await getEvent();
  const message = await buildPassEmail({ event, passes, kind: 'recovery' });
  await sendEmail({ to: email, ...message });
  return 'sent';
}

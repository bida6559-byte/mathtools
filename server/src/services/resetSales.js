import { FieldValue } from 'firebase-admin/firestore';
import { db, refs } from '../firebase.js';

/** The admin must type exactly this to confirm. */
export const RESET_PHRASE = 'DELETE ALL SALES';

async function updateAll(querySnap, patch) {
  // Firestore batches hold at most 500 writes.
  for (let i = 0; i < querySnap.docs.length; i += 450) {
    const batch = db.batch();
    querySnap.docs.slice(i, i + 450).forEach((d) => batch.update(d.ref, patch));
    await batch.commit();
  }
}

/**
 * Clears every purchase so the event can start fresh (e.g. after testing):
 * orders, passes, gate-scan logs and scan histories, recovery rate limits,
 * and resets sold/reserved counts on every tier.
 *
 * Keeps: event details, ticket tiers and prices, settings, site images,
 * admin and gate-staff accounts, analytics, and Telegram bot users.
 * Does NOT refund anything on Paystack.
 */
export async function resetAllSales(adminEmail) {
  const [orders, passes, scanLogs] = await Promise.all([
    refs.orders().count().get(),
    refs.passes().count().get(),
    refs.scanLogs().count().get(),
  ]);
  const counts = {
    orders: orders.data().count,
    passes: passes.data().count,
    scanLogs: scanLogs.data().count,
  };

  await Promise.all([
    db.recursiveDelete(refs.orders()),
    db.recursiveDelete(refs.passes()),
    db.recursiveDelete(refs.scanLogs()),
    db.recursiveDelete(db.collection('scanFeeds')),
    db.recursiveDelete(db.collection('recoveryRequests')),
  ]);

  const [tiers, staff, sessions] = await Promise.all([
    refs.tiers().get(),
    refs.staff().get(),
    refs.telegramSessions().get(),
  ]);
  await Promise.all([
    updateAll(tiers, { sold: 0, reservations: {} }),
    updateAll(staff, { scanCount: 0, admittedCount: 0, lastScanAt: FieldValue.delete() }),
    // Bot chats keep their saved details, but forget any order in progress.
    updateAll(sessions, {
      state: 'idle',
      cart: {},
      pendingReference: FieldValue.delete(),
      lastTicketsAt: FieldValue.delete(),
      lastRecoveryAt: FieldValue.delete(),
    }),
  ]);

  // Kept outside the wiped collections, so there is always a record of who reset.
  await db.collection('adminAudit').add({
    action: 'reset_all_sales',
    by: adminEmail || null,
    counts,
    at: FieldValue.serverTimestamp(),
  });
  console.warn(`[admin] ALL SALES RESET by ${adminEmail}:`, counts);
  return counts;
}

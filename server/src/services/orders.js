import { FieldPath, FieldValue } from 'firebase-admin/firestore';
import { config } from '../config.js';
import { db, refs } from '../firebase.js';
import { HttpError } from '../lib/errors.js';
import { newOrderReference, newPassRef, qrPayloadFor } from '../lib/codes.js';
import { asDate, toGhs } from '../lib/format.js';
import { describePayment, initializeTransaction, verifyTransaction } from '../lib/paystack.js';
import { reservationWindowMs, withAvailability } from './catalog.js';

// 'any' (the default) leaves the choice to Paystack's checkout page.
const CHANNELS = {
  momo: ['mobile_money'],
  card: ['card'],
  any: undefined,
};

/** Builds the variadic (field, value, field, value, ...) args for update() on a tier. */
function reservationUpdates(tier, reference, { hold, now }) {
  const args = [];
  for (const [ref, r] of Object.entries(tier.reservations || {})) {
    if (ref === reference || r.expiresAt <= now) {
      args.push(new FieldPath('reservations', ref), FieldValue.delete());
    }
  }
  if (hold) args.push(new FieldPath('reservations', reference), hold);
  return args;
}

/**
 * Creates a pending order priced entirely from Firestore, then opens a
 * Paystack transaction for it. The client only says *which* tiers and *how many*.
 */
export async function createOrder({ items, buyer, paymentMethod, origin = {} }) {
  const requested = Object.entries(items)
    .filter(([, qty]) => qty > 0)
    .map(([tierId, quantity]) => ({ tierId, quantity }));

  const ticketCount = requested.reduce((sum, i) => sum + i.quantity, 0);
  if (ticketCount === 0) throw new HttpError(400, 'Please select at least 1 ticket.');
  if (ticketCount > config.maxTicketsPerOrder) {
    throw new HttpError(400, `You can buy at most ${config.maxTicketsPerOrder} tickets per order.`);
  }

  const reference = newOrderReference();

  // Firestore transactions lock the tier docs they read, so two buyers can't
  // both take the last ticket.
  const order = await db.runTransaction(async (tx) => {
    const tierRefs = requested.map((i) => refs.tier(i.tierId));
    const [eventSnap, settingsSnap, ...tierSnaps] = await tx.getAll(refs.event(), refs.settings(), ...tierRefs);
    // The fee an admin set now (read in the same transaction as the prices).
    const feeBps = settingsSnap.data()?.serviceFeeBps ?? config.serviceFeeBps;
    if (settingsSnap.data()?.salesOpen === false) {
      throw new HttpError(403, 'Ticket sales are closed.');
    }
    if (tierSnaps.some((s) => !s.exists)) {
      throw new HttpError(400, 'One or more ticket types are no longer available.');
    }

    const now = Date.now();
    const expiresAt = now + reservationWindowMs();
    let subtotal = 0;

    const lineItems = requested.map(({ tierId, quantity }, index) => {
      const snap = tierSnaps[index];
      const tier = withAvailability(snap.id, snap.data(), now);
      if (tier.soldOut || tier.available <= 0) {
        throw new HttpError(409, `${tier.name} tickets are sold out.`);
      }
      if (quantity > tier.available) {
        throw new HttpError(409, `Only ${tier.available} ${tier.name} ticket(s) left.`);
      }
      subtotal += tier.pricePesewas * quantity;
      return { tierId, tierName: tier.name, quantity, unitPricePesewas: tier.pricePesewas };
    });

    const fee = Math.round((subtotal * feeBps) / 10_000);
    const total = subtotal + fee;
    if (total < 100) throw new HttpError(400, 'Order total is too small to process.');

    requested.forEach(({ quantity }, index) => {
      const snap = tierSnaps[index];
      tx.update(
        snap.ref,
        ...reservationUpdates(snap.data(), reference, { hold: { quantity, expiresAt }, now })
      );
    });

    const data = {
      reference,
      status: 'pending',
      fullName: buyer.fullName,
      email: buyer.email,
      phone: buyer.phone,
      membership: buyer.membership,
      paymentMethod,
      items: lineItems,
      ticketCount,
      subtotalPesewas: subtotal,
      feePesewas: fee,
      totalPesewas: total,
      currency: eventSnap.data().currency,
      passRefs: [],
      // Where the order came from: 'web' or 'telegram' (then passes are also sent to that chat).
      source: origin.source || 'web',
      ...(origin.telegramChatId ? { telegramChatId: String(origin.telegramChatId) } : {}),
      createdAt: FieldValue.serverTimestamp(),
    };
    tx.create(refs.order(reference), data);
    return data;
  });

  try {
    const tx = await initializeTransaction({
      email: order.email,
      amount: order.totalPesewas,
      currency: order.currency,
      reference,
      // Telegram buyers go back to the bot after paying; web buyers to the ticket page.
      callbackUrl: origin.callbackUrl || `${config.publicFrontendUrl}/`,
      channels: CHANNELS[paymentMethod],
      metadata: {
        // Where Paystack's Cancel button sends the buyer (the site then releases the held tickets).
        cancel_action:
          origin.cancelUrl || `${config.publicFrontendUrl}/?cancelled=${encodeURIComponent(reference)}`,
        tickets: order.ticketCount,
        custom_fields: [
          { display_name: 'Attendee', variable_name: 'attendee', value: order.fullName },
          { display_name: 'Phone', variable_name: 'phone', value: order.phone },
        ],
      },
    });

    return {
      reference,
      authorizationUrl: tx.authorization_url,
      accessCode: tx.access_code,
      total: toGhs(order.totalPesewas),
      currency: order.currency,
    };
  } catch (err) {
    // Paystack never opened a transaction: release the held tickets immediately.
    await markFailed(reference, 'paystack_initialize_failed').catch(() => {});
    throw err;
  }
}

/**
 * The buyer cancelled on Paystack: release their held tickets now instead of
 * after the reservation window. Re-checks with Paystack first, so an order
 * that was actually paid is never cancelled (and gets its passes instead).
 */
export async function cancelOrder(reference) {
  const order = await refreshOrder(reference);
  if (!order || order.status !== 'pending') return order;
  return (await markFailed(reference, 'cancelled_by_buyer')) || order;
}

async function markFailed(reference, reason, extra = {}) {
  return db.runTransaction(async (tx) => {
    const orderSnap = await tx.get(refs.order(reference));
    if (!orderSnap.exists) return null;
    const order = orderSnap.data();
    if (order.status === 'paid') return order;
    const tierSnaps = await tx.getAll(...order.items.map((i) => refs.tier(i.tierId)));
    releaseHolds(tx, tierSnaps, reference);
    const update = { status: 'failed', failureReason: reason, ...extra };
    tx.update(orderSnap.ref, update);
    return { ...order, ...update };
  });
}

function releaseHolds(tx, tierSnaps, reference, extraPerTier = () => []) {
  const now = Date.now();
  for (const snap of tierSnaps) {
    if (!snap.exists) continue;
    const args = [...reservationUpdates(snap.data(), reference, { now }), ...extraPerTier(snap)];
    if (args.length) tx.update(snap.ref, ...args);
  }
}

/**
 * Applies a *verified* Paystack transaction to our order. Idempotent: the
 * webhook and the buyer's status polling can both call this safely.
 * Passes are only created here.
 */
export async function settleOrder(paystackTx) {
  const reference = paystackTx.reference;

  return db.runTransaction(async (tx) => {
    // Firestore transactions: all reads first, then writes.
    const orderSnap = await tx.get(refs.order(reference));
    if (!orderSnap.exists) return null;
    const order = orderSnap.data();
    if (order.status === 'paid') return order;

    const tierSnaps = await tx.getAll(...order.items.map((i) => refs.tier(i.tierId)));

    if (paystackTx.status === 'success') {
      if (Number(paystackTx.amount) !== order.totalPesewas || paystackTx.currency !== order.currency) {
        console.error(
          `[orders] AMOUNT MISMATCH on ${reference}: expected ${order.totalPesewas} ${order.currency}, ` +
            `Paystack reported ${paystackTx.amount} ${paystackTx.currency}. Passes NOT issued.`
        );
        releaseHolds(tx, tierSnaps, reference);
        const update = { status: 'failed', failureReason: 'amount_mismatch', paystackTxId: paystackTx.id ?? null };
        tx.update(orderSnap.ref, update);
        return { ...order, ...update };
      }

      // Pick pass codes that don't exist yet (collisions are ~1 in 34 billion, but check anyway).
      const passCodes = [];
      while (passCodes.length < order.ticketCount) {
        const candidates = Array.from({ length: order.ticketCount - passCodes.length }, newPassRef);
        const snaps = await tx.getAll(...candidates.map((c) => refs.pass(c)));
        snaps.forEach((s, i) => {
          if (!s.exists && !passCodes.includes(candidates[i])) passCodes.push(candidates[i]);
        });
      }

      const paymentLabel = describePayment(paystackTx);
      const paidAt = paystackTx.paid_at ? new Date(paystackTx.paid_at) : new Date();
      let codeIndex = 0;
      for (const item of order.items) {
        for (let i = 0; i < item.quantity; i += 1) {
          const refCode = passCodes[codeIndex++];
          tx.create(refs.pass(refCode), {
            refCode,
            orderReference: reference,
            tierId: item.tierId,
            tierName: item.tierName,
            pricePesewas: item.unitPricePesewas,
            attendee: order.fullName,
            email: order.email,
            phone: order.phone,
            membership: order.membership,
            paymentLabel,
            createdAt: FieldValue.serverTimestamp(),
            checkedInAt: null,
          });
        }
      }

      const soldByTier = {};
      for (const item of order.items) {
        soldByTier[item.tierId] = (soldByTier[item.tierId] || 0) + item.quantity;
      }
      releaseHolds(tx, tierSnaps, reference, (snap) => ['sold', FieldValue.increment(soldByTier[snap.id] || 0)]);

      for (const snap of tierSnaps) {
        if (!snap.exists) continue; // tier deleted after checkout started; pass is still valid
        const t = snap.data();
        if ((t.sold || 0) + (soldByTier[snap.id] || 0) > t.capacity) {
          console.warn(`[orders] Tier ${snap.id} oversold (paid after hold expired) by order ${reference}`);
        }
      }

      const update = {
        status: 'paid',
        paidAt,
        paystackTxId: paystackTx.id ?? null,
        paymentLabel,
        passRefs: passCodes,
        failureReason: FieldValue.delete(),
      };
      tx.update(orderSnap.ref, update);
      return { ...order, ...update, failureReason: undefined };
    }

    if (paystackTx.status === 'failed' || paystackTx.status === 'reversed') {
      // A later successful attempt on the same reference can still settle it.
      if (order.status === 'failed') return order;
      releaseHolds(tx, tierSnaps, reference);
      const update = { status: 'failed', failureReason: paystackTx.gateway_response || paystackTx.status };
      tx.update(orderSnap.ref, update);
      return { ...order, ...update };
    }

    // 'abandoned', 'ongoing', 'pending', 'processing', 'queued': still waiting.
    return order;
  });
}

/** Asks Paystack for the latest status (if still unpaid) and settles. */
export async function refreshOrder(reference) {
  const snap = await refs.order(reference).get();
  if (!snap.exists) return null;
  const order = snap.data();
  if (order.status === 'paid') return order;

  const paystackTx = await verifyTransaction(reference);
  if (!paystackTx || paystackTx.reference !== reference) return order;
  return (await settleOrder(paystackTx)) || order;
}

export async function getPassesForOrder(order) {
  if (!order.passRefs?.length) return [];
  const snaps = await db.getAll(...order.passRefs.map((c) => refs.pass(c)));
  return snaps.filter((s) => s.exists).map((s) => serializeBuyerPass(s.data()));
}

export async function getPassesForEmail(email) {
  const snap = await refs.passes().where('email', '==', email).get();
  return snap.docs
    .map((d) => d.data())
    .sort((a, b) => (asDate(b.createdAt)?.getTime() || 0) - (asDate(a.createdAt)?.getTime() || 0))
    .map(serializeBuyerPass);
}

export function serializeBuyerPass(p) {
  return {
    refCode: p.refCode,
    tierName: p.tierName,
    attendee: p.attendee,
    qrPayload: qrPayloadFor(p.refCode),
  };
}

export function serializeOrderStatus(order, passes = []) {
  return {
    reference: order.reference,
    status: order.status,
    paymentMethod: order.paymentMethod,
    total: toGhs(order.totalPesewas),
    currency: order.currency,
    ticketCount: order.ticketCount,
    passes,
  };
}

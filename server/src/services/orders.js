import { config } from '../config.js';
import { query, withTransaction } from '../db.js';
import { HttpError } from '../lib/errors.js';
import { newOrderReference, newPassRef, qrPayloadFor } from '../lib/codes.js';
import { toGhs } from '../lib/format.js';
import { describePayment, initializeTransaction, verifyTransaction } from '../lib/paystack.js';
import { getTierStats } from './catalog.js';

const CHANNELS = {
  momo: ['mobile_money'],
  card: ['card'],
};

/**
 * Creates a pending order priced entirely from the database, then opens a
 * Paystack transaction for it. The client only says *which* tiers and *how many*.
 *
 * @param {{ items: Record<string, number>, buyer: object, paymentMethod: 'momo'|'card' }} input
 */
export async function createOrder({ items, buyer, paymentMethod }) {
  const requested = Object.entries(items)
    .filter(([, qty]) => qty > 0)
    .map(([tierId, quantity]) => ({ tierId, quantity }));

  const ticketCount = requested.reduce((sum, i) => sum + i.quantity, 0);
  if (ticketCount === 0) throw new HttpError(400, 'Please select at least 1 ticket.');
  if (ticketCount > config.maxTicketsPerOrder) {
    throw new HttpError(400, `You can buy at most ${config.maxTicketsPerOrder} tickets per order.`);
  }

  const reference = newOrderReference();

  const order = await withTransaction(async (client) => {
    const tierIds = requested.map((i) => i.tierId).sort();

    // Lock the tiers being bought so concurrent checkouts can't oversell.
    const { rows: locked } = await client.query(
      'SELECT id FROM tiers WHERE id = ANY($1::text[]) ORDER BY id FOR UPDATE',
      [tierIds]
    );
    if (locked.length !== tierIds.length) {
      throw new HttpError(400, 'One or more ticket types are no longer available.');
    }

    const stats = await getTierStats(client, tierIds);
    const { rows: eventRows } = await client.query('SELECT currency FROM event WHERE id = 1');
    const currency = eventRows[0].currency;

    let subtotal = 0;
    const lineItems = requested.map(({ tierId, quantity }) => {
      const tier = stats.find((t) => t.id === tierId);
      if (tier.sold_out || tier.available <= 0) {
        throw new HttpError(409, `${tier.name} tickets are sold out.`);
      }
      if (quantity > tier.available) {
        throw new HttpError(409, `Only ${tier.available} ${tier.name} ticket(s) left.`);
      }
      subtotal += tier.price_pesewas * quantity;
      return {
        tierId,
        tierName: tier.name,
        quantity,
        unitPricePesewas: tier.price_pesewas,
      };
    });

    const fee = Math.round((subtotal * config.serviceFeeBps) / 10_000);
    const total = subtotal + fee;
    if (total < 100) throw new HttpError(400, 'Order total is too small to process.');

    const { rows } = await client.query(
      `INSERT INTO orders (reference, full_name, email, phone, membership, payment_method,
                           items, ticket_count, subtotal_pesewas, fee_pesewas, total_pesewas, currency)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       RETURNING *`,
      [
        reference,
        buyer.fullName,
        buyer.email,
        buyer.phone,
        buyer.membership,
        paymentMethod,
        JSON.stringify(lineItems),
        ticketCount,
        subtotal,
        fee,
        total,
        currency,
      ]
    );
    return rows[0];
  });

  try {
    const tx = await initializeTransaction({
      email: order.email,
      amount: order.total_pesewas,
      currency: order.currency,
      reference: order.reference,
      callbackUrl: `${config.publicFrontendUrl}/`,
      channels: CHANNELS[paymentMethod],
      metadata: {
        order_id: String(order.id),
        tickets: order.ticket_count,
        custom_fields: [
          { display_name: 'Attendee', variable_name: 'attendee', value: order.full_name },
          { display_name: 'Phone', variable_name: 'phone', value: order.phone },
        ],
      },
    });

    return {
      reference: order.reference,
      authorizationUrl: tx.authorization_url,
      accessCode: tx.access_code,
      total: toGhs(order.total_pesewas),
      currency: order.currency,
    };
  } catch (err) {
    // Release the reservation immediately if Paystack never opened a transaction.
    await query(
      `UPDATE orders SET status = 'failed', failure_reason = 'paystack_initialize_failed'
       WHERE reference = $1 AND status = 'pending'`,
      [reference]
    ).catch(() => {});
    throw err;
  }
}

/**
 * Applies a *verified* Paystack transaction to our order. Idempotent: the
 * webhook and the buyer's status polling can both call this safely.
 * Passes are only created here.
 */
export async function settleOrder(tx) {
  return withTransaction(async (client) => {
    const { rows } = await client.query('SELECT * FROM orders WHERE reference = $1 FOR UPDATE', [
      tx.reference,
    ]);
    const order = rows[0];
    if (!order || order.status === 'paid') return order || null;

    if (tx.status === 'success') {
      if (Number(tx.amount) !== order.total_pesewas || tx.currency !== order.currency) {
        console.error(
          `[orders] AMOUNT MISMATCH on ${order.reference}: expected ${order.total_pesewas} ${order.currency}, ` +
            `Paystack reported ${tx.amount} ${tx.currency}. Passes NOT issued.`
        );
        const { rows: failed } = await client.query(
          `UPDATE orders SET status = 'failed', failure_reason = 'amount_mismatch', paystack_tx_id = $2
           WHERE id = $1 RETURNING *`,
          [order.id, tx.id ?? null]
        );
        return failed[0];
      }

      for (const item of order.items) {
        for (let i = 0; i < item.quantity; i += 1) {
          await insertPass(client, order, item);
        }
      }

      const { rows: paid } = await client.query(
        `UPDATE orders
         SET status = 'paid', paid_at = COALESCE($2::timestamptz, now()), paystack_tx_id = $3,
             payment_label = $4, failure_reason = NULL
         WHERE id = $1 RETURNING *`,
        [order.id, tx.paid_at || tx.paidAt || null, tx.id ?? null, describePayment(tx)]
      );

      // Paid after the reservation window and the tier filled up meanwhile.
      const stats = await getTierStats(
        client,
        order.items.map((i) => i.tierId)
      );
      for (const t of stats) {
        if (t.sold > t.capacity) {
          console.warn(`[orders] Tier ${t.id} oversold: ${t.sold}/${t.capacity} (order ${order.reference})`);
        }
      }
      return paid[0];
    }

    if (tx.status === 'failed' || tx.status === 'reversed') {
      // A later successful attempt on the same reference can still settle it.
      const { rows: failed } = await client.query(
        `UPDATE orders SET status = 'failed', failure_reason = $2 WHERE id = $1 RETURNING *`,
        [order.id, tx.gateway_response || tx.status]
      );
      return failed[0];
    }

    // 'abandoned', 'ongoing', 'pending', 'processing', 'queued': still waiting.
    return order;
  });
}

async function insertPass(client, order, item) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const { rowCount } = await client.query(
      `INSERT INTO passes (ref_code, order_id, tier_id, tier_name, price_pesewas, attendee)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (ref_code) DO NOTHING`,
      [newPassRef(), order.id, item.tierId, item.tierName, item.unitPricePesewas, order.full_name]
    );
    if (rowCount === 1) return;
  }
  throw new Error('Could not generate a unique pass reference');
}

/** Asks Paystack for the latest status (if still unpaid) and settles. */
export async function refreshOrder(reference) {
  const { rows } = await query('SELECT * FROM orders WHERE reference = $1', [reference]);
  const order = rows[0];
  if (!order) return null;
  if (order.status === 'paid') return order;

  const tx = await verifyTransaction(reference);
  if (!tx) return order;
  if (tx.reference !== reference) return order;
  return (await settleOrder(tx)) || order;
}

export async function getPassesForOrder(orderId) {
  const { rows } = await query(
    'SELECT * FROM passes WHERE order_id = $1 ORDER BY created_at, ref_code',
    [orderId]
  );
  return rows.map(serializeBuyerPass);
}

export async function getPassesForEmail(email) {
  const { rows } = await query(
    `SELECT p.* FROM passes p JOIN orders o ON o.id = p.order_id
     WHERE o.email = $1 AND o.status = 'paid'
     ORDER BY p.created_at DESC, p.ref_code`,
    [email]
  );
  return rows.map(serializeBuyerPass);
}

export function serializeBuyerPass(p) {
  return {
    refCode: p.ref_code,
    tierName: p.tier_name,
    attendee: p.attendee,
    qrPayload: qrPayloadFor(p.ref_code),
  };
}

export function serializeOrderStatus(order, passes = []) {
  return {
    reference: order.reference,
    status: order.status,
    paymentMethod: order.payment_method,
    total: toGhs(order.total_pesewas),
    currency: order.currency,
    ticketCount: order.ticket_count,
    passes,
  };
}

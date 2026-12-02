import { config } from '../config.js';
import { query } from '../db.js';
import { toGhs } from '../lib/format.js';

/**
 * Per-tier sold count (issued passes) and reserved count (unpaid orders
 * still inside the reservation window). Pass a transaction client to read
 * consistently with row locks held.
 */
export async function getTierStats(db = { query }, tierIds = null) {
  const { rows } = await db.query(
    `SELECT t.*,
            (SELECT count(*) FROM passes p WHERE p.tier_id = t.id) AS sold,
            COALESCE((
              SELECT sum((item->>'quantity')::int)
              FROM orders o, jsonb_array_elements(o.items) AS item
              WHERE o.status = 'pending'
                AND o.created_at > now() - make_interval(mins => $1)
                AND item->>'tierId' = t.id
            ), 0) AS reserved
     FROM tiers t
     WHERE ($2::text[] IS NULL OR t.id = ANY($2::text[]))
     ORDER BY t.sort_order, t.created_at`,
    [config.reservationMinutes, tierIds]
  );
  return rows.map((t) => ({
    ...t,
    available: Math.max(0, t.capacity - t.sold - t.reserved),
  }));
}

export async function getEvent() {
  const { rows } = await query('SELECT * FROM event WHERE id = 1');
  return rows[0];
}

export function serializeEvent(e) {
  return {
    title: e.title,
    subtitle: e.subtitle,
    status: e.status,
    date: e.date_label,
    gatesOpen: e.gates_open,
    venue: e.venue,
    currency: e.currency,
  };
}

export function serializePublicTier(t) {
  return {
    id: t.id,
    name: t.name,
    price: toGhs(t.price_pesewas),
    description: t.description,
    perks: t.perks,
    soldOut: t.sold_out || t.available <= 0,
    available: t.sold_out ? 0 : t.available,
  };
}

export function serializeAdminTier(t) {
  return {
    id: t.id,
    name: t.name,
    price: toGhs(t.price_pesewas),
    capacity: t.capacity,
    sold: t.sold,
    reserved: t.reserved,
    soldOut: t.sold_out,
    description: t.description,
    perks: t.perks,
  };
}

export async function getSetting(key, fallback) {
  const { rows } = await query('SELECT value FROM settings WHERE key = $1', [key]);
  return rows.length ? rows[0].value : fallback;
}

export async function setSetting(key, value) {
  await query(
    `INSERT INTO settings (key, value) VALUES ($1, $2::jsonb)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
    [key, JSON.stringify(value)]
  );
}

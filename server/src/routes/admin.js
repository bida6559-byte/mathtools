import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { config } from '../config.js';
import { query, withTransaction } from '../db.js';
import { HttpError } from '../lib/errors.js';
import { isValidQrSignature, normalizePassRef, safeEqual } from '../lib/codes.js';
import { formatDateTime, formatRelative, formatTime, toGhs, toPesewas } from '../lib/format.js';
import {
  getEvent,
  getSetting,
  getTierStats,
  serializeAdminTier,
  serializeEvent,
  setSetting,
} from '../services/catalog.js';
import { serializeOrderStatus } from '../services/orders.js';

export const adminRouter = Router();

// ---- Auth -----------------------------------------------------------------

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many login attempts. Try again in 15 minutes.' },
});

adminRouter.post('/login', loginLimiter, (req, res) => {
  const { password } = z.object({ password: z.string().min(1).max(200) }).parse(req.body);
  if (!safeEqual(password, config.adminPassword)) {
    throw new HttpError(401, 'Incorrect password.');
  }
  const token = jwt.sign({ role: 'admin' }, config.jwtSecret, { expiresIn: '12h' });
  res.json({ token, expiresInSeconds: 12 * 60 * 60 });
});

function requireAdmin(req, _res, next) {
  const header = req.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return next(new HttpError(401, 'Please sign in.'));
  try {
    const payload = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] });
    if (payload.role !== 'admin') throw new Error('not admin');
    next();
  } catch {
    next(new HttpError(401, 'Your session has expired. Please sign in again.'));
  }
}

adminRouter.use(requireAdmin);

// ---- Dashboard data --------------------------------------------------------

async function listPassRecords() {
  const { rows } = await query(
    `SELECT p.ref_code, p.attendee, p.tier_id, p.tier_name, p.price_pesewas,
            p.created_at, p.checked_in_at,
            o.email, o.phone, o.membership, o.payment_label, o.payment_method, o.reference
     FROM passes p JOIN orders o ON o.id = p.order_id
     ORDER BY p.created_at DESC, p.ref_code`
  );
  return rows.map(serializePassRecord);
}

function serializePassRecord(r) {
  return {
    refCode: r.ref_code,
    attendee: r.attendee,
    phone: r.phone,
    email: r.email,
    tierId: r.tier_id,
    tierName: r.tier_name,
    price: toGhs(r.price_pesewas),
    membership: r.membership,
    paymentMethod: r.payment_label || (r.payment_method === 'momo' ? 'Mobile Money' : 'Card'),
    orderReference: r.reference,
    purchasedAt: formatDateTime(r.created_at),
    checkedIn: Boolean(r.checked_in_at),
    checkedInAt: formatTime(r.checked_in_at),
  };
}

adminRouter.get('/dashboard', async (_req, res) => {
  const [event, tiers, passes, reconciliationEnabled] = await Promise.all([
    getEvent(),
    getTierStats(),
    listPassRecords(),
    getSetting('reconciliation_enabled', true),
  ]);
  res.json({
    event: serializeEvent(event),
    tiers: tiers.map(serializeAdminTier),
    passRecords: passes,
    reconciliationEnabled: reconciliationEnabled === true,
  });
});

adminRouter.get('/orders', async (req, res) => {
  const status = z.enum(['pending', 'paid', 'failed']).optional().parse(req.query.status);
  const { rows } = await query(
    `SELECT * FROM orders WHERE ($1::text IS NULL OR status = $1) ORDER BY created_at DESC LIMIT 500`,
    [status ?? null]
  );
  res.json({
    orders: rows.map((o) => ({
      ...serializeOrderStatus(o),
      fullName: o.full_name,
      email: o.email,
      phone: o.phone,
      paymentLabel: o.payment_label,
      failureReason: o.failure_reason,
      createdAt: o.created_at,
      paidAt: o.paid_at,
    })),
  });
});

// ---- Config ---------------------------------------------------------------

const eventSchema = z.object({
  title: z.string().trim().min(1).max(200),
  subtitle: z.string().trim().max(300).optional(),
  status: z.string().trim().max(100).optional(),
  date: z.string().trim().min(1).max(100),
  gatesOpen: z.string().trim().max(100).optional(),
  venue: z.string().trim().min(1).max(200),
});

adminRouter.put('/event', async (req, res) => {
  const e = eventSchema.parse(req.body);
  const { rows } = await query(
    `UPDATE event SET title = $1, subtitle = COALESCE($2, subtitle), status = COALESCE($3, status),
            date_label = $4, gates_open = COALESCE($5, gates_open), venue = $6, updated_at = now()
     WHERE id = 1 RETURNING *`,
    [e.title, e.subtitle ?? null, e.status ?? null, e.date, e.gatesOpen ?? null, e.venue]
  );
  res.json({ event: serializeEvent(rows[0]) });
});

const tierFields = {
  name: z.string().trim().min(1).max(100),
  price: z.number().min(0).max(100_000),
  capacity: z.number().int().min(0).max(100_000),
  description: z.string().trim().max(300),
  soldOut: z.boolean(),
  perks: z.array(z.string().trim().min(1).max(60)).max(10),
};

const updateTierSchema = z.object(tierFields).partial();
const createTierSchema = z.object({
  ...tierFields,
  description: tierFields.description.optional(),
  soldOut: tierFields.soldOut.optional(),
  perks: tierFields.perks.optional(),
});

adminRouter.put('/tiers/:id', async (req, res) => {
  const patch = updateTierSchema.parse(req.body);
  const { rows } = await query(
    `UPDATE tiers SET
       name = COALESCE($2, name),
       price_pesewas = COALESCE($3, price_pesewas),
       capacity = COALESCE($4, capacity),
       description = COALESCE($5, description),
       sold_out = COALESCE($6, sold_out),
       perks = COALESCE($7::jsonb, perks)
     WHERE id = $1 RETURNING id`,
    [
      req.params.id,
      patch.name ?? null,
      patch.price === undefined ? null : toPesewas(patch.price),
      patch.capacity ?? null,
      patch.description ?? null,
      patch.soldOut ?? null,
      patch.perks ? JSON.stringify(patch.perks) : null,
    ]
  );
  if (!rows.length) throw new HttpError(404, 'Tier not found.');
  const [tier] = await getTierStats(undefined, [rows[0].id]);
  res.json({ tier: serializeAdminTier(tier) });
});

adminRouter.post('/tiers', async (req, res) => {
  const t = createTierSchema.parse(req.body);
  const slug = t.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
  const id = `${slug || 'tier'}-${Date.now().toString(36)}`;

  await query(
    `INSERT INTO tiers (id, name, price_pesewas, capacity, sold_out, description, perks, sort_order)
     VALUES ($1, $2, $3, $4, $5, $6, $7, (SELECT COALESCE(max(sort_order), 0) + 1 FROM tiers))`,
    [
      id,
      t.name,
      toPesewas(t.price),
      t.capacity,
      t.soldOut ?? false,
      t.description || 'Custom event admission pass.',
      JSON.stringify(t.perks ?? ['Digital QR Entry']),
    ]
  );
  const [tier] = await getTierStats(undefined, [id]);
  res.status(201).json({ tier: serializeAdminTier(tier) });
});

adminRouter.put('/settings', async (req, res) => {
  const { reconciliationEnabled } = z
    .object({ reconciliationEnabled: z.boolean() })
    .parse(req.body);
  await setSetting('reconciliation_enabled', reconciliationEnabled);
  res.json({ reconciliationEnabled });
});

// ---- Gate check-in ---------------------------------------------------------

/**
 * Accepts either a scanned QR payload ({"ref","sig"} JSON — signature required)
 * or a reference code typed by staff.
 */
adminRouter.post('/checkin', async (req, res) => {
  const { code } = z.object({ code: z.string().trim().min(1).max(500) }).parse(req.body);

  let ref;
  let parsed = null;
  try {
    parsed = JSON.parse(code);
  } catch {
    // Plain reference code typed by staff.
  }

  if (parsed && typeof parsed === 'object') {
    ref = normalizePassRef(parsed.ref);
    if (!ref || !isValidQrSignature(ref, parsed.sig)) {
      return res.json({
        status: 'invalid',
        code: ref || null,
        message: 'QR code is not a genuine GPM pass (signature check failed).',
      });
    }
  } else {
    ref = normalizePassRef(code);
  }

  const result = await withTransaction(async (client) => {
    const { rows } = await client.query(
      `SELECT p.*, o.membership, o.status AS order_status
       FROM passes p JOIN orders o ON o.id = p.order_id
       WHERE p.ref_code = $1 FOR UPDATE OF p`,
      [ref]
    );
    const pass = rows[0];
    if (!pass || pass.order_status !== 'paid') {
      return { status: 'invalid', code: ref, message: 'Pass not found. Please check the reference code.' };
    }

    const summary = {
      refCode: pass.ref_code,
      attendee: pass.attendee,
      tierName: pass.tier_name,
      membership: pass.membership,
    };

    if (pass.checked_in_at) {
      return {
        status: 'duplicate',
        pass: { ...summary, checkedIn: true, checkedInAt: formatTime(pass.checked_in_at) },
        message: `Already checked in at ${formatTime(pass.checked_in_at)}.`,
      };
    }

    const { rows: updated } = await client.query(
      'UPDATE passes SET checked_in_at = now() WHERE ref_code = $1 RETURNING checked_in_at',
      [ref]
    );
    return {
      status: 'valid',
      pass: { ...summary, checkedIn: true, checkedInAt: formatTime(updated[0].checked_in_at) },
      message: 'Valid pass — Welcome to GPM Dinner!',
    };
  });

  res.json(result);
});

// ---- Analytics -------------------------------------------------------------

adminRouter.get('/analytics', async (_req, res) => {
  const [totals, steps, clicks, recent] = await Promise.all([
    query(
      `SELECT
         count(*) FILTER (WHERE type = 'visit' AND step = 1) AS total_visits,
         count(DISTINCT visitor_id) FILTER (WHERE type = 'visit') AS unique_visitors,
         count(*) FILTER (WHERE type = 'click') AS total_clicks
       FROM analytics_events`
    ),
    query(`SELECT step, count(*) AS n FROM analytics_events WHERE type = 'visit' GROUP BY step`),
    query(`SELECT label, count(*) AS n FROM analytics_events WHERE type = 'click' GROUP BY label`),
    query(`SELECT id, type, label, created_at FROM analytics_events ORDER BY id DESC LIMIT 15`),
  ]);

  const t = totals.rows[0];
  res.json({
    totalVisits: t.total_visits,
    uniqueVisitors: t.unique_visitors,
    totalClicks: t.total_clicks,
    stepViews: Object.fromEntries(
      [1, 2, 3, 4].map((s) => [`step${s}`, steps.rows.find((r) => r.step === s)?.n || 0])
    ),
    clickCounts: Object.fromEntries(clicks.rows.map((r) => [r.label, r.n])),
    recentEvents: recent.rows.map((e) => ({
      id: e.id,
      type: e.type,
      label: e.type === 'click' ? `Clicked ${e.label}` : e.label,
      time: formatRelative(e.created_at),
    })),
  });
});

adminRouter.delete('/analytics', async (_req, res) => {
  await query('TRUNCATE analytics_events');
  res.status(204).end();
});

import { Router } from 'express';
import { FieldValue } from 'firebase-admin/firestore';
import { z } from 'zod';
import { config } from '../config.js';
import { auth, db, refs } from '../firebase.js';
import { HttpError } from '../lib/errors.js';
import { isValidQrSignature, normalizePassRef } from '../lib/codes.js';
import { asDate, formatDateTime, formatRelative, formatTime, toGhs, toPesewas } from '../lib/format.js';
import {
  getEvent,
  getSettings,
  getTier,
  getTiers,
  serializeAdminTier,
  serializeEvent,
  withAvailability,
} from '../services/catalog.js';
import { serializeOrderStatus } from '../services/orders.js';

export const adminRouter = Router();

// ---- Auth -----------------------------------------------------------------
// Admins sign in with Firebase Auth in the browser and send their ID token.
// Only accounts with the custom claim { admin: true } get through
// (grant it with `npm run set-admin -- someone@example.com`).

async function requireAdmin(req, _res, next) {
  const header = req.get('authorization') || '';
  const idToken = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!idToken) return next(new HttpError(401, 'Please sign in.'));
  try {
    const decoded = await auth.verifyIdToken(idToken, true);
    if (decoded.admin !== true) {
      return next(new HttpError(403, 'This account does not have admin access.'));
    }
    req.admin = { uid: decoded.uid, email: decoded.email };
    next();
  } catch {
    next(new HttpError(401, 'Your session has expired. Please sign in again.'));
  }
}

adminRouter.use(requireAdmin);

adminRouter.get('/me', (req, res) => {
  res.json(req.admin);
});

// ---- Dashboard data --------------------------------------------------------

function serializePassRecord(p) {
  return {
    refCode: p.refCode,
    attendee: p.attendee,
    phone: p.phone,
    email: p.email,
    tierId: p.tierId,
    tierName: p.tierName,
    price: toGhs(p.pricePesewas),
    membership: p.membership,
    paymentMethod: p.paymentLabel || 'Paystack',
    orderReference: p.orderReference,
    purchasedAt: formatDateTime(p.createdAt),
    checkedIn: Boolean(p.checkedInAt),
    checkedInAt: formatTime(p.checkedInAt),
  };
}

adminRouter.get('/dashboard', async (_req, res) => {
  const [event, tiers, passesSnap, paidOrdersSnap, settings] = await Promise.all([
    getEvent(),
    getTiers(),
    refs.passes().orderBy('createdAt', 'desc').get(),
    refs.orders().where('status', '==', 'paid').get(),
    getSettings(),
  ]);

  // Revenue comes from what each order was actually charged, not from
  // today's tier prices (which admins can change after tickets are sold).
  const revenue = { ticketSales: 0, serviceFees: 0, totalCollected: 0, paidOrders: paidOrdersSnap.size };
  for (const doc of paidOrdersSnap.docs) {
    const o = doc.data();
    revenue.ticketSales += o.subtotalPesewas || 0;
    revenue.serviceFees += o.feePesewas || 0;
    revenue.totalCollected += o.totalPesewas || 0;
  }
  const tierRevenue = {};
  for (const doc of passesSnap.docs) {
    const p = doc.data();
    tierRevenue[p.tierId] = (tierRevenue[p.tierId] || 0) + (p.pricePesewas || 0);
  }

  res.json({
    event: serializeEvent(event),
    revenue: {
      ticketSales: toGhs(revenue.ticketSales),
      serviceFees: toGhs(revenue.serviceFees),
      totalCollected: toGhs(revenue.totalCollected),
      paidOrders: revenue.paidOrders,
    },
    tiers: tiers.map((t) => ({ ...serializeAdminTier(t), revenue: toGhs(tierRevenue[t.id] || 0) })),
    passRecords: passesSnap.docs.map((d) => serializePassRecord(d.data())),
    reconciliationEnabled: settings.reconciliationEnabled === true,
  });
});

adminRouter.get('/orders', async (req, res) => {
  const status = z.enum(['pending', 'paid', 'failed']).optional().parse(req.query.status);
  // Filtered in memory to avoid needing a composite Firestore index.
  const snap = await refs.orders().orderBy('createdAt', 'desc').limit(1000).get();
  const orders = snap.docs
    .map((d) => d.data())
    .filter((o) => !status || o.status === status)
    .slice(0, 500)
    .map((o) => ({
      ...serializeOrderStatus(o),
      fullName: o.fullName,
      email: o.email,
      phone: o.phone,
      paymentLabel: o.paymentLabel || null,
      failureReason: o.failureReason || null,
      createdAt: asDate(o.createdAt),
      paidAt: asDate(o.paidAt),
    }));
  res.json({ orders });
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
  await refs.event().set({ ...e, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  res.json({ event: serializeEvent(await getEvent()) });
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
  const { price, ...rest } = updateTierSchema.parse(req.body);
  const patch = { ...rest, ...(price === undefined ? {} : { pricePesewas: toPesewas(price) }) };
  try {
    // update() only touches the given fields, so it can't clobber `sold` or `reservations`.
    if (Object.keys(patch).length) await refs.tier(req.params.id).update(patch);
  } catch (err) {
    if (err.code === 5) throw new HttpError(404, 'Tier not found.'); // 5 = NOT_FOUND
    throw err;
  }
  const tier = await getTier(req.params.id);
  if (!tier) throw new HttpError(404, 'Tier not found.');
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

  const last = await refs.tiers().orderBy('sortOrder', 'desc').limit(1).get();
  const sortOrder = last.empty ? 0 : (last.docs[0].data().sortOrder || 0) + 1;

  await refs.tier(id).create({
    name: t.name,
    pricePesewas: toPesewas(t.price),
    capacity: t.capacity,
    soldOut: t.soldOut ?? false,
    description: t.description || 'Custom event admission pass.',
    perks: t.perks ?? ['Digital QR Entry'],
    sold: 0,
    reservations: {},
    sortOrder,
    createdAt: FieldValue.serverTimestamp(),
  });
  res.status(201).json({ tier: serializeAdminTier(await getTier(id)) });
});

/**
 * Deletes a tier only if nobody holds a ticket for it. Tiers with sales stay
 * (they're on issued passes and in revenue figures); mark them sold out instead.
 */
adminRouter.delete('/tiers/:id', async (req, res) => {
  const tierRef = refs.tier(req.params.id);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(tierRef);
    if (!snap.exists) throw new HttpError(404, 'Tier not found.');
    const tier = withAvailability(snap.id, snap.data());
    if (tier.sold > 0) {
      throw new HttpError(
        409,
        `${tier.name} has ${tier.sold} ticket(s) sold, so it can't be deleted. Mark it "Sold Out" to stop sales instead.`
      );
    }
    if (tier.reserved > 0) {
      throw new HttpError(
        409,
        `${tier.name} has ${tier.reserved} ticket(s) in checkouts right now. Mark it "Sold Out", then delete it in ${config.reservationMinutes} minutes.`
      );
    }
    tx.delete(tierRef);
  });
  res.status(204).end();
});

adminRouter.put('/settings', async (req, res) => {
  const { reconciliationEnabled } = z
    .object({ reconciliationEnabled: z.boolean() })
    .parse(req.body);
  await refs.settings().set({ reconciliationEnabled }, { merge: true });
  res.json({ reconciliationEnabled });
});

// ---- Gate check-in ---------------------------------------------------------

/**
 * Accepts either a scanned QR payload ({"ref","sig"} JSON, signature required)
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

  if (!/^#TK-[A-Z0-9]{4,12}$/.test(ref)) {
    return res.json({ status: 'invalid', code: ref, message: 'Pass not found. Please check the reference code.' });
  }

  const result = await db.runTransaction(async (tx) => {
    const snap = await tx.get(refs.pass(ref));
    if (!snap.exists) {
      return { status: 'invalid', code: ref, message: 'Pass not found. Please check the reference code.' };
    }
    const pass = snap.data();
    const summary = {
      refCode: pass.refCode,
      attendee: pass.attendee,
      tierName: pass.tierName,
      membership: pass.membership,
    };

    if (pass.checkedInAt) {
      return {
        status: 'duplicate',
        pass: { ...summary, checkedIn: true, checkedInAt: formatTime(pass.checkedInAt) },
        message: `Already checked in at ${formatTime(pass.checkedInAt)}.`,
      };
    }

    const now = new Date();
    tx.update(snap.ref, { checkedInAt: now, checkedInBy: req.admin.email || req.admin.uid });
    return {
      status: 'valid',
      pass: { ...summary, checkedIn: true, checkedInAt: formatTime(now) },
      message: 'Valid pass — Welcome to GPM Dinner!',
    };
  });

  res.json(result);
});

// ---- Analytics -------------------------------------------------------------

adminRouter.get('/analytics', async (_req, res) => {
  const [summarySnap, recentSnap] = await Promise.all([
    refs.analyticsSummary().get(),
    refs.analyticsEvents().orderBy('createdAt', 'desc').limit(15).get(),
  ]);
  const s = summarySnap.data() || {};

  res.json({
    totalVisits: s.totalVisits || 0,
    uniqueVisitors: s.uniqueVisitors || 0,
    totalClicks: s.totalClicks || 0,
    stepViews: Object.fromEntries([1, 2, 3, 4].map((n) => [`step${n}`, s.stepViews?.[`step${n}`] || 0])),
    clickCounts: s.clickCounts || {},
    recentEvents: recentSnap.docs.map((d) => {
      const e = d.data();
      return {
        id: d.id,
        type: e.type,
        label: e.type === 'click' ? `Clicked ${e.label}` : e.label,
        time: e.createdAt ? formatRelative(e.createdAt) : 'Just now',
      };
    }),
  });
});

adminRouter.delete('/analytics', async (_req, res) => {
  await Promise.all([
    db.recursiveDelete(refs.analyticsEvents()),
    db.recursiveDelete(refs.analyticsVisitors()),
    refs.analyticsSummary().delete(),
  ]);
  res.status(204).end();
});

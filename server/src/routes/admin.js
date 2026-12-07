import express, { Router } from 'express';
import { FieldValue } from 'firebase-admin/firestore';
import { z } from 'zod';
import { config } from '../config.js';
import { auth, db, refs } from '../firebase.js';
import { HttpError } from '../lib/errors.js';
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
import { RESET_PHRASE, RESET_TARGETS, resetData } from '../services/resetSales.js';
import { createInvite, listContacts, notifyContacts, removeContact } from '../services/adminNotify.js';
import { getBotLink } from '../services/telegramBot.js';
import { sendDailySummary } from '../services/dailySummary.js';
import { MAX_MEDIA_BYTES, deleteMedia, getMediaUrls, saveMedia } from '../services/media.js';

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
    checkedInBy: p.checkedInBy?.name || null,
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
  // Sales split by where the buyer paid: the website or the Telegram bot.
  const channels = {
    web: { paidOrders: 0, tickets: 0, collected: 0 },
    telegram: { paidOrders: 0, tickets: 0, collected: 0 },
  };
  const orderChannel = {};
  for (const doc of paidOrdersSnap.docs) {
    const o = doc.data();
    revenue.ticketSales += o.subtotalPesewas || 0;
    revenue.serviceFees += o.feePesewas || 0;
    revenue.totalCollected += o.totalPesewas || 0;
    const channel = o.source === 'telegram' ? 'telegram' : 'web';
    orderChannel[o.reference] = channel;
    channels[channel].paidOrders += 1;
    channels[channel].tickets += o.ticketCount || 0;
    channels[channel].collected += o.totalPesewas || 0;
  }
  // People who have started the bot (one session doc per Telegram chat).
  const botUsers = (await refs.telegramSessions().count().get()).data().count;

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
    channels: {
      web: { ...channels.web, collected: toGhs(channels.web.collected) },
      telegram: { ...channels.telegram, collected: toGhs(channels.telegram.collected), botUsers },
    },
    tiers: tiers.map((t) => ({ ...serializeAdminTier(t), revenue: toGhs(tierRevenue[t.id] || 0) })),
    passRecords: passesSnap.docs.map((d) => ({
      ...serializePassRecord(d.data()),
      channel: orderChannel[d.data().orderReference] || 'web',
    })),
    reconciliationEnabled: settings.reconciliationEnabled === true,
    serviceFeeBps: settings.serviceFeeBps,
    salesOpen: settings.salesOpen !== false,
    scanNotices: settings.scanNotices,
    dailySummary: settings.dailySummary !== false,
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

const settingsSchema = z
  .object({
    reconciliationEnabled: z.boolean().optional(),
    // Checkout service fee in basis points: 0 (no fee) to 2000 (20%). 500 = 5%.
    serviceFeeBps: z.number().int().min(0, 'The fee cannot be negative.').max(2000, 'The fee can be at most 20%.').optional(),
    // false closes ticket sales on the website and in the bot (orders already in checkout can still be paid).
    salesOpen: z.boolean().optional(),
    // Gate scans sent to notice contacts: 'off', 'problems' (repeat/rejected only) or 'all'.
    scanNotices: z.enum(['off', 'problems', 'all']).optional(),
    // Daily 10 PM summary to notice contacts.
    dailySummary: z.boolean().optional(),
    // 0 = never sleep; otherwise 15 seconds to 1 hour.
    scannerSleepSeconds: z
      .number()
      .int()
      .refine((n) => n === 0 || (n >= 15 && n <= 3600), 'Choose 0 (never) or 15–3600 seconds.')
      .optional(),
  })
  .refine((s) => Object.keys(s).length > 0, 'No settings to update.');

// ---- Site images -------------------------------------------------------------
// PUT the raw image bytes (the admin console compresses them first).

adminRouter.get('/media', async (_req, res) => {
  res.json({ media: await getMediaUrls() });
});

adminRouter.put(
  '/media/:slot',
  express.raw({ type: ['image/*', 'application/octet-stream'], limit: MAX_MEDIA_BYTES + 1024 }),
  async (req, res) => {
    const info = await saveMedia(req.params.slot, req.body, req.admin.email);
    res.json({ media: await getMediaUrls(), size: info.size });
  }
);

adminRouter.delete('/media/:slot', async (req, res) => {
  await deleteMedia(req.params.slot);
  res.json({ media: await getMediaUrls() });
});

// ---- Order notices on Telegram --------------------------------------------------
// Contacts join through a one-time invite link and then get a message for every
// paid order. See services/adminNotify.js.

adminRouter.get('/notify', async (_req, res) => {
  const [contacts, settings] = await Promise.all([listContacts(), getSettings()]);
  res.json({
    botReady: Boolean(getBotLink()),
    scanNotices: settings.scanNotices,
    dailySummary: settings.dailySummary !== false,
    contacts: contacts.map((c) => ({
      chatId: c.chatId,
      name: c.name,
      username: c.username,
      addedBy: c.addedBy,
      addedAt: formatDateTime(c.addedAt),
    })),
  });
});

adminRouter.post('/notify/invite', async (req, res) => {
  const link = getBotLink();
  if (!link) throw new HttpError(409, 'Set up the Telegram bot first (TELEGRAM_BOT_TOKEN on the server).');
  const { code, expiresAt } = await createInvite(req.admin.email || req.admin.uid);
  res.status(201).json({ link: `${link}?start=notify_${code}`, expiresAt: formatDateTime(expiresAt) });
});

adminRouter.delete('/notify/:chatId', async (req, res) => {
  if (!(await removeContact(req.params.chatId))) throw new HttpError(404, 'Contact not found.');
  res.status(204).end();
});

adminRouter.post('/notify/summary', async (_req, res) => {
  const sent = await sendDailySummary({ force: true });
  res.json({ sent });
});

adminRouter.post('/notify/test', async (req, res) => {
  const sent = await notifyContacts(
    `Test notice from the GPM Dinner admin console (sent by ${req.admin.email || 'an admin'}). Order notices are working.`
  );
  res.json({ sent });
});

// ---- Danger zone: reset chosen data ---------------------------------------------

const resetSchema = z.object({
  targets: z.array(z.enum(RESET_TARGETS)).min(1, 'Choose at least one thing to reset.'),
  confirm: z.string(),
});

adminRouter.post('/reset', async (req, res) => {
  const { targets, confirm } = resetSchema.parse(req.body);
  if (confirm !== RESET_PHRASE) {
    throw new HttpError(400, `Type ${RESET_PHRASE} exactly to confirm.`);
  }
  const result = await resetData(targets, req.admin.email || req.admin.uid);
  res.json({ ok: true, result });
});

adminRouter.put('/settings', async (req, res) => {
  const patch = settingsSchema.parse(req.body);
  await refs.settings().set(patch, { merge: true });
  const settings = await getSettings();
  res.json({
    reconciliationEnabled: settings.reconciliationEnabled === true,
    scannerSleepSeconds: settings.scannerSleepSeconds,
    serviceFeeBps: settings.serviceFeeBps,
    salesOpen: settings.salesOpen !== false,
    scanNotices: settings.scanNotices,
    dailySummary: settings.dailySummary !== false,
  });
});

// ---- Gate staff (scanner portal accounts) ----------------------------------
// Staff sign in to /scan with a username + password. Each account is a
// Firebase Auth user with the custom claim { role: 'scanner' }; every scan
// they make is logged against them.

const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9._-]{3,30}$/, 'Username: 3–30 letters, numbers, dots, dashes or underscores.');
const passwordSchema = z.string().min(8, 'Password must be at least 8 characters.').max(100);
const staffEmail = (username) => `${username}@${config.staffEmailDomain}`;

function serializeStaff(doc) {
  const s = doc.data();
  return {
    uid: doc.id,
    name: s.name,
    username: s.username,
    disabled: Boolean(s.disabled),
    scanCount: s.scanCount || 0,
    admittedCount: s.admittedCount || 0,
    lastScanAt: formatDateTime(s.lastScanAt),
    createdAt: formatDateTime(s.createdAt),
    createdBy: s.createdBy || null,
  };
}

adminRouter.get('/staff', async (_req, res) => {
  const snap = await refs.staff().get();
  const staff = snap.docs
    .filter((d) => !d.data().deleted)
    .map(serializeStaff)
    .sort((a, b) => a.name.localeCompare(b.name));
  const settings = await getSettings();
  res.json({ staff, loginDomain: config.staffEmailDomain, scannerSleepSeconds: settings.scannerSleepSeconds });
});

adminRouter.post('/staff', async (req, res) => {
  const { name, username, password } = z
    .object({ name: z.string().trim().min(2).max(60), username: usernameSchema, password: passwordSchema })
    .parse(req.body);

  let user;
  try {
    user = await auth.createUser({
      email: staffEmail(username),
      password,
      displayName: name,
      emailVerified: false,
    });
  } catch (err) {
    if (err.code === 'auth/email-already-exists') {
      throw new HttpError(409, `The username "${username}" is already taken.`);
    }
    throw err;
  }
  await auth.setCustomUserClaims(user.uid, { role: 'scanner' });
  await refs.staffMember(user.uid).set({
    name,
    username,
    disabled: false,
    scanCount: 0,
    admittedCount: 0,
    createdAt: FieldValue.serverTimestamp(),
    createdBy: req.admin.email || req.admin.uid,
  });
  res.status(201).json({ staff: serializeStaff(await refs.staffMember(user.uid).get()) });
});

async function getStaffDoc(uid) {
  const snap = await refs.staffMember(uid).get();
  if (!snap.exists || snap.data().deleted) throw new HttpError(404, 'Staff member not found.');
  return snap;
}

adminRouter.patch('/staff/:uid', async (req, res) => {
  const patch = z
    .object({
      name: z.string().trim().min(2).max(60).optional(),
      disabled: z.boolean().optional(),
      password: passwordSchema.optional(),
    })
    .parse(req.body);
  await getStaffDoc(req.params.uid);

  await auth.updateUser(req.params.uid, {
    ...(patch.name ? { displayName: patch.name } : {}),
    ...(patch.disabled !== undefined ? { disabled: patch.disabled } : {}),
    ...(patch.password ? { password: patch.password } : {}),
  });
  // Disabling or resetting a password signs the person out everywhere immediately.
  if (patch.disabled === true || patch.password) await auth.revokeRefreshTokens(req.params.uid);

  await refs.staffMember(req.params.uid).set(
    {
      ...(patch.name ? { name: patch.name } : {}),
      ...(patch.disabled !== undefined ? { disabled: patch.disabled } : {}),
    },
    { merge: true }
  );
  res.json({ staff: serializeStaff(await refs.staffMember(req.params.uid).get()) });
});

adminRouter.delete('/staff/:uid', async (req, res) => {
  await getStaffDoc(req.params.uid);
  await auth.deleteUser(req.params.uid).catch((err) => {
    if (err.code !== 'auth/user-not-found') throw err;
  });
  // Keep the record (marked deleted) so the scan log still shows who scanned.
  await refs.staffMember(req.params.uid).set(
    { deleted: true, disabled: true, deletedAt: FieldValue.serverTimestamp() },
    { merge: true }
  );
  res.status(204).end();
});

// ---- Scan log ----------------------------------------------------------------

adminRouter.get('/scan-logs', async (req, res) => {
  const { scanner, limit } = z
    .object({
      scanner: z.string().max(128).optional(),
      limit: z.coerce.number().int().min(1).max(1000).default(300),
    })
    .parse(req.query);
  // Filtered in memory to avoid needing a composite Firestore index.
  const snap = await refs.scanLogs().orderBy('at', 'desc').limit(scanner ? 2000 : limit).get();
  const logs = snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter((l) => !scanner || l.scannerUid === scanner)
    .slice(0, limit)
    .map((l) => ({
      id: l.id,
      status: l.status,
      refCode: l.refCode,
      attendee: l.attendee,
      tierName: l.tierName,
      scannerUid: l.scannerUid,
      scannerName: l.scannerName,
      method: l.method,
      at: formatDateTime(l.at),
      atTime: formatTime(l.at),
    }));
  res.json({ logs });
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

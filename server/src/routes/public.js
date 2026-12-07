import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { config } from '../config.js';
import { FieldValue } from 'firebase-admin/firestore';
import { refs } from '../firebase.js';
import { getMediaUrls } from '../services/media.js';
import { HttpError } from '../lib/errors.js';
import {
  getEvent,
  getSettings,
  getTiers,
  serializeEvent,
  serializePublicTier,
} from '../services/catalog.js';
import {
  cancelOrder,
  createOrder,
  getPassesForOrder,
  refreshOrder,
  serializeOrderStatus,
} from '../services/orders.js';
import { queueOrderEmail } from '../services/passEmail.js';
import { getBotLink, queueTelegramDelivery } from '../services/telegramBot.js';
import { queueOrderNotice } from '../services/adminNotify.js';

export const publicRouter = Router();

const orderLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 15,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many checkout attempts. Please wait a few minutes.' },
});

const statusLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 40,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many requests. Please slow down.' },
});

const analyticsLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 120,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many events.' },
});

// ---- Event catalog ---------------------------------------------------------

publicRouter.get('/event', async (_req, res) => {
  const [event, tiers, settings, media] = await Promise.all([
    getEvent(),
    getTiers(),
    getSettings(),
    getMediaUrls(),
  ]);
  res.set('Cache-Control', 'no-store');
  res.json({
    event: serializeEvent(event),
    tiers: tiers.map(serializePublicTier),
    serviceFeeRate: settings.serviceFeeBps / 10_000,
    salesOpen: settings.salesOpen !== false,
    // t.me link to the bot (null when the bot is off), for "recover on Telegram".
    telegramBotUrl: getBotLink(),
    maxTicketsPerOrder: config.maxTicketsPerOrder,
    reconciliationEnabled: settings.reconciliationEnabled === true,
    media, // admin-uploaded images (null = use the built-in default)
  });
});

// ---- Orders / checkout -----------------------------------------------------

const createOrderSchema = z.object({
  items: z.record(z.string().min(1).max(64), z.number().int().min(0).max(config.maxTicketsPerOrder)),
  buyer: z.object({
    fullName: z.string().trim().min(2, 'Please enter the attendee name.').max(100),
    phone: z
      .string()
      .trim()
      .regex(/^\+?[\d\s-]{9,18}$/, 'Please enter a valid phone number.'),
    email: z.email('Please enter a valid email address.').trim().toLowerCase().max(254),
    membership: z.enum(['member', 'non-member']),
  }),
  // Optional: buyers normally choose MoMo or card on Paystack's own page.
  paymentMethod: z.enum(['momo', 'card', 'any']).default('any'),
});

publicRouter.post('/orders', orderLimiter, async (req, res) => {
  const input = createOrderSchema.parse(req.body);
  const result = await createOrder(input);
  res.status(201).json(result);
});

const referenceSchema = z.string().regex(/^GPM-[A-Z0-9]+-[A-Z0-9]{10}$/);

publicRouter.get('/orders/:reference', statusLimiter, async (req, res) => {
  const parsed = referenceSchema.safeParse(req.params.reference);
  if (!parsed.success) throw new HttpError(404, 'Order not found.');

  const order = await refreshOrder(parsed.data);
  if (!order) throw new HttpError(404, 'Order not found.');
  queueOrderEmail(order); // no-op once the passes have been emailed
  queueTelegramDelivery(order); // no-op unless the order came from the Telegram bot
  queueOrderNotice(order); // tells admin notice contacts about a newly paid order, once

  const passes = order.status === 'paid' ? await getPassesForOrder(order) : [];
  res.set('Cache-Control', 'no-store');
  res.json(serializeOrderStatus(order, passes));
});

/** Buyer cancelled on Paystack: release the tickets held for this order. */
publicRouter.post('/orders/:reference/cancel', statusLimiter, async (req, res) => {
  const parsed = referenceSchema.safeParse(req.params.reference);
  if (!parsed.success) throw new HttpError(404, 'Order not found.');
  const order = await cancelOrder(parsed.data);
  if (!order) throw new HttpError(404, 'Order not found.');
  if (order.status === 'paid') {
    // Paid after all (e.g. approved just before cancelling): deliver as normal.
    queueOrderEmail(order);
    queueTelegramDelivery(order);
    queueOrderNotice(order);
  }
  res.set('Cache-Control', 'no-store');
  res.json(serializeOrderStatus(order, order.status === 'paid' ? await getPassesForOrder(order) : []));
});

// ---- Analytics -------------------------------------------------------------

const VISIT_LABELS = {
  1: 'Viewed Ticket Selection',
  2: 'Viewed Attendee Details',
  3: 'Viewed Payment Confirmation',
  4: 'Viewed Digital Pass',
};

export const CLICK_LABELS = new Set([
  'Get Tickets CTA',
  'Ticket Stepper (+/-)',
  'Payment Method Switch',
  'Pay Now Button',
  'Download Pass PNG',
  'Ticket Reconciliation Link',
]);

// Used as a Firestore doc ID, so keep it to safe characters.
const visitorIdSchema = z.string().regex(/^[A-Za-z0-9-]{8,64}$/).optional();

const analyticsSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('visit'),
    step: z.number().int().min(1).max(4),
    visitorId: visitorIdSchema,
  }),
  z.object({
    type: z.literal('click'),
    label: z.string().refine((l) => CLICK_LABELS.has(l), 'Unknown click label'),
    visitorId: visitorIdSchema,
  }),
]);

publicRouter.post('/analytics', analyticsLimiter, async (req, res) => {
  const evt = analyticsSchema.parse(req.body);
  const label = evt.type === 'visit' ? VISIT_LABELS[evt.step] : evt.label;

  // A visitor counts as unique the first time their ID is seen.
  let isNewVisitor = false;
  if (evt.type === 'visit' && evt.visitorId) {
    try {
      await refs.analyticsVisitors().doc(evt.visitorId).create({ firstSeen: FieldValue.serverTimestamp() });
      isNewVisitor = true;
    } catch (err) {
      if (err.code !== 6) throw err; // 6 = ALREADY_EXISTS
    }
  }

  const inc = FieldValue.increment(1);
  const summary =
    evt.type === 'visit'
      ? {
          totalVisits: FieldValue.increment(evt.step === 1 ? 1 : 0),
          uniqueVisitors: FieldValue.increment(isNewVisitor ? 1 : 0),
          stepViews: { [`step${evt.step}`]: inc },
        }
      : { totalClicks: inc, clickCounts: { [label]: inc } };

  await Promise.all([
    refs.analyticsSummary().set(summary, { merge: true }),
    refs.analyticsEvents().add({ type: evt.type, label, createdAt: FieldValue.serverTimestamp() }),
  ]);
  res.status(204).end();
});

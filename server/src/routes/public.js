import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { config } from '../config.js';
import { query } from '../db.js';
import { HttpError } from '../lib/errors.js';
import {
  getEvent,
  getSetting,
  getTierStats,
  serializeEvent,
  serializePublicTier,
} from '../services/catalog.js';
import {
  createOrder,
  getPassesForOrder,
  refreshOrder,
  serializeOrderStatus,
} from '../services/orders.js';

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
  const [event, tiers, reconciliationEnabled] = await Promise.all([
    getEvent(),
    getTierStats(),
    getSetting('reconciliation_enabled', true),
  ]);
  res.set('Cache-Control', 'no-store');
  res.json({
    event: serializeEvent(event),
    tiers: tiers.map(serializePublicTier),
    serviceFeeRate: config.serviceFeeBps / 10_000,
    maxTicketsPerOrder: config.maxTicketsPerOrder,
    reconciliationEnabled: reconciliationEnabled === true,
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
  paymentMethod: z.enum(['momo', 'card']),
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

  const passes = order.status === 'paid' ? await getPassesForOrder(order.id) : [];
  res.set('Cache-Control', 'no-store');
  res.json(serializeOrderStatus(order, passes));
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

const analyticsSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('visit'),
    step: z.number().int().min(1).max(4),
    visitorId: z.string().max(64).optional(),
  }),
  z.object({
    type: z.literal('click'),
    label: z.string().refine((l) => CLICK_LABELS.has(l), 'Unknown click label'),
    visitorId: z.string().max(64).optional(),
  }),
]);

publicRouter.post('/analytics', analyticsLimiter, async (req, res) => {
  const evt = analyticsSchema.parse(req.body);
  const label = evt.type === 'visit' ? VISIT_LABELS[evt.step] : evt.label;
  await query(
    'INSERT INTO analytics_events (type, label, step, visitor_id) VALUES ($1, $2, $3, $4)',
    [evt.type, label, evt.type === 'visit' ? evt.step : null, evt.visitorId || null]
  );
  res.status(204).end();
});

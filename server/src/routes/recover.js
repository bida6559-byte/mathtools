import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { auth } from '../firebase.js';
import { HttpError } from '../lib/errors.js';
import { getSettings } from '../services/catalog.js';
import { getPassesForEmail } from '../services/orders.js';
import { sendRecoveryEmail } from '../services/passEmail.js';

export const recoverRouter = Router();

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many attempts. Please try again in a few minutes.' },
});

/**
 * POST /api/recover/passes
 * Authorization: Bearer <Firebase ID token>
 *
 * The buyer proves they own the inbox by signing in with a Firebase
 * email link (Firebase sends the email). We only return passes bought
 * with that verified email address.
 */
recoverRouter.post('/passes', limiter, async (req, res) => {
  const settings = await getSettings();
  if (settings.reconciliationEnabled !== true) {
    throw new HttpError(403, 'Pass recovery is currently disabled.');
  }

  const header = req.get('authorization') || '';
  const idToken = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!idToken) throw new HttpError(401, 'Please verify your email first.');

  let decoded;
  try {
    decoded = await auth.verifyIdToken(idToken, true);
  } catch {
    throw new HttpError(401, 'Your verification link has expired. Please request a new one.');
  }
  if (!decoded.email || decoded.email_verified !== true) {
    throw new HttpError(403, 'This email address has not been verified.');
  }

  const passes = await getPassesForEmail(decoded.email.toLowerCase());
  res.json({ passes });
});

const emailLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 8,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many attempts. Please try again in a few minutes.' },
});

const recoverEmailSchema = z.object({
  email: z.email('Please enter a valid email address.').trim().toLowerCase().max(254),
});

/**
 * POST /api/recover/email  { email }
 *
 * Checks the address against paid orders, then emails every pass bought with
 * it to that same address (only the inbox owner sees the passes). Unknown
 * addresses get a "no tickets for this email" reply; the rate limit stops
 * anyone from mass-checking which addresses bought tickets.
 */
recoverRouter.post('/email', emailLimiter, async (req, res) => {
  const { email } = recoverEmailSchema.parse(req.body);
  const settings = await getSettings();
  if (settings.reconciliationEnabled !== true) {
    throw new HttpError(403, 'Pass recovery is currently disabled.');
  }

  try {
    const outcome = await sendRecoveryEmail(email);
    if (outcome === 'email_not_configured') {
      throw new HttpError(503, 'Email recovery is not available right now. Please contact the organisers.');
    }
    // The address is checked against paid orders before anything is sent, and the
    // buyer is told when there's no match (the rate limit above stops mass-checking).
    if (outcome === 'no_passes') {
      throw new HttpError(404, 'No tickets were bought with this email. Check the address you used at checkout.');
    }
    if (outcome === 'rate_limited') {
      throw new HttpError(429, 'We just emailed your passes to this address. Check your inbox and spam, or try again in a few minutes.');
    }
    console.log(`[recover] email request → ${outcome}`);
  } catch (err) {
    if (err instanceof HttpError) throw err;
    console.error('[recover] could not send recovery email', err.message);
    throw new HttpError(502, 'We could not send the email just now. Please try again in a few minutes.');
  }

  res.json({ ok: true });
});

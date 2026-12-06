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
 * Emails every pass bought with that address to that address. The answer is
 * the same whether or not tickets exist, so nobody can use this to find out
 * who bought tickets; only the inbox owner sees the passes.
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
    console.log(`[recover] email request → ${outcome}`);
  } catch (err) {
    if (err instanceof HttpError) throw err;
    console.error('[recover] could not send recovery email', err.message);
    throw new HttpError(502, 'We could not send the email just now. Please try again in a few minutes.');
  }

  res.json({ ok: true });
});

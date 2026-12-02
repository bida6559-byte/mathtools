import crypto from 'node:crypto';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { config } from '../config.js';
import { query } from '../db.js';
import { HttpError } from '../lib/errors.js';
import { hashSecret, safeEqual } from '../lib/codes.js';
import { mailerEnabled, sendMail } from '../lib/mailer.js';
import { getEvent, getSetting } from '../services/catalog.js';
import { getPassesForEmail } from '../services/orders.js';

export const recoverRouter = Router();

const CODE_TTL_MINUTES = 10;
const MAX_ATTEMPTS = 5;
const MAX_CODES_PER_WINDOW = 3; // per email per 15 min

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many attempts. Please try again in a few minutes.' },
});

const emailSchema = z.object({
  email: z.email('Please enter a valid email address.').trim().toLowerCase().max(254),
});

const verifySchema = emailSchema.extend({
  code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code.'),
});

async function assertEnabled() {
  const enabled = await getSetting('reconciliation_enabled', true);
  if (enabled !== true) throw new HttpError(403, 'Pass recovery is currently disabled.');
  if (config.isProd && !mailerEnabled) {
    throw new HttpError(503, 'Pass recovery is temporarily unavailable.');
  }
}

const GENERIC_SENT = {
  ok: true,
  message: 'If tickets exist for this email, we have sent a 6-digit code to it.',
};

recoverRouter.post('/request', limiter, async (req, res) => {
  await assertEnabled();
  const { email } = emailSchema.parse(req.body);

  // Same response whether or not the email has tickets (no account probing).
  const { rows } = await query(
    `SELECT 1 FROM orders WHERE email = $1 AND status = 'paid' LIMIT 1`,
    [email]
  );
  if (rows.length === 0) return res.json(GENERIC_SENT);

  const { rows: recent } = await query(
    `SELECT count(*)::int AS n FROM recovery_codes
     WHERE email = $1 AND created_at > now() - interval '15 minutes'`,
    [email]
  );
  if (recent[0].n >= MAX_CODES_PER_WINDOW) return res.json(GENERIC_SENT);

  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  await query(
    `INSERT INTO recovery_codes (email, code_hash, expires_at)
     VALUES ($1, $2, now() + make_interval(mins => $3))`,
    [email, hashSecret(`${email}:${code}`), CODE_TTL_MINUTES]
  );

  const event = await getEvent();
  await sendMail({
    to: email,
    subject: `Your ${event.title} pass recovery code`,
    text:
      `Your verification code is ${code}.\n\n` +
      `It expires in ${CODE_TTL_MINUTES} minutes. If you didn't request this, ignore this email.`,
    html:
      `<p>Your verification code is</p><p style="font-size:28px;font-weight:700;letter-spacing:4px">${code}</p>` +
      `<p>It expires in ${CODE_TTL_MINUTES} minutes. If you didn't request this, ignore this email.</p>`,
  });

  res.json(GENERIC_SENT);
});

recoverRouter.post('/verify', limiter, async (req, res) => {
  await assertEnabled();
  const { email, code } = verifySchema.parse(req.body);

  const { rows } = await query(
    `UPDATE recovery_codes SET attempts = attempts + 1
     WHERE id = (
       SELECT id FROM recovery_codes
       WHERE email = $1 AND used_at IS NULL AND expires_at > now()
       ORDER BY created_at DESC LIMIT 1
     )
     RETURNING id, code_hash, attempts`,
    [email]
  );
  const record = rows[0];
  const invalid = new HttpError(400, 'Invalid or expired code. Please request a new one.');
  if (!record || record.attempts > MAX_ATTEMPTS) throw invalid;
  if (!safeEqual(record.code_hash, hashSecret(`${email}:${code}`))) throw invalid;

  await query('UPDATE recovery_codes SET used_at = now() WHERE id = $1', [record.id]);
  const passes = await getPassesForEmail(email);
  res.json({ passes });
});

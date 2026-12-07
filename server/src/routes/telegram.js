import crypto from 'node:crypto';
import express, { Router } from 'express';
import { config } from '../config.js';
import { telegramEnabled } from '../lib/telegram.js';
import { handleUpdate } from '../services/telegramBot.js';

/**
 * Telegram → POST /api/telegram/webhook
 * Telegram sends the secret we registered in the X-Telegram-Bot-Api-Secret-Token
 * header; anything without it is rejected, so nobody can fake bot messages.
 */
export const telegramRouter = Router();

function validSecret(header) {
  const expected = Buffer.from(config.telegram.webhookSecret);
  const given = Buffer.from(String(header || ''));
  return expected.length > 0 && expected.length === given.length && crypto.timingSafeEqual(expected, given);
}

telegramRouter.post('/', express.json({ limit: '256kb' }), async (req, res) => {
  if (!telegramEnabled()) return res.status(404).json({ error: 'Not found' });
  if (!validSecret(req.get('x-telegram-bot-api-secret-token'))) {
    return res.status(401).json({ error: 'Invalid secret' });
  }
  // Always answer 200: Telegram retries failures, and a broken update would loop forever.
  try {
    await handleUpdate(req.body || {});
  } catch (err) {
    console.error('[telegram] webhook error', err);
  }
  res.sendStatus(200);
});

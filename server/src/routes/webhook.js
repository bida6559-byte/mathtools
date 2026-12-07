import express, { Router } from 'express';
import { isValidWebhookSignature, verifyTransaction } from '../lib/paystack.js';
import { settleOrder } from '../services/orders.js';
import { queueOrderEmail } from '../services/passEmail.js';
import { queueTelegramDelivery } from '../services/telegramBot.js';
import { queueOrderNotice } from '../services/adminNotify.js';

export const webhookRouter = Router();

/**
 * Paystack → POST /api/paystack/webhook
 * Mounted BEFORE express.json() because the signature is computed over the raw bytes.
 */
webhookRouter.post('/', express.raw({ type: '*/*', limit: '1mb' }), async (req, res) => {
  const signature = req.get('x-paystack-signature');
  if (!isValidWebhookSignature(req.body, signature)) {
    return res.status(401).json({ error: 'Invalid signature' });
  }

  let payload;
  try {
    payload = JSON.parse(req.body.toString('utf8'));
  } catch {
    return res.status(400).json({ error: 'Invalid JSON' });
  }

  if (payload.event === 'charge.success' && payload.data?.reference) {
    // Re-check with Paystack rather than trusting the webhook body alone.
    const tx = await verifyTransaction(payload.data.reference);
    if (tx) {
      const order = await settleOrder(tx);
      if (order) {
        console.log(`[webhook] ${payload.event} ${tx.reference} → order ${order.status}`);
        queueOrderEmail(order);
        queueTelegramDelivery(order);
        queueOrderNotice(order);
      } else {
        console.warn(`[webhook] ${payload.event} for unknown reference ${tx.reference}`);
      }
    }
  }

  // Any 2xx tells Paystack to stop retrying. Errors above fall through to a 5xx so it retries.
  res.sendStatus(200);
});

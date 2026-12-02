import crypto from 'node:crypto';
import { config } from '../config.js';
import { HttpError } from './errors.js';

async function paystackRequest(method, path, body) {
  let res;
  try {
    res = await fetch(`${config.paystackBaseUrl}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${config.paystackSecretKey}`,
        'Content-Type': 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
  } catch (err) {
    throw new HttpError(502, 'Could not reach the payment provider. Please try again.', { cause: err });
  }

  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.status) {
    const err = new HttpError(
      502,
      'The payment provider rejected the request. Please try again.',
      { cause: json?.message }
    );
    err.paystackStatus = res.status;
    err.paystackMessage = json?.message;
    throw err;
  }
  return json.data;
}

/** https://paystack.com/docs/api/transaction/#initialize — amount is in pesewas. */
export function initializeTransaction({ email, amount, currency, reference, callbackUrl, channels, metadata }) {
  return paystackRequest('POST', '/transaction/initialize', {
    email,
    amount,
    currency,
    reference,
    callback_url: callbackUrl,
    channels,
    metadata,
  });
}

/**
 * https://paystack.com/docs/api/transaction/#verify
 * Returns null when Paystack has no transaction with this reference yet
 * (e.g. buyer never opened the checkout page).
 */
export async function verifyTransaction(reference) {
  try {
    return await paystackRequest('GET', `/transaction/verify/${encodeURIComponent(reference)}`);
  } catch (err) {
    if (err.paystackStatus === 400 || err.paystackStatus === 404) return null;
    throw err;
  }
}

/** Paystack signs webhook bodies with HMAC-SHA512 of the raw body using the secret key. */
export function isValidWebhookSignature(rawBody, signature) {
  if (!signature || !rawBody) return false;
  const expected = crypto.createHmac('sha512', config.paystackSecretKey).update(rawBody).digest('hex');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(String(signature), 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Human label for how the buyer actually paid, e.g. "MTN MoMo" or "Visa card". */
export function describePayment(tx) {
  const auth = tx?.authorization || {};
  if (tx?.channel === 'mobile_money') {
    const bank = (auth.bank || '').toUpperCase();
    if (bank.includes('MTN')) return 'MTN MoMo';
    if (bank.includes('VOD') || bank.includes('TELECEL')) return 'Telecel Cash';
    if (bank.includes('ATL') || bank.includes('AIRTEL') || bank.includes('TIGO')) return 'AirtelTigo Money';
    return 'Mobile Money';
  }
  if (tx?.channel === 'card') {
    const brand = auth.card_type ? auth.card_type.trim() : '';
    return brand ? `${brand.charAt(0).toUpperCase()}${brand.slice(1)} card` : 'Card';
  }
  return tx?.channel ? tx.channel.replace(/_/g, ' ') : 'Paystack';
}

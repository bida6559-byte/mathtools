import crypto from 'node:crypto';
import { config } from '../config.js';

// No 0/O/1/I so codes are easy to read out at the gate.
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // 32 symbols

function randomCode(length) {
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (const b of bytes) out += ALPHABET[b & 31];
  return out;
}

/** e.g. "#TK-7KQ2M9X" — random, so codes can't be guessed by counting. */
export function newPassRef() {
  return `#TK-${randomCode(7)}`;
}

/** Paystack transaction reference, e.g. "GPM-MAB12C3-8F4K2Q9ZTP". */
export function newOrderReference() {
  return `GPM-${Date.now().toString(36).toUpperCase()}-${randomCode(10)}`;
}

/** Normalises typed or scanned codes: "tk-7kq2m9x" → "#TK-7KQ2M9X". */
export function normalizePassRef(input) {
  const trimmed = String(input || '').trim().toUpperCase();
  if (!trimmed) return '';
  return trimmed.startsWith('#') ? trimmed : `#${trimmed}`;
}

function signRef(ref) {
  return crypto.createHmac('sha256', config.qrSecret).update(ref).digest('base64url').slice(0, 22);
}

/** What goes inside the QR code. The signature proves our server issued it. */
export function qrPayloadFor(ref) {
  return JSON.stringify({ ref, sig: signRef(ref) });
}

export function isValidQrSignature(ref, sig) {
  if (typeof sig !== 'string') return false;
  const expected = Buffer.from(signRef(ref));
  const given = Buffer.from(sig);
  return expected.length === given.length && crypto.timingSafeEqual(expected, given);
}

export function hashSecret(value) {
  return crypto.createHmac('sha256', config.jwtSecret).update(value).digest('hex');
}

export function safeEqual(a, b) {
  // Hash first so inputs of different lengths still compare in constant time.
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

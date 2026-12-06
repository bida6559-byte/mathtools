import { Router } from 'express';
import { isValidQrSignature } from '../lib/codes.js';
import { passQrPng } from '../services/passEmail.js';

/**
 * Public: GET /api/qr/TK-7KQ2M9X.png?s=<signature>
 * The QR image shown inside ticket emails. The signature is the one already
 * inside the QR code, so this only draws a code the holder already has.
 */
export const qrRouter = Router();

qrRouter.get('/:code.png', async (req, res) => {
  const code = String(req.params.code || '').toUpperCase();
  const ref = `#${code}`;
  if (!/^TK-[A-Z0-9]{7}$/.test(code) || !isValidQrSignature(ref, req.query.s)) {
    return res.status(404).json({ error: 'Not found' });
  }
  res.set('Cross-Origin-Resource-Policy', 'cross-origin'); // mail apps load it from another origin
  res.set('Cache-Control', 'public, max-age=31536000, immutable');
  res.type('png').send(await passQrPng(ref));
});

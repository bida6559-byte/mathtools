import crypto from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { refs } from '../firebase.js';
import { HttpError } from '../lib/errors.js';

/**
 * Site images an admin can replace without a redeploy.
 *   hero  banner on the ticket page and the digital pass
 *   logo  logo in the site header
 * Bytes live in Firestore (media/{slot}, well under the 1 MiB document limit);
 * versions live in config/media so the public catalog reads one tiny doc.
 */
export const MEDIA_SLOTS = ['hero', 'logo'];
export const MAX_MEDIA_BYTES = 900 * 1024;

const SIGNATURES = [
  { type: 'image/jpeg', test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { type: 'image/png', test: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { type: 'image/webp', test: (b) => b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP' },
];

/** Trust the bytes, not the Content-Type header. */
export function detectImageType(buffer) {
  return SIGNATURES.find((s) => buffer.length > 12 && s.test(buffer))?.type || null;
}

export async function saveMedia(slot, buffer, adminEmail) {
  if (!MEDIA_SLOTS.includes(slot)) throw new HttpError(404, 'Unknown image slot.');
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) throw new HttpError(400, 'No image received.');
  if (buffer.length > MAX_MEDIA_BYTES) {
    throw new HttpError(413, 'Image is too large (max 900 KB after compression).');
  }
  const contentType = detectImageType(buffer);
  if (!contentType) throw new HttpError(415, 'Upload a JPEG, PNG or WebP image.');

  const version = crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 16);
  const info = { version, contentType, size: buffer.length, updatedAt: new Date(), updatedBy: adminEmail || null };
  await refs.media(slot).set({ data: buffer, ...info });
  await refs.mediaInfo().set({ [slot]: info }, { merge: true });
  return info;
}

export async function deleteMedia(slot) {
  if (!MEDIA_SLOTS.includes(slot)) throw new HttpError(404, 'Unknown image slot.');
  await refs.media(slot).delete();
  await refs.mediaInfo().set({ [slot]: FieldValue.delete() }, { merge: true });
}

/** { hero: '/api/media/hero?v=…' | null, logo: … } for the public catalog. */
export async function getMediaUrls() {
  const info = (await refs.mediaInfo().get()).data() || {};
  return Object.fromEntries(
    MEDIA_SLOTS.map((slot) => [slot, info[slot]?.version ? `/api/media/${slot}?v=${info[slot].version}` : null])
  );
}

import { Router } from 'express';
import { refs } from '../firebase.js';
import { MEDIA_SLOTS } from '../services/media.js';

/** Public: GET /api/media/:slot — serves an admin-uploaded site image. */
export const mediaRouter = Router();

mediaRouter.get('/:slot', async (req, res) => {
  const { slot } = req.params;
  if (!MEDIA_SLOTS.includes(slot)) return res.status(404).json({ error: 'Not found' });

  const snap = await refs.media(slot).get();
  if (!snap.exists) return res.status(404).json({ error: 'No custom image' });
  const { data, contentType, version } = snap.data();

  // The site loads these from another origin (and draws the hero onto the pass image).
  res.set('Cross-Origin-Resource-Policy', 'cross-origin');
  res.set('ETag', `"${version}"`);
  // Versioned URLs never change content, so they can be cached for a year.
  res.set(
    'Cache-Control',
    req.query.v === version ? 'public, max-age=31536000, immutable' : 'public, max-age=300'
  );
  if (req.get('if-none-match') === `"${version}"`) return res.status(304).end();
  res.type(contentType).send(Buffer.from(data));
});

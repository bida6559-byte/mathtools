import { Router } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { auth, refs } from '../firebase.js';
import { HttpError } from '../lib/errors.js';
import { formatTime } from '../lib/format.js';
import { getSettings } from '../services/catalog.js';
import { checkInPass } from '../services/checkin.js';

/**
 * Gate scanner portal API (/scan). Open to gate staff (custom claim
 * role: 'scanner', created by an admin) and to admins.
 */
export const scanRouter = Router();

async function requireStaff(req, _res, next) {
  const header = req.get('authorization') || '';
  const idToken = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!idToken) return next(new HttpError(401, 'Please sign in.'));
  let decoded;
  try {
    // checkRevoked also rejects accounts an admin has disabled.
    decoded = await auth.verifyIdToken(idToken, true);
  } catch {
    return next(new HttpError(401, 'Your session has ended. Please sign in again.'));
  }
  const role = decoded.admin === true ? 'admin' : decoded.role === 'scanner' ? 'scanner' : null;
  if (!role) return next(new HttpError(403, 'This account is not allowed to scan tickets.'));
  req.staff = {
    uid: decoded.uid,
    name: decoded.name || decoded.email || 'Staff',
    role,
  };
  next();
}

scanRouter.use(requireStaff);

// A busy gate scans fast, but not hundreds per minute per device.
const scanLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 120,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: (req) => req.staff?.uid || ipKeyGenerator(req.ip),
  message: { error: 'Scanning too fast. Wait a moment and try again.' },
});

async function readFeed(uid) {
  const [feedSnap, settings] = await Promise.all([refs.scanFeed(uid).get(), getSettings()]);
  const feed = feedSnap.data() || {};
  return {
    // Sent with every refresh so a change in admin reaches open scanners within seconds.
    sleepSeconds: settings.scannerSleepSeconds,
    admittedCount: feed.admittedCount || 0,
    scanCount: feed.scanCount || 0,
    recent: (feed.recent || []).map((e) => ({ ...e, time: formatTime(e.at) })),
  };
}

scanRouter.get('/me', async (req, res) => {
  const { admittedCount, scanCount, sleepSeconds } = await readFeed(req.staff.uid);
  res.json({ ...req.staff, admittedCount, scanCount, sleepSeconds });
});

/** This person's latest scans and counts, the same on every device they sign in on. */
scanRouter.get('/feed', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(await readFeed(req.staff.uid));
});

const checkinSchema = z.object({
  code: z.string().trim().min(1).max(500),
  method: z.enum(['camera', 'manual']).optional(),
});

scanRouter.post('/checkin', scanLimiter, async (req, res) => {
  const { code, method } = checkinSchema.parse(req.body);
  const result = await checkInPass(code, req.staff, { method });
  res.json(result);
});

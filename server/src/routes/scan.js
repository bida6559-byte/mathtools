import { Router } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { auth, refs } from '../firebase.js';
import { HttpError } from '../lib/errors.js';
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

scanRouter.get('/me', async (req, res) => {
  const snap = req.staff.role === 'scanner' ? await refs.staffMember(req.staff.uid).get() : null;
  const stats = snap?.data() || {};
  res.json({
    ...req.staff,
    admittedCount: stats.admittedCount || 0,
    scanCount: stats.scanCount || 0,
  });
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

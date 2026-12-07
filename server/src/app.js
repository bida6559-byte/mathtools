import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { ZodError } from 'zod';
import { config } from './config.js';
import { adminRouter } from './routes/admin.js';
import { publicRouter } from './routes/public.js';
import { recoverRouter } from './routes/recover.js';
import { scanRouter } from './routes/scan.js';
import { mediaRouter } from './routes/media.js';
import { qrRouter } from './routes/qr.js';
import { webhookRouter } from './routes/webhook.js';
import { telegramRouter } from './routes/telegram.js';

export function createApp() {
  const app = express();

  // Render terminates TLS in front of us; needed for correct client IPs in rate limiting.
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(helmet());

  // Kept DB-free: Render polls this often and Firestore bills per read.
  app.get('/healthz', (_req, res) => {
    res.json({ ok: true });
  });

  // Server-to-server: no CORS, raw body for signature verification.
  app.use('/api/paystack/webhook', webhookRouter);
  app.use('/api/telegram/webhook', telegramRouter);

  app.use(
    '/api',
    cors({
      origin(origin, callback) {
        // Allow non-browser clients (curl, health checks) which send no Origin.
        if (!origin || config.frontendUrls.includes(origin)) return callback(null, true);
        return callback(null, false);
      },
      methods: ['GET', 'POST', 'PUT', 'DELETE'],
      allowedHeaders: ['Content-Type', 'Authorization'],
      maxAge: 600,
    })
  );

  app.use(
    '/api',
    rateLimit({
      windowMs: 60 * 1000,
      limit: 300,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      message: { error: 'Too many requests. Please slow down.' },
    })
  );

  app.use(express.json({ limit: '32kb' }));

  app.use('/api/media', mediaRouter);
  app.use('/api/qr', qrRouter);
  app.use('/api', publicRouter);
  app.use('/api/recover', recoverRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api/scan', scanRouter);

  app.use((_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, _next) => {
    if (err instanceof ZodError) {
      return res.status(400).json({
        error: err.issues[0]?.message || 'Invalid request.',
        issues: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
    }
    if (err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Malformed JSON body.' });
    }
    if (err.type === 'entity.too.large') {
      return res.status(413).json({ error: 'Upload is too large.' });
    }
    const status = err.status || err.statusCode || 500;
    if (status >= 500) {
      console.error(`[error] ${req.method} ${req.originalUrl}`, err);
    }
    const message = err.expose || status < 500 ? err.message : 'Something went wrong. Please try again.';
    res.status(status).json({ error: message });
  });

  return app;
}

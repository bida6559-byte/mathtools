// Loads a local .env in development. On Render, variables come from the dashboard.
try {
  process.loadEnvFile();
} catch {
  // No .env file present; rely on the real environment.
}

const isProd = process.env.NODE_ENV === 'production';
const usingEmulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);

function required(name) {
  const value = process.env[name];
  if (!value || !value.trim()) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value.trim();
}

function secret(name) {
  const value = required(name);
  if (isProd && value.length < 32) {
    throw new Error(`${name} must be at least 32 characters in production`);
  }
  return value;
}

const frontendUrls = (process.env.FRONTEND_URL || 'http://localhost:5173')
  .split(',')
  .map((url) => url.trim().replace(/\/+$/, ''))
  .filter(Boolean);

const paystackSecretKey = required('PAYSTACK_SECRET_KEY');
if (isProd && !paystackSecretKey.startsWith('sk_')) {
  throw new Error('PAYSTACK_SECRET_KEY does not look like a Paystack secret key');
}

const firebaseServiceAccount = process.env.FIREBASE_SERVICE_ACCOUNT?.trim() || '';
if (!firebaseServiceAccount && !usingEmulator && !process.env.GOOGLE_APPLICATION_CREDENTIALS) {
  throw new Error(
    'Missing Firebase credentials: set FIREBASE_SERVICE_ACCOUNT (service-account JSON, raw or base64)'
  );
}

// Ticket emails (optional): pick whichever API key is set. Without one, passes
// are still issued and shown on screen, just not emailed.
const brevoKey = process.env.BREVO_API_KEY?.trim();
const resendKey = process.env.RESEND_API_KEY?.trim();
const emailFrom = process.env.EMAIL_FROM?.trim() || '';
const emailProvider = brevoKey ? 'brevo' : resendKey ? 'resend' : null;

const telegramToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
if (telegramToken && !/^\d+:[A-Za-z0-9_-]{30,}$/.test(telegramToken)) {
  throw new Error('TELEGRAM_BOT_TOKEN does not look like a bot token from @BotFather');
}
if (telegramToken && (process.env.TELEGRAM_WEBHOOK_SECRET?.trim() || '').length < 24) {
  throw new Error('TELEGRAM_WEBHOOK_SECRET (24+ random characters) is required when TELEGRAM_BOT_TOKEN is set');
}
if (emailProvider && !emailFrom) {
  throw new Error('EMAIL_FROM is required when BREVO_API_KEY or RESEND_API_KEY is set');
}
if (!emailProvider) {
  console.warn('[config] No BREVO_API_KEY or RESEND_API_KEY: tickets will NOT be emailed to buyers.');
}

export const config = {
  isProd,
  port: Number(process.env.PORT) || 4000,

  firebaseServiceAccount,
  firebaseProjectId: process.env.FIREBASE_PROJECT_ID?.trim(),
  usingEmulator,

  paystackSecretKey,
  paystackBaseUrl: (process.env.PAYSTACK_BASE_URL || 'https://api.paystack.co').replace(/\/+$/, ''),

  // First entry is where Paystack sends buyers back after checkout.
  frontendUrls,
  publicFrontendUrl: frontendUrls[0],

  qrSecret: secret('QR_SIGNING_SECRET'),

  email: {
    provider: emailProvider,
    apiKey: brevoKey || resendKey || '',
    fromAddress: emailFrom,
    fromName: process.env.EMAIL_FROM_NAME?.trim() || 'GPM Dinner Tickets',
  },
  // This API's public address, for QR images shown inside emails. Render sets
  // RENDER_EXTERNAL_URL automatically. Without it, QR codes are only attached.
  publicApiUrl: (process.env.PUBLIC_API_URL || process.env.RENDER_EXTERNAL_URL || '').trim().replace(/\/+$/, ''),

  // Telegram bot (optional): set TELEGRAM_BOT_TOKEN from @BotFather to turn it on.
  // TELEGRAM_WEBHOOK_SECRET proves webhook calls really come from Telegram.
  telegram: {
    botToken: process.env.TELEGRAM_BOT_TOKEN?.trim() || '',
    webhookSecret: process.env.TELEGRAM_WEBHOOK_SECRET?.trim() || '',
    apiBase: (process.env.TELEGRAM_API_BASE || 'https://api.telegram.org').replace(/\/+$/, ''),
  },

  // Gate staff sign in with a username; Firebase Auth needs an email, so the
  // username is mapped to <username>@<this domain>. No mail is ever sent there.
  staffEmailDomain: process.env.STAFF_EMAIL_DOMAIN?.trim() || 'gate.gpm-dinner.local',

  serviceFeeBps: Number(process.env.SERVICE_FEE_BPS ?? 500), // 500 = 5%
  reservationMinutes: Number(process.env.RESERVATION_MINUTES ?? 30),
  maxTicketsPerOrder: Number(process.env.MAX_TICKETS_PER_ORDER ?? 10),
};

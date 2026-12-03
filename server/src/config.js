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

  // Gate staff sign in with a username; Firebase Auth needs an email, so the
  // username is mapped to <username>@<this domain>. No mail is ever sent there.
  staffEmailDomain: process.env.STAFF_EMAIL_DOMAIN?.trim() || 'gate.gpm-dinner.local',

  serviceFeeBps: Number(process.env.SERVICE_FEE_BPS ?? 500), // 500 = 5%
  reservationMinutes: Number(process.env.RESERVATION_MINUTES ?? 30),
  maxTicketsPerOrder: Number(process.env.MAX_TICKETS_PER_ORDER ?? 10),
};

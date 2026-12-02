// Loads a local .env in development. On Render, variables come from the dashboard.
try {
  process.loadEnvFile();
} catch {
  // No .env file present; rely on the real environment.
}

const isProd = process.env.NODE_ENV === 'production';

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

export const config = {
  isProd,
  port: Number(process.env.PORT) || 4000,
  databaseUrl: required('DATABASE_URL'),
  databaseSsl: process.env.DATABASE_SSL, // 'true' | 'false' | undefined (auto)
  poolMax: Number(process.env.PG_POOL_MAX) || 10,

  paystackSecretKey,
  paystackBaseUrl: (process.env.PAYSTACK_BASE_URL || 'https://api.paystack.co').replace(/\/+$/, ''),

  // First entry is where Paystack sends buyers back after checkout.
  frontendUrls,
  publicFrontendUrl: frontendUrls[0],

  adminPassword: secret('ADMIN_PASSWORD'),
  jwtSecret: secret('JWT_SECRET'),
  qrSecret: secret('QR_SIGNING_SECRET'),

  serviceFeeBps: Number(process.env.SERVICE_FEE_BPS ?? 500), // 500 = 5%
  reservationMinutes: Number(process.env.RESERVATION_MINUTES ?? 30),
  maxTicketsPerOrder: Number(process.env.MAX_TICKETS_PER_ORDER ?? 10),

  smtp: {
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT) || 587,
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
    from: process.env.MAIL_FROM || process.env.SMTP_USER,
  },
};

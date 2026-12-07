import { createApp } from './app.js';
import { config } from './config.js';
import { ensureSeedData } from './seed.js';
import { initTelegramBot } from './services/telegramBot.js';
import { startDailySummaryScheduler } from './services/dailySummary.js';

async function main() {
  await ensureSeedData();

  const app = createApp();
  const server = app.listen(config.port, () => {
    console.log(`GPM API listening on :${config.port} (${config.isProd ? 'production' : 'development'})`);
    console.log(`Allowed frontend origins: ${config.frontendUrls.join(', ')}`);
    initTelegramBot(); // registers the webhook when TELEGRAM_BOT_TOKEN is set
    startDailySummaryScheduler(); // 10 PM summary to Telegram notice contacts
  });

  const shutdown = (signal) => {
    console.log(`${signal} received, shutting down`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((err) => {
  console.error('Failed to start', err);
  process.exit(1);
});

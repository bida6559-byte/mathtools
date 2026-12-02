import { createApp } from './app.js';
import { config } from './config.js';
import { pool } from './db.js';
import { runMigrations } from './migrate.js';

async function main() {
  await runMigrations();

  const app = createApp();
  const server = app.listen(config.port, () => {
    console.log(`GPM API listening on :${config.port} (${config.isProd ? 'production' : 'development'})`);
    console.log(`Allowed frontend origins: ${config.frontendUrls.join(', ')}`);
  });

  const shutdown = (signal) => {
    console.log(`${signal} received, shutting down`);
    server.close(() => {
      pool.end().finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((err) => {
  console.error('Failed to start', err);
  process.exit(1);
});

import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { pool } from './db.js';

const MIGRATION_LOCK_ID = 727001;

// Initial configuration only — no buyers or passes are seeded.
// Change these later from the admin console (Config tab).
const DEFAULT_EVENT = {
  title: '10th Anniversary Dinner Celebration',
  subtitle: 'A Night of Reflection, Gratitude & Excellence',
  status: 'Tickets Selling Fast',
  date_label: 'Fri, Dec 18, 2026 · 8:00 PM',
  gates_open: 'Gates open 6:30 PM',
  venue: 'Lomel Restaurant',
  currency: 'GHS',
};

const DEFAULT_TIERS = [
  {
    id: 'earlyBird',
    name: 'Early Bird',
    price_pesewas: 5000,
    capacity: 40,
    sold_out: true,
    description: 'Limited first-wave general admission.',
    perks: ['Main Arena Access'],
  },
  {
    id: 'regular',
    name: 'Regular',
    price_pesewas: 8000,
    capacity: 120,
    sold_out: false,
    description: 'General admission standing & main arena access.',
    perks: ['Main Arena Access', 'Digital QR Entry'],
  },
  {
    id: 'vip',
    name: 'VIP Experience',
    price_pesewas: 20000,
    capacity: 50,
    sold_out: false,
    description: 'Front-stage viewing deck, fast-track lane & lounge.',
    perks: ['Front-Stage Deck', 'Fast-Track Entry', 'VIP Lounge Bar'],
  },
];

export async function runMigrations() {
  const schema = await readFile(new URL('./schema.sql', import.meta.url), 'utf8');
  const client = await pool.connect();
  try {
    // Prevents two instances migrating at once during a deploy.
    await client.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_ID]);
    await client.query(schema);

    const e = DEFAULT_EVENT;
    await client.query(
      `INSERT INTO event (id, title, subtitle, status, date_label, gates_open, venue, currency)
       VALUES (1, $1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (id) DO NOTHING`,
      [e.title, e.subtitle, e.status, e.date_label, e.gates_open, e.venue, e.currency]
    );

    const { rows } = await client.query('SELECT count(*)::int AS n FROM tiers');
    if (rows[0].n === 0) {
      for (const [index, t] of DEFAULT_TIERS.entries()) {
        await client.query(
          `INSERT INTO tiers (id, name, price_pesewas, capacity, sold_out, description, perks, sort_order)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [t.id, t.name, t.price_pesewas, t.capacity, t.sold_out, t.description, JSON.stringify(t.perks), index]
        );
      }
    }

    await client.query(
      `INSERT INTO settings (key, value) VALUES ('reconciliation_enabled', 'true'::jsonb)
       ON CONFLICT (key) DO NOTHING`
    );
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_ID]).catch(() => {});
    client.release();
  }
}

// `npm run migrate`
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  runMigrations()
    .then(() => {
      console.log('Migrations complete');
      return pool.end();
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}

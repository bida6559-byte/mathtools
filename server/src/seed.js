import { FieldValue } from 'firebase-admin/firestore';
import { db, refs } from './firebase.js';

// Initial configuration only. No buyers or passes are seeded.
// Change these later from the admin console (Config tab).
const DEFAULT_EVENT = {
  title: '10th Anniversary Dinner Celebration',
  subtitle: 'A Night of Reflection, Gratitude & Excellence',
  status: 'Tickets Selling Fast',
  date: 'Fri, Dec 18, 2026 · 8:00 PM',
  gatesOpen: 'Gates open 6:30 PM',
  venue: 'Lomel Restaurant',
  currency: 'GHS',
};

const DEFAULT_TIERS = [
  {
    id: 'earlyBird',
    name: 'Early Bird',
    pricePesewas: 5000,
    capacity: 40,
    soldOut: true,
    description: 'Limited first-wave general admission.',
    perks: ['Main Arena Access'],
  },
  {
    id: 'regular',
    name: 'Regular',
    pricePesewas: 8000,
    capacity: 120,
    soldOut: false,
    description: 'General admission standing & main arena access.',
    perks: ['Main Arena Access', 'Digital QR Entry'],
  },
  {
    id: 'vip',
    name: 'VIP Experience',
    pricePesewas: 20000,
    capacity: 50,
    soldOut: false,
    description: 'Front-stage viewing deck, fast-track lane & lounge.',
    perks: ['Front-Stage Deck', 'Fast-Track Entry', 'VIP Lounge Bar'],
  },
];

/** Creates the event, tiers and settings the first time the API boots. Safe to re-run. */
export async function ensureSeedData() {
  await db.runTransaction(async (tx) => {
    const [eventSnap, settingsSnap, tiersSnap] = await Promise.all([
      tx.get(refs.event()),
      tx.get(refs.settings()),
      tx.get(refs.tiers().limit(1)),
    ]);

    if (!eventSnap.exists) {
      tx.set(refs.event(), { ...DEFAULT_EVENT, updatedAt: FieldValue.serverTimestamp() });
    }
    if (!settingsSnap.exists) {
      tx.set(refs.settings(), { reconciliationEnabled: true });
    }
    if (tiersSnap.empty) {
      DEFAULT_TIERS.forEach(({ id, ...tier }, index) => {
        tx.set(refs.tier(id), {
          ...tier,
          sold: 0,
          reservations: {},
          sortOrder: index,
          createdAt: FieldValue.serverTimestamp(),
        });
      });
    }
  });
}

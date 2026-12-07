import { config } from '../config.js';
import { refs } from '../firebase.js';
import { toGhs } from '../lib/format.js';

/**
 * Tickets held by unpaid orders that are still inside the reservation window.
 * Each tier doc keeps `reservations: { [orderReference]: { quantity, expiresAt } }`.
 */
export function activeHolds(tier, now = Date.now()) {
  return Object.values(tier.reservations || {}).reduce(
    (sum, r) => (r.expiresAt > now ? sum + r.quantity : sum),
    0
  );
}

export function withAvailability(id, tier, now = Date.now()) {
  const reserved = activeHolds(tier, now);
  return {
    id,
    ...tier,
    sold: tier.sold || 0,
    reserved,
    available: Math.max(0, tier.capacity - (tier.sold || 0) - reserved),
  };
}

export async function getTiers() {
  const snap = await refs.tiers().orderBy('sortOrder').get();
  const now = Date.now();
  return snap.docs.map((d) => withAvailability(d.id, d.data(), now));
}

export async function getTier(id) {
  const snap = await refs.tier(id).get();
  return snap.exists ? withAvailability(snap.id, snap.data()) : null;
}

export async function getEvent() {
  const snap = await refs.event().get();
  return snap.data();
}

export async function getSettings() {
  const snap = await refs.settings().get();
  // scannerSleepSeconds: gate scanner turns its camera off after this long idle (0 = never).
  // serviceFeeBps: checkout service fee in basis points (500 = 5%); the env value is only the default.
  return {
    reconciliationEnabled: true,
    scannerSleepSeconds: 60,
    serviceFeeBps: config.serviceFeeBps,
    salesOpen: true, // admin can close ticket sales
    scanNotices: 'off', // Telegram notices for gate scans: off | problems | all
    dailySummary: true, // Telegram summary to notice contacts at 22:00 Ghana time
    ...(snap.data() || {}),
  };
}

export function serializeEvent(e) {
  return {
    title: e.title,
    subtitle: e.subtitle || '',
    status: e.status || '',
    date: e.date,
    gatesOpen: e.gatesOpen || '',
    venue: e.venue,
    currency: e.currency,
  };
}

export function serializePublicTier(t) {
  return {
    id: t.id,
    name: t.name,
    price: toGhs(t.pricePesewas),
    description: t.description || '',
    perks: t.perks || [],
    soldOut: t.soldOut || t.available <= 0,
    available: t.soldOut ? 0 : t.available,
  };
}

export function serializeAdminTier(t) {
  return {
    id: t.id,
    name: t.name,
    price: toGhs(t.pricePesewas),
    capacity: t.capacity,
    sold: t.sold,
    reserved: t.reserved,
    soldOut: Boolean(t.soldOut),
    description: t.description || '',
    perks: t.perks || [],
  };
}

export const reservationWindowMs = () => config.reservationMinutes * 60 * 1000;

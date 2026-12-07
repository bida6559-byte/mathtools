import { db, refs } from '../firebase.js';
import { asDate } from '../lib/format.js';
import { escapeHtml, telegramEnabled } from '../lib/telegram.js';
import { notifyContacts } from './adminNotify.js';
import { getEvent, getSettings, getTiers } from './catalog.js';

/**
 * Daily summary for the Telegram notice contacts, sent at 22:00 Ghana time
 * (Ghana is on GMT, so that's 22:00 UTC). Admins can switch it off
 * (settings.dailySummary) or send one now from the dashboard.
 *
 * Render's free plan sleeps when idle, so the server must be awake around
 * 22:00 (the /healthz keep-alive ping does that). If it wakes later before
 * midnight, the summary still goes out; each day is sent at most once.
 */

const SEND_HOUR_UTC = 22;
const SUMMARY_DOC = () => db.doc('config/dailySummary');
const VISIT_LABEL = 'Viewed Ticket Selection';

const todayKey = () => new Date().toISOString().slice(0, 10); // GMT date
const startOfToday = () => {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  return d;
};
const money = (currency, pesewas) => `${currency} ${(pesewas / 100).toFixed(2)}`;

export async function buildDailySummary() {
  const start = startOfToday();
  const [event, tiers, settings, paidSnap, eventsSnap, statsSnap, inToday, inTotal] = await Promise.all([
    getEvent(),
    getTiers(),
    getSettings(),
    refs.orders().where('status', '==', 'paid').get(),
    refs.analyticsEvents().where('createdAt', '>=', start).get(),
    refs.analyticsSummary().get(),
    refs.passes().where('checkedInAt', '>=', start).count().get(),
    refs.passes().where('checkedInAt', '!=', null).count().get(),
  ]);

  const paid = paidSnap.docs.map((d) => d.data());
  const today = paid.filter((o) => (asDate(o.paidAt)?.getTime() || 0) >= start.getTime());
  const sum = (orders, key) => orders.reduce((n, o) => n + (o[key] || 0), 0);
  const viaBot = (orders) => orders.filter((o) => o.source === 'telegram').length;

  const sold = tiers.reduce((n, t) => n + (t.sold || 0), 0);
  const capacity = tiers.reduce((n, t) => n + (t.capacity || 0), 0);
  const events = eventsSnap.docs.map((d) => d.data());
  const visitsToday = events.filter((e) => e.type === 'visit' && e.label === VISIT_LABEL).length;
  const clicksToday = events.filter((e) => e.type === 'click').length;
  const stats = statsSnap.data() || {};
  const date = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Accra',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(new Date());

  return [
    `<b>Daily summary · ${date}</b>`,
    escapeHtml(event.title),
    '',
    '<b>Today</b>',
    `Paid orders: ${today.length} (website ${today.length - viaBot(today)}, Telegram ${viaBot(today)})`,
    `Tickets sold: ${sum(today, 'ticketCount')}`,
    `Collected: ${money(event.currency, sum(today, 'totalPesewas'))}`,
    '',
    '<b>All time</b>',
    `Tickets sold: ${sold} of ${capacity} (${Math.max(0, capacity - sold)} left)`,
    `Paid orders: ${paid.length} · collected ${money(event.currency, sum(paid, 'totalPesewas'))}`,
    `Ticket sales: ${settings.salesOpen === false ? 'closed' : 'open'}`,
    '',
    '<b>Website</b>',
    `Today: ${visitsToday} visits, ${clicksToday} clicks`,
    `All time: ${stats.totalVisits || 0} visits, ${stats.uniqueVisitors || 0} unique visitors`,
    '',
    '<b>Gate</b>',
    `Checked in today: ${inToday.data().count} · total checked in: ${inTotal.data().count}`,
  ].join('\n');
}

/** Claims today's summary so it's sent at most once a day (across restarts). */
function claimToday() {
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(SUMMARY_DOC());
    if (snap.data()?.lastSentDay === todayKey()) return false;
    tx.set(SUMMARY_DOC(), { lastSentDay: todayKey(), sentAt: new Date() }, { merge: true });
    return true;
  });
}

/** Sends the summary to every notice contact. Returns how many got it. */
export async function sendDailySummary({ force = false } = {}) {
  if (!telegramEnabled()) return 0;
  if (!force && !(await claimToday())) return 0;
  return notifyContacts(await buildDailySummary());
}

let lastCheckedDay = null;

/** Checks once a minute; sends between 22:00 and midnight if switched on and not yet sent today. */
export function startDailySummaryScheduler() {
  if (!telegramEnabled()) return;
  const tick = async () => {
    if (new Date().getUTCHours() < SEND_HOUR_UTC || lastCheckedDay === todayKey()) return;
    lastCheckedDay = todayKey(); // one attempt per day per server
    const settings = await getSettings();
    if (settings.dailySummary === false) return;
    const sent = await sendDailySummary();
    if (sent) console.log(`[summary] daily summary sent to ${sent} contact(s)`);
  };
  setInterval(() => tick().catch((err) => console.error('[summary] failed', err.message)), 60_000).unref();
}

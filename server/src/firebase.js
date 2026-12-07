import { applicationDefault, cert, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { config } from './config.js';

function appOptions() {
  if (config.firebaseServiceAccount) {
    const raw = config.firebaseServiceAccount;
    // Accept the JSON as-is, or base64-encoded (easier to paste into env dashboards).
    const json = raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8');
    const serviceAccount = JSON.parse(json);
    return { credential: cert(serviceAccount), projectId: serviceAccount.project_id };
  }
  if (config.usingEmulator) {
    return { projectId: config.firebaseProjectId || 'demo-gpm' };
  }
  return { credential: applicationDefault(), projectId: config.firebaseProjectId };
}

const app = initializeApp(appOptions());

export const db = getFirestore(app);
db.settings({ ignoreUndefinedProperties: true });

export const auth = getAuth(app);

export const refs = {
  event: () => db.doc('config/event'),
  settings: () => db.doc('config/settings'),
  tiers: () => db.collection('tiers'),
  tier: (id) => db.collection('tiers').doc(id),
  orders: () => db.collection('orders'),
  order: (reference) => db.collection('orders').doc(reference),
  passes: () => db.collection('passes'),
  // Doc IDs can't contain "#", so "#TK-7KQ2M9X" is stored as "TK-7KQ2M9X".
  pass: (refCode) => db.collection('passes').doc(refCode.replace(/^#/, '')),
  staff: () => db.collection('staff'),
  staffMember: (uid) => db.collection('staff').doc(uid),
  scanLogs: () => db.collection('scanLogs'),
  // One doc per person who scans: their latest scans + counts, shared by all their devices.
  scanFeed: (uid) => db.collection('scanFeeds').doc(uid),
  // Site images: bytes in media/{slot}, small metadata (versions) in config/media.
  media: (slot) => db.collection('media').doc(slot),
  mediaInfo: () => db.doc('config/media'),
  // One doc per recovery email address (keyed by a hash): limits how often we mail it.
  recoveryRequest: (key) => db.collection('recoveryRequests').doc(key),
  // Telegram bot: one doc per chat holding where that buyer is in the purchase flow.
  telegramSession: (chatId) => db.collection('telegramSessions').doc(String(chatId)),
  telegramSessions: () => db.collection('telegramSessions'),
  analyticsSummary: () => db.doc('analytics/summary'),
  analyticsEvents: () => db.collection('analyticsEvents'),
  analyticsVisitors: () => db.collection('analyticsVisitors'),
};

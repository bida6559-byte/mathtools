import { auth } from './firebase';

const API_URL = (import.meta.env.VITE_API_URL || 'http://localhost:4000').replace(/\/+$/, '');

/** Absolute URL for an API path, e.g. "/api/media/hero?v=…". */
export const apiUrl = (path) => `${API_URL}${path}`;

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

export async function apiFetch(path, { method = 'GET', body, token, keepalive } = {}) {
  let res;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      keepalive,
    });
  } catch {
    throw new ApiError(
      import.meta.env.DEV
        ? `Cannot reach the API at ${API_URL}. Is the server running (cd server && npm run dev)?`
        : 'Cannot reach the server. Check your connection and try again.',
      0
    );
  }

  if (res.status === 204) return null;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new ApiError(data?.error || `Request failed (${res.status})`, res.status);
  }
  return data;
}

// ---- Public ----------------------------------------------------------------

export const fetchCatalog = () => apiFetch('/api/event');

export const createOrder = ({ items, buyer, paymentMethod }) =>
  apiFetch('/api/orders', { method: 'POST', body: { items, buyer, paymentMethod } });

/** Buyer cancelled on Paystack: releases the tickets held for this order (never cancels a paid one). */
export const cancelOrder = (reference) =>
  apiFetch(`/api/orders/${encodeURIComponent(reference)}/cancel`, { method: 'POST' });

export const fetchOrder = (reference) =>
  apiFetch(`/api/orders/${encodeURIComponent(reference)}`);

/** Exchanges a Firebase email-link sign-in (proof of inbox ownership) for that email's passes. */
export const recoverPasses = (idToken) =>
  apiFetch('/api/recover/passes', { method: 'POST', token: idToken });

/** Emails every pass bought with this address to that address (same reply whether or not any exist). */
export const recoverPassesByEmail = (email) =>
  apiFetch('/api/recover/email', { method: 'POST', body: { email } });

// ---- Admin -----------------------------------------------------------------
// The signed-in Firebase user's ID token is sent on every call; the API checks
// it and requires the { admin: true } custom claim.

async function admin(path, options = {}) {
  const user = auth?.currentUser;
  if (!user) throw new ApiError('Please sign in.', 401);
  const token = await user.getIdToken();
  return apiFetch(`/api/admin${path}`, { ...options, token });
}

export const adminApi = {
  me: () => admin('/me'),
  dashboard: () => admin('/dashboard'),
  updateEvent: (event) => admin('/event', { method: 'PUT', body: event }),
  updateTier: (id, patch) =>
    admin(`/tiers/${encodeURIComponent(id)}`, { method: 'PUT', body: patch }),
  addTier: (tier) => admin('/tiers', { method: 'POST', body: tier }),
  deleteTier: (id) => admin(`/tiers/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  updateSettings: (patch) => admin('/settings', { method: 'PUT', body: patch }),
  setReconciliation: (enabled) =>
    admin('/settings', { method: 'PUT', body: { reconciliationEnabled: enabled } }),
  analytics: () => admin('/analytics'),
  resetAnalytics: () => admin('/analytics', { method: 'DELETE' }),
  // Site images (banner, logo): raw image upload
  uploadMedia: async (slot, blob) => {
    const token = await auth?.currentUser?.getIdToken();
    if (!token) throw new ApiError('Please sign in.', 401);
    let res;
    try {
      res = await fetch(apiUrl(`/api/admin/media/${slot}`), {
        method: 'PUT',
        headers: { 'Content-Type': blob.type || 'application/octet-stream', Authorization: `Bearer ${token}` },
        body: blob,
      });
    } catch {
      throw new ApiError('Cannot reach the server. Check your connection and try again.', 0);
    }
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new ApiError(data?.error || `Upload failed (${res.status})`, res.status);
    return data;
  },
  deleteMedia: (slot) => admin(`/media/${slot}`, { method: 'DELETE' }),
  getMedia: () => admin('/media'),
  reset: (targets, confirm) => admin('/reset', { method: 'POST', body: { targets, confirm } }),
  // Telegram order notices for organisers
  notifyContacts: () => admin('/notify'),
  createNotifyInvite: () => admin('/notify/invite', { method: 'POST' }),
  removeNotifyContact: (chatId) => admin(`/notify/${encodeURIComponent(chatId)}`, { method: 'DELETE' }),
  testNotify: () => admin('/notify/test', { method: 'POST' }),
  sendSummaryNow: () => admin('/notify/summary', { method: 'POST' }),
  // Gate staff (scanner portal accounts) and their scan log
  listStaff: () => admin('/staff'),
  createStaff: (staff) => admin('/staff', { method: 'POST', body: staff }),
  updateStaff: (uid, patch) =>
    admin(`/staff/${encodeURIComponent(uid)}`, { method: 'PATCH', body: patch }),
  deleteStaff: (uid) => admin(`/staff/${encodeURIComponent(uid)}`, { method: 'DELETE' }),
  scanLogs: (scannerUid) =>
    admin(`/scan-logs${scannerUid ? `?scanner=${encodeURIComponent(scannerUid)}` : ''}`),
};

// ---- Gate scanner portal (/scan) ---------------------------------------------

/** Gate staff sign in with a username, mapped to this email domain in Firebase Auth. */
export const STAFF_EMAIL_DOMAIN = import.meta.env.VITE_STAFF_EMAIL_DOMAIN || 'gate.gpm-dinner.local';

/** "ama.gate" → "ama.gate@gate.gpm-dinner.local"; full emails (admins) pass through. */
export function staffLoginEmail(usernameOrEmail) {
  const value = usernameOrEmail.trim().toLowerCase();
  return value.includes('@') ? value : `${value}@${STAFF_EMAIL_DOMAIN}`;
}

async function staffCall(path, options = {}) {
  const user = auth?.currentUser;
  if (!user) throw new ApiError('Please sign in.', 401);
  const token = await user.getIdToken();
  return apiFetch(`/api/scan${path}`, { ...options, token });
}

export const scanApi = {
  me: () => staffCall('/me'),
  feed: () => staffCall('/feed'),
  checkIn: (code, method) => staffCall('/checkin', { method: 'POST', body: { code, method } }),
};

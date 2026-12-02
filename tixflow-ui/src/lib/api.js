import { auth } from './firebase';

const API_URL = (import.meta.env.VITE_API_URL || 'http://localhost:4000').replace(/\/+$/, '');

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

export const fetchOrder = (reference) =>
  apiFetch(`/api/orders/${encodeURIComponent(reference)}`);

/** Exchanges a Firebase email-link sign-in (proof of inbox ownership) for that email's passes. */
export const recoverPasses = (idToken) =>
  apiFetch('/api/recover/passes', { method: 'POST', token: idToken });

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
  setReconciliation: (enabled) =>
    admin('/settings', { method: 'PUT', body: { reconciliationEnabled: enabled } }),
  checkIn: (code) => admin('/checkin', { method: 'POST', body: { code } }),
  analytics: () => admin('/analytics'),
  resetAnalytics: () => admin('/analytics', { method: 'DELETE' }),
};

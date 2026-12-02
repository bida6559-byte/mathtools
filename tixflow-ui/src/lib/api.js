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
    throw new ApiError('Cannot reach the server. Check your connection and try again.', 0);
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

export const requestRecoveryCode = (email) =>
  apiFetch('/api/recover/request', { method: 'POST', body: { email } });

export const verifyRecoveryCode = (email, code) =>
  apiFetch('/api/recover/verify', { method: 'POST', body: { email, code } });

// ---- Admin -----------------------------------------------------------------

const TOKEN_KEY = 'gpm_admin_token';

export const adminSession = {
  get: () => sessionStorage.getItem(TOKEN_KEY),
  set: (token) => sessionStorage.setItem(TOKEN_KEY, token),
  clear: () => sessionStorage.removeItem(TOKEN_KEY),
};

export async function adminLogin(password) {
  const { token } = await apiFetch('/api/admin/login', { method: 'POST', body: { password } });
  adminSession.set(token);
  return token;
}

const admin = (path, options = {}) =>
  apiFetch(`/api/admin${path}`, { ...options, token: adminSession.get() });

export const adminApi = {
  dashboard: () => admin('/dashboard'),
  updateEvent: (event) => admin('/event', { method: 'PUT', body: event }),
  updateTier: (id, patch) =>
    admin(`/tiers/${encodeURIComponent(id)}`, { method: 'PUT', body: patch }),
  addTier: (tier) => admin('/tiers', { method: 'POST', body: tier }),
  setReconciliation: (enabled) =>
    admin('/settings', { method: 'PUT', body: { reconciliationEnabled: enabled } }),
  checkIn: (code) => admin('/checkin', { method: 'POST', body: { code } }),
  analytics: () => admin('/analytics'),
  resetAnalytics: () => admin('/analytics', { method: 'DELETE' }),
};

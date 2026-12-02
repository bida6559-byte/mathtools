import { apiFetch } from '../lib/api';

const VISITOR_KEY = 'gpm_visitor_id';

function visitorId() {
  try {
    let id = localStorage.getItem(VISITOR_KEY);
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(VISITOR_KEY, id);
    }
    return id;
  } catch {
    return undefined;
  }
}

function send(body) {
  // Fire-and-forget: analytics must never block or break checkout.
  apiFetch('/api/analytics', {
    method: 'POST',
    body: { ...body, visitorId: visitorId() },
    keepalive: true,
  }).catch(() => {});
}

export function trackPageView(step) {
  if (typeof step !== 'number') return;
  send({ type: 'visit', step });
}

export function trackClick(label) {
  send({ type: 'click', label });
}

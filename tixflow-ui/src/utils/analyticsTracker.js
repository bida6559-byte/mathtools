import { enqueue } from '../lib/syncEngine';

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

// Events go to the IndexedDB outbox first and are sent in the background,
// so they're never lost to a flaky connection and never block the UI.
function track(body) {
  enqueue('/api/analytics', { ...body, visitorId: visitorId() }).catch(() => {});
}

export function trackPageView(step) {
  if (typeof step !== 'number') return;
  track({ type: 'visit', step });
}

export function trackClick(label) {
  track({ type: 'click', label });
}

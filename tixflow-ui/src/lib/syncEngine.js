import { useSyncExternalStore } from 'react';
import { apiFetch, fetchCatalog } from './api';
import {
  loadCachedCatalog,
  outboxAdd,
  outboxPeek,
  outboxRemove,
  saveCachedCatalog,
} from './offlineStore';

/**
 * Background network sync.
 *
 * Catalog (event + tiers): stale-while-revalidate. The cached copy from
 * IndexedDB renders instantly; a fresh copy is fetched in the background
 * and swapped in. Refreshes run every minute while the tab is visible, when
 * it becomes visible/focused again, and when the device comes back online.
 * Failures back off exponentially (1 → 2 → 4 … 10 min) with jitter.
 *
 * Outbox (analytics): events are written to IndexedDB first, then sent.
 * Anything unsent (offline, tab closed, server asleep) is retried later.
 *
 * Prices shown from cache are display-only: the server re-prices every
 * order, and checkout warns the buyer if the total changed.
 */

const REFRESH_INTERVAL_MS = 60_000;
const MIN_GAP_MS = 15_000; // ignore focus/visibility refreshes closer than this
const MAX_BACKOFF_MS = 10 * 60_000;

const isOnline = () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false);

// ---- Store ---------------------------------------------------------------------

let state = {
  catalog: null,
  updatedAt: 0, // when the shown catalog was fetched from the server
  fromCache: false, // true until a fresh copy arrives this session
  error: '',
  online: isOnline(),
};
const listeners = new Set();

function setState(patch) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const getSnapshot = () => state;

// ---- Catalog sync ----------------------------------------------------------------

let inflight = null;
let failures = 0;
let timer = null;
let lastAttempt = 0;

function backoffDelay() {
  if (failures === 0) return REFRESH_INTERVAL_MS;
  const base = Math.min(MAX_BACKOFF_MS, REFRESH_INTERVAL_MS * 2 ** (failures - 1));
  return base * (0.8 + Math.random() * 0.4);
}

function scheduleNext() {
  clearTimeout(timer);
  if (typeof document !== 'undefined' && document.hidden) return; // resumes on visibility
  timer = setTimeout(() => refreshCatalog(), backoffDelay());
}

export function refreshCatalog() {
  if (inflight) return inflight;
  lastAttempt = Date.now();
  inflight = (async () => {
    try {
      const data = await fetchCatalog();
      failures = 0;
      setState({ catalog: data, updatedAt: Date.now(), fromCache: false, error: '' });
      saveCachedCatalog(data);
      return data;
    } catch (err) {
      failures += 1;
      // With a cached catalog the site keeps working; only surface the error otherwise.
      if (!state.catalog) setState({ error: err.message });
      return state.catalog;
    } finally {
      inflight = null;
      scheduleNext();
    }
  })();
  return inflight;
}

function refreshIfStale() {
  if (Date.now() - lastAttempt >= MIN_GAP_MS) refreshCatalog();
  else scheduleNext();
}

// ---- Outbox sync -----------------------------------------------------------------

let flushing = false;
let outboxFailures = 0;
let outboxTimer = null;

async function drainOutbox() {
  for (;;) {
    const items = await outboxPeek(25);
    if (items.length === 0) return;
    for (const item of items) {
      try {
        await apiFetch(item.path, { method: 'POST', body: item.body });
        await outboxRemove(item.id);
      } catch (err) {
        // Permanently rejected (bad data): drop it. Network/server/rate-limit: retry later.
        if (err.status >= 400 && err.status < 500 && err.status !== 429) {
          await outboxRemove(item.id);
        } else {
          throw err;
        }
      }
    }
  }
}

export async function flushOutbox() {
  if (flushing || !isOnline()) return;
  flushing = true;
  clearTimeout(outboxTimer);
  try {
    // One tab at a time, so two open tabs don't send the same events twice.
    if (navigator.locks?.request) {
      await navigator.locks.request('gpm-outbox', { ifAvailable: true }, (lock) =>
        lock ? drainOutbox() : undefined
      );
    } else {
      await drainOutbox();
    }
    outboxFailures = 0;
  } catch {
    outboxFailures += 1;
    const delay = Math.min(MAX_BACKOFF_MS, 5_000 * 2 ** (outboxFailures - 1));
    outboxTimer = setTimeout(flushOutbox, delay);
  } finally {
    flushing = false;
  }
}

let flushSoonTimer = null;
/** Queue a POST to send in the background; it survives offline periods and reloads. */
export async function enqueue(path, body) {
  await outboxAdd({ path, body });
  clearTimeout(flushSoonTimer);
  flushSoonTimer = setTimeout(flushOutbox, 1_000); // small batch window
}

// ---- Lifecycle -------------------------------------------------------------------

let started = false;

export function startSync() {
  if (started || typeof window === 'undefined') return;
  started = true;

  // 1) Show the cached catalog immediately (if any), 2) revalidate from the network.
  loadCachedCatalog().then((cached) => {
    if (cached?.data && !state.catalog) {
      setState({ catalog: cached.data, updatedAt: cached.savedAt, fromCache: true, error: '' });
    }
  });
  refreshCatalog();
  flushOutbox();

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      refreshIfStale();
      flushOutbox();
    }
  });
  window.addEventListener('focus', refreshIfStale);
  window.addEventListener('online', () => {
    setState({ online: true });
    failures = 0;
    refreshCatalog();
    flushOutbox();
  });
  window.addEventListener('offline', () => setState({ online: false }));
}

/** React hook: { catalog, updatedAt, fromCache, error, online } */
export function useCatalogSync() {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

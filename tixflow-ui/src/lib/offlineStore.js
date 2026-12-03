import { openDB } from 'idb';

/**
 * Local IndexedDB cache.
 *
 *  kv       small keyed records: the event catalog, the in-flight order
 *  passes   the buyer's issued passes, so they open offline at the gate
 *  outbox   analytics events waiting to be sent (survives reloads/offline)
 *
 * IndexedDB can be unavailable (private mode in some browsers, storage
 * blocked). Every function degrades to "no cache" rather than throwing,
 * so the site always works straight from the network.
 */

const DB_NAME = 'gpm-tickets';
const DB_VERSION = 1;

let dbPromise = null;

function getDb() {
  if (!dbPromise) {
    if (typeof indexedDB === 'undefined') {
      dbPromise = Promise.resolve(null);
    } else {
      dbPromise = openDB(DB_NAME, DB_VERSION, {
        upgrade(db) {
          db.createObjectStore('kv');
          db.createObjectStore('passes', { keyPath: 'refCode' });
          db.createObjectStore('outbox', { keyPath: 'id', autoIncrement: true });
        },
        blocking() {
          // A newer tab wants to upgrade the schema: let it.
          dbPromise?.then((db) => db?.close());
          dbPromise = null;
        },
      }).catch(() => null);
    }
  }
  return dbPromise;
}

async function safely(fn, fallback) {
  try {
    const db = await getDb();
    return db ? await fn(db) : fallback;
  } catch {
    return fallback;
  }
}

// ---- Key/value ---------------------------------------------------------------

export const kvGet = (key) => safely((db) => db.get('kv', key), undefined);
export const kvSet = (key, value) => safely((db) => db.put('kv', value, key), undefined);
export const kvDelete = (key) => safely((db) => db.delete('kv', key), undefined);

// Bump when the shape of cached API data changes so old caches are ignored.
const CATALOG_KEY = 'catalog:v1';

/** Returns { data, savedAt } or undefined. */
export const loadCachedCatalog = () => kvGet(CATALOG_KEY);
export const saveCachedCatalog = (data) => kvSet(CATALOG_KEY, { data, savedAt: Date.now() });

const PENDING_ORDER_KEY = 'pendingOrder';
export const loadPendingOrder = () => kvGet(PENDING_ORDER_KEY);
export const savePendingOrder = (reference) =>
  kvSet(PENDING_ORDER_KEY, { reference, createdAt: Date.now() });
export const clearPendingOrder = () => kvDelete(PENDING_ORDER_KEY);

// ---- Passes ------------------------------------------------------------------

export const loadSavedPasses = () =>
  safely(async (db) => {
    const passes = await db.getAll('passes');
    return passes.sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
  }, []);

export const savePasses = (passes) =>
  safely(async (db) => {
    const tx = db.transaction('passes', 'readwrite');
    const now = Date.now();
    await Promise.all([
      ...passes.map((p, i) => tx.store.put({ ...p, savedAt: now - i })),
      tx.done,
    ]);
  }, undefined);

export const clearSavedPasses = () => safely((db) => db.clear('passes'), undefined);

// ---- Outbox ------------------------------------------------------------------

const OUTBOX_LIMIT = 300;
const OUTBOX_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export const outboxAdd = (item) =>
  safely(async (db) => {
    await db.add('outbox', { ...item, queuedAt: Date.now() });
    // Keep the queue bounded if a device stays offline for a long time.
    const count = await db.count('outbox');
    if (count > OUTBOX_LIMIT) {
      const tx = db.transaction('outbox', 'readwrite');
      let cursor = await tx.store.openCursor();
      let excess = count - OUTBOX_LIMIT;
      while (cursor && excess > 0) {
        await cursor.delete();
        excess -= 1;
        cursor = await cursor.continue();
      }
      await tx.done;
    }
  }, undefined);

export const outboxPeek = (limit = 25) =>
  safely(async (db) => {
    const items = await db.getAll('outbox', null, limit);
    const cutoff = Date.now() - OUTBOX_MAX_AGE_MS;
    const stale = items.filter((i) => i.queuedAt < cutoff);
    await Promise.all(stale.map((i) => db.delete('outbox', i.id)));
    return items.filter((i) => i.queuedAt >= cutoff);
  }, []);

export const outboxRemove = (id) => safely((db) => db.delete('outbox', id), undefined);

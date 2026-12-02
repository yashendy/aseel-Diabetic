// js/food-cache.js - IndexedDB cache for the global food library (admin/global/foodItems).
// First open: full fetch, stored locally. Next opens: show the cache, fetch only items with
// updatedAt > last sync. Deleted or re-activated items are caught by a full refresh every 7 days
// (a delta query cannot see deletions). Any failure falls back to a plain full fetch.
// Pure helpers are exported for tests; the IndexedDB part only runs in a browser.

export const DB_NAME = 'aseel-food-cache';
export const DB_VERSION = 1;
export const FULL_REFRESH_MS = 7 * 24 * 3600 * 1000;
export const SAFETY_SECONDS = 120; // re-read a little before the last sync to absorb clock skew

// Firestore Timestamp -> plain {seconds, nanoseconds} (structured clone drops class methods).
export function plain(v) {
  if (v === null || typeof v !== 'object') return v;
  if (typeof v.toMillis === 'function' && 'seconds' in v) return { seconds: v.seconds, nanoseconds: v.nanoseconds || 0 };
  if (Array.isArray(v)) return v.map(plain);
  const o = {};
  for (const k of Object.keys(v)) o[k] = plain(v[k]);
  return o;
}

export const secondsOf = f => Number(f?.updatedAt?.seconds ?? f?.createdAt?.seconds ?? 0) || 0;

export function maxSeconds(items) {
  return (items || []).reduce((m, f) => Math.max(m, secondsOf(f)), 0);
}

// Delta items replace cached items with the same id; everything else is kept.
export function mergeFoods(cached, delta) {
  const map = new Map((cached || []).map(f => [f.id, f]));
  (delta || []).forEach(f => map.set(f.id, f));
  return [...map.values()];
}

export function needsFullRefresh(meta, nowMs = Date.now(), maxAgeMs = FULL_REFRESH_MS) {
  if (!meta || !meta.lastFullAt || !meta.count) return true;
  return nowMs - meta.lastFullAt > maxAgeMs;
}

// ---------------------------------------------------------------- IndexedDB
function open() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, DB_VERSION);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains('foods')) d.createObjectStore('foods', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('meta')) d.createObjectStore('meta');
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
const wrap = req => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });

async function readAll(d) {
  const tx = d.transaction(['foods', 'meta'], 'readonly');
  const [foods, meta] = await Promise.all([wrap(tx.objectStore('foods').getAll()), wrap(tx.objectStore('meta').get('state'))]);
  return { foods, meta };
}
async function writeAll(d, foods, meta, replace) {
  const tx = d.transaction(['foods', 'meta'], 'readwrite');
  const s = tx.objectStore('foods');
  if (replace) s.clear();
  foods.forEach(f => s.put(f));
  tx.objectStore('meta').put(meta, 'state');
  await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error); });
}

// fs = { collection, getDocs, query, where, Timestamp } from firebase-firestore
export async function loadFoodLibrary(db, fs, { path = 'admin/global/foodItems', now = Date.now() } = {}) {
  const colRef = fs.collection(db, path);
  const fullFetch = async () => {
    const snap = await fs.getDocs(colRef);
    return snap.docs.map(d => ({ id: d.id, ...plain(d.data()) }));
  };
  let idb = null;
  try { idb = typeof indexedDB !== 'undefined' ? await open() : null; } catch { idb = null; }
  if (!idb) return { foods: await fullFetch(), source: 'network' };

  let cached = [], meta = null;
  try { ({ foods: cached, meta } = await readAll(idb)); } catch { cached = []; meta = null; }

  try {
    if (needsFullRefresh(meta, now)) {
      const foods = await fullFetch();
      await writeAll(idb, foods, { lastFullAt: now, lastSyncSeconds: maxSeconds(foods), count: foods.length }, true).catch(() => {});
      return { foods, source: 'full' };
    }
    const since = Math.max(0, (meta.lastSyncSeconds || 0) - SAFETY_SECONDS);
    const snap = await fs.getDocs(fs.query(colRef, fs.where('updatedAt', '>', fs.Timestamp.fromMillis(since * 1000))));
    const delta = snap.docs.map(d => ({ id: d.id, ...plain(d.data()) }));
    const foods = mergeFoods(cached, delta);
    await writeAll(idb, delta, { lastFullAt: meta.lastFullAt, lastSyncSeconds: Math.max(meta.lastSyncSeconds || 0, maxSeconds(delta)), count: foods.length }, false).catch(() => {});
    return { foods, source: 'cache+delta', deltaCount: delta.length };
  } catch (e) {
    // offline or query failed: use the cache if we have one, otherwise try the plain fetch
    if (cached.length) return { foods: cached, source: 'cache-only' };
    return { foods: await fullFetch(), source: 'network' };
  }
}

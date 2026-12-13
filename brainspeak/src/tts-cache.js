/**
 * Persistent IndexedDB Neural TTS Audio Cache (Zero-Dependency, Fail-Safe).
 * Stores Kokoro-82M / Neural MP3 Blobs keyed by deterministic voice text hash so custom Step 2 scripts
 * play in natural human voice even completely offline (subway / airplane mode) after first synthesis.
 */

const DB_NAME = "brainspeak_tts_cache_v1";
const DB_VERSION = 1;
const STORE_NAME = "clips";
const MAX_CACHED_CLIPS = 120;

let dbPromise = null;

function openDb() {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: "key" });
          store.createIndex("ts", "ts", { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

export async function getCachedTtsBlob(key) {
  const db = await openDb();
  if (!db || !key) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(String(key));
      req.onsuccess = () => resolve(req.result?.blob instanceof Blob ? req.result.blob : null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function pruneOldestIfNeeded(db) {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const countReq = store.count();
      countReq.onsuccess = () => {
        const excess = Number(countReq.result || 0) - MAX_CACHED_CLIPS;
        if (excess <= 0) {
          resolve();
          return;
        }
        let removed = 0;
        const idx = store.index("ts");
        const curReq = idx.openCursor();
        curReq.onsuccess = () => {
          const cur = curReq.result;
          if (!cur || removed >= excess) return;
          cur.delete();
          removed += 1;
          cur.continue();
        };
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function putCachedTtsBlob(key, blob, voice = "af_heart") {
  const db = await openDb();
  if (!db || !key || !(blob instanceof Blob) || blob.size <= 128) return false;
  const saved = await new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put({
        key: String(key),
        blob,
        voice: String(voice || "af_heart"),
        bytes: blob.size,
        ts: Date.now(),
      });
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
  if (saved) await pruneOldestIfNeeded(db);
  return saved;
}

export async function getTtsCacheStats() {
  const db = await openDb();
  if (!db) return { count: 0, bytes: 0 };
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const rows = Array.isArray(req.result) ? req.result : [];
        const bytes = rows.reduce((acc, r) => acc + Number(r?.bytes || r?.blob?.size || 0), 0);
        resolve({ count: rows.length, bytes });
      };
      req.onerror = () => resolve({ count: 0, bytes: 0 });
    } catch {
      resolve({ count: 0, bytes: 0 });
    }
  });
}

export async function clearTtsCache() {
  const db = await openDb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

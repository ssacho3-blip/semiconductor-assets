/* BrainDeck V2 — IndexedDB Media Offload Store (<= 450 LOC).
 * Offloads large Print Studio occlusion images (> 128 KB) out of localStorage so
 * 5 MB localStorage limits never cause silent QuotaExceededError data loss.
 */
(function () {
  "use strict";

  const DB_NAME = "braindeck_v2_media";
  const DB_VERSION = 1;
  const STORE_NAME = "images";
  const INLINE_THRESHOLD = 128 * 1024;
  let dbPromise = null;

  function isSupported() {
    return typeof window !== "undefined" && typeof window.indexedDB !== "undefined";
  }

  function _openDb() {
    if (!isSupported()) return Promise.reject(new Error("E_IDB_UNSUPPORTED"));
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      try {
        const req = window.indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME);
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => {
          dbPromise = null;
          reject(req.error || new Error("E_IDB_OPEN_FAILED"));
        };
      } catch (err) {
        dbPromise = null;
        reject(err);
      }
    });
    return dbPromise;
  }

  function putImage(key, dataUrl) {
    const k = String(key || "");
    const v = String(dataUrl || "");
    if (!k || !v) return Promise.resolve(false);
    return _openDb()
      .then(
        (db) =>
          new Promise((resolve) => {
            try {
              const tx = db.transaction(STORE_NAME, "readwrite");
              tx.objectStore(STORE_NAME).put(v, k);
              tx.oncomplete = () => resolve(true);
              tx.onerror = () => resolve(false);
              tx.onabort = () => resolve(false);
            } catch (_e) {
              resolve(false);
            }
          })
      )
      .catch(() => false);
  }

  function getImage(key) {
    const k = String(key || "");
    if (!k) return Promise.resolve(null);
    return _openDb()
      .then(
        (db) =>
          new Promise((resolve) => {
            try {
              const tx = db.transaction(STORE_NAME, "readonly");
              const req = tx.objectStore(STORE_NAME).get(k);
              req.onsuccess = () => resolve(typeof req.result === "string" ? req.result : null);
              req.onerror = () => resolve(null);
            } catch (_e) {
              resolve(null);
            }
          })
      )
      .catch(() => null);
  }

  function deleteImage(key) {
    const k = String(key || "");
    if (!k) return Promise.resolve(false);
    return _openDb()
      .then(
        (db) =>
          new Promise((resolve) => {
            try {
              const tx = db.transaction(STORE_NAME, "readwrite");
              tx.objectStore(STORE_NAME).delete(k);
              tx.oncomplete = () => resolve(true);
              tx.onerror = () => resolve(false);
            } catch (_e) {
              resolve(false);
            }
          })
      )
      .catch(() => false);
  }

  window.BrainDeckV2BlobStore = {
    INLINE_THRESHOLD,
    isSupported,
    putImage,
    getImage,
    deleteImage,
  };
})();

/* BrainDeck V2 — IndexedDB Media & State Persistence Store (<= 450 LOC).
 * DB v2 stores Print Studio occlusion images (`images`) and full library state (`kv_state`)
 * with monotonic revision tracking, Web Locks + BroadcastChannel sync, and fail-closed staged backups.
 */
(function () {
  "use strict";

  const DB_NAME = "braindeck_v2_media";
  const DB_VERSION = 2;
  const STORE_NAME = "images";
  const STATE_STORE = "kv_state";
  const INLINE_THRESHOLD = 128 * 1024;
  const STATE_LOCK_NAME = "bd_v2_state_mutex";
  const REV_CHANNEL_NAME = "bd_v2_revision";
  const SAFE_DATA_IMG_RE = /^data:image\//i;
  let dbPromise = null;
  let fallbackLockChain = Promise.resolve();
  let revChannel = null;
  let stageSeq = 0;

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
          if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
          if (!db.objectStoreNames.contains(STATE_STORE)) db.createObjectStore(STATE_STORE);
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => { dbPromise = null; reject(req.error || new Error("E_IDB_OPEN_FAILED")); };
      } catch (err) {
        dbPromise = null;
        reject(err);
      }
    });
    return dbPromise;
  }

  function withStateLock(taskFn) {
    if (typeof taskFn !== "function") return Promise.resolve(false);
    const nav = typeof navigator !== "undefined" ? navigator : null;
    if (nav && nav.locks && typeof nav.locks.request === "function") {
      return nav.locks.request(STATE_LOCK_NAME, { mode: "exclusive" }, () => Promise.resolve().then(taskFn));
    }
    const next = fallbackLockChain.then(() => Promise.resolve().then(taskFn));
    fallbackLockChain = next.catch(() => {});
    return next;
  }

  function _getRevChannel() {
    if (revChannel) return revChannel;
    if (typeof BroadcastChannel === "function") {
      try { revChannel = new BroadcastChannel(REV_CHANNEL_NAME); } catch (_e) { revChannel = null; }
    }
    return revChannel;
  }

  function notifyRevision(revMs, revSeq) {
    const ch = _getRevChannel();
    if (ch) {
      try { ch.postMessage({ type: "state_updated", revMs: Number(revMs) || Date.now(), revSeq: Number(revSeq) || 0 }); } catch (_e) {}
    }
  }

  function onExternalRevision(handler) {
    const ch = _getRevChannel();
    if (!ch || typeof handler !== "function") return () => {};
    const listener = (ev) => {
      if (ev && ev.data && ev.data.type === "state_updated") handler(ev.data);
    };
    ch.addEventListener("message", listener);
    return () => ch.removeEventListener("message", listener);
  }

  function putImage(key, dataUrl) {
    const k = String(key || "");
    const v = String(dataUrl || "");
    if (!k || !v) return Promise.resolve(false);
    return _openDb()
      .then((db) => new Promise((resolve) => {
        try {
          const tx = db.transaction(STORE_NAME, "readwrite");
          tx.objectStore(STORE_NAME).put(v, k);
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
          tx.onabort = () => resolve(false);
        } catch (_e) { resolve(false); }
      }))
      .catch(() => false);
  }

  function getImage(key) {
    const k = String(key || "");
    if (!k) return Promise.resolve(null);
    return _openDb()
      .then((db) => new Promise((resolve) => {
        try {
          const tx = db.transaction(STORE_NAME, "readonly");
          const req = tx.objectStore(STORE_NAME).get(k);
          req.onsuccess = () => resolve(typeof req.result === "string" ? req.result : null);
          req.onerror = () => resolve(null);
        } catch (_e) { resolve(null); }
      }))
      .catch(() => null);
  }

  function deleteImage(key) {
    const k = String(key || "");
    if (!k) return Promise.resolve(false);
    return _openDb()
      .then((db) => new Promise((resolve) => {
        try {
          const tx = db.transaction(STORE_NAME, "readwrite");
          tx.objectStore(STORE_NAME).delete(k);
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
        } catch (_e) { resolve(false); }
      }))
      .catch(() => false);
  }

  function putState(key, value, updatedAtMs) {
    const k = String(key || "");
    const v = String(value || "");
    const ts = Number.isFinite(updatedAtMs) && updatedAtMs > 0 ? Math.floor(updatedAtMs) : Date.now();
    if (!k) return Promise.resolve({ ok: false, revSeq: 0, updatedAtMs: 0 });
    return withStateLock(() =>
      _openDb()
        .then((db) => new Promise((resolve) => {
          try {
            const tx = db.transaction(STATE_STORE, "readwrite");
            const store = tx.objectStore(STATE_STORE);
            const getReq = store.get(k);
            let nextSeq = 1;
            getReq.onsuccess = () => {
              const prev = getReq.result;
              const prevSeq = prev && typeof prev.revSeq === "number" ? prev.revSeq : 0;
              const prevTs = prev && typeof prev.updatedAtMs === "number" ? prev.updatedAtMs : 0;
              nextSeq = prevSeq + 1;
              store.put({ value: v, updatedAtMs: Math.max(ts, prevTs + 1), revSeq: nextSeq }, k);
            };
            tx.oncomplete = () => { notifyRevision(ts, nextSeq); resolve({ ok: true, revSeq: nextSeq, updatedAtMs: ts }); };
            tx.onerror = () => resolve({ ok: false, revSeq: 0, updatedAtMs: 0 });
            tx.onabort = () => resolve({ ok: false, revSeq: 0, updatedAtMs: 0 });
          } catch (_e) { resolve({ ok: false, revSeq: 0, updatedAtMs: 0 }); }
        }))
        .catch(() => ({ ok: false, revSeq: 0, updatedAtMs: 0 }))
    );
  }

  function getStateRecord(key) {
    const k = String(key || "");
    if (!k) return Promise.resolve(null);
    return _openDb()
      .then((db) => new Promise((resolve) => {
        try {
          const tx = db.transaction(STATE_STORE, "readonly");
          const req = tx.objectStore(STATE_STORE).get(k);
          req.onsuccess = () => {
            const res = req.result;
            if (typeof res === "string") resolve({ value: res, updatedAtMs: 0, revSeq: 0 });
            else if (res && typeof res.value === "string") resolve({ value: res.value, updatedAtMs: Number(res.updatedAtMs) || 0, revSeq: Number(res.revSeq) || 0 });
            else resolve(null);
          };
          req.onerror = () => resolve(null);
        } catch (_e) { resolve(null); }
      }))
      .catch(() => null);
  }

  function getState(key) {
    return getStateRecord(key).then((rec) => (rec ? rec.value : null));
  }

  function selectNewerState(localRaw, localUpdatedAtMs, idbRecord) {
    const hasLocal = typeof localRaw === "string" && localRaw.trim().length > 0;
    const hasIdb = Boolean(idbRecord && typeof idbRecord.value === "string" && idbRecord.value.trim().length > 0);
    if (!hasLocal && !hasIdb) return { source: "none", value: null, updatedAtMs: 0 };
    if (!hasLocal) return { source: "idb", value: idbRecord.value, updatedAtMs: Number(idbRecord.updatedAtMs) || 0 };
    if (!hasIdb) return { source: "local", value: localRaw, updatedAtMs: Number(localUpdatedAtMs) || 0 };
    const lTs = Number.isFinite(localUpdatedAtMs) ? localUpdatedAtMs : 0;
    const iTs = Number.isFinite(idbRecord.updatedAtMs) ? idbRecord.updatedAtMs : 0;
    if (iTs > lTs) return { source: "idb", value: idbRecord.value, updatedAtMs: iTs };
    return { source: "local", value: localRaw, updatedAtMs: lTs };
  }

  function collectReferencedImageKeys(decks) {
    const keys = new Set();
    const list = Array.isArray(decks) ? decks : [];
    for (let i = 0; i < list.length; i += 1) {
      const cards = list[i] && Array.isArray(list[i].cards) ? list[i].cards : [];
      for (let j = 0; j < cards.length; j += 1) {
        const occ = cards[j] && cards[j].occlusion;
        if (occ && typeof occ.imageBlobKey === "string" && occ.imageBlobKey.trim()) {
          keys.add(occ.imageBlobKey.trim());
        }
      }
    }
    return Array.from(keys);
  }

  function exportMediaMap(keys) {
    const uniq = Array.from(new Set((Array.isArray(keys) ? keys : []).map((k) => String(k || "").trim()).filter(Boolean)));
    if (uniq.length === 0) return Promise.resolve({ ok: true, mediaBlobs: {}, missingKeys: [] });
    if (!isSupported()) return Promise.resolve({ ok: false, mediaBlobs: {}, missingKeys: uniq });
    return Promise.all(uniq.map((k) => getImage(k).then((val) => [k, val]))).then((pairs) => {
      const mediaBlobs = {};
      const missingKeys = [];
      for (let i = 0; i < pairs.length; i += 1) {
        const [k, v] = pairs[i];
        if (typeof v === "string" && SAFE_DATA_IMG_RE.test(v)) mediaBlobs[k] = v;
        else missingKeys.push(k);
      }
      return { ok: missingKeys.length === 0, mediaBlobs, missingKeys };
    });
  }

  function stageRemappedBackup(envelope, stagePrefix) {
    if (!envelope || !envelope.ok || typeof envelope.libraryJson !== "string") {
      return { ok: false, error_code: "E_CORRUPT_BACKUP", libraryJson: "", stagedMediaBlobs: {} };
    }
    try {
      const parsed = JSON.parse(envelope.libraryJson);
      stageSeq += 1;
      const nonce = Math.random().toString(36).slice(2, 8);
      const prefix = String(stagePrefix || `imp_${Date.now()}_${stageSeq}_${nonce}_`);
      const srcMedia = envelope.mediaBlobs && typeof envelope.mediaBlobs === "object" ? envelope.mediaBlobs : {};
      const keyMap = {};
      const stagedMediaBlobs = {};
      Object.entries(srcMedia).forEach(([origKey, dataUrl]) => {
        if (typeof origKey === "string" && origKey.trim() && typeof dataUrl === "string" && SAFE_DATA_IMG_RE.test(dataUrl)) {
          const clean = origKey.trim();
          const newKey = `${prefix}${clean}`;
          keyMap[clean] = newKey;
          stagedMediaBlobs[newKey] = dataUrl;
        }
      });
      const missingRefs = [];
      if (Array.isArray(parsed.decks)) {
        parsed.decks.forEach((d) => {
          if (!d || !Array.isArray(d.cards)) return;
          d.cards.forEach((c) => {
            const occ = c && c.occlusion;
            if (!occ || typeof occ.imageBlobKey !== "string" || !occ.imageBlobKey.trim()) return;
            const refKey = occ.imageBlobKey.trim();
            if (keyMap[refKey]) {
              occ.imageBlobKey = keyMap[refKey];
            } else if (!(typeof occ.imageSrc === "string" && SAFE_DATA_IMG_RE.test(occ.imageSrc))) {
              missingRefs.push(refKey);
            }
          });
        });
      }
      if (missingRefs.length > 0) {
        return { ok: false, error_code: "E_MISSING_BACKUP_MEDIA", missingKeys: missingRefs, libraryJson: "", stagedMediaBlobs: {} };
      }
      return { ok: true, libraryJson: JSON.stringify(parsed), stagedMediaBlobs };
    } catch (_e) {
      return { ok: false, error_code: "E_CORRUPT_BACKUP", libraryJson: "", stagedMediaBlobs: {} };
    }
  }

  function importMediaMap(mediaBlobs) {
    if (!mediaBlobs || typeof mediaBlobs !== "object") return Promise.resolve({ ok: true, writtenKeys: [] });
    const entries = Object.entries(mediaBlobs).filter(
      ([k, v]) => typeof k === "string" && k.trim() && typeof v === "string" && SAFE_DATA_IMG_RE.test(v)
    );
    if (entries.length === 0) return Promise.resolve({ ok: true, writtenKeys: [] });
    if (!isSupported()) return Promise.resolve({ ok: false, writtenKeys: [] });
    return Promise.all(entries.map(([k, v]) => putImage(k.trim(), v).then((ok) => [k.trim(), ok]))).then((res) => {
      const writtenKeys = res.filter(([, ok]) => ok).map(([k]) => k);
      if (writtenKeys.length !== entries.length) {
        return Promise.all(writtenKeys.map((k) => deleteImage(k))).then(() => ({ ok: false, writtenKeys: [] }));
      }
      return { ok: true, writtenKeys };
    });
  }

  function buildBackupEnvelope(libraryJson, mediaBlobs) {
    const parsed = JSON.parse(String(libraryJson || "{}"));
    const cleanMedia = {};
    if (mediaBlobs && typeof mediaBlobs === "object") {
      Object.entries(mediaBlobs).forEach(([k, v]) => {
        if (typeof k === "string" && k.trim() && typeof v === "string" && SAFE_DATA_IMG_RE.test(v)) {
          cleanMedia[k.trim()] = v;
        }
      });
    }
    if (Object.keys(cleanMedia).length > 0) parsed.mediaBlobs = cleanMedia;
    return JSON.stringify(parsed);
  }

  function parseBackupEnvelope(rawJson) {
    if (typeof rawJson !== "string" || !rawJson.trim()) {
      return { ok: false, error_code: "E_EMPTY_BACKUP", libraryJson: "", mediaBlobs: {} };
    }
    try {
      const parsed = JSON.parse(rawJson);
      if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.decks) || parsed.decks.length === 0) {
        return { ok: false, error_code: "E_CORRUPT_BACKUP", libraryJson: "", mediaBlobs: {} };
      }
      const mediaBlobs = {};
      if (parsed.mediaBlobs && typeof parsed.mediaBlobs === "object") {
        Object.entries(parsed.mediaBlobs).forEach(([k, v]) => {
          if (typeof k === "string" && k.trim() && typeof v === "string" && SAFE_DATA_IMG_RE.test(v)) {
            mediaBlobs[k.trim()] = v;
          }
        });
      }
      const libCopy = { ...parsed };
      delete libCopy.mediaBlobs;
      return { ok: true, libraryJson: JSON.stringify(libCopy), mediaBlobs };
    } catch (_e) {
      return { ok: false, error_code: "E_CORRUPT_BACKUP", libraryJson: "", mediaBlobs: {} };
    }
  }

  window.BrainDeckV2BlobStore = {
    DB_VERSION,
    INLINE_THRESHOLD,
    isSupported,
    withStateLock,
    notifyRevision,
    onExternalRevision,
    putImage,
    getImage,
    deleteImage,
    putState,
    getStateRecord,
    getState,
    selectNewerState,
    collectReferencedImageKeys,
    exportMediaMap,
    stageRemappedBackup,
    importMediaMap,
    buildBackupEnvelope,
    parseBackupEnvelope,
  };
})();

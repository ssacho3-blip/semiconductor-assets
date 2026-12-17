/**
 * BrainSpeak v3.0 Zero-Loss Audio Persistence & Append-Only Outbox (`attempt_id` Idempotency Key).
 *
 * Implements Contract #3 & Phase 4 Mobile/Foldable Resilience:
 * - Chunk-first IndexedDB storage (`audio_chunks`) before network upload
 * - Finalized WAV blob archive (`recordings`) for instant offline Report playback & Before/After
 * - Append-Only Outbox (`outbox` keyed by `attempt_id`)
 * - Web Locks (`navigator.locks`) single-flusher coordination + `BroadcastChannel` cross-tab sync
 * - Automatic interrupted-recording recovery across `visibilitychange` / `pagehide` / Fold transitions
 */

const DB_NAME = "brainspeak_v3_idb";
const DB_VERSION = 1;
const CHANNEL_NAME = "brainspeak_v3_sync";
const ACTIVE_ATTEMPT_KEY = "brainspeak_active_attempt_meta";

const memoryFallback = {
  chunks: new Map(),
  recordings: new Map(),
  outbox: new Map(),
};

let dbPromise = null;
let broadcastChan = null;
const channelListeners = new Set();

export function createAttemptId(prefix = "att") {
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 14)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${rand}`;
}

function openIdb() {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains("audio_chunks")) {
          const cs = db.createObjectStore("audio_chunks", { keyPath: "chunk_key" });
          cs.createIndex("by_attempt", "attempt_id", { unique: false });
        }
        if (!db.objectStoreNames.contains("recordings")) {
          const rs = db.createObjectStore("recordings", { keyPath: "attempt_id" });
          rs.createIndex("by_session_q", ["session_id", "question_no"], { unique: false });
        }
        if (!db.objectStoreNames.contains("outbox")) {
          const os = db.createObjectStore("outbox", { keyPath: "attempt_id" });
          os.createIndex("by_status", "status", { unique: false });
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

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error || new Error("IDB tx failed"));
    tx.onabort = () => reject(tx.error || new Error("IDB tx aborted"));
  });
}

export async function appendRecordingChunk(attemptId, seq, float32Samples, sampleRate) {
  if (!attemptId || !float32Samples || !float32Samples.length) return;
  const copy = new Float32Array(float32Samples);
  const record = {
    chunk_key: `${attemptId}:${String(seq).padStart(6, "0")}`,
    attempt_id: attemptId,
    seq,
    buffer: copy.buffer,
    sample_rate: sampleRate || 16000,
    saved_at_ms: Date.now(),
  };
  const db = await openIdb();
  if (!db) {
    memoryFallback.chunks.set(record.chunk_key, record);
    return;
  }
  const tx = db.transaction("audio_chunks", "readwrite");
  tx.objectStore("audio_chunks").put(record);
  await txDone(tx).catch(() => {
    memoryFallback.chunks.set(record.chunk_key, record);
  });
}

export async function readPersistedChunks(attemptId) {
  const memRows = [...memoryFallback.chunks.values()].filter((r) => r.attempt_id === attemptId);
  const db = await openIdb();
  if (!db) {
    return memRows
      .sort((a, b) => a.seq - b.seq)
      .map((r) => ({ samples: new Float32Array(r.buffer), sampleRate: r.sample_rate }));
  }
  const idbRows = await new Promise((resolve) => {
    try {
      const tx = db.transaction("audio_chunks", "readonly");
      const idx = tx.objectStore("audio_chunks").index("by_attempt");
      const req = idx.getAll(IDBKeyRange.only(attemptId));
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
  const bySeq = new Map();
  for (const r of memRows) bySeq.set(r.seq, r);
  for (const r of idbRows) bySeq.set(r.seq, r);
  return [...bySeq.values()]
    .sort((a, b) => a.seq - b.seq)
    .map((r) => ({ samples: new Float32Array(r.buffer), sampleRate: r.sample_rate }));
}

export async function clearPersistedChunks(attemptId) {
  for (const k of [...memoryFallback.chunks.keys()]) {
    if (k.startsWith(`${attemptId}:`)) memoryFallback.chunks.delete(k);
  }
  const db = await openIdb();
  if (!db) return;
  try {
    const tx = db.transaction("audio_chunks", "readwrite");
    const store = tx.objectStore("audio_chunks");
    const idx = store.index("by_attempt");
    const req = idx.getAllKeys(IDBKeyRange.only(attemptId));
    req.onsuccess = () => {
      for (const key of req.result || []) store.delete(key);
    };
    await txDone(tx);
  } catch {
    // Ignore cleanup race
  }
}

export async function saveFinalizedRecording({ attemptId, sessionId = "", questionNo = 0, wavBlob, durationSec = 0 }) {
  if (!attemptId || !wavBlob) return { persisted: false, reason: "INVALID_RECORDING_ARGS" };
  const rec = {
    attempt_id: attemptId,
    session_id: String(sessionId || ""),
    question_no: Number(questionNo || 0),
    wav_blob: wavBlob,
    duration_s: Number(durationSec || 0),
    saved_at_ms: Date.now(),
  };
  memoryFallback.recordings.set(attemptId, rec);
  const db = await openIdb();
  if (!db) return { persisted: false, reason: "IDB_UNAVAILABLE" };
  try {
    const tx = db.transaction("recordings", "readwrite");
    tx.objectStore("recordings").put(rec);
    await txDone(tx);
    // A-05: Evict in-memory blob once durably persisted to IndexedDB to prevent unbounded RAM growth
    memoryFallback.recordings.delete(attemptId);
    return { persisted: true };
  } catch (err) {
    return { persisted: false, reason: String(err?.message || "IDB_WRITE_FAILED") };
  }
}

export async function getLocalRecordingForQuestion(sessionId, questionNo) {
  const memMatches = [...memoryFallback.recordings.values()]
    .filter((r) => r.session_id === String(sessionId) && r.question_no === Number(questionNo))
    .sort((a, b) => (b.saved_at_ms - a.saved_at_ms) || String(b.attempt_id).localeCompare(String(a.attempt_id)));
  if (memMatches.length) return memMatches[0].wav_blob;
  const db = await openIdb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction("recordings", "readonly");
      const idx = tx.objectStore("recordings").index("by_session_q");
      const req = idx.getAll(IDBKeyRange.only([String(sessionId), Number(questionNo)]));
      req.onsuccess = () => {
        const list = (req.result || []).sort(
          (a, b) => (b.saved_at_ms - a.saved_at_ms) || String(b.attempt_id).localeCompare(String(a.attempt_id)),
        );
        resolve(list[0]?.wav_blob || null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function enqueueOutboxEntry(entry) {
  const item = {
    attempt_id: entry.attemptId,
    path: entry.path,
    profile_id: entry.profileId || "owner_dogfooding",
    fields: entry.fields || {},
    wav_blob: entry.wavBlob || null,
    target_origin: String(entry.targetOrigin || ""),
    status: "PENDING",
    retries: 0,
    created_at_ms: Date.now(),
  };
  memoryFallback.outbox.set(item.attempt_id, item);
  const db = await openIdb();
  if (!db) return item;
  try {
    const tx = db.transaction("outbox", "readwrite");
    tx.objectStore("outbox").put(item);
    await txDone(tx);
  } catch {
    // Fallback active
  }
  return item;
}

export async function markOutboxSynced(attemptId) {
  memoryFallback.outbox.delete(attemptId);
  const db = await openIdb();
  if (!db) return;
  try {
    const tx = db.transaction("outbox", "readwrite");
    tx.objectStore("outbox").delete(attemptId);
    await txDone(tx);
  } catch {
    // Ignore
  }
}

export async function listPendingOutboxEntries() {
  const merged = new Map();
  for (const memItem of memoryFallback.outbox.values()) {
    if (memItem.status === "PENDING") merged.set(memItem.attempt_id, memItem);
  }
  const db = await openIdb();
  if (db) {
    const idbRows = await new Promise((resolve) => {
      try {
        const tx = db.transaction("outbox", "readonly");
        const req = tx.objectStore("outbox").getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => resolve([]);
      } catch {
        resolve([]);
      }
    });
    for (const row of idbRows) {
      if (row.status === "PENDING") merged.set(row.attempt_id, row);
    }
  }
  return [...merged.values()].sort((a, b) => a.created_at_ms - b.created_at_ms);
}

export async function runWithOutboxWebLock(taskFn) {
  if (typeof navigator !== "undefined" && navigator.locks && typeof navigator.locks.request === "function") {
    return navigator.locks.request("brainspeak_v3_outbox_lock", { ifAvailable: true }, async (lock) => {
      if (!lock) return null;
      return taskFn();
    });
  }
  return taskFn();
}

export function initSyncChannel(onMessage) {
  if (typeof onMessage === "function") channelListeners.add(onMessage);
  if (!broadcastChan && typeof BroadcastChannel !== "undefined") {
    try {
      broadcastChan = new BroadcastChannel(CHANNEL_NAME);
      broadcastChan.onmessage = (ev) => {
        if (!ev?.data) return;
        channelListeners.forEach((fn) => {
          try { fn(ev.data); } catch { /* ignore */ }
        });
      };
    } catch {
      broadcastChan = null;
    }
  }
  return () => channelListeners.delete(onMessage);
}

export function broadcastSyncEvent(type, payload = {}) {
  try {
    broadcastChan?.postMessage({ type, payload, ts: Date.now() });
  } catch {
    // Ignore closed channel
  }
}

export function markActiveRecordingMeta(meta) {
  try {
    if (!meta) window.sessionStorage.removeItem(ACTIVE_ATTEMPT_KEY);
    else window.sessionStorage.setItem(ACTIVE_ATTEMPT_KEY, JSON.stringify(meta));
  } catch {
    // Ignore storage block
  }
}

export function readActiveRecordingMeta() {
  try {
    const raw = window.sessionStorage.getItem(ACTIVE_ATTEMPT_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

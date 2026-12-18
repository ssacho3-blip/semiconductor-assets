/**
 * 3-Tier Neural Voice Resolver for BrainSpeak V4.1+:
 *   Tier 1 (0ms Offline): Pre-baked Kokoro-82M Audio Sprite Pack (`./audio/v4_voice_sprites.json`)
 *   Tier 2 (0ms Offline): Persistent IndexedDB Neural MP3 Cache (`brainspeak_tts_cache_v1`)
 *   Tier 3 (Online/Home): Backend `/api/v1/tts/synthesize` (0-Quota Kokoro-82M / Edge Neural) -> cached to IDB
 *   Tier 4 (Fallback):    Returns null -> upgraded sentence-chunked Android Neural / OS Speech
 */

import { buildApiUrl, buildAuthHeaders, getApiBaseUrl, isStaticHostedOrigin } from "./api-client.js";
import { normalizeSpeechText } from "./script-schedule-viewmodel.js";
import { getCachedTtsBlob, putCachedTtsBlob } from "./tts-cache.js";

const SPRITE_INDEX_URL = "./audio/v4_voice_sprites.json";

let spriteIndexPromise = null;
let spriteIndexData = null;
let lastVoiceEngine = "not_played";

export function normalizeVoiceText(text) {
  return String(text || "")
    .trim()
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2014\u2013/]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Deterministic 64-bit dual-FNV1a hex key matching scripts/build_v4_voice_sprites.py bit-for-bit. */
export function hashVoiceText(text) {
  const norm = normalizeVoiceText(text);
  let h1 = 0x811c9dc5 >>> 0;
  let h2 = 0x9e3779b9 >>> 0;
  for (let i = 0; i < norm.length; i += 1) {
    const code = norm.charCodeAt(i);
    h1 = Math.imul((h1 ^ (code & 0xffff)) >>> 0, 0x01000193) >>> 0;
    h2 = Math.imul((h2 ^ ((code + 0x9e37) & 0xffff)) >>> 0, 0x01000193) >>> 0;
  }
  return `${h1.toString(16).padStart(8, "0")}${h2.toString(16).padStart(8, "0")}`;
}

export function setLastVoiceEngine(engine) {
  lastVoiceEngine = String(engine || "unknown");
}

export function getLastVoiceEngine() {
  return lastVoiceEngine;
}

export function getVoiceSpriteMeta() {
  if (!spriteIndexData) {
    return { loaded: false, clipCount: 0, spriteCount: 0, engine: "kokoro-82m-af_heart" };
  }
  return {
    loaded: true,
    clipCount: Number(spriteIndexData.clip_count || Object.keys(spriteIndexData.clips || {}).length),
    spriteCount: Array.isArray(spriteIndexData.sprites) ? spriteIndexData.sprites.length : 0,
    engine: String(spriteIndexData.engine || "kokoro-82m-af_heart"),
  };
}

export function lookupVoiceSpriteSync(text) {
  if (!spriteIndexData) return null;
  const key = hashVoiceText(text);
  const hit = spriteIndexData.clips?.[key];
  if (!Array.isArray(hit) || hit.length < 3) return null;
  const src = spriteIndexData.sprites?.[hit[0]];
  const startSec = Number(hit[1]);
  const endSec = Number(hit[2]);
  if (!src || !Number.isFinite(startSec) || !Number.isFinite(endSec) || endSec <= startSec) {
    return null;
  }
  return { src, startSec, endSec, key, kind: "sprite", engine: "kokoro_sprite" };
}

export function canResolveNeuralAsync() {
  if (typeof Audio !== "function" || typeof window === "undefined") return false;
  return typeof window.fetch === "function" || typeof indexedDB !== "undefined";
}

export async function loadVoiceSpriteIndex() {
  if (spriteIndexData) return spriteIndexData;
  if (typeof window === "undefined" || typeof window.fetch !== "function") return null;
  if (!spriteIndexPromise) {
    spriteIndexPromise = window.fetch(SPRITE_INDEX_URL)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && data.clips && Array.isArray(data.sprites)) {
          spriteIndexData = data;
          return data;
        }
        spriteIndexPromise = null;
        return null;
      })
      .catch(() => {
        spriteIndexPromise = null;
        return null;
      });
  }
  return spriteIndexPromise;
}

export async function lookupVoiceSprite(text) {
  const index = await loadVoiceSpriteIndex();
  if (!index) return null;
  const key = hashVoiceText(text);
  const hit = index.clips?.[key];
  if (!Array.isArray(hit) || hit.length < 3) return null;
  const src = index.sprites?.[hit[0]];
  const startSec = Number(hit[1]);
  const endSec = Number(hit[2]);
  if (!src || !Number.isFinite(startSec) || !Number.isFinite(endSec) || endSec <= startSec) {
    return null;
  }
  return { src, startSec, endSec, key };
}

function canUseBackendTts() {
  if (typeof window === "undefined" || typeof window.fetch !== "function") return false;
  if (isStaticHostedOrigin() && !getApiBaseUrl()) return false;
  return true;
}

async function fetchBackendNeuralBlob(text, key) {
  if (!canUseBackendTts()) return null;
  const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), 3800) : null;
  try {
    const res = await fetch(buildApiUrl("/api/v1/tts/synthesize"), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...buildAuthHeaders() },
      body: JSON.stringify({ text, rate: 1.0, voice: "en-US-JennyNeural" }),
      signal: ctrl?.signal,
    });
    if (!res.ok) return null;
    const meta = await res.json().catch(() => null);
    if (!meta || meta.status !== "ready" || !meta.audio_url) return null;
    const audioRes = await fetch(buildApiUrl(meta.audio_url), { headers: buildAuthHeaders(), signal: ctrl?.signal });
    if (!audioRes.ok) return null;
    const blob = await audioRes.blob();
    if (!blob || blob.size <= 128) return null;
    await putCachedTtsBlob(key, blob, meta.voice || "af_heart");
    return { kind: "blob", blob, engine: meta.mode === "edge_tts" ? "edge_neural" : "kokoro_api", key };
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function resolveNeuralAudio(text) {
  const clean = normalizeSpeechText(text);
  if (!clean) return null;

  // Tier 1: Pre-baked Kokoro-82M Audio Sprite (0ms, 100% offline)
  const sprite = await lookupVoiceSprite(clean);
  if (sprite) {
    return { kind: "sprite", ...sprite, engine: "kokoro_sprite" };
  }

  // Tier 2: Persistent IndexedDB Neural Cache (0ms, 100% offline after first synthesis)
  const key = hashVoiceText(clean);
  const cachedBlob = await getCachedTtsBlob(key);
  if (cachedBlob) {
    return { kind: "blob", blob: cachedBlob, engine: "neural_cache", key };
  }

  // Tier 3: Live Backend Kokoro-82M / Edge Neural TTS (auto-cached to IndexedDB)
  return fetchBackendNeuralBlob(clean, key);
}

/** Background warm-up of custom Step 2 script beats into IndexedDB while connected to backend (respects SILENT/cancel). */
export async function prewarmNeuralTexts(texts, shouldContinue = null) {
  if (!canUseBackendTts() || !Array.isArray(texts)) return 0;
  let warmed = 0;
  for (const raw of texts.slice(0, 8)) {
    if (typeof shouldContinue === "function" && !shouldContinue()) break;
    const clean = normalizeSpeechText(raw);
    if (!clean || clean.length < 4) continue;
    const sprite = await lookupVoiceSprite(clean);
    if (typeof shouldContinue === "function" && !shouldContinue()) break;
    if (sprite) continue;
    const key = hashVoiceText(clean);
    const existing = await getCachedTtsBlob(key);
    if (typeof shouldContinue === "function" && !shouldContinue()) break;
    if (existing) continue;
    const fetched = await fetchBackendNeuralBlob(clean, key);
    if (fetched) warmed += 1;
    else break;
  }
  return warmed;
}

/** Play a pre-baked Kokoro-82M audio sprite slice with verified seek + bounded stop timers. */
export function playNeuralSprite(resolved, safeRate, hooks) {
  const { isActive, setActiveAudio, clearActiveAudio, setCancel, clearCancel, onFallback, onDone } = hooks;
  let settled = false;
  let audio = null;
  let stallTimer = null;
  let stopTimer = null;
  let boundaryPoll = null;

  const cleanupTimers = () => {
    if (stallTimer) { clearTimeout(stallTimer); stallTimer = null; }
    if (stopTimer) { clearTimeout(stopTimer); stopTimer = null; }
    if (boundaryPoll) { clearInterval(boundaryPoll); boundaryPoll = null; }
  };
  const detach = () => {
    cleanupTimers();
    clearCancel(cancelThis);
    clearActiveAudio(audio);
    if (audio) {
      audio.onerror = audio.onended = audio.ontimeupdate = audio.onloadedmetadata = audio.onseeked = null;
      try { audio.pause(); } catch { /* ignore */ }
    }
  };
  const cancelThis = () => {
    settled = true;
    detach();
  };
  const fallback = () => {
    if (settled || !isActive()) { cleanupTimers(); return; }
    settled = true;
    detach();
    onFallback();
  };
  const finish = () => {
    if (settled || !isActive()) { cleanupTimers(); return; }
    settled = true;
    detach();
    if (onDone) onDone({ status: "ENDED", engine: resolved.engine });
  };

  setCancel(cancelThis);
  try {
    audio = new Audio(resolved.src);
    setActiveAudio(audio);
    audio.playbackRate = safeRate;
    const clipDurMs = Math.max(150, Math.round(((resolved.endSec - resolved.startSec) / safeRate) * 1000));
    audio.onerror = fallback;
    audio.onended = finish;
    const checkEnd = () => {
      if (settled || !isActive()) { detach(); return; }
      if (audio && audio.currentTime >= resolved.endSec - 0.02) finish();
    };
    audio.ontimeupdate = checkEnd;
    const beginAfterSeek = () => {
      if (settled || !isActive()) { detach(); return; }
      if (Math.abs(audio.currentTime - resolved.startSec) > 0.35) { fallback(); return; }
      audio.play().then(() => {
        if (stallTimer) { clearTimeout(stallTimer); stallTimer = null; }
        if (settled || !isActive()) { detach(); return; }
        setLastVoiceEngine(resolved.engine);
        boundaryPoll = setInterval(checkEnd, 35);
        stopTimer = setTimeout(finish, clipDurMs + 90);
      }).catch(fallback);
    };
    const seekAndPlay = () => {
      if (settled || !isActive()) { detach(); return; }
      try {
        if (Math.abs(audio.currentTime - resolved.startSec) <= 0.05) {
          beginAfterSeek();
        } else {
          audio.onseeked = () => { audio.onseeked = null; beginAfterSeek(); };
          audio.currentTime = resolved.startSec;
        }
      } catch {
        fallback();
      }
    };
    stallTimer = setTimeout(fallback, 4000);
    if (audio.readyState >= 1) seekAndPlay();
    else audio.onloadedmetadata = seekAndPlay;
  } catch {
    fallback();
  }
}

/** Play an IndexedDB or backend-synthesized neural MP3 Blob with deterministic cleanup. */
export function playNeuralBlobAudio(resolved, safeRate, hooks) {
  const { isActive, setActiveAudio, clearActiveAudio, setCancel, clearCancel, setBlobUrl, clearBlobUrl, onFallback, onDone } = hooks;
  let settled = false;
  let audio = null;
  let stallTimer = null;
  let url = null;

  const detach = () => {
    if (stallTimer) { clearTimeout(stallTimer); stallTimer = null; }
    clearCancel(cancelThis);
    clearActiveAudio(audio);
    if (audio) {
      audio.onerror = audio.onended = audio.onplaying = null;
      try { audio.pause(); } catch { /* ignore */ }
    }
    if (url) {
      try { URL.revokeObjectURL(url); } catch { /* ignore */ }
      clearBlobUrl(url);
      url = null;
    }
  };
  const cancelThis = () => {
    settled = true;
    detach();
  };
  const fallback = () => {
    if (settled || !isActive()) { detach(); return; }
    settled = true;
    detach();
    onFallback();
  };

  setCancel(cancelThis);
  try {
    url = URL.createObjectURL(resolved.blob);
    setBlobUrl(url);
    audio = new Audio(url);
    setActiveAudio(audio);
    audio.playbackRate = safeRate;
    audio.onplaying = () => {
      if (stallTimer) { clearTimeout(stallTimer); stallTimer = null; }
      if (!settled && isActive()) setLastVoiceEngine(resolved.engine);
    };
    audio.onended = () => {
      if (settled || !isActive()) { detach(); return; }
      settled = true;
      detach();
      if (onDone) onDone({ status: "ENDED", engine: resolved.engine });
    };
    audio.onerror = fallback;
    stallTimer = setTimeout(fallback, 4000);
    audio.play().catch(fallback);
  } catch {
    fallback();
  }
}

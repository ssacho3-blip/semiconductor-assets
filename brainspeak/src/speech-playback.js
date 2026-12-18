/**
 * 3-Tier Natural Neural Audio + Upgraded OS Speech Playback Engine (V4.1).
 *
 * Priority waterfall:
 *   1. Pre-baked Kokoro-82M Audio Sprites (`./audio/v4_voice_sprites.json` — 0ms, 100% offline)
 *   2. Persistent IndexedDB Neural MP3 Cache (`brainspeak_tts_cache_v1` — 0ms, 100% offline)
 *   3. Live Backend `/api/v1/tts/synthesize` (Kokoro-82M / Edge Neural -> cached to IDB)
 *   4. Natural sentence/clause-chunked Android Neural / Web Speech fallback
 *
 * Enforces monotonic `playbackEpoch` across all sync & async boundaries so cancelled audio NEVER resurrects.
 */

import { buildApiUrl, getApiBaseUrl, isNativeAndroidShell, isStaticHostedOrigin } from "./api-client.js";
import { normalizeSpeechText, splitRawSentences } from "./script-schedule-viewmodel.js";
import {
  canResolveNeuralAsync,
  getLastVoiceEngine,
  getVoiceSpriteMeta,
  loadVoiceSpriteIndex,
  lookupVoiceSpriteSync,
  playNeuralBlobAudio,
  playNeuralSprite,
  prewarmNeuralTexts,
  resolveNeuralAudio,
  setLastVoiceEngine,
} from "./neural-voice-player.js";

export { getLastVoiceEngine, getVoiceSpriteMeta, loadVoiceSpriteIndex, prewarmNeuralTexts };

let activeHtmlAudio = null;
let activeBlobUrl = null;
let activeSpriteCancel = null;
let activeChunkTimer = null;
let activeWatchdogTimer = null;
let activeNativeListener = null;
let activeNativeErrListener = null;
let playbackEpoch = 0;

function pickCleanEnglishVoice() {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return null;
  const voices = window.speechSynthesis.getVoices() || [];
  const enVoices = voices.filter((v) => v.lang?.startsWith("en"));
  const pool = enVoices.length ? enVoices : voices;
  const preferred = [
    "Ava (Enhanced)", "Samantha (Enhanced)", "Google US English",
    "Microsoft Aria", "Microsoft Jenny", "Aria", "Jenny", "Ava", "Samantha", "Allison", "Alex",
  ];
  for (const name of preferred) {
    const found = pool.find((v) => v.lang?.startsWith("en") && v.name?.includes(name));
    if (found) return found;
  }
  return pool.find((v) => v.lang === "en-US") || pool.find((v) => v.lang?.startsWith("en")) || null;
}

function revokeActiveBlobUrl() {
  if (activeBlobUrl) {
    try { URL.revokeObjectURL(activeBlobUrl); } catch { /* ignore */ }
    activeBlobUrl = null;
  }
}

export function stopActiveSpeech(options = {}) {
  playbackEpoch += 1;
  if (activeSpriteCancel) {
    const cancel = activeSpriteCancel;
    activeSpriteCancel = null;
    try { cancel(); } catch { /* ignore */ }
  }
  if (activeChunkTimer) { clearTimeout(activeChunkTimer); activeChunkTimer = null; }
  if (activeWatchdogTimer) { clearTimeout(activeWatchdogTimer); activeWatchdogTimer = null; }
  if (activeNativeListener && typeof window !== "undefined" && typeof window.removeEventListener === "function") {
    window.removeEventListener("brainspeak:native-tts-done", activeNativeListener);
    activeNativeListener = null;
  }
  if (activeNativeErrListener && typeof window !== "undefined" && typeof window.removeEventListener === "function") {
    window.removeEventListener("brainspeak:native-tts-error", activeNativeErrListener);
    activeNativeErrListener = null;
  }
  const audio = activeHtmlAudio;
  activeHtmlAudio = null;
  if (audio) {
    audio.onerror = audio.onended = audio.ontimeupdate = audio.onloadedmetadata = audio.onseeked = audio.onplaying = null;
    try { audio.pause(); audio.removeAttribute("src"); audio.load(); } catch { /* ignore */ }
  }
  revokeActiveBlobUrl();
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    try { window.speechSynthesis.cancel(); } catch { /* ignore */ }
  }
  if (isNativeAndroidShell() && !options.skipNativeFlush) {
    try {
      if (typeof window.BrainSpeakNative.stopSpeak === "function") window.BrainSpeakNative.stopSpeak();
      else if (typeof window.BrainSpeakNative.speak === "function") window.BrainSpeakNative.speak("", 1.0);
    } catch { /* ignore */ }
  }
}

/**
 * Natural sentence/clause chunking: splits at sentence punctuation (. ! ? ;) first, then commas,
 * and falls back to word count cap (12 words on legacy APK 310; 40 words on APK 400+ with UtteranceProgressListener).
 */
export function splitForAndroidChunks(text, maxWords = 12) {
  const clean = normalizeSpeechText(text);
  if (!clean) return [];
  const clauses = splitRawSentences(clean)
    .flatMap((s) => s.split(/(?<=;)\s+/))
    .flatMap((s) => (s.split(/\s+/).length > maxWords ? s.split(/(?<=,)\s+/) : [s]))
    .map((s) => s.trim())
    .filter(Boolean);
  const chunks = [];
  for (const clause of clauses) {
    const words = clause.split(/\s+/);
    if (words.length <= maxWords) {
      chunks.push(clause);
    } else {
      for (let i = 0; i < words.length; i += maxWords) {
        chunks.push(words.slice(i, i + maxWords).join(" "));
      }
    }
  }
  return chunks;
}

function speakOsWithEpoch(text, rate, onDone, epoch) {
  const safeRate = Number.isFinite(rate) ? Math.max(0.6, Math.min(1.4, rate)) : 1.0;
  const cleanText = normalizeSpeechText(text);
  if (epoch !== playbackEpoch) return;

  if (isNativeAndroidShell() && typeof window.BrainSpeakNative.speak === "function") {
    try {
      if (typeof window.BrainSpeakNative.isTtsReady === "function" && !window.BrainSpeakNative.isTtsReady()) {
        if (onDone) setTimeout(() => { if (epoch === playbackEpoch) onDone({ status: "FAILED" }); }, 0);
        return;
      }
      const hasSpeakWithId = typeof window.BrainSpeakNative.speakWithId === "function";
      const hasNativeEvents =
        hasSpeakWithId &&
        typeof window.BrainSpeakNative.stopSpeak === "function" &&
        typeof window.addEventListener === "function";
      const chunks = splitForAndroidChunks(cleanText, hasSpeakWithId ? 40 : 12);
      setLastVoiceEngine(hasSpeakWithId ? "android_neural_tts" : "android_tts");

      const clearNativeListeners = () => {
        if (activeNativeListener && typeof window.removeEventListener === "function") {
          window.removeEventListener("brainspeak:native-tts-done", activeNativeListener);
          activeNativeListener = null;
        }
        if (activeNativeErrListener && typeof window.removeEventListener === "function") {
          window.removeEventListener("brainspeak:native-tts-error", activeNativeErrListener);
          activeNativeErrListener = null;
        }
      };

      const speakChunkAt = (idx) => {
        if (epoch !== playbackEpoch) return;
        if (idx >= chunks.length) {
          clearNativeListeners();
          if (onDone) onDone({ status: hasNativeEvents ? "ENDED" : "ESTIMATED", engine: getLastVoiceEngine() });
          return;
        }
        const chunk = chunks[idx];
        const estMs = Math.min(36000, Math.max(2000, Math.round((chunk.length * 85) / safeRate)));
        const expectedUtteranceId = `bs_e${epoch}_c${idx}`;
        if (hasNativeEvents) {
          clearNativeListeners();
          activeNativeListener = (ev) => {
            const detailId = typeof ev?.detail?.utteranceId === "string" ? ev.detail.utteranceId : "";
            if (!detailId || detailId !== expectedUtteranceId) return;
            if (activeChunkTimer) { clearTimeout(activeChunkTimer); activeChunkTimer = null; }
            clearNativeListeners();
            if (epoch === playbackEpoch) speakChunkAt(idx + 1);
          };
          activeNativeErrListener = (ev) => {
            const detailId = typeof ev?.detail?.utteranceId === "string" ? ev.detail.utteranceId : "";
            if (!detailId || detailId !== expectedUtteranceId) return;
            if (activeChunkTimer) { clearTimeout(activeChunkTimer); activeChunkTimer = null; }
            clearNativeListeners();
            if (epoch === playbackEpoch && onDone) onDone({ status: "FAILED" });
          };
          window.addEventListener("brainspeak:native-tts-done", activeNativeListener);
          window.addEventListener("brainspeak:native-tts-error", activeNativeErrListener);
        }
        if (hasSpeakWithId) window.BrainSpeakNative.speakWithId(chunk, safeRate, expectedUtteranceId);
        else window.BrainSpeakNative.speak(chunk, safeRate);
        activeChunkTimer = setTimeout(() => {
          activeChunkTimer = null;
          clearNativeListeners();
          if (hasNativeEvents) {
            if (epoch === playbackEpoch && onDone) onDone({ status: "TIMEOUT" });
          } else {
            speakChunkAt(idx + 1);
          }
        }, hasNativeEvents ? Math.min(45000, estMs + 6000) : estMs);
      };
      speakChunkAt(0);
      return;
    } catch { /* fallback to web speech */ }
  }

  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    if (onDone) setTimeout(() => { if (epoch === playbackEpoch) onDone({ status: "FAILED" }); }, 250);
    return;
  }
  setLastVoiceEngine("web_speech");
  let finished = false;
  const finishOnce = (status = "ENDED") => {
    if (finished || epoch !== playbackEpoch) return;
    finished = true;
    if (activeWatchdogTimer) { clearTimeout(activeWatchdogTimer); activeWatchdogTimer = null; }
    if (status === "TIMEOUT") {
      try { window.speechSynthesis.cancel(); } catch { /* ignore */ }
    }
    if (onDone) onDone({ status, engine: "web_speech" });
  };
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(cleanText);
    utter.lang = "en-US";
    utter.rate = safeRate;
    const voice = pickCleanEnglishVoice();
    if (voice) utter.voice = voice;
    const durationMs = Math.min(35000, Math.max(4000, Math.round((cleanText.length * 95) / safeRate)));
    utter.onstart = () => {
      if (finished || epoch !== playbackEpoch) return;
      if (activeWatchdogTimer) clearTimeout(activeWatchdogTimer);
      activeWatchdogTimer = setTimeout(() => finishOnce("TIMEOUT"), durationMs);
    };
    utter.onend = () => finishOnce("ENDED");
    utter.onerror = () => finishOnce("FAILED");
    window.speechSynthesis.speak(utter);
    const hasVoices = (window.speechSynthesis.getVoices() || []).length > 0;
    const startupMs = hasVoices ? Math.max(3500, durationMs) : 600;
    activeWatchdogTimer = setTimeout(() => finishOnce("TIMEOUT"), startupMs);
  } catch {
    finishOnce("FAILED");
  }
}

function makeNeuralHooks(fallbackText, safeRate, onDone, epoch) {
  return {
    isActive: () => epoch === playbackEpoch,
    setActiveAudio: (audio) => { activeHtmlAudio = audio; },
    clearActiveAudio: (audio) => { if (activeHtmlAudio === audio) activeHtmlAudio = null; },
    setCancel: (fn) => { activeSpriteCancel = fn; },
    clearCancel: (fn) => { if (activeSpriteCancel === fn) activeSpriteCancel = null; },
    setBlobUrl: (url) => { activeBlobUrl = url; },
    clearBlobUrl: (url) => { if (activeBlobUrl === url) activeBlobUrl = null; },
    onFallback: () => speakOsWithEpoch(fallbackText, safeRate, onDone, epoch),
    onDone,
  };
}

function speakWithEpoch(text, rate, onDone, epoch) {
  const safeRate = Number.isFinite(rate) ? Math.max(0.6, Math.min(1.4, rate)) : 1.0;
  const cleanText = String(text || "").trim();
  if (epoch !== playbackEpoch) return;
  if (typeof window !== "undefined" && window.__bsFastPromptTts === true) {
    if (onDone) setTimeout(() => { if (epoch === playbackEpoch) onDone({ status: "ENDED", engine: "fast_test" }); }, 60);
    return;
  }
  const syncSprite = typeof Audio === "function" ? lookupVoiceSpriteSync(cleanText) : null;
  if (syncSprite) {
    playNeuralSprite(syncSprite, safeRate, makeNeuralHooks(cleanText, safeRate, onDone, epoch));
    return;
  }
  if (!canResolveNeuralAsync()) {
    speakOsWithEpoch(cleanText, safeRate, onDone, epoch);
    return;
  }
  resolveNeuralAudio(cleanText)
    .then((resolved) => {
      if (epoch !== playbackEpoch) return;
      const hooks = makeNeuralHooks(cleanText, safeRate, onDone, epoch);
      if (resolved?.kind === "sprite") playNeuralSprite(resolved, safeRate, hooks);
      else if (resolved?.kind === "blob") playNeuralBlobAudio(resolved, safeRate, hooks);
      else speakOsWithEpoch(cleanText, safeRate, onDone, epoch);
    })
    .catch(() => {
      if (epoch === playbackEpoch) speakOsWithEpoch(cleanText, safeRate, onDone, epoch);
    });
}

export function speakEnglishText(text, rate = 1.0, onDone = null) {
  // P1-01: Flush native Android TTS whenever the next playback may resolve to Sprite/Blob or async
  const syncNativeOnly = !canResolveNeuralAsync() && isNativeAndroidShell();
  stopActiveSpeech({ skipNativeFlush: syncNativeOnly });
  speakWithEpoch(text, rate, onDone, playbackEpoch);
}

export function playAudioUrlOrSpeak(audioUrl, fallbackText, rate = 1.0, onDone = null) {
  stopActiveSpeech();
  const epoch = playbackEpoch;
  if (typeof window !== "undefined" && window.__bsFastPromptTts === true) {
    if (onDone) setTimeout(() => { if (epoch === playbackEpoch) onDone({ status: "ENDED" }); }, 60);
    return;
  }
  if (!audioUrl) {
    speakWithEpoch(fallbackText, rate, onDone, epoch);
    return;
  }
  let settled = false;
  let audio = null;
  let stallTimer = null;
  const clearStall = () => { if (stallTimer) { clearTimeout(stallTimer); stallTimer = null; } };
  const fallback = () => {
    clearStall();
    if (settled || epoch !== playbackEpoch) return;
    settled = true;
    if (activeHtmlAudio === audio) activeHtmlAudio = null;
    if (audio) {
      audio.onerror = null;
      audio.onended = null;
      try { audio.pause(); } catch { /* ignore */ }
    }
    speakWithEpoch(fallbackText, rate, onDone, epoch);
  };
  try {
    audio = new Audio(buildApiUrl(audioUrl));
    activeHtmlAudio = audio;
    audio.playbackRate = Number.isFinite(rate) ? Math.max(0.6, Math.min(1.4, rate)) : 1.0;
    audio.onplaying = () => { clearStall(); setLastVoiceEngine("static_mp3"); };
    audio.onended = () => {
      clearStall();
      if (settled || epoch !== playbackEpoch) return;
      settled = true;
      if (activeHtmlAudio === audio) activeHtmlAudio = null;
      if (onDone) onDone({ status: "ENDED", engine: "static_mp3" });
    };
    audio.onerror = fallback;
    stallTimer = setTimeout(fallback, 4500);
    audio.play().catch(fallback);
  } catch {
    fallback();
  }
}

const BUNDLED_OFFLINE_AUDIO_KEYS = new Set([
  "q01_intro", "q01_intro_daily", "q01_intro_interests", "q01_intro_neighborhood",
  "fast10_q1_survey_desc", "fast10_q2_unexpected_past", "fast10_q3_roleplay_q12",
]);

export function playStaticKeyOrSpeak(itemKey, fallbackText, rate = 1.0, onDone = null) {
  const key = String(itemKey || "").trim().toLowerCase();
  if (isStaticHostedOrigin() && !getApiBaseUrl()) {
    if (key && BUNDLED_OFFLINE_AUDIO_KEYS.has(key)) {
      playAudioUrlOrSpeak(`./audio/${encodeURIComponent(key)}.mp3`, fallbackText, rate, onDone);
      return;
    }
    speakEnglishText(fallbackText, rate, onDone);
    return;
  }
  const url = key ? `/api/v1/audio/static/${encodeURIComponent(key)}` : null;
  playAudioUrlOrSpeak(url, fallbackText, rate, onDone);
}

export function playIsolatedWord(wordText, rate = 0.9) {
  const cleaned = String(wordText || "").replace(/^[^A-Za-z0-9']+|[^A-Za-z0-9']+$/g, "");
  if (!cleaned) return;
  speakEnglishText(cleaned, rate);
}

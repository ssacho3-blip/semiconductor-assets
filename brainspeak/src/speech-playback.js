/**
 * Native Neural Audio + OS SpeechSynthesis Playback Helpers (v3.1).
 * Plays pre-synthesized Kokoro-82M static MP3 clips first and falls back cleanly to OS speech offline.
 * Enforces monotonic `playbackEpoch` so cancelled/superseded audio NEVER resurrects TTS or stale callbacks.
 */

import { buildApiUrl, getApiBaseUrl, isNativeAndroidShell, isStaticHostedOrigin } from "./api-client.js";

let activeHtmlAudio = null;
let activeChunkTimer = null;
let activeWatchdogTimer = null;
let activeNativeListener = null;
let activeNativeErrListener = null;
let playbackEpoch = 0;

function pickCleanEnglishVoice() {
  if (!("speechSynthesis" in window)) return null;
  const voices = window.speechSynthesis.getVoices() || [];
  const localEn = voices.filter((v) => v.lang?.startsWith("en") && v.localService);
  const pool = localEn.length ? localEn : voices;
  const preferred = ["Samantha", "Google US English", "Jenny", "Aria", "Ava", "Allison", "Alex"];
  for (const name of preferred) {
    const found = pool.find((v) => v.lang?.startsWith("en") && v.name?.includes(name));
    if (found) return found;
  }
  return pool.find((v) => v.lang === "en-US") || pool.find((v) => v.lang?.startsWith("en")) || null;
}

export function stopActiveSpeech(options = {}) {
  playbackEpoch += 1;
  if (activeChunkTimer) {
    clearTimeout(activeChunkTimer);
    activeChunkTimer = null;
  }
  if (activeWatchdogTimer) {
    clearTimeout(activeWatchdogTimer);
    activeWatchdogTimer = null;
  }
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
    audio.onerror = null;
    audio.onended = null;
    try {
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    } catch { /* ignore */ }
  }
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    try { window.speechSynthesis.cancel(); } catch { /* ignore */ }
  }
  if (isNativeAndroidShell() && !options.skipNativeFlush) {
    try {
      if (typeof window.BrainSpeakNative.stopSpeak === "function") {
        window.BrainSpeakNative.stopSpeak();
      } else if (typeof window.BrainSpeakNative.speak === "function") {
        // APK 310/320 compatibility: empty string triggers TextToSpeech.QUEUE_FLUSH to halt active speech immediately.
        window.BrainSpeakNative.speak("", 1.0);
      }
    } catch { /* ignore */ }
  }
}

function splitForAndroidChunks(text, maxWords = 12) {
  const clean = String(text || "").replace(/\s*\/\s*/g, ", ").trim();
  if (!clean) return [];
  const words = clean.split(/\s+/);
  if (words.length <= maxWords) return [clean];
  const chunks = [];
  for (let i = 0; i < words.length; i += maxWords) {
    chunks.push(words.slice(i, i + maxWords).join(" "));
  }
  return chunks;
}

function speakWithEpoch(text, rate, onDone, epoch) {
  const safeRate = Number.isFinite(rate) ? Math.max(0.6, Math.min(1.4, rate)) : 1.0;
  const cleanText = String(text || "").trim();
  if (epoch !== playbackEpoch) return;
  if (typeof window !== "undefined" && window.__bsFastPromptTts === true) {
    if (onDone) setTimeout(() => { if (epoch === playbackEpoch) onDone(); }, 60);
    return;
  }
  if (isNativeAndroidShell() && typeof window.BrainSpeakNative.speak === "function") {
    try {
      // P1-04: Respect APK 400 TTS readiness; fail explicitly if engine is not ready
      if (typeof window.BrainSpeakNative.isTtsReady === "function" && !window.BrainSpeakNative.isTtsReady()) {
        if (onDone) setTimeout(() => { if (epoch === playbackEpoch) onDone({ status: "FAILED" }); }, 0);
        return;
      }
      const chunks = splitForAndroidChunks(cleanText, 12);
      const hasNativeEvents = typeof window.BrainSpeakNative.stopSpeak === "function" && typeof window.addEventListener === "function";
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
          if (onDone) onDone({ status: hasNativeEvents ? "ENDED" : "ESTIMATED" });
          return;
        }
        const chunk = chunks[idx];
        const estMs = Math.min(7200, Math.max(1200, Math.round((chunk.length * 62) / safeRate)));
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
        if (typeof window.BrainSpeakNative.speakWithId === "function") {
          window.BrainSpeakNative.speakWithId(chunk, safeRate, expectedUtteranceId);
        } else {
          window.BrainSpeakNative.speak(chunk, safeRate);
        }
        activeChunkTimer = setTimeout(() => {
          activeChunkTimer = null;
          clearNativeListeners();
          if (hasNativeEvents) {
            if (epoch === playbackEpoch && onDone) onDone({ status: "TIMEOUT" });
          } else {
            speakChunkAt(idx + 1);
          }
        }, hasNativeEvents ? estMs + 3000 : estMs);
      };
      speakChunkAt(0);
      return;
    } catch { /* fallback */ }
  }
  if (!("speechSynthesis" in window)) {
    if (onDone) setTimeout(() => { if (epoch === playbackEpoch) onDone({ status: "FAILED" }); }, 250);
    return;
  }
  let finished = false;
  const finishOnce = (status = "ENDED") => {
    if (finished || epoch !== playbackEpoch) return;
    finished = true;
    if (activeWatchdogTimer) { clearTimeout(activeWatchdogTimer); activeWatchdogTimer = null; }
    if (status === "TIMEOUT") {
      try { window.speechSynthesis.cancel(); } catch { /* ignore */ }
    }
    if (onDone) onDone({ status });
  };
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(cleanText);
    utter.lang = "en-US";
    utter.rate = safeRate;
    const voice = pickCleanEnglishVoice();
    if (voice) utter.voice = voice;
    utter.onend = () => finishOnce("ENDED");
    utter.onerror = () => finishOnce("FAILED");
    window.speechSynthesis.speak(utter);
    const hasVoices = (window.speechSynthesis.getVoices() || []).length > 0;
    const watchdogMs = hasVoices ? Math.min(18000, Math.max(3200, cleanText.length * 80)) : 350;
    activeWatchdogTimer = setTimeout(() => finishOnce("TIMEOUT"), watchdogMs);
  } catch {
    finishOnce("FAILED");
  }
}

export function speakEnglishText(text, rate = 1.0, onDone = null) {
  stopActiveSpeech({ skipNativeFlush: true });
  speakWithEpoch(text, rate, onDone, playbackEpoch);
}

export function playAudioUrlOrSpeak(audioUrl, fallbackText, rate = 1.0, onDone = null) {
  stopActiveSpeech();
  const epoch = playbackEpoch;
  if (typeof window !== "undefined" && window.__bsFastPromptTts === true) {
    if (onDone) setTimeout(() => { if (epoch === playbackEpoch) onDone(); }, 60);
    return;
  }
  if (!audioUrl) {
    speakWithEpoch(fallbackText, rate, onDone, epoch);
    return;
  }
  let settled = false;
  let audio = null;
  let stallTimer = null;
  const clearStall = () => {
    if (stallTimer) {
      clearTimeout(stallTimer);
      stallTimer = null;
    }
  };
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
    audio.onplaying = clearStall;
    audio.onended = () => {
      clearStall();
      if (settled || epoch !== playbackEpoch) return;
      settled = true;
      if (activeHtmlAudio === audio) activeHtmlAudio = null;
      if (onDone) onDone();
    };
    audio.onerror = fallback;
    stallTimer = setTimeout(fallback, 4500);
    audio.play().catch(fallback);
  } catch {
    fallback();
  }
}

const BUNDLED_OFFLINE_AUDIO_KEYS = new Set([
  "q01_intro",
  "q01_intro_daily",
  "q01_intro_interests",
  "q01_intro_neighborhood",
  "fast10_q1_survey_desc",
  "fast10_q2_unexpected_past",
  "fast10_q3_roleplay_q12",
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

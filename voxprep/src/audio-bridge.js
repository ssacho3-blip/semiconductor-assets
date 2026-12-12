/**
 * Browser / macOS WKWebView / Android WebView Audio & Canvas Bridge (v2.1.1 Clean Audio Hardened).
 *
 * Audio hygiene:
 * - Explicit echoCancellation + noiseSuppression + autoGainControl + mono capture
 * - Soft-envelope beep (zero DC pop/click)
 * - Low-pass filtered brownian ambient hall noise (never harsh raw white noise)
 * - DC-offset removal + 16kHz Mono linear resampling before PCM16 WAV encoding (optimal for Whisper & DSP)
 * - High-quality en-US voice selector + text-length-proportional watchdog + TTS cancel before mic start
 */

import { mapHallNoiseGain } from "./voxprep-viewmodel.js";
import { buildApiUrl, isNativeAndroidShell } from "./api-client.js";

const WORKLET_MODULE_URL = new URL("./recorder-worklet.js", import.meta.url).href;
const TARGET_WAV_SAMPLE_RATE = 16000;

export function downsampleAndCleanMono(samples, srcRate, dstRate = TARGET_WAV_SAMPLE_RATE) {
  if (!samples || !samples.length) return new Float32Array(0);
  // 1. Remove DC offset to eliminate start/end click/pop noise
  let sum = 0;
  for (let i = 0; i < samples.length; i += 1) sum += samples[i];
  const mean = sum / samples.length;
  const cleaned = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i += 1) {
    cleaned[i] = Math.max(-1, Math.min(1, samples[i] - mean));
  }
  if (!srcRate || srcRate <= dstRate) return cleaned;

  // 2. Anti-aliased box-filter downsample to 16kHz mono
  const ratio = srcRate / dstRate;
  const outLen = Math.max(1, Math.floor(cleaned.length / ratio));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i += 1) {
    const start = Math.floor(i * ratio);
    const end = Math.min(cleaned.length, Math.floor((i + 1) * ratio));
    let acc = 0;
    const count = Math.max(1, end - start);
    for (let j = start; j < end; j += 1) acc += cleaned[j];
    out[i] = acc / count;
  }
  return out;
}

export function encodeWavPcm16(samples, sampleRate) {
  const mono16k = downsampleAndCleanMono(samples, sampleRate, TARGET_WAV_SAMPLE_RATE);
  const outRate = sampleRate > TARGET_WAV_SAMPLE_RATE ? TARGET_WAV_SAMPLE_RATE : sampleRate;
  const buffer = new ArrayBuffer(44 + mono16k.length * 2);
  const view = new DataView(buffer);
  const writeStr = (off, s) => {
    for (let i = 0; i < s.length; i += 1) view.setUint8(off + i, s.charCodeAt(i));
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + mono16k.length * 2, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, outRate, true);
  view.setUint32(28, outRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, mono16k.length * 2, true);
  let offset = 44;
  for (let i = 0; i < mono16k.length; i += 1) {
    const s = Math.max(-1, Math.min(1, mono16k[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }
  return new Blob([view], { type: "audio/wav" });
}

export function mergeFloat32Chunks(chunks) {
  const total = chunks.reduce((acc, c) => acc + c.length, 0);
  const merged = new Float32Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.length;
  }
  return merged;
}

export function drawWaveformCanvas(canvas, peaks) {
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!peaks || !peaks.length) return;
  const barW = canvas.width / peaks.length;
  ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || "#1d4ed8";
  peaks.forEach((p, idx) => {
    const h = Math.max(2, p * (canvas.height - 10));
    ctx.fillRect(idx * barW + 1, (canvas.height - h) / 2, Math.max(2, barW - 2), h);
  });
}

export function drawDualShadowCanvas(canvas, refPeaks, userPeaks) {
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const w = canvas.width;
  const h = canvas.height;
  const half = h / 2;
  ctx.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue("--border").trim() || "#94a3b8";
  ctx.beginPath();
  ctx.moveTo(0, half);
  ctx.lineTo(w, half);
  ctx.stroke();

  const drawLayer = (peaks, yBase, color, flip) => {
    if (!peaks || !peaks.length) return;
    const bw = w / peaks.length;
    ctx.fillStyle = color;
    peaks.forEach((p, i) => {
      const bh = Math.max(2, p * (half - 6));
      const y = flip ? yBase + 2 : yBase - bh - 2;
      ctx.fillRect(i * bw + 1, y, Math.max(2, bw - 2), bh);
    });
  };
  drawLayer(refPeaks, half, "#2563eb", false);
  drawLayer(userPeaks, half, "#0f766e", true);
}

export function playBeep(freq = 660, durMs = 110) {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const now = ctx.currentTime;
    const durSec = Math.max(0.06, durMs / 1000);
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, now);
    // Soft attack & release envelope prevents click/pop noise
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.045, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durSec);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + durSec + 0.02);
    setTimeout(() => { ctx.close().catch(() => {}); }, Math.round((durSec + 0.12) * 1000));
  } catch {
    // Ignore autoplay restriction
  }
}

function pickCleanEnglishVoice() {
  if (!("speechSynthesis" in window)) return null;
  const voices = window.speechSynthesis.getVoices() || [];
  const preferred = ["Samantha", "Google US English", "Jenny", "Aria", "Ava", "Allison", "Alex"];
  for (const name of preferred) {
    const found = voices.find((v) => v.lang?.startsWith("en") && v.name?.includes(name));
    if (found) return found;
  }
  return voices.find((v) => v.lang === "en-US") || voices.find((v) => v.lang?.startsWith("en")) || null;
}

export function speakEnglishText(text, rate = 1.0, onDone = null) {
  const safeRate = Number.isFinite(rate) ? Math.max(0.6, Math.min(1.4, rate)) : 1.0;
  const cleanText = String(text || "").trim();
  if (isNativeAndroidShell() && typeof window.VoxPrepNative.speak === "function") {
    try {
      window.VoxPrepNative.speak(cleanText, safeRate);
      if (onDone) setTimeout(onDone, Math.min(8000, Math.max(1200, cleanText.length * 60)));
      return;
    } catch { /* fallback */ }
  }
  if (!("speechSynthesis" in window)) {
    if (onDone) setTimeout(onDone, 300);
    return;
  }
  let finished = false;
  const finishOnce = () => {
    if (finished) return;
    finished = true;
    if (onDone) onDone();
  };
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(cleanText);
    utter.lang = "en-US";
    utter.rate = safeRate;
    const voice = pickCleanEnglishVoice();
    if (voice) utter.voice = voice;
    utter.onend = finishOnce;
    utter.onerror = finishOnce;
    window.speechSynthesis.speak(utter);
    // Watchdog scaled to text length so long prompts are never cut off prematurely
    // (In headless Playwright where speechSynthesis never fires onend, cap at 1200ms when voices are empty)
    const hasVoices = (window.speechSynthesis.getVoices() || []).length > 0;
    const watchdogMs = hasVoices ? Math.min(18000, Math.max(3500, cleanText.length * 85)) : 800;
    setTimeout(finishOnce, watchdogMs);
  } catch {
    finishOnce();
  }
}

export function playAudioUrlOrSpeak(audioUrl, fallbackText, rate = 1.0) {
  if (audioUrl) {
    const audio = new Audio(buildApiUrl(audioUrl));
    audio.play().catch(() => speakEnglishText(fallbackText, rate));
    return;
  }
  speakEnglishText(fallbackText, rate);
}

export class MicrophoneRecorder {
  constructor() {
    this.isRecording = false;
    this.audioCtx = null;
    this.stream = null;
    this.workletNode = null;
    this.silentSink = null;
    this.noiseNode = null;
    this.chunks = [];
    this.sampleRate = 16000;
    this.startedAt = 0;
  }

  async start({ hallNoisePercent = 0, onPeakChunk = null } = {}) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error("마이크 권한 또는 미디어 API를 사용할 수 없습니다.");
    }
    // Always stop active TTS before opening microphone to prevent echo/HFP audio distortion
    if ("speechSynthesis" in window) {
      try { window.speechSynthesis.cancel(); } catch { /* ignore */ }
    }
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
      },
    });
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    this.audioCtx = new AudioCtx();
    if (this.audioCtx.state === "suspended") await this.audioCtx.resume();
    this.sampleRate = this.audioCtx.sampleRate;
    const src = this.audioCtx.createMediaStreamSource(this.stream);
    this.chunks = [];
    this.startedAt = Date.now();

    if (this.audioCtx.audioWorklet) {
      await this.audioCtx.audioWorklet.addModule(WORKLET_MODULE_URL);
      this.workletNode = new AudioWorkletNode(this.audioCtx, "voxprep-recorder-processor");
      this.workletNode.port.onmessage = (ev) => {
        const samples = ev.data;
        if (!this.isRecording || !samples) return;
        this.chunks.push(samples);
        if (onPeakChunk) onPeakChunk(samples);
      };
      // Route to zero-gain sink so WebKit/Chromium keeps worklet clock smooth without microphone loopback!
      this.silentSink = this.audioCtx.createGain();
      this.silentSink.gain.value = 0.0;
      src.connect(this.workletNode);
      this.workletNode.connect(this.silentSink);
      this.silentSink.connect(this.audioCtx.destination);
    }

    // Soft low-pass brownian hall ambience (ONLY when user explicitly selects >0%)
    const noiseGainVal = mapHallNoiseGain(hallNoisePercent) * 0.4;
    if (noiseGainVal > 0) {
      const len = this.sampleRate * 3;
      const buf = this.audioCtx.createBuffer(1, len, this.sampleRate);
      const data = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i += 1) {
        const white = Math.random() * 2 - 1;
        last = (last + 0.02 * white) / 1.02;
        data[i] = last * 2.0;
      }
      const noise = this.audioCtx.createBufferSource();
      noise.buffer = buf;
      noise.loop = true;
      const lpf = this.audioCtx.createBiquadFilter();
      lpf.type = "lowpass";
      lpf.frequency.value = 520;
      const g = this.audioCtx.createGain();
      g.gain.setValueAtTime(0.0001, this.audioCtx.currentTime);
      g.gain.linearRampToValueAtTime(noiseGainVal, this.audioCtx.currentTime + 0.4);
      noise.connect(lpf);
      lpf.connect(g);
      g.connect(this.audioCtx.destination);
      noise.start();
      this.noiseNode = noise;
    }
    this.isRecording = true;
  }

  stop() {
    this.isRecording = false;
    const durSec = this.startedAt ? Math.max(0.5, (Date.now() - this.startedAt) / 1000) : 0;
    try {
      this.workletNode?.disconnect();
      this.silentSink?.disconnect();
      this.noiseNode?.stop();
      this.stream?.getTracks().forEach((t) => t.stop());
      this.audioCtx?.close();
    } catch {
      // Ignore cleanup errors
    }
    let wavBlob = null;
    if (this.chunks.length) {
      const merged = mergeFloat32Chunks(this.chunks);
      wavBlob = encodeWavPcm16(merged, this.sampleRate);
    }
    this.chunks = [];
    return { wavBlob, durationSec: durSec };
  }
}

export function startSpeechDictation(onTranscript, onStatus) {
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRec) {
    if (onStatus) onStatus("로컬 Whisper 전사 대기");
    return null;
  }
  try {
    const rec = new SpeechRec();
    rec.lang = "en-US";
    rec.continuous = true;
    rec.interimResults = true;
    let finalBuf = "";
    rec.onresult = (ev) => {
      let interim = "";
      for (let i = ev.resultIndex; i < ev.results.length; i += 1) {
        const txt = ev.results[i][0].transcript;
        if (ev.results[i].isFinal) finalBuf += `${txt} `;
        else interim += txt;
      }
      onTranscript(`${finalBuf}${interim}`.trim());
    };
    rec.onend = () => {
      if (onStatus) onStatus("STT 대기");
    };
    rec.start();
    if (onStatus) onStatus("실시간 STT 인식 중");
    return rec;
  } catch {
    if (onStatus) onStatus("로컬 Whisper 전사 대기");
    return null;
  }
}

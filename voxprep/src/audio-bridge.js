/**
 * Browser / macOS WKWebView / Android WebView Audio & Canvas Bridge.
 * Handles AudioWorklet WAV recording, SpeechRecognition, hall-noise mixer, dual waveform canvas, and TTS.
 */

import { mapHallNoiseGain } from "./voxprep-viewmodel.js";
import { buildApiUrl, isNativeAndroidShell } from "./api-client.js";

const WORKLET_MODULE_URL = new URL("./recorder-worklet.js", import.meta.url).href;

export function encodeWavPcm16(samples, sampleRate) {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const writeStr = (off, s) => {
    for (let i = 0; i < s.length; i += 1) view.setUint8(off + i, s.charCodeAt(i));
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, samples.length * 2, true);
  let offset = 44;
  for (let i = 0; i < samples.length; i += 1) {
    const s = Math.max(-1, Math.min(1, samples[i]));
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

export function playBeep(freq = 880, durMs = 130) {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = freq;
    gain.gain.value = 0.08;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    setTimeout(() => {
      osc.stop();
      ctx.close();
    }, durMs);
  } catch {
    // Ignore autoplay restriction
  }
}

export function speakEnglishText(text, rate = 1.0, onDone = null) {
  const safeRate = Number.isFinite(rate) ? Math.max(0.6, Math.min(1.5, rate)) : 1.0;
  // Prefer Android native TTS bridge when running inside Android WebViewShell
  if (isNativeAndroidShell() && typeof window.VoxPrepNative.speak === "function") {
    try {
      window.VoxPrepNative.speak(String(text || ""), safeRate);
      if (onDone) setTimeout(onDone, Math.min(3000, Math.max(400, String(text).length * 25)));
      return;
    } catch {
      // Fallback to Web Speech API
    }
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
    const utter = new SpeechSynthesisUtterance(String(text || ""));
    utter.lang = "en-US";
    utter.rate = safeRate;
    utter.onend = finishOnce;
    utter.onerror = finishOnce;
    window.speechSynthesis.speak(utter);
    setTimeout(finishOnce, 1800);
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
    this.noiseNode = null;
    this.chunks = [];
    this.sampleRate = 16000;
    this.startedAt = 0;
  }

  async start({ hallNoisePercent = 0, onPeakChunk = null } = {}) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error("마이크 권한 또는 미디어 API를 사용할 수 없습니다.");
    }
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    this.audioCtx = new AudioCtx();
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
      src.connect(this.workletNode);
    }

    const noiseGainVal = mapHallNoiseGain(hallNoisePercent);
    if (noiseGainVal > 0) {
      const buf = this.audioCtx.createBuffer(1, this.sampleRate * 2, this.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < data.length; i += 1) data[i] = (Math.random() * 2 - 1) * 0.5;
      const noise = this.audioCtx.createBufferSource();
      noise.buffer = buf;
      noise.loop = true;
      const g = this.audioCtx.createGain();
      g.gain.value = noiseGainVal;
      noise.connect(g);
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
    if (onStatus) onStatus("STT 미지원 (텍스트 직접 입력)");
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
    if (onStatus) onStatus("STT 시작 실패");
    return null;
  }
}

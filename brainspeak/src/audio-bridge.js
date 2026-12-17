/**
 * Browser / macOS WKWebView / Android WebView Audio, IDB Chunk Persistence & Canvas Bridge (v3.0).
 *
 * Strict CSP & Audio Hygiene:
 * - Static `recorder-worklet.js` (zero blob: AudioWorklet URLs)
 * - Chunk-first persistence into IndexedDB (`appendRecordingChunk`) BEFORE upload (Zero Loss)
 * - Real-time RMS level ring callback (`0..1`) for EVA portrait ring
 * - Per-word isolated playback & speed-controlled audio (`0.85x / 1.0x / 1.15x`)
 * - Background/visibility recovery via persisted IDB chunks
 */

import { mapHallNoiseGain } from "./brainspeak-viewmodel.js";
import {
  playAudioUrlOrSpeak,
  playIsolatedWord,
  playStaticKeyOrSpeak,
  speakEnglishText,
  stopActiveSpeech,
} from "./speech-playback.js";
export {
  playAudioUrlOrSpeak,
  playIsolatedWord,
  playStaticKeyOrSpeak,
  speakEnglishText,
  stopActiveSpeech,
};
import {
  appendRecordingChunk,
  clearPersistedChunks,
  createAttemptId,
  markActiveRecordingMeta,
  readActiveRecordingMeta,
  readPersistedChunks,
  saveFinalizedRecording,
} from "./idb-outbox.js";

const WORKLET_MODULE_URL = new URL("./recorder-worklet.js", import.meta.url).href;
const TARGET_WAV_SAMPLE_RATE = 16000;

export function downsampleAndCleanMono(samples, srcRate, dstRate = TARGET_WAV_SAMPLE_RATE) {
  if (!samples || !samples.length) return new Float32Array(0);
  let sum = 0;
  for (let i = 0; i < samples.length; i += 1) sum += samples[i];
  const mean = sum / samples.length;
  const cleaned = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i += 1) {
    cleaned[i] = Math.max(-1, Math.min(1, samples[i] - mean));
  }
  if (!srcRate || srcRate <= dstRate) return cleaned;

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
  ctx.fillStyle = "rgba(148, 163, 184, 0.28)";
  ctx.fillRect(0, Math.floor(canvas.height / 2), canvas.width, 1);
  if (!peaks || !peaks.length) return;
  const barW = canvas.width / peaks.length;
  ctx.fillStyle = "#38bdf8";
  peaks.forEach((p, idx) => {
    const h = Math.max(3, p * (canvas.height - 8));
    ctx.fillRect(idx * barW + 1, (canvas.height - h) / 2, Math.max(2, barW - 2), h);
  });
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

export async function recoverInterruptedRecordingIfAny() {
  const meta = readActiveRecordingMeta();
  if (!meta?.attemptId) return null;
  const chunks = await readPersistedChunks(meta.attemptId);
  markActiveRecordingMeta(null);
  if (!chunks.length) return null;
  const sampleRate = chunks[0].sampleRate || TARGET_WAV_SAMPLE_RATE;
  const merged = mergeFloat32Chunks(chunks.map((c) => c.samples));
  const durationSec = Math.max(0.5, merged.length / sampleRate);
  const wavBlob = encodeWavPcm16(merged, sampleRate);
  const saved = await saveFinalizedRecording({
    attemptId: meta.attemptId,
    sessionId: meta.sessionId || "",
    questionNo: meta.questionNo || 0,
    wavBlob,
    durationSec,
  });
  if (saved?.persisted) {
    await clearPersistedChunks(meta.attemptId);
  }
  return { ...meta, wavBlob, durationSec, persisted: Boolean(saved?.persisted) };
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
    this.pendingPersistSamples = [];
    this.persistQueue = Promise.resolve();
    this.persistEnabled = true;
    this.chunkSeq = 0;
    this.attemptId = null;
    this.meta = null;
    this.sampleRate = TARGET_WAV_SAMPLE_RATE;
    this.startedAt = 0;
    this.syntheticActive = false;
    this._starting = false;
  }

  _teardownMedia() {
    try { this.workletNode?.disconnect(); } catch { /* ignore */ }
    try { this.silentSink?.disconnect(); } catch { /* ignore */ }
    try { this.noiseNode?.stop(); } catch { /* ignore */ }
    try { this.stream?.getTracks().forEach((t) => t.stop()); } catch { /* ignore */ }
    try { this.audioCtx?.close(); } catch { /* ignore */ }
    this.workletNode = null;
    this.silentSink = null;
    this.noiseNode = null;
    this.stream = null;
    this.audioCtx = null;
    try { if (!window?.__bsActiveExamRunning) window?.BrainSpeakNative?.setKeepScreenOn?.(false); } catch { /* ignore */ }
  }

  async start({
    attemptId = null,
    sessionId = "",
    questionNo = 0,
    hallNoisePercent = 0,
    persist = true,
    onPeakChunk = null,
    onAudioLevel = null,
  } = {}) {
    if (this._starting || this.isRecording) return this.attemptId;
    this._starting = true;
    try {
    stopActiveSpeech();
    this.persistEnabled = Boolean(persist);
    this.attemptId = attemptId || createAttemptId("rec");
    this.meta = { attemptId: this.attemptId, sessionId, questionNo };
    this.chunks = [];
    this.pendingPersistSamples = [];
    this.persistQueue = Promise.resolve();
    this.chunkSeq = 0;
    this.startedAt = Date.now();
    if (this.persistEnabled) markActiveRecordingMeta(this.meta);

    if (typeof window !== "undefined" && typeof window.__bsTestVoiceProvider === "function") {
      this.isRecording = true;
      this.syntheticActive = true;
      if (onAudioLevel) onAudioLevel(0.65);
      return this.attemptId;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error("마이크 권한 또는 미디어 API를 사용할 수 없습니다.");
    }
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
    });
    try {
      const audioTrack = this.stream.getAudioTracks?.()[0];
      if (audioTrack) {
        audioTrack.onended = () => {
          if (!this.isRecording) return;
          this.isRecording = false;
          this._teardownMedia();
          if (typeof window !== "undefined") {
            window.dispatchEvent(new CustomEvent("brainspeak:mic-interrupted", { detail: { reason: "track_ended" } }));
          }
        };
      }
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.audioCtx = new AudioCtx();
      if (this.audioCtx.state === "suspended") await this.audioCtx.resume();
      this.audioCtx.onstatechange = () => {
        if (this.isRecording && this.audioCtx?.state === "suspended") {
          this.audioCtx.resume().catch(() => {});
        }
      };
      try { window?.BrainSpeakNative?.setKeepScreenOn?.(true); } catch { /* ignore */ }
      this.sampleRate = this.audioCtx.sampleRate;
      const src = this.audioCtx.createMediaStreamSource(this.stream);
      if (!this.audioCtx.audioWorklet) throw new Error("이 브라우저는 AudioWorklet 음성 녹음을 지원하지 않습니다.");
      await this.audioCtx.audioWorklet.addModule(WORKLET_MODULE_URL);
      this.workletNode = new AudioWorkletNode(this.audioCtx, "brainspeak-recorder-processor");
      this.workletNode.port.onmessage = (ev) => {
        const samples = ev.data;
        if (!this.isRecording || !samples) return;
        this.chunks.push(samples);
        if (this.persistEnabled) {
          this.pendingPersistSamples.push(samples);
          if (this.pendingPersistSamples.length >= 12) {
            const batched = mergeFloat32Chunks(this.pendingPersistSamples);
            this.pendingPersistSamples = [];
            const seq = (this.chunkSeq += 1);
            const attId = this.attemptId;
            const sr = this.sampleRate;
            this.persistQueue = this.persistQueue.then(() =>
              appendRecordingChunk(attId, seq, batched, sr).catch(() => {}),
            );
          }
        }
        if (onPeakChunk) onPeakChunk(samples);
        if (onAudioLevel) {
          let sumSq = 0;
          for (let i = 0; i < samples.length; i += 1) sumSq += samples[i] * samples[i];
          const rms = Math.sqrt(sumSq / samples.length);
          onAudioLevel(Math.min(1, rms * 5.5));
        }
      };
      this.silentSink = this.audioCtx.createGain();
      this.silentSink.gain.value = 0.0;
      src.connect(this.workletNode);
      this.workletNode.connect(this.silentSink);
      this.silentSink.connect(this.audioCtx.destination);
    } catch (initErr) {
      this._teardownMedia();
      throw initErr;
    }

    const noiseGainVal = mapHallNoiseGain(hallNoisePercent) * 0.4;
    if (noiseGainVal > 0) {
      const len = this.sampleRate * 3;
      const buf = this.audioCtx.createBuffer(1, len, this.sampleRate);
      const data = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i += 1) {
        last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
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
    return this.attemptId;
    } finally {
      this._starting = false;
    }
  }

  async stop() {
    this.isRecording = false;
    const durSec = this.startedAt ? Math.max(0.5, (Date.now() - this.startedAt) / 1000) : 0;
    const curAttempt = this.attemptId;
    const curMeta = this.meta || {};

    if (this.syntheticActive && typeof window !== "undefined" && typeof window.__bsTestVoiceProvider === "function") {
      markActiveRecordingMeta(null);
      this.syntheticActive = false;
      const provided = await window.__bsTestVoiceProvider(curMeta);
      const wavBlob = provided?.wavBlob || null;
      const finalDur = provided?.durationSec || durSec || 8.0;
      if (this.persistEnabled && wavBlob && curAttempt) {
        await saveFinalizedRecording({
          attemptId: curAttempt,
          sessionId: curMeta.sessionId || "",
          questionNo: curMeta.questionNo || 0,
          wavBlob,
          durationSec: finalDur,
        });
      }
      return {
        attemptId: curAttempt,
        wavBlob,
        durationSec: finalDur,
        syntheticTranscript: provided?.transcript || "",
      };
    }

    this._teardownMedia();
    let wavBlob = null;
    if (this.chunks.length) {
      const merged = mergeFloat32Chunks(this.chunks);
      wavBlob = encodeWavPcm16(merged, this.sampleRate);
      if (this.persistEnabled && curAttempt) {
        await this.persistQueue.catch(() => {});
        if (this.pendingPersistSamples.length) {
          const tail = mergeFloat32Chunks(this.pendingPersistSamples);
          this.pendingPersistSamples = [];
          await appendRecordingChunk(curAttempt, (this.chunkSeq += 1), tail, this.sampleRate).catch(() => {});
        }
        const saved = await saveFinalizedRecording({
          attemptId: curAttempt,
          sessionId: curMeta.sessionId || "",
          questionNo: curMeta.questionNo || 0,
          wavBlob,
          durationSec: durSec,
        });
        if (saved?.persisted) {
          await clearPersistedChunks(curAttempt);
          markActiveRecordingMeta(null);
        }
      } else if (this.persistEnabled) {
        markActiveRecordingMeta(null);
      }
    } else if (this.persistEnabled) {
      markActiveRecordingMeta(null);
    }
    this.chunks = [];
    this.pendingPersistSamples = [];
    return { attemptId: curAttempt, wavBlob, durationSec: durSec, syntheticTranscript: "" };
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
    rec.onend = () => { if (onStatus) onStatus("STT 대기"); };
    rec.start();
    if (onStatus) onStatus("음성 인식 중");
    return rec;
  } catch {
    if (onStatus) onStatus("로컬 Whisper 전사 대기");
    return null;
  }
}

/**
 * Destination 4: Honest Fluency & Shadowing Lab (`쉐도잉`) —
 * - Speed-controlled audio (`0.85x / 1.0x / 1.15x`)
 * - Clickable per-word isolation playback (`playIsolatedWord`)
 * - Honest Whisper word-timestamp fluency metrics (`WPM`, `>1s pauses`, `filler count`, `word match %` diff)
 * - ZERO synthetic word-length bell-curve reference waveform or fake DTW rhythm score
 * - Explicit `GOP = UNAVAILABLE` disclosure + Minimal Pairs & Native Fillers
 */

import { $, apiForm, apiJson, escapeHtml, getSilentCommuteMode, showToast } from "./api-client.js";
import {
  MicrophoneRecorder,
  drawWaveformCanvas,
  playAudioUrlOrSpeak,
  playIsolatedWord,
  playStaticKeyOrSpeak,
  startSpeechDictation,
} from "./audio-bridge.js";
import { renderInlineDiffHtml } from "./report-view.js";

const SHADOW_SENTENCE_DECK = [
  {
    label: "IM2 · 집 안식처 묘사",
    text: "I'm quite satisfied with my cozy apartment, especially my study room which feels like my personal sanctuary after a long day.",
  },
  {
    label: "IM3 · 저녁 조깅 재충전",
    text: "Going for an evening jog along the river really helps me unwind and recharge my batteries.",
  },
  {
    label: "IH · 돌발 열차 지연 해결",
    text: "At first I panicked a little when the express train stopped, so I ended up taking a shuttle bus.",
  },
  {
    label: "IH · Q12 약속 연기 제안",
    text: "I hate to do this, but I'm feeling under the weather today, so could we take a rain check for Friday?",
  },
  {
    label: "AL · 돌발 사고 성찰 마무리",
    text: "We missed our morning ferry, but all things considered, it turned out to be a blessing in disguise.",
  },
];

function fmtContract(m, unit = "") {
  if (!m || m.status !== "MEASURED" || m.value === null || m.value === undefined) return "UNAVAILABLE";
  return `${m.value}${unit}`;
}

export function initShadowLabView({ getProfileId, onActivityChanged }) {
  let currentPrep = null;
  let liveSpeechText = "";
  const shadowRecorder = new MicrophoneRecorder();
  let speechRec = null;

  function selectedSentence() {
    const idx = Number($("shadowPromptSelect")?.value || 0);
    return SHADOW_SENTENCE_DECK[idx]?.text || SHADOW_SENTENCE_DECK[0].text;
  }

  function speedFactor() {
    const raw = $("shadowSpeedSelect")?.value || "+0%";
    if (raw === "-15%") return 0.85;
    if (raw === "+15%") return 1.15;
    return 1.0;
  }

  async function prepareCurrentSentence() {
    const text = selectedSentence();
    const speedRate = $("shadowSpeedSelect")?.value || "+0%";
    try {
      currentPrep = await apiJson(
        "/api/v1/drills/shadowing",
        { method: "POST", body: JSON.stringify({ text, speed_rate: speedRate }) },
        getProfileId(),
      );
      const tokens = currentPrep.word_tokens || [];
      const tokenBox = $("shadowWordTokens");
      if (tokenBox) {
        tokenBox.innerHTML = tokens
          .map(
            (t) => `<button type="button" class="word-chip ${t.stressed ? "stressed" : ""}" data-iso-word="${escapeHtml(t.clean_word || t.word)}">${escapeHtml(t.word)}</button>`,
          )
          .join("");
        tokenBox.querySelectorAll("[data-iso-word]").forEach((btn) => {
          btn.addEventListener("click", () => playIsolatedWord(btn.dataset.isoWord, speedFactor()));
        });
      }
      drawWaveformCanvas($("shadowUserCanvas"), []);
      syncSilentShadowButton();
    } catch (err) {
      showToast(`쉐도잉 문장 준비 실패: ${err.message}`, "crit");
    }
  }

  function syncSilentShadowButton() {
    const btn = $("shadowRecordBtn");
    if (!btn || shadowRecorder.isRecording) return;
    btn.textContent = getSilentCommuteMode() ? "무음 속으로 쉐도잉 완료 체크" : "내 음성 녹음 · 일치율 측정";
  }

  async function loadPhonemesAndFillers() {
    try {
      const data = await apiJson("/api/v1/drills/phoneme-pairs", {}, getProfileId());
      if ($("shadowGopNotice") && data.gop_disclosure_ko) {
        $("shadowGopNotice").textContent = `GOP 상태: ${data.gop_engine_status} — ${data.gop_disclosure_ko}`;
      }
      if ($("minimalPairList")) {
        $("minimalPairList").innerHTML = (data.minimal_pairs || [])
          .map(
            (m) => `<div class="pattern-card">
              <div class="inline-meta justify-between">
                <strong>${escapeHtml(m.contrast_label)} (${escapeHtml(m.phoneme_pair)})</strong>
                <button type="button" class="btn btn-quiet" data-mp-key="${escapeHtml(m.pair_id)}" data-mp-speak="${escapeHtml(m.drill_sentence_en)}">예문 듣기</button>
              </div>
              <div class="mono text-muted-sm">${escapeHtml(m.word_a)} ${escapeHtml(m.ipa_a)} vs ${escapeHtml(m.word_b)} ${escapeHtml(m.ipa_b)}</div>
              <div class="text-muted-sm">${escapeHtml(m.mouth_tip_ko)}</div>
            </div>`,
          )
          .join("");
      }
      if ($("fillerReactionList")) {
        $("fillerReactionList").innerHTML = (data.fillers_and_reactions || [])
          .map(
            (f) => `<div class="pattern-card">
              <div class="inline-meta justify-between">
                <span class="tag tag-good">${escapeHtml(f.kind)}</span>
                <button type="button" class="btn btn-quiet" data-mp-key="${escapeHtml(f.item_id)}" data-mp-speak="${escapeHtml(f.usage_example_en)}">억양 듣기</button>
              </div>
              <strong>${escapeHtml(f.phrase_en)}</strong>
              <div class="text-muted-sm">${escapeHtml(f.meaning_ko)} — "${escapeHtml(f.usage_example_en)}"</div>
            </div>`,
          )
          .join("");
      }
      document.querySelectorAll("[data-mp-speak]").forEach((b) => {
        b.addEventListener("click", () => playStaticKeyOrSpeak(b.dataset.mpKey, b.dataset.mpSpeak, 0.94));
      });
    } catch {
      // Offline core fallback handles gracefully
    }
  }

  const sel = $("shadowPromptSelect");
  if (sel) {
    sel.innerHTML = SHADOW_SENTENCE_DECK.map((it, i) => `<option value="${i}">${escapeHtml(it.label)}</option>`).join("");
    sel.addEventListener("change", prepareCurrentSentence);
  }
  $("shadowSpeedSelect")?.addEventListener("change", prepareCurrentSentence);

  $("shadowPlayNativeBtn")?.addEventListener("click", () => {
    playAudioUrlOrSpeak(currentPrep?.audio_url, selectedSentence(), speedFactor());
  });

  $("shadowRecordBtn")?.addEventListener("click", async () => {
    if (getSilentCommuteMode()) {
      playAudioUrlOrSpeak(currentPrep?.audio_url, selectedSentence(), speedFactor());
      await apiJson("/api/v1/progress/record", { method: "POST", body: JSON.stringify({ profile_id: getProfileId(), sentences_delta: 1 }) }, getProfileId());
      if ($("shadowCompareOutput")) {
        $("shadowCompareOutput").innerHTML = `<div class="notice-banner">지하철 무음 모드: 원어민 리듬에 맞춰 속으로 쉐도잉 1회가 기록되었습니다 (음성 지표 UNAVAILABLE).</div>`;
      }
      onActivityChanged?.();
      return;
    }

    if (shadowRecorder.isRecording) {
      const stopped = await shadowRecorder.stop();
      try { speechRec?.stop(); } catch { /* ignore */ }
      syncSilentShadowButton();
      if (!stopped.wavBlob) return;
      const fd = new FormData();
      fd.append("text", selectedSentence());
      fd.append("transcript", stopped.syntheticTranscript || liveSpeechText);
      fd.append("audio", stopped.wavBlob, "shadow.wav");
      try {
        const cmp = await apiForm("/api/v1/drills/shadowing/compare", fd, getProfileId());
        drawWaveformCanvas($("shadowUserCanvas"), cmp.user_peaks || []);
        const fm = cmp.fluency_metrics || {};
        if ($("shadowCompareOutput")) {
          $("shadowCompareOutput").innerHTML = `
            <div class="kpi-row mb-8">
              <div class="kpi-cell"><div class="kpi-label">단어 인식 일치율</div><div class="kpi-val">${escapeHtml(fmtContract(fm.word_match_ratio, "%"))}</div></div>
              <div class="kpi-cell"><div class="kpi-label">실측 WPM</div><div class="kpi-val">${escapeHtml(fmtContract(fm.wpm, " WPM"))}</div></div>
              <div class="kpi-cell"><div class="kpi-label">1초+ 휴지</div><div class="kpi-val">${escapeHtml(fmtContract(fm.pauses_over_1s, "회"))}</div></div>
              <div class="kpi-cell"><div class="kpi-label">필러 수</div><div class="kpi-val">${escapeHtml(fmtContract(fm.filler_count, "회"))}</div></div>
              <div class="kpi-cell"><div class="kpi-label">음소 GOP</div><div class="kpi-val">UNAVAILABLE</div></div>
            </div>
            <div class="field-label">목표 문장 대비 Whisper 전사 단어 Diff</div>
            <div class="diff-box">${renderInlineDiffHtml(cmp.inline_diff)}</div>
          `;
        }
        onActivityChanged?.();
      } catch (err) {
        showToast(`쉐도잉 분석 오류: ${err.message}`, "crit");
      }
      return;
    }

    try {
      liveSpeechText = "";
      const livePeaks = [];
      await shadowRecorder.start({
        sessionId: "shadow_lab",
        questionNo: 1,
        onPeakChunk: (samples) => {
          let m = 0;
          for (let i = 0; i < samples.length; i += 1) m = Math.max(m, Math.abs(samples[i]));
          livePeaks.push(Math.min(1, m * 2.5));
          if (livePeaks.length > 64) livePeaks.shift();
          drawWaveformCanvas($("shadowUserCanvas"), livePeaks);
        },
      });
      $("shadowRecordBtn").textContent = "녹음 중지 · 일치율 분석";
      speechRec = startSpeechDictation((txt) => { liveSpeechText = txt; });
    } catch (err) {
      showToast(`마이크 시작 실패: ${err.message}`, "crit");
    }
  });

  prepareCurrentSentence();
  loadPhonemesAndFillers();

  return { onSilentModeChanged: syncSilentShadowButton };
}

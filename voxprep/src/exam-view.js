/**
 * Tab 1 View: Real 12/15-Q Mock Exam + 1-Tap Gukrul Survey + 40-Min Clock + 7-Factor & CAFP Visuals + Ringle Prep 10-Min Fast Diagnostic.
 */

import {
  GUKRUL_SURVEY_TOPICS, computeQuestionPaceTone, computeReplayEligibility, formatElapsedTimer,
  formatGradeBadge, formatOptionalMetric, formatRemainingExamClock, formatReplayButtonLabel,
  mapSevenFactorsToBars, plannedQuestionCountForDifficulty,
} from "./voxprep-viewmodel.js";
import { $, apiForm, apiJson, escapeHtml, showToast } from "./api-client.js";
import { MicrophoneRecorder, drawWaveformCanvas, playBeep, speakEnglishText, startSpeechDictation } from "./audio-bridge.js";

const PIPELINE_STEPS = ["idle", "recording", "transcribing", "scoring"];

export function setPipelineStep(step) {
  const targetIdx = Math.max(0, PIPELINE_STEPS.indexOf(step));
  document.querySelectorAll("#examPipelineStep [data-step]").forEach((el) => {
    const idx = PIPELINE_STEPS.indexOf(el.dataset.step);
    el.classList.toggle("active", idx === targetIdx);
    el.classList.toggle("done", idx >= 0 && idx < targetIdx);
  });
}

function renderFactorBarsHtml(factors) {
  const bars = mapSevenFactorsToBars(factors);
  if (!bars.length) return "";
  const rows = bars.map((b) => `<div class="factor-row">
    <div class="factor-name">${escapeHtml(b.labelKo)}</div>
    <progress class="factor-meter ${b.score !== null && b.score >= 80 ? "good" : ""}" max="100" value="${b.widthPct}"></progress>
    <div class="factor-score">${escapeHtml(b.displayValue)}</div>
  </div>`).join("");
  return `<div class="factor-bar-list">${rows}</div>`;
}

function renderCafpCardsHtml(cafp) {
  if (!cafp) return "";
  const cards = Object.values(cafp).map((item) => `<div class="cafp-card">
    <div class="cafp-title">${escapeHtml(item.label_ko)}</div>
    <div class="cafp-val">${item.score !== null && item.score !== undefined ? `${item.score}점` : "UNAVAILABLE"}</div>
    <div class="cafp-note">${escapeHtml(item.note_ko || "")}</div>
  </div>`).join("");
  return `<div class="cafp-grid">${cards}</div>`;
}

export function initExamView({ getProfileId, onActivityChanged }) {
  const state = {
    session: null, examStartedAtMs: null, questionStartedAtMs: null,
    timerHandle: null, replayTimer: null, pendingWavBlob: null, pendingDurationSec: 0,
    playbackUrl: null, livePeaks: [], recorder: new MicrophoneRecorder(), speechRec: null,
  };

  function updatePlaybackAudio(wavBlob) {
    if (state.playbackUrl) {
      URL.revokeObjectURL(state.playbackUrl);
      state.playbackUrl = null;
    }
    const audioEl = $("examPlaybackAudio");
    if (!audioEl) return;
    if (wavBlob) {
      state.playbackUrl = URL.createObjectURL(wavBlob);
      audioEl.src = state.playbackUrl;
      audioEl.classList.remove("hidden");
    } else {
      audioEl.removeAttribute("src");
      audioEl.classList.add("hidden");
    }
  }

  function stopActiveRecording() {
    const res = state.recorder.stop();
    state.pendingWavBlob = res.wavBlob;
    state.pendingDurationSec = res.durationSec;
    try { state.speechRec?.stop(); } catch { /* ignore */ }
    const recBtn = $("recordToggleBtn");
    if (recBtn) {
      recBtn.textContent = "녹음 시작";
      recBtn.classList.remove("recording");
    }
    updatePlaybackAudio(res.wavBlob);
  }

  function renderSurveyCount() {
    const selected = [...document.querySelectorAll("#surveyChips .chip.selected")].length;
    const badge = $("surveyCountTag");
    if (badge) badge.textContent = `선택 ${selected}/12`;
  }

  function updateReplayButton() {
    const btn = $("replayPromptBtn");
    if (!btn || !state.session) return;
    const st = state.session.state;
    const elig = computeReplayEligibility(st.phase, st.prompt_finished_at_ms, st.replay_used_for_current, Date.now());
    btn.disabled = !elig.allowed;
    btn.textContent = formatReplayButtonLabel(elig);
  }

  function startClocks() {
    clearInterval(state.timerHandle);
    clearInterval(state.replayTimer);
    state.questionStartedAtMs = Date.now();
    state.timerHandle = setInterval(() => {
      const qElapsed = state.questionStartedAtMs ? (Date.now() - state.questionStartedAtMs) / 1000 : 0;
      const pace = computeQuestionPaceTone(qElapsed);
      if ($("examTimerTag")) {
        $("examTimerTag").textContent = `${formatElapsedTimer(qElapsed)} · ${pace.hintKo}`;
        $("examTimerTag").className = `tag tag-${pace.tone}`;
      }
      if (state.examStartedAtMs && $("examTotalClockTag")) {
        const totalClock = formatRemainingExamClock((Date.now() - state.examStartedAtMs) / 1000);
        $("examTotalClockTag").textContent = totalClock.label;
        $("examTotalClockTag").className = `tag ${totalClock.warning ? "tag-crit" : "tag-accent"}`;
      }
    }, 500);
    state.replayTimer = setInterval(updateReplayButton, 250);
  }

  function speakAndTransitionPrompt(promptText) {
    speakEnglishText(promptText, 1.0, async () => {
      if (!state.session || state.session.state.phase !== "PLAYING_PROMPT") return;
      try {
        const updated = await apiJson(
          `/api/v1/exams/${state.session.session_id}/prompt-finished`,
          { method: "POST", body: JSON.stringify({}) },
          getProfileId(),
        );
        state.session = updated;
        renderSession();
      } catch {
        // Ignore duplicate transition
      }
    });
  }

  function renderSession() {
    const sess = state.session;
    if (!sess) return;
    const st = sess.state;
    const q = sess.current_question;

    $("examSetupCard").classList.add("hidden");
    $("examActiveCard").classList.remove("hidden");
    $("examPhaseTag").textContent = st.phase;

    if (st.phase === "COMPLETED") {
      clearInterval(state.timerHandle);
      clearInterval(state.replayTimer);
      loadFinalReport(sess.session_id);
      return;
    }
    if (st.phase === "MID_SURVEY_GATE") {
      $("q7GateModal").classList.add("open");
      return;
    }
    $("q7GateModal").classList.remove("open");

    if (q) {
      $("examProgressHeading").textContent = `Q${st.current_question_no} / ${sess.total_questions} · ${String(q.combo_type).toUpperCase()}`;
      $("examPromptEn").textContent = q.prompt_en;
      $("examPromptKo").textContent = `힌트: ${q.prompt_hint_ko} (기대 시제: ${q.expected_tense})`;
    }
    updateReplayButton();
    if (st.phase === "PLAYING_PROMPT" && q) {
      speakAndTransitionPrompt(q.prompt_en);
    }
  }

  function renderLiveFeedback(report, acoustic) {
    const badge = formatGradeBadge(report.overall_grade_band, report.engine, report.degraded || []);
    $("feedbackEngineTag").textContent = `${report.engine} · ${report.model_version}`;
    $("feedbackEngineTag").className = `tag tag-${badge.tone}`;

    $("liveFeedbackBody").innerHTML = `
      <div class="action-bar m-0 mb-8">
        <span class="tag tag-${badge.tone}">${escapeHtml(badge.label)}</span>
        ${report.off_topic_warning ? '<span class="tag tag-crit">동문서답 주의</span>' : ""}
        ${report.tail_fade_warning ? '<span class="tag tag-warn">말끝 감쇠 감지</span>' : ""}
        ${report.robot_tone_warning ? '<span class="tag tag-warn">로봇 톤 주의</span>' : ""}
      </div>
      <div class="rewrite-box"><strong>1단계 단순화 (직역 교정):</strong><br/>${escapeHtml(report.step1_simple_rewrite)}</div>
      <div class="rewrite-box step2"><strong>2단계 목표 등급 업그레이드:</strong><br/>${escapeHtml(report.step2_target_rewrite)}</div>
      <details class="feedback-details" open>
        <summary>실측 DSP · CAFP · 7대 채점 상세 보기</summary>
        <div class="kpi-row">
          <div class="kpi-cell"><div class="kpi-label">단어 수</div><div class="kpi-val">${report.word_count}</div></div>
          <div class="kpi-cell"><div class="kpi-label">발화 속도</div><div class="kpi-val">${formatOptionalMetric(report.wpm, " WPM")}</div></div>
          <div class="kpi-cell"><div class="kpi-label">시제 일관성</div><div class="kpi-val">${formatOptionalMetric(report.tense_consistency_score, "%")}</div></div>
          <div class="kpi-cell"><div class="kpi-label">통암기 위험</div><div class="kpi-val">${formatOptionalMetric(report.memorization_risk_score, "점")}</div></div>
          <div class="kpi-cell"><div class="kpi-label">음량 (RMS)</div><div class="kpi-val">${formatOptionalMetric(acoustic?.rms_dbfs, " dB")}</div></div>
          <div class="kpi-cell"><div class="kpi-label">음소 GOP</div><div class="kpi-val">${acoustic?.gop_status === "MEASURED" ? formatOptionalMetric(acoustic.gop_score, "점") : "UNAVAILABLE"}</div></div>
        </div>
        ${renderCafpCardsHtml(report.cafp)}
        ${renderFactorBarsHtml(report.seven_factors)}
      </details>
    `;
  }

  async function loadFinalReport(sessionId) {
    try {
      const rep = await apiJson(`/api/v1/exams/${sessionId}/report`, {}, getProfileId());
      const badge = formatGradeBadge(rep.overall_grade_band, (rep.engines_used || [])[0] || "RULE_BASED", rep.degraded || []);
      $("finalReportCard").classList.remove("hidden");
      $("finalGradeBadge").textContent = badge.label;
      $("finalGradeBadge").className = `tag tag-${badge.tone}`;
      $("finalReportBody").innerHTML = `
        <p class="text-muted-sm mb-8">${escapeHtml(rep.grade_notice)}</p>
        <div class="kpi-row">
          <div class="kpi-cell"><div class="kpi-label">답변 문항</div><div class="kpi-val">${rep.answered_count} / ${rep.total_questions}</div></div>
          <div class="kpi-cell"><div class="kpi-label">평균 WPM</div><div class="kpi-val">${formatOptionalMetric(rep.metrics_summary?.avg_wpm, "")}</div></div>
          <div class="kpi-cell"><div class="kpi-label">평균 통암기 위험</div><div class="kpi-val">${formatOptionalMetric(rep.metrics_summary?.avg_memorization_risk, "점")}</div></div>
          <div class="kpi-cell"><div class="kpi-label">동문서답 경고</div><div class="kpi-val">${rep.metrics_summary?.off_topic_warnings ?? 0}건</div></div>
        </div>
        <button type="button" class="btn btn-primary mt-8" id="resetExamBtn">새 모의고사 시작</button>
      `;
      $("resetExamBtn")?.addEventListener("click", () => {
        state.session = null;
        updatePlaybackAudio(null);
        setPipelineStep("idle");
        $("finalReportCard").classList.add("hidden");
        $("examActiveCard").classList.add("hidden");
        $("examSetupCard").classList.remove("hidden");
      });
    } catch (err) {
      $("finalReportBody").textContent = `리포트 로드 오류: ${err.message}`;
    }
  }

  async function bindEvents() {
    $("examDifficulty")?.addEventListener("change", (ev) => {
      $("plannedQBadge").textContent = `${plannedQuestionCountForDifficulty(Number(ev.target.value))}문항`;
    });

    document.querySelectorAll("#surveyChips .chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        chip.classList.toggle("selected");
        renderSurveyCount();
      });
    });

    $("gukrulPresetBtn")?.addEventListener("click", () => {
      const set = new Set(GUKRUL_SURVEY_TOPICS);
      document.querySelectorAll("#surveyChips .chip").forEach((chip) => {
        chip.classList.toggle("selected", set.has(chip.dataset.topic));
      });
      renderSurveyCount();
    });

    $("startExamBtn")?.addEventListener("click", async () => {
      const selected = [...document.querySelectorAll("#surveyChips .chip.selected")].map((c) => c.dataset.topic);
      if (selected.length < 2) {
        showToast("서베이 주제를 최소 2개 이상 선택해 주세요.", "warn");
        return;
      }
      try {
        const body = JSON.stringify({
          profile_id: getProfileId(),
          initial_difficulty: Number($("examDifficulty").value),
          selected_surveys: selected,
        });
        state.session = await apiJson("/api/v1/exams/start", { method: "POST", body }, getProfileId());
        state.examStartedAtMs = Date.now();
        updatePlaybackAudio(null);
        setPipelineStep("idle");
        $("finalReportCard").classList.add("hidden");
        $("examTranscriptInput").value = "";
        startClocks();
        renderSession();
      } catch (err) {
        showToast(`모의고사 시작 실패: ${err.message}`, "crit");
      }
    });

    $("playPromptBtn")?.addEventListener("click", () => {
      if (state.session?.current_question) speakEnglishText(state.session.current_question.prompt_en);
    });

    $("replayPromptBtn")?.addEventListener("click", async () => {
      if (!state.session) return;
      try {
        state.session = await apiJson(
          `/api/v1/exams/${state.session.session_id}/replay`,
          { method: "POST", body: JSON.stringify({}) },
          getProfileId(),
        );
        renderSession();
      } catch {
        playBeep(320, 180);
      }
    });

    $("recordToggleBtn")?.addEventListener("click", async () => {
      if (state.recorder.isRecording) {
        stopActiveRecording();
        $("sttStatusTag").textContent = "녹음 완료";
        const wordCountNow = $("examTranscriptInput").value.trim().split(/\s+/).filter(Boolean).length;
        if (state.pendingWavBlob && wordCountNow < 3) {
          const submitBtn = $("submitAnswerBtn");
          if (submitBtn) submitBtn.disabled = true;
          setPipelineStep("transcribing");
          $("sttStatusTag").textContent = "로컬 Whisper 전사 중...";
          try {
            const sttFd = new FormData();
            sttFd.append("audio", state.pendingWavBlob, "answer.wav");
            sttFd.append("duration_s", String(state.pendingDurationSec || 0));
            const sttRes = await apiForm("/api/v1/stt/transcribe", sttFd, getProfileId());
            if (sttRes.transcript) {
              $("examTranscriptInput").value = sttRes.transcript;
              $("sttStatusTag").textContent = `전사 완료 (${sttRes.asr_engine})`;
            } else {
              $("sttStatusTag").textContent = "전사 결과 없음 (직접 입력 가능)";
            }
          } catch {
            $("sttStatusTag").textContent = "로컬 STT 미연결 (직접 입력 가능)";
          } finally {
            if (submitBtn) submitBtn.disabled = false;
            setPipelineStep("idle");
          }
        } else {
          setPipelineStep("idle");
        }
        return;
      }
      try {
        state.livePeaks = [];
        playBeep(660, 100);
        await new Promise((r) => setTimeout(r, 150));
        await state.recorder.start({
          hallNoisePercent: Number($("hallNoiseLevel")?.value || 0),
          onPeakChunk: (samples) => {
            let maxAmp = 0;
            for (let i = 0; i < samples.length; i += 1) {
              const a = Math.abs(samples[i]);
              if (a > maxAmp) maxAmp = a;
            }
            state.livePeaks.push(Math.min(1, maxAmp * 2.5));
            if (state.livePeaks.length > 64) state.livePeaks.shift();
            drawWaveformCanvas($("examWaveformCanvas"), state.livePeaks);
          },
        });
        $("recordToggleBtn").textContent = "녹음 중지";
        $("recordToggleBtn").classList.add("recording");
        setPipelineStep("recording");
        state.speechRec = startSpeechDictation(
          (txt) => { $("examTranscriptInput").value = txt; },
          (st) => { $("sttStatusTag").textContent = st; },
        );
      } catch (err) {
        $("recordToggleBtn")?.classList.remove("recording");
        setPipelineStep("idle");
        showToast(`마이크 녹음 시작 실패: ${err.message}`, "crit");
      }
    });

    $("submitAnswerBtn")?.addEventListener("click", async () => {
      if (!state.session) return;
      if (state.recorder.isRecording) stopActiveRecording();
      const submitBtn = $("submitAnswerBtn");
      const fd = new FormData();
      fd.append("transcript", $("examTranscriptInput").value.trim());
      fd.append("duration_s", String(state.pendingDurationSec || 25));
      fd.append("current_grade", $("examCurrentGrade").value);
      fd.append("target_grade", $("examTargetGrade").value);
      if (state.pendingWavBlob) fd.append("audio", state.pendingWavBlob, "answer.wav");
      if (submitBtn) submitBtn.disabled = true;
      setPipelineStep("scoring");
      try {
        const data = await apiForm(`/api/v1/exams/${state.session.session_id}/answer`, fd, getProfileId());
        state.session = data;
        state.pendingWavBlob = null;
        state.pendingDurationSec = 0;
        if (data.audio_retry_required) {
          playBeep(300, 220);
          $("examRetryAlert").classList.remove("hidden");
          $("examRetryAlert").textContent = `오디오 품질 미달 재시도 필요: ${(data.audio_quality_reasons || []).join(", ")}`;
        } else {
          $("examRetryAlert").classList.add("hidden");
          $("examTranscriptInput").value = "";
          state.questionStartedAtMs = Date.now();
          if (data.last_answer_report) renderLiveFeedback(data.last_answer_report, data.last_acoustic);
          onActivityChanged?.();
        }
        renderSession();
      } catch (err) {
        showToast(`답변 제출 실패: ${err.message}`, "crit");
      } finally {
        if (submitBtn) submitBtn.disabled = false;
        setPipelineStep("idle");
      }
    });

    document.querySelectorAll("[data-q7-choice]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!state.session) return;
        const delta = Number(btn.dataset.q7Choice);
        const base = state.session.state.initial_difficulty;
        const nextDiff = Math.max(2, Math.min(6, base + delta));
        state.session = await apiJson(
          `/api/v1/exams/${state.session.session_id}/q7-gate`,
          { method: "POST", body: JSON.stringify({ new_difficulty: nextDiff }) },
          getProfileId(),
        );
        renderSession();
      });
    });

    // Ringle Prep 10-Min Fast Diagnostic (3 compressed questions -> CAFP 4-axis report)
    $("runFast10Btn")?.addEventListener("click", async () => {
      const answers = [
        { transcript: $("fast10Q1").value.trim(), duration_s: 35 },
        { transcript: $("fast10Q2").value.trim(), duration_s: 40 },
        { transcript: $("fast10Q3").value.trim(), duration_s: 40 },
      ];
      try {
        const body = JSON.stringify({
          profile_id: getProfileId(),
          current_grade: $("examCurrentGrade").value,
          target_grade: $("examTargetGrade").value,
          answers,
        });
        const res = await apiJson("/api/v1/diagnostics/fast10", { method: "POST", body }, getProfileId());
        const rec = res.recommendation || {};
        $("fast10Output").innerHTML = `
          <div class="rewrite-box step2">
            <strong>권장 초기 난이도: ${escapeHtml(String(rec.recommended_difficulty ?? "-"))}단계 (${escapeHtml(String(rec.recommended_question_count ?? "-"))}문항)</strong>
            — ${escapeHtml(rec.difficulty_guidance_ko || "")}<br/>
            <span class="text-muted-sm">평균 단어 수 ${res.avg_word_count} · Q12 롤플레이 ${res.roleplay_passed ? "PASS" : "보완 필요"} · 정량 규칙 진단 (오프라인 정성 등급 미산출)</span>
          </div>
          ${renderCafpCardsHtml(res.cafp_summary)}
        `;
        onActivityChanged?.();
      } catch (err) {
        $("fast10Output").innerHTML = `<div class="rewrite-box alert-crit">진단 오류: ${escapeHtml(err.message)}</div>`;
      }
    });

    renderSurveyCount();
  }

  bindEvents();
}

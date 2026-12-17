/**
 * V4 Step 4 View — Zero-Chrome Real CBT Booth (Real MicrophoneRecorder, Zero Fabricated Transcripts,
 * 5s 1x Replay Deadline, Question-Scoped Lifecycle, IDB Outbox Submission, Audio Replay & Top-2 Deduction Report).
 */

import {
  apiJson,
  escapeHtml,
  getSilentCommuteMode,
  setSilentCommuteMode,
  showToast,
  submitIdempotentFormWithOutbox,
} from "./api-client.js";
import { MicrophoneRecorder } from "./audio-bridge.js";
import { speakEnglishText, stopActiveSpeech } from "./speech-playback.js";
import { formatTopicLabelKo, isPhoneRoleplayQuestion } from "./v4-app-viewmodel.js";
import { measureWavActiveSpeechMs } from "./v4-step2-practice-panel.js";
import { buildStep4CbtBoothHtml, renderStep4LaunchPanel, renderStep4Q7GatePanel } from "./v4-step4-history-panel.js";
import { renderStep4ReportView } from "./v4-step4-report-panel.js";

function setNativeKeepScreenOn(enabled) {
  try { window?.BrainSpeakNative?.setKeepScreenOn?.(Boolean(enabled)); } catch { /* ignore */ }
}

function getPromptText(q) {
  const en = String(q?.prompt_en || "").trim();
  return en || String(q?.prompt_text || "").trim();
}

export async function mountStep4View(mountEl, ctx) {
  const profileId = ctx.getProfileId();
  const isCurrent = () => (typeof ctx.isCurrentRoute === "function" ? ctx.isCurrentRoute() : true);
  let difficulty = 5;
  let selectedSurveys = ["home", "cafe", "parks", "movies", "travel_domestic"];
  let targetGrade = "IH";
  let session = null;
  let report = null;
  let historySessions = [];
  let historyLoading = true;
  let replayUsed = false;
  let blindPromptMode = true;
  let promptFinishedAtMs = 0;
  let promptReady = false;
  let isSubmitting = false;
  let isReplaying = false;
  let questionGen = 0;
  let answerSec = 0;
  let answerStartMs = 0;
  let twoMinNotified = false;
  let examRemainingSec = 40 * 60;
  let examDeadlineMs = 0;
  let examExpiredNotified = false;
  let finalizedCapture = null;
  let timerId = null;
  let examClockId = null;
  let replayExpiryTimer = null;
  let disposeLaunchPanel = null;
  const attemptIdByQNo = new Map();
  const recordedAudioByQNo = new Map();
  const recorder = new MicrophoneRecorder();

  try {
    const prof = await apiJson(`/api/v1/profile/${profileId}`, {}, profileId).catch(() => null);
    if (prof && isCurrent()) {
      if (prof.default_difficulty >= 1 && prof.default_difficulty <= 6) difficulty = Number(prof.default_difficulty);
      if (Array.isArray(prof.selected_surveys) && prof.selected_surveys.length > 0) selectedSurveys = prof.selected_surveys;
      if (prof.target_grade) targetGrade = String(prof.target_grade);
    }
  } catch { /* fallback defaults */ }

  const fmtClock = (sec) => `${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`;
  const stopTimer = (preserve = false) => { if (timerId) { clearInterval(timerId); timerId = null; } answerStartMs = 0; if (!preserve) { answerSec = 0; twoMinNotified = false; } };
  const stopExamClock = () => { if (examClockId) { clearInterval(examClockId); examClockId = null; } };
  const syncExamClock = () => {
    if (!examDeadlineMs || !isCurrent() || !session || report) return;
    examRemainingSec = Math.max(0, Math.ceil((examDeadlineMs - Date.now()) / 1000));
    const remEl = mountEl.querySelector("#v4CbtExamRemain");
    if (remEl) { remEl.textContent = `남은 시간 ${fmtClock(examRemainingSec)}`; remEl.classList.toggle("badge-crit", examRemainingSec <= 300); }
    if (examRemainingSec === 0 && !examExpiredNotified) { examExpiredNotified = true; stopExamClock(); showToast("전체 시험 제한 시간(40분)이 종료되었습니다. 현재 답변을 제출해 주세요.", "warn"); }
  };
  const syncAnswerClock = () => {
    if (!answerStartMs || !isCurrent()) return;
    answerSec = Math.max(0, Math.floor((Date.now() - answerStartMs) / 1000));
    const el = mountEl.querySelector("#v4CbtTimer");
    if (el) el.textContent = `답변 ${fmtClock(answerSec)}`;
    if (answerSec >= 120 && !twoMinNotified) { twoMinNotified = true; showToast("답변 2분 경과 — 충분한 분량입니다. 자연스럽게 마무리 후 다음 문항으로 넘어가세요.", "good"); }
  };
  const startExamClock = (createdAtMs = 0, serverNowMs = 0, allowFresh = false) => {
    stopExamClock(); examExpiredNotified = false;
    const cMs = Number(createdAtMs);
    if (Number.isFinite(cMs) && cMs > 0) {
      const refNow = Number.isFinite(Number(serverNowMs)) && Number(serverNowMs) > 0 ? Number(serverNowMs) : Date.now();
      const elapsedMs = Math.max(0, refNow - cMs);
      examDeadlineMs = Date.now() + Math.max(0, 40 * 60 * 1000 - elapsedMs);
    } else if (allowFresh) {
      examDeadlineMs = Date.now() + 40 * 60 * 1000;
    } else {
      examDeadlineMs = 0; examRemainingSec = null; return;
    }
    syncExamClock();
    examClockId = setInterval(() => { if (!isCurrent() || !session || report) { stopExamClock(); return; } syncExamClock(); }, 1000);
  };
  const clearReplayExpiryTimer = () => { if (replayExpiryTimer) { clearTimeout(replayExpiryTimer); replayExpiryTimer = null; } };
  const revokeRecordedAudioUrls = () => {
    for (const item of recordedAudioByQNo.values()) { try { if (item?.url) URL.revokeObjectURL(item.url); } catch { /* ignore */ } }
    recordedAudioByQNo.clear();
  };

  const finalizeRecordingIfActive = async () => {
    if (finalizedCapture) return finalizedCapture;
    if (!recorder.isRecording) return null;
    const out = await recorder.stop();
    const cap = { wavBlob: out?.wavBlob || null, durationSec: Number(out?.durationSec || answerSec || 0), transcript: String(out?.transcript || out?.syntheticTranscript || "") };
    finalizedCapture = cap.wavBlob || cap.transcript ? cap : null;
    return finalizedCapture;
  };

  const startAutoRecord = async (gen, sid, qNo) => {
    stopTimer(false);
    finalizedCapture = null;
    if (gen !== questionGen || !isCurrent()) return;
    if (!getSilentCommuteMode()) {
      try {
        await recorder.start({ sessionId: sid, questionNo: qNo, persist: true, onAudioLevel: (lvl) => { const mEl = mountEl.querySelector("#v4MicLevelMeter"); if (mEl) mEl.value = Math.max(0, Math.min(1, Number(lvl || 0))); } });
      } catch (err) { showToast(`마이크 시작 불가: ${err.message} (아래 '마이크 재연결'로 다시 시도하세요)`, "crit"); }
    }
    if (gen !== questionGen || !isCurrent() || getSilentCommuteMode()) {
      if (recorder.isRecording) recorder.stop().catch(() => {});
      if (isCurrent()) render();
      return;
    }
    render();
    if (!recorder.isRecording) return;
    answerStartMs = Date.now();
    timerId = setInterval(() => { if (gen !== questionGen || !isCurrent()) { stopTimer(false); return; } syncAnswerClock(); }, 1000);
  };

  const beginQuestionPrompt = async (sess) => {
    const q = sess?.current_question || null;
    if (!q || sess?.state?.phase === "Q7_GATE" || sess?.state?.phase === "COMPLETED") return;
    const myGen = (questionGen += 1);
    const sid = sess.session_id;
    const qNo = Number(sess.state?.current_question_no || 1);
    clearReplayExpiryTimer();
    isReplaying = false;
    promptReady = false;
    promptFinishedAtMs = 0;
    render();

    const onDone = async () => {
      if (myGen !== questionGen || !isCurrent()) return;
      const ack = await apiJson(`/api/v1/exams/${sid}/prompt-finished`, { method: "POST", body: JSON.stringify({}) }, profileId).catch(() => null);
      if (myGen !== questionGen || !isCurrent()) return;
      if (!ack) { showToast("질문 종료 동기화 실패 — 네트워크를 확인해 주세요.", "crit"); return; }
      promptReady = true;
      promptFinishedAtMs = Date.now();
      clearReplayExpiryTimer();
      replayExpiryTimer = setTimeout(() => {
        if (myGen !== questionGen || !isCurrent()) return;
        const btn = mountEl.querySelector("#v4CbtReplayBtn");
        if (btn) btn.disabled = true;
      }, 5050);
      render();
      await startAutoRecord(myGen, sid, qNo);
    };

    const promptText = getPromptText(q);
    if (!getSilentCommuteMode() && promptText && !window.__bsFastPromptTts) {
      speakEnglishText(promptText, 1.0, (res) => {
        if (myGen !== questionGen || !isCurrent()) return;
        if (res && res.status !== "ENDED") showToast("질문 음성 재생이 지연/실패하여 텍스트 문항으로 진행합니다.", "warn");
        onDone();
      });
    } else {
      await onDone();
    }
  };

  const render = () => {
    if (!isCurrent()) return;
    if (disposeLaunchPanel) { disposeLaunchPanel(); disposeLaunchPanel = null; }
    if (typeof window !== "undefined") window.__bsActiveExamRunning = Boolean(session && !report);
    if (report) {
      stopExamClock();
      setNativeKeepScreenOn(false);
      renderStep4ReportView(mountEl, {
        report, profileId, recordedAudioByQNo,
        onFixTopic: (fixCtx) => ctx.navigate("step2", typeof fixCtx === "string" ? { prefillTopic: fixCtx } : { prefillTopic: fixCtx?.topicId || "home", prefillRole: fixCtx?.role || "", prefillPromptEn: fixCtx?.promptEn || "" }),
        onNewMock: () => { revokeRecordedAudioUrls(); report = null; session = null; loadHistory(); render(); },
        onGoStep2: () => ctx.navigate("step2"),
      });
      return;
    }

    if (session) {
      const phase = session.state?.phase || "RECORDING";
      const totalQ = Number(session.total_questions || 15);
      const curNo = Number(session.state?.current_question_no || 1);
      const cur = session.current_question || null;

      const abortExam = () => {
        questionGen += 1; isSubmitting = false; isReplaying = false;
        clearReplayExpiryTimer(); stopActiveSpeech(); stopTimer(false); stopExamClock(); setNativeKeepScreenOn(false);
        if (recorder.isRecording) recorder.stop().catch(() => {});
        revokeRecordedAudioUrls(); session = null; finalizedCapture = null; loadHistory(); render();
      };
      if (phase === "Q7_GATE") {
        const curDiff = Number(session.state?.adjusted_difficulty ?? session.state?.initial_difficulty ?? difficulty);
        renderStep4Q7GatePanel(mountEl, {
          curDiff, totalQ, remainClock: examRemainingSec === null ? null : fmtClock(examRemainingSec), onAbort: abortExam,
          onSelectDiff: async (newDiff) => {
            try {
              const updated = await apiJson(`/api/v1/exams/${session.session_id}/q7-gate`, { method: "POST", body: JSON.stringify({ new_difficulty: newDiff, timed_out: false }) }, profileId);
              if (!isCurrent()) return;
              session = updated; difficulty = newDiff; replayUsed = false; render(); await beginQuestionPrompt(session);
            } catch (err) { showToast(`난이도 조정 실패: ${err.message}`, "crit"); }
          },
        });
        return;
      }

      const replayAllowed = promptReady && !replayUsed && !isReplaying && !isSubmitting && Date.now() - promptFinishedAtMs <= 5000;
      const promptText = getPromptText(cur);
      const curTopicLabel = cur?.topic && cur.topic !== "intro" ? formatTopicLabelKo(cur.topic) : "자기소개";
      const isPhoneRp = cur ? isPhoneRoleplayQuestion(cur.combo_type, cur.combo_role) : false;
      const isRecLive = Boolean(recorder.isRecording);
      const needsMicRestart = promptReady && !isReplaying && !isSubmitting && !isRecLive && !finalizedCapture;
      const statusBadge = isSubmitting
        ? `<span class="badge badge-accent">제출 · 분석 중...</span>`
        : promptReady && !isReplaying
          ? (isRecLive ? `<span class="badge badge-crit">● 녹음 중 · 말씀하세요</span>` : `<span class="badge badge-warn">마이크 대기 · 녹음 꺼짐</span>`)
          : `<span class="badge badge-accent">질문 듣는 중...</span>`;
      mountEl.innerHTML = buildStep4CbtBoothHtml({
        cur, curNo, totalQ, curTopicLabel, isPhoneRp, statusBadge,
        answerClock: fmtClock(answerSec), remainClock: examRemainingSec === null ? null : fmtClock(examRemainingSec),
        examRemainingSec, blindPromptMode, promptText, needsMicRestart,
        replayAllowed, promptReady, isSubmitting, isReplaying,
      });

      mountEl.querySelector("#v4CbtMicRestartBtn")?.addEventListener("click", async () => {
        attemptIdByQNo.delete(curNo);
        if (getSilentCommuteMode()) setSilentCommuteMode(false);
        await startAutoRecord(questionGen, session.session_id, curNo);
      });

      mountEl.querySelector("#v4CbtBlindToggle")?.addEventListener("click", () => {
        blindPromptMode = !blindPromptMode;
        render();
      });

      mountEl.querySelector("#v4CbtReplayBtn")?.addEventListener("click", async () => {
        if (!promptReady || replayUsed || isReplaying || Date.now() - promptFinishedAtMs > 5000) { showToast("질문 종료 후 5초 이내 1회만 재청취 가능합니다.", "warn"); return; }
        const myGen = questionGen;
        isReplaying = true;
        render();
        try {
          const rpRes = await apiJson(`/api/v1/exams/${session.session_id}/replay`, { method: "POST", body: JSON.stringify({}) }, profileId);
          if (myGen !== questionGen || !isCurrent()) { isReplaying = false; return; }
          if ((Array.isArray(rpRes?.cues) && rpRes.cues.includes("BEEP_REPLAY_DENIED")) || rpRes?.state?.phase !== "PLAYING_PROMPT") {
            isReplaying = false; replayUsed = true; clearReplayExpiryTimer(); render();
            showToast("재청취 제한 시간(5초)이 지났거나 이미 사용했습니다.", "warn"); return;
          }
          stopTimer(false); finalizedCapture = null; attemptIdByQNo.delete(curNo);
          if (recorder.isRecording) await recorder.stop().catch(() => {});
          replayUsed = true; clearReplayExpiryTimer(); render();
          const finishReplay = async () => {
            if (myGen !== questionGen) return;
            isReplaying = false; if (!isCurrent()) return;
            await apiJson(`/api/v1/exams/${session.session_id}/prompt-finished`, { method: "POST", body: JSON.stringify({}) }, profileId).catch(() => null);
            render(); await startAutoRecord(myGen, session.session_id, curNo);
          };
          if (!getSilentCommuteMode() && promptText && !window.__bsFastPromptTts) speakEnglishText(promptText, 1.0, () => { finishReplay(); });
          else await finishReplay();
        } catch (err) { isReplaying = false; if (isCurrent()) render(); showToast(`재청취 불가: ${err.message}`, "warn"); }
      });

      mountEl.querySelector("#v4CbtNextBtn")?.addEventListener("click", async () => {
        if (!promptReady || isSubmitting || isReplaying) return;
        const myGen = questionGen;
        isSubmitting = true;
        render();
        clearReplayExpiryTimer();
        stopActiveSpeech();
        stopTimer(true);
        try {
          const captured = await finalizeRecordingIfActive();
          if (myGen !== questionGen || !isCurrent()) { isReplaying = false; return; }
          if (!captured || (!captured.wavBlob && !captured.transcript)) {
            isSubmitting = false;
            render();
            showToast("실제 녹음 또는 음성 인식이 확인되지 않아 제출할 수 없습니다.", "crit");
            return;
          }
          const activeSpeechMs = captured.wavBlob ? await measureWavActiveSpeechMs(captured.wavBlob) : 0;
          if (myGen !== questionGen || !isCurrent() || !session) { isSubmitting = false; return; }
          if (captured.wavBlob && typeof URL !== "undefined" && URL.createObjectURL) {
            const prevRec = recordedAudioByQNo.get(curNo);
            if (prevRec?.url && URL.revokeObjectURL) try { URL.revokeObjectURL(prevRec.url); } catch { /* ignore */ }
            recordedAudioByQNo.set(curNo, {
              url: URL.createObjectURL(captured.wavBlob),
              durationSec: captured.durationSec || 0,
              activeSpeechMs,
              topicId: cur?.topic || "home",
            });
          }
          let curAttemptId = attemptIdByQNo.get(curNo);
          if (!curAttemptId) { curAttemptId = `exam_${session.session_id}_q${curNo}_${Date.now()}`; attemptIdByQNo.set(curNo, curAttemptId); }
          const res = await submitIdempotentFormWithOutbox({
            path: `/api/v1/exams/${session.session_id}/answer`,
            attemptId: curAttemptId,
            fields: {
              transcript: captured.transcript || "",
              duration_s: String(captured.durationSec || 0),
              active_speech_ms: String(activeSpeechMs),
              target_grade: targetGrade,
              expected_question_number: String(curNo),
            },
            wavBlob: captured.wavBlob,
            profileId,
          });
          if (myGen !== questionGen || !isCurrent()) { isReplaying = false; return; }
          attemptIdByQNo.delete(curNo);
          session = res;
          isSubmitting = false;
          finalizedCapture = null;
          if (res.audio_retry_required) {
            const reasonTxt = Array.isArray(res.audio_quality_reasons) && res.audio_quality_reasons.length > 0 ? res.audio_quality_reasons.join(", ") : "음성 입력 부족";
            showToast(`음성 재녹음이 필요합니다 (${reasonTxt}). 다시 또렷하게 말씀해 주세요.`, "warn");
            promptReady = true; render();
            await startAutoRecord(myGen, session.session_id, curNo);
            return;
          }
          replayUsed = false;
          if (res.state?.phase === "COMPLETED" || examRemainingSec === 0 || (!res.current_question && curNo >= totalQ)) {
            report = await apiJson(`/api/v1/exams/${session.session_id}/report`, {}, profileId);
            if (isCurrent()) render();
            return;
          }
          render();
          await beginQuestionPrompt(session);
        } catch (err) {
          isSubmitting = false;
          if (err?.status === 409 && session?.session_id) {
            const synced = await apiJson(`/api/v1/exams/${encodeURIComponent(session.session_id)}`, {}, profileId).catch(() => null);
            if (synced && isCurrent()) {
              attemptIdByQNo.delete(curNo); finalizedCapture = null; session = synced; replayUsed = false;
              showToast("이전 제출이 이미 반영되어 최신 문항으로 동기화했습니다.", "good");
              if (synced.state?.phase === "COMPLETED") { report = await apiJson(`/api/v1/exams/${encodeURIComponent(session.session_id)}/report`, {}, profileId).catch(() => null); render(); return; }
              if (synced.state?.phase === "Q7_GATE") { render(); return; }
              if (synced.state?.phase === "RECORDING") { promptReady = true; render(); await startAutoRecord(questionGen, session.session_id, Number(synced.state?.current_question_no || 1)); return; }
              render(); await beginQuestionPrompt(session); return;
            }
          }
          if (isCurrent()) render();
          showToast(`답변 제출 실패: ${err.message}`, "crit");
        }
      });

      mountEl.querySelector("#v4CbtAbortBtn")?.addEventListener("click", abortExam);
      return;
    }

    setNativeKeepScreenOn(false);
    disposeLaunchPanel = renderStep4LaunchPanel(mountEl, {
      difficulty, selectedSurveys, silentOn: getSilentCommuteMode(), historySessions, historyLoading,
      onEditSurvey: () => ctx.navigate("step1"),
      onDisableSilent: () => { setSilentCommuteMode(false); showToast("음성 모드로 전환되었습니다.", "good"); render(); },
      onDifficultyChange: (d) => { difficulty = d; },
      onStartMock: async () => {
        if (getSilentCommuteMode()) { showToast("실전 모의고사는 마이크 녹음이 필요합니다. 먼저 '음성 모드로 전환'을 눌러주세요.", "warn"); return; }
        try {
          revokeRecordedAudioUrls(); attemptIdByQNo.clear();
          const created = await apiJson("/api/v1/exams/start", { method: "POST", body: JSON.stringify({ profile_id: profileId, initial_difficulty: difficulty, selected_surveys: selectedSurveys, seed_index: Math.floor(Date.now() / 1000) % 10000 }) }, profileId);
          if (!isCurrent()) return;
          session = created; replayUsed = false; setNativeKeepScreenOn(true); startExamClock(created.created_at_ms, created.server_now_ms, true); render();
          await beginQuestionPrompt(session);
        } catch (err) { showToast(`모의고사 시작 실패: ${err.message}`, "crit"); }
      },
      onResumeHistorySession: async (sid) => {
        if (!sid) return;
        if (getSilentCommuteMode()) { showToast("모의고사 이어하기는 마이크 녹음이 필요합니다. 먼저 '음성 모드로 전환'을 눌러주세요.", "warn"); return; }
        try {
          const loaded = await apiJson(`/api/v1/exams/${encodeURIComponent(sid)}`, {}, profileId);
          if (!isCurrent()) return;
          attemptIdByQNo.clear(); finalizedCapture = null; session = loaded;
          if (loaded.state?.phase === "COMPLETED") { report = await apiJson(`/api/v1/exams/${encodeURIComponent(sid)}/report`, {}, profileId); render(); return; }
          setNativeKeepScreenOn(true); startExamClock(loaded.created_at_ms, loaded.server_now_ms, false);
          if (loaded.state?.phase === "Q7_GATE") { render(); return; }
          if (loaded.state?.phase === "RECORDING") {
            const myGen = (questionGen += 1);
            promptReady = true; promptFinishedAtMs = Number(loaded.state?.prompt_finished_at_ms || 0);
            replayUsed = Boolean(loaded.state?.replay_used_for_current);
            render(); await startAutoRecord(myGen, loaded.session_id, Number(loaded.state?.current_question_no || 1)); return;
          }
          replayUsed = Boolean(loaded.state?.replay_used_for_current); render(); await beginQuestionPrompt(session);
        } catch (err) { showToast(`모의고사 이어하기 실패: ${err.message}`, "crit"); }
      },
      onOpenHistoryReport: async (sid) => {
        if (!sid) return;
        try {
          const loaded = await apiJson(`/api/v1/exams/${encodeURIComponent(sid)}/report`, {}, profileId);
          if (!isCurrent()) return;
          report = loaded; render();
        } catch (err) { showToast(`성적표 불러오기 실패: ${err.message}`, "crit"); }
      },
    });
  };

  const loadHistory = () => {
    historyLoading = true;
    apiJson(`/api/v1/sessions/${encodeURIComponent(profileId)}`, {}, profileId)
      .then((res) => { if (!isCurrent()) return; historySessions = Array.isArray(res?.sessions) ? res.sessions : Array.isArray(res) ? res : []; historyLoading = false; if (!session && !report) render(); })
      .catch(() => { if (!isCurrent()) return; historyLoading = false; if (!session && !report) render(); });
  };
  loadHistory();

  const onSilentChanged = (ev) => {
    if (ev.detail?.enabled) { clearReplayExpiryTimer(); stopTimer(true); stopActiveSpeech(); if (recorder.isRecording) recorder.stop().catch(() => {}); if (isReplaying) isReplaying = false; }
    else if (session && !report && !promptReady && session.state?.phase === "PLAYING_PROMPT") { beginQuestionPrompt(session); return; }
    if (isCurrent()) render();
  };
  const onMicInterrupted = () => {
    stopTimer(true);
    showToast("마이크 연결이 중단되었습니다. '마이크 재연결 · 다시 녹음'을 눌러 이어서 녹음해 주세요.", "warn");
    if (isCurrent()) render();
  };
  const onVisChange = () => { if (document.visibilityState === "visible") { syncExamClock(); syncAnswerClock(); } };
  window.addEventListener("brainspeak:silent-mode-changed", onSilentChanged);
  window.addEventListener("brainspeak:mic-interrupted", onMicInterrupted);
  document.addEventListener("visibilitychange", onVisChange);

  render();
  return () => {
    window.removeEventListener("brainspeak:silent-mode-changed", onSilentChanged);
    window.removeEventListener("brainspeak:mic-interrupted", onMicInterrupted);
    document.removeEventListener("visibilitychange", onVisChange);
    if (disposeLaunchPanel) { disposeLaunchPanel(); disposeLaunchPanel = null; }
    questionGen += 1; clearReplayExpiryTimer(); stopTimer(false); stopExamClock(); stopActiveSpeech();
    if (recorder.isRecording) recorder.stop().catch(() => {});
    if (typeof window !== "undefined") window.__bsActiveExamRunning = false;
    setNativeKeepScreenOn(false); revokeRecordedAudioUrls();
  };
}

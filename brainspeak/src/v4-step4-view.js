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
import { renderStep4LaunchPanel, renderStep4Q7GatePanel } from "./v4-step4-history-panel.js";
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
  let examRemainingSec = 40 * 60;
  let finalizedCapture = null;
  let timerId = null;
  let examClockId = null;
  let replayExpiryTimer = null;
  let disposeLaunchPanel = null;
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

  const stopTimer = (preserveSeconds = false) => { if (timerId) { clearInterval(timerId); timerId = null; } if (!preserveSeconds) answerSec = 0; };
  const stopExamClock = () => { if (examClockId) { clearInterval(examClockId); examClockId = null; } };
  const startExamClock = () => {
    stopExamClock(); examRemainingSec = 40 * 60;
    examClockId = setInterval(() => {
      if (!isCurrent() || !session || report) { stopExamClock(); return; }
      examRemainingSec = Math.max(0, examRemainingSec - 1);
      const remEl = mountEl.querySelector("#v4CbtExamRemain");
      if (remEl) {
        remEl.textContent = `남은 시간 ${String(Math.floor(examRemainingSec / 60)).padStart(2, "0")}:${String(examRemainingSec % 60).padStart(2, "0")}`;
        if (examRemainingSec <= 300) remEl.classList.add("badge-crit");
      }
      if (examRemainingSec === 0) { stopExamClock(); showToast("전체 시험 제한 시간(40분)이 종료되었습니다. 현재 답변을 제출해 주세요.", "warn"); }
    }, 1000);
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
    finalizedCapture = {
      wavBlob: out?.wavBlob || null,
      durationSec: Number(out?.durationSec || answerSec || 0),
      transcript: String(out?.transcript || ""),
    };
    return finalizedCapture;
  };

  const startAutoRecord = async (gen, sid, qNo) => {
    stopTimer(false);
    finalizedCapture = null;
    if (gen !== questionGen || !isCurrent()) return;
    if (!getSilentCommuteMode()) {
      try {
        await recorder.start({ sessionId: sid, questionNo: qNo, persist: true, onAudioLevel: (lvl) => { const mEl = mountEl.querySelector("#v4MicLevelMeter"); if (mEl) mEl.value = Math.max(0, Math.min(1, Number(lvl || 0))); } });
      } catch (err) { showToast(`마이크 시작 불가: ${err.message} (녹음 근거 없이는 제출 차단)`, "crit"); }
    }
    if (gen !== questionGen || !isCurrent() || getSilentCommuteMode()) {
      if (recorder.isRecording) recorder.stop().catch(() => {});
      return;
    }
    timerId = setInterval(() => {
      if (gen !== questionGen || !isCurrent()) { stopTimer(false); return; }
      answerSec += 1;
      const el = mountEl.querySelector("#v4CbtTimer");
      if (el) el.textContent = `답변 ${String(Math.floor(answerSec / 60)).padStart(2, "0")}:${String(answerSec % 60).padStart(2, "0")}`;
      if (answerSec === 120) {
        showToast("답변 2분 경과 — 충분한 분량입니다. 자연스럽게 마무리 후 다음 문항으로 넘어가세요.", "good");
      }
    }, 1000);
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
        report,
        profileId,
        recordedAudioByQNo,
        onFixTopic: (fixCtx) => {
          const payload = typeof fixCtx === "string"
            ? { prefillTopic: fixCtx }
            : { prefillTopic: fixCtx?.topicId || "home", prefillRole: fixCtx?.role || "", prefillPromptEn: fixCtx?.promptEn || "" };
          ctx.navigate("step2", payload);
        },
        onNewMock: () => {
          revokeRecordedAudioUrls();
          report = null;
          session = null;
          loadHistory();
          render();
        },
        onGoStep2: () => ctx.navigate("step2"),
      });
      return;
    }

    if (session) {
      const phase = session.state?.phase || "RECORDING";
      const totalQ = Number(session.total_questions || 15);
      const curNo = Number(session.state?.current_question_no || 1);
      const cur = session.current_question || null;

      if (phase === "Q7_GATE") {
        const curDiff = Number(session.state?.current_difficulty || difficulty);
        renderStep4Q7GatePanel(mountEl, {
          curDiff,
          totalQ,
          onSelectDiff: async (newDiff) => {
            try {
              const updated = await apiJson(
                `/api/v1/exams/${session.session_id}/q7-gate`,
                { method: "POST", body: JSON.stringify({ new_difficulty: newDiff, timed_out: false }) },
                profileId
              );
              if (!isCurrent()) return;
              session = updated;
              replayUsed = false;
              render();
              await beginQuestionPrompt(session);
            } catch (err) {
              showToast(`난이도 조정 실패: ${err.message}`, "crit");
            }
          },
        });
        return;
      }

      const replayAllowed = promptReady && !replayUsed && !isReplaying && !isSubmitting && Date.now() - promptFinishedAtMs <= 5000;
      const promptText = getPromptText(cur);
      const curTopicLabel = cur?.topic && cur.topic !== "intro" ? formatTopicLabelKo(cur.topic) : "자기소개";
      const isPhoneRp = cur ? isPhoneRoleplayQuestion(cur.combo_type, cur.combo_role) : false;
      const remMin = String(Math.floor(examRemainingSec / 60)).padStart(2, "0");
      const remSec = String(examRemainingSec % 60).padStart(2, "0");
      const statusBadge = isSubmitting
        ? `<span class="badge badge-accent">제출 · 분석 중...</span>`
        : promptReady && !isReplaying
          ? `<span class="badge badge-crit">● 녹음 중 · 말씀하세요</span>`
          : `<span class="badge badge-accent">질문 듣는 중...</span>`;
      mountEl.innerHTML = `
        <section class="v4-card">
          ${isPhoneRp ? `<div class="phone-banner">전화 롤플레이 · ${escapeHtml(cur.combo_role === "rp_ask" ? "Q11 질문하기" : "Q12 문제 해결")}</div>` : cur?.combo_role === "rp_past" ? `<div class="badge badge-warn">Q13 · 과거 경험 답변</div>` : ""}
          <div class="row-wrap">
            <span class="badge" id="v4CbtQBadge">Q${curNo} / ${totalQ}</span>
            <span class="badge">${escapeHtml(curTopicLabel)}</span>
            ${statusBadge}
            <span class="badge badge-warn" id="v4CbtTimer">답변 ${String(Math.floor(answerSec / 60)).padStart(2, "0")}:${String(answerSec % 60).padStart(2, "0")}</span>
            <span class="badge ${examRemainingSec <= 300 ? "badge-crit" : ""}" id="v4CbtExamRemain">남은 시간 ${remMin}:${remSec}</span>
          </div>
          <div class="v5-mic-row mt-6">
            <span class="muted small">마이크 입력</span>
            <meter id="v4MicLevelMeter" class="v5-mic-meter" min="0" max="1" low="0.06" high="0.4" optimum="0.5" value="0"></meter>
          </div>
          ${
            cur
              ? `<div class="beat-stage">
                  <div>${blindPromptMode ? "실전 청취 모드 — 질문 음성에 집중하세요" : escapeHtml(promptText)}</div>
                  ${!blindPromptMode && cur.prompt_hint_ko ? `<div class="muted">${escapeHtml(cur.prompt_hint_ko)}</div>` : ""}
                </div>`
              : ""
          }
          <div class="row-wrap">
            <button type="button" id="v4CbtReplayBtn" class="btn" ${replayAllowed ? "" : "disabled"}>질문 재청취 (5초 내 1회)</button>
            <button type="button" id="v4CbtBlindToggle" class="btn">${blindPromptMode ? "질문 보기" : "질문 가리기"}</button>
            <button type="button" id="v4CbtNextBtn" class="btn btn-primary" ${!promptReady || isSubmitting || isReplaying ? "disabled" : ""}>${isSubmitting ? "제출 중..." : curNo >= totalQ ? "시험 완료 · 리포트 보기" : "녹음 완료 · 다음 문항"}</button>
            <button type="button" id="v4CbtAbortBtn" class="btn btn-crit">시험 종료</button>
          </div>
        </section>
      `;

      mountEl.querySelector("#v4CbtBlindToggle")?.addEventListener("click", () => {
        blindPromptMode = !blindPromptMode;
        render();
      });

      mountEl.querySelector("#v4CbtReplayBtn")?.addEventListener("click", async () => {
        if (!promptReady || replayUsed || isReplaying || Date.now() - promptFinishedAtMs > 5000) {
          showToast("질문 종료 후 5초 이내 1회만 재청취 가능합니다.", "warn");
          return;
        }
        const myGen = questionGen;
        isReplaying = true;
        render();
        try {
          await apiJson(`/api/v1/exams/${session.session_id}/replay`, { method: "POST", body: JSON.stringify({}) }, profileId);
          if (myGen !== questionGen || !isCurrent()) { isReplaying = false; return; }
          replayUsed = true;
          clearReplayExpiryTimer();
          const finishReplay = () => {
            if (myGen !== questionGen) return;
            isReplaying = false;
            if (isCurrent()) render();
          };
          if (!getSilentCommuteMode() && promptText) speakEnglishText(promptText, 1.0, finishReplay);
          else finishReplay();
        } catch (err) {
          isReplaying = false;
          if (isCurrent()) render();
          showToast(`재청취 불가: ${err.message}`, "warn");
        }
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
          const res = await submitIdempotentFormWithOutbox({
            path: `/api/v1/exams/${session.session_id}/answer`,
            attemptId: `exam_${session.session_id}_q${curNo}_${Date.now()}`,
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
          session = res;
          isSubmitting = false;
          finalizedCapture = null;
          if (res.audio_retry_required) {
            const reasonTxt = Array.isArray(res.audio_quality_reasons) && res.audio_quality_reasons.length > 0
              ? res.audio_quality_reasons.join(", ")
              : "음성 입력 부족";
            showToast(`음성 재녹음이 필요합니다 (${reasonTxt}). 다시 또렷하게 말씀해 주세요.`, "warn");
            promptReady = true;
            render();
            await startAutoRecord(myGen, session.session_id, curNo);
            return;
          }
          replayUsed = false;
          if (res.state?.phase === "COMPLETED" || (!res.current_question && curNo >= totalQ)) {
            report = await apiJson(`/api/v1/exams/${session.session_id}/report`, {}, profileId);
            if (isCurrent()) render();
            return;
          }
          render();
          await beginQuestionPrompt(session);
        } catch (err) {
          isSubmitting = false;
          if (isCurrent()) render();
          showToast(`답변 제출 실패: ${err.message}`, "crit");
        }
      });

      mountEl.querySelector("#v4CbtAbortBtn")?.addEventListener("click", () => {
        questionGen += 1; isSubmitting = false; isReplaying = false;
        clearReplayExpiryTimer(); stopActiveSpeech(); stopTimer(false); stopExamClock(); setNativeKeepScreenOn(false);
        if (recorder.isRecording) recorder.stop().catch(() => {});
        revokeRecordedAudioUrls(); session = null; finalizedCapture = null; loadHistory(); render();
      });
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
          revokeRecordedAudioUrls();
          const created = await apiJson("/api/v1/exams/start", {
            method: "POST",
            body: JSON.stringify({ profile_id: profileId, initial_difficulty: difficulty, selected_surveys: selectedSurveys, seed_index: Math.floor(Date.now() / 1000) % 10000 }),
          }, profileId);
          if (!isCurrent()) return;
          session = created; replayUsed = false; setNativeKeepScreenOn(true); startExamClock(); render();
          await beginQuestionPrompt(session);
        } catch (err) { showToast(`모의고사 시작 실패: ${err.message}`, "crit"); }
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
    if (ev.detail?.enabled) {
      clearReplayExpiryTimer();
      stopTimer(true);
      stopActiveSpeech();
      if (recorder.isRecording) recorder.stop().catch(() => {});
      if (isReplaying) isReplaying = false;
    }
    if (isCurrent() && !session) render();
    else if (isCurrent() && ev.detail?.enabled) render();
  };
  window.addEventListener("brainspeak:silent-mode-changed", onSilentChanged);

  render();
  return () => {
    window.removeEventListener("brainspeak:silent-mode-changed", onSilentChanged);
    if (disposeLaunchPanel) { disposeLaunchPanel(); disposeLaunchPanel = null; }
    questionGen += 1;
    clearReplayExpiryTimer();
    stopTimer(false);
    stopExamClock();
    stopActiveSpeech();
    if (recorder.isRecording) recorder.stop().catch(() => {});
    if (typeof window !== "undefined") window.__bsActiveExamRunning = false;
    setNativeKeepScreenOn(false);
    revokeRecordedAudioUrls();
  };
}

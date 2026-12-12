/**
 * Destination 2 & Arena 1: Full-Screen Zero-Chrome OPIc CBT Booth (`100dvh`).
 *
 * Enforces:
 * - SSOT `EXAM_PHASES` & pure `arenaReducer` (`Q7_GATE` opens Q7 modal; unknown phase -> `BLOCKED`)
 * - Blind Audio by default in Real Exam mode (optional hint toggle ONLY in Practice mode)
 * - Crafted static SVG EVA portrait + real-time audio level ring + 5.0s Replay countdown ring
 * - Chunk-first IndexedDB zero-loss audio persistence + Append-Only Outbox (`attempt_id`)
 */

import {
  ARENA_BLOCKED_PHASE,
  EXAM_PHASES,
  REPLAY_WINDOW_MS,
  arenaReducer,
  computeQuestionPaceTone,
  computeReplayEligibility,
  createInitialArenaState,
  formatElapsedTimer,
  formatRemainingExamClock,
  formatReplayButtonLabel,
  shouldShowPromptTranscript,
} from "./brainspeak-viewmodel.js";
import { $, apiForm, apiJson, showToast, submitIdempotentFormWithOutbox } from "./api-client.js";
import {
  MicrophoneRecorder,
  drawWaveformCanvas,
  playBeep,
  playStaticKeyOrSpeak,
  startSpeechDictation,
  stopActiveSpeech,
} from "./audio-bridge.js";
import { bindCbtSetupHubControls, renderSilentCbtQuiz } from "./cbt-hub-helpers.js";
import { createAttemptId } from "./idb-outbox.js";

const RING_CIRCUMFERENCE = 515;

export function initCbtArenaView({
  getProfileId,
  setArenaMode,
  onOpenReport,
  onLaunchFast10,
  onActivityChanged,
}) {
  let arenaState = createInitialArenaState("real");
  let activeSession = null;
  let examStartedAtMs = null;
  let questionStartedAtMs = null;
  let clockInterval = null;
  let replayInterval = null;
  let pendingAttempt = null;
  let liveTranscript = "";
  let livePeaks = [];
  let injectedSeed = 0;
  const recorder = new MicrophoneRecorder();
  let speechRec = null;

  function setEvaRingLevel(level0to1) {
    const ring = $("evaAudioRing");
    if (!ring) return;
    ring.classList.toggle("speaking", level0to1 > 0.08);
    ring.setAttribute("r", String(Math.round(70 + Math.min(1, level0to1) * 7)));
  }

  function updateReplayRingAndButton() {
    const btn = $("cbtReplayBtn");
    const ring = $("evaReplayRing");
    if (!btn || !activeSession) return;
    const elig = computeReplayEligibility(
      arenaState.phase,
      arenaState.promptFinishedAtMs,
      arenaState.replayUsed,
      Date.now(),
    );
    btn.disabled = !elig.allowed;
    btn.textContent = formatReplayButtonLabel(elig);
    if (ring) {
      const ratio = elig.allowed ? elig.remainingMs / REPLAY_WINDOW_MS : 0;
      const offset = Math.round(RING_CIRCUMFERENCE * (1 - ratio));
      ring.setAttribute("stroke-dashoffset", String(offset));
    }
  }

  function stopClocks() {
    clearInterval(clockInterval);
    clearInterval(replayInterval);
    clockInterval = null;
    replayInterval = null;
  }

  function startClocks() {
    stopClocks();
    questionStartedAtMs = Date.now();
    clockInterval = setInterval(() => {
      const qSec = questionStartedAtMs ? (Date.now() - questionStartedAtMs) / 1000 : 0;
      const pace = computeQuestionPaceTone(qSec);
      if ($("cbtQuestionTimer")) {
        $("cbtQuestionTimer").textContent = `${formatElapsedTimer(qSec)} · ${pace.hintKo}`;
      }
      if (examStartedAtMs && $("cbtTotalClockTag")) {
        const rem = formatRemainingExamClock((Date.now() - examStartedAtMs) / 1000);
        $("cbtTotalClockTag").textContent = rem.label;
        $("cbtTotalClockTag").className = `mono tag ${rem.warning ? "tag-crit" : ""}`;
      }
    }, 500);
    replayInterval = setInterval(updateReplayRingAndButton, 200);
  }

  function isArenaBlocked() {
    return Boolean(arenaState.blocked || arenaState.phase === ARENA_BLOCKED_PHASE);
  }

  function renderArena() {
    const blockedEl = $("cbtBlockedBanner");
    if (isArenaBlocked()) {
      stopClocks();
      if (blockedEl) {
        blockedEl.textContent = `FAIL-CLOSED 차단: 알 수 없는 시험 상태(${arenaState.blockedReason})가 감지되어 진행을 중지했습니다.`;
        blockedEl.classList.remove("hidden");
      }
      for (const id of ["cbtMicOrbBtn", "cbtNextQuestionBtn", "cbtReplayBtn", "cbtPracticeHintBtn"]) {
        if ($(id)) $(id).disabled = true;
      }
      $("q7GateModal")?.classList.remove("open");
      return;
    }
    blockedEl?.classList.add("hidden");
    for (const id of ["cbtMicOrbBtn", "cbtNextQuestionBtn", "cbtPracticeHintBtn"]) {
      if ($(id)) $(id).disabled = false;
    }

    if (arenaState.phase === EXAM_PHASES.COMPLETED && activeSession) {
      const completedId = activeSession.session_id;
      stopClocks();
      $("q7GateModal")?.classList.remove("open");
      activeSession = null;
      arenaState = arenaReducer(arenaState, { type: "RESET_ARENA" });
      onOpenReport?.(completedId);
      return;
    }

    $("q7GateModal")?.classList.toggle("open", arenaState.showQ7Modal);
    if (arenaState.showQ7Modal) {
      if ($("cbtPhaseCaption")) $("cbtPhaseCaption").textContent = "Q7 완료 — 후반부 난이도를 선택해 주세요";
      return;
    }

    const q = activeSession?.current_question;
    if ($("cbtQuestionHeading")) {
      $("cbtQuestionHeading").textContent = `Q${arenaState.currentQuestionNo} / ${arenaState.totalQuestions}`;
    }
    if ($("cbtComboTag")) $("cbtComboTag").textContent = String(q?.combo_type || "SURVEY").toUpperCase();
    if ($("cbtProgressMeter")) {
      $("cbtProgressMeter").max = arenaState.totalQuestions;
      $("cbtProgressMeter").value = Math.max(1, arenaState.currentQuestionNo);
    }

    const hintBtn = $("cbtPracticeHintBtn");
    const drawer = $("cbtPromptDrawer");
    if (hintBtn) {
      hintBtn.classList.toggle("hidden", arenaState.mode !== "practice");
      hintBtn.textContent = arenaState.hintRevealed ? "자막 힌트 닫기" : "자막 힌트 보기";
    }
    const showText = shouldShowPromptTranscript(arenaState.mode, arenaState.hintRevealed);
    if (drawer) {
      drawer.classList.toggle("hidden", !showText);
      $("cbtPromptEnText").textContent = showText && q ? q.prompt_en : "";
      $("cbtPromptKoText").textContent = showText && q ? q.prompt_hint_ko : "";
    }

    if ($("cbtPhaseCaption")) {
      $("cbtPhaseCaption").textContent =
        arenaState.phase === EXAM_PHASES.PLAYING_PROMPT
          ? "EVA 질문 음성을 주의 깊게 들으세요 (자막 블라인드)"
          : recorder.isRecording
            ? "답변 녹음 중 — 완료 후 버튼을 다시 누르세요"
            : pendingAttempt
              ? "로컬 IDB 저장 완료 — 다음 문항으로 제출하세요"
              : "중앙 마이크 버튼을 눌러 답변을 시작하세요";
    }

    renderSilentCbtQuiz({
      q,
      questionNo: arenaState.currentQuestionNo || 1,
      onCompleted: async ({ transcript, attempt }) => {
        liveTranscript = transcript;
        pendingAttempt = attempt;
        await submitCurrentAnswer();
      },
    });
    updateReplayRingAndButton();
  }

  function syncSessionAndPlayIfPrompt(session, modeOverride) {
    activeSession = session;
    const prevPhase = arenaState.phase;
    const prevQ = arenaState.currentQuestionNo;
    arenaState = arenaReducer(arenaState, {
      type: "SESSION_SYNCED",
      session,
      mode: modeOverride || arenaState.mode,
      nowMs: Date.now(),
    });
    renderArena();

    const q = session?.current_question;
    if (
      arenaState.phase === EXAM_PHASES.PLAYING_PROMPT &&
      q &&
      (prevPhase !== EXAM_PHASES.PLAYING_PROMPT || prevQ !== arenaState.currentQuestionNo || arenaState.replayUsed)
    ) {
      setEvaRingLevel(0.55);
      playStaticKeyOrSpeak(q.question_id, q.prompt_en, 1.0, async () => {
        setEvaRingLevel(0.0);
        if (!activeSession || arenaState.phase !== EXAM_PHASES.PLAYING_PROMPT) return;
        try {
          const updated = await apiJson(
            `/api/v1/exams/${activeSession.session_id}/prompt-finished`,
            { method: "POST", body: JSON.stringify({}) },
            getProfileId(),
          );
          activeSession = updated;
          arenaState = arenaReducer(arenaState, {
            type: "SESSION_SYNCED",
            session: updated,
            nowMs: Date.now(),
          });
          playBeep(660, 95);
          renderArena();
        } catch {
          // Ignore duplicate prompt finish
        }
      });
    }
  }

  async function stopRecordingCapture() {
    if (isArenaBlocked()) return;
    const res = await recorder.stop();
    try { speechRec?.stop(); } catch { /* ignore */ }
    setEvaRingLevel(0.0);
    arenaState = arenaReducer(arenaState, { type: "RECORDING_STOPPED" });
    $("cbtMicOrbBtn")?.classList.remove("recording");
    if ($("cbtMicOrbLabel")) $("cbtMicOrbLabel").textContent = "재녹음";
    if ($("cbtIdbBadge")) $("cbtIdbBadge").textContent = "IDB 청크 무유실 저장됨";

    if (res.syntheticTranscript) liveTranscript = res.syntheticTranscript;
    if (res.wavBlob && (!liveTranscript || liveTranscript.split(/\s+/).length < 3)) {
      if ($("cbtPhaseCaption")) $("cbtPhaseCaption").textContent = "로컬 Whisper 음성 전사 중...";
      try {
        const fd = new FormData();
        fd.append("audio", res.wavBlob, "cbt.wav");
        fd.append("duration_s", String(res.durationSec || 0));
        const stt = await apiForm("/api/v1/stt/transcribe", fd, getProfileId());
        if (stt.transcript) liveTranscript = stt.transcript;
      } catch {
        // Server will transcribe during submit_answer when reachable
      }
    }
    pendingAttempt = res;
    renderArena();
  }

  async function submitCurrentAnswer() {
    if (isArenaBlocked() || !activeSession) return;
    if (recorder.isRecording) await stopRecordingCapture();
    if (isArenaBlocked()) return;
    const attempt = pendingAttempt || { attemptId: createAttemptId("ans"), wavBlob: null, durationSec: 12 };
    const nextBtn = $("cbtNextQuestionBtn");
    if (nextBtn) nextBtn.disabled = true;
    try {
      const data = await submitIdempotentFormWithOutbox({
        path: `/api/v1/exams/${activeSession.session_id}/answer`,
        attemptId: attempt.attemptId,
        fields: {
          transcript: liveTranscript.trim(),
          duration_s: attempt.durationSec || 12,
          target_grade: $("examTargetGrade")?.value || "IH",
          current_grade: "IM2",
          expected_question_number: arenaState.currentQuestionNo,
        },
        wavBlob: attempt.wavBlob,
        profileId: getProfileId(),
      });
      pendingAttempt = null;
      liveTranscript = "";
      if (data.audio_retry_required) {
        playBeep(300, 200);
        const alertBox = $("cbtRetryAlert");
        if (alertBox) {
          alertBox.textContent = `음성 품질 재녹음 필요: ${(data.audio_quality_reasons || []).join(", ")}`;
          alertBox.classList.remove("hidden");
        }
      } else {
        $("cbtRetryAlert")?.classList.add("hidden");
        questionStartedAtMs = Date.now();
        onActivityChanged?.();
        hubCtl.refreshRecentSessions();
      }
      syncSessionAndPlayIfPrompt(data);
    } catch (err) {
      showToast(`답변 제출 오류: ${err.message}`, "crit");
    } finally {
      if (nextBtn) nextBtn.disabled = isArenaBlocked();
    }
  }

  async function startExamWithOptions({ surveysOverride = null, storyTitle = "" } = {}) {
    const selected =
      surveysOverride ||
      [...document.querySelectorAll("#surveyChips .chip.selected")].map((c) => c.dataset.topic);
    if (selected.length < 2) {
      showToast("서베이 주제를 최소 2개 이상 선택해 주세요.", "warn");
      return;
    }
    const chosenMode = $("cbtExamMode")?.value === "practice" ? "practice" : "real";
    try {
      const sess = await apiJson(
        "/api/v1/exams/start",
        {
          method: "POST",
          body: JSON.stringify({
            profile_id: getProfileId(),
            initial_difficulty: Number($("examDifficulty")?.value || 5),
            selected_surveys: selected,
            seed_index: injectedSeed,
          }),
        },
        getProfileId(),
      );
      injectedSeed += 1;
      arenaState = createInitialArenaState(chosenMode);
      examStartedAtMs = Date.now();
      pendingAttempt = null;
      liveTranscript = "";
      $("cbtRetryAlert")?.classList.add("hidden");
      if (storyTitle) showToast(`스토리(${storyTitle}) 연계 주제로 실전 CBT를 시작합니다.`, "good");
      setArenaMode("cbt");
      startClocks();
      syncSessionAndPlayIfPrompt(sess, chosenMode);
    } catch (err) {
      showToast(`CBT 시작 실패: ${err.message}`, "crit");
    }
  }

  const hubCtl = bindCbtSetupHubControls({
    getProfileId,
    onOpenReport,
    onStartExam: () => startExamWithOptions(),
    onLaunchFast10,
  });

  $("cbtPracticeHintBtn")?.addEventListener("click", () => {
    if (isArenaBlocked()) return;
    arenaState = arenaReducer(arenaState, { type: "TOGGLE_PRACTICE_HINT" });
    renderArena();
  });

  $("cbtReplayBtn")?.addEventListener("click", async () => {
    if (isArenaBlocked() || !activeSession) return;
    try {
      const updated = await apiJson(
        `/api/v1/exams/${activeSession.session_id}/replay`,
        { method: "POST", body: JSON.stringify({}) },
        getProfileId(),
      );
      syncSessionAndPlayIfPrompt(updated);
    } catch {
      playBeep(320, 160);
    }
  });

  $("cbtMicOrbBtn")?.addEventListener("click", async () => {
    if (isArenaBlocked()) return;
    if (recorder.isRecording) {
      await stopRecordingCapture();
      return;
    }
    try {
      livePeaks = [];
      liveTranscript = "";
      await recorder.start({
        sessionId: activeSession?.session_id || "",
        questionNo: arenaState.currentQuestionNo,
        hallNoisePercent: Number($("hallNoiseLevel")?.value || 0),
        onAudioLevel: (lvl) => setEvaRingLevel(lvl),
        onPeakChunk: (samples) => {
          let maxA = 0;
          for (let i = 0; i < samples.length; i += 1) maxA = Math.max(maxA, Math.abs(samples[i]));
          livePeaks.push(Math.min(1, maxA * 2.6));
          if (livePeaks.length > 56) livePeaks.shift();
          drawWaveformCanvas($("cbtWaveformCanvas"), livePeaks);
        },
      });
      arenaState = arenaReducer(arenaState, { type: "RECORDING_STARTED" });
      $("cbtMicOrbBtn")?.classList.add("recording");
      if ($("cbtMicOrbLabel")) $("cbtMicOrbLabel").textContent = "녹음 완료";
      if ($("cbtIdbBadge")) $("cbtIdbBadge").textContent = "로컬 IDB 실시간 저장 중";
      speechRec = startSpeechDictation((txt) => { liveTranscript = txt; });
      renderArena();
    } catch (err) {
      showToast(`마이크 시작 실패: ${err.message}`, "crit");
    }
  });

  $("cbtNextQuestionBtn")?.addEventListener("click", () => { if (!isArenaBlocked()) submitCurrentAnswer(); });

  document.querySelectorAll("[data-q7-choice]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (isArenaBlocked() || !activeSession) return;
      const delta = Number(btn.dataset.q7Choice || 0);
      const nextDiff = Math.max(2, Math.min(6, arenaState.initialDifficulty + delta));
      try {
        const updated = await apiJson(
          `/api/v1/exams/${activeSession.session_id}/q7-gate`,
          { method: "POST", body: JSON.stringify({ new_difficulty: nextDiff }) },
          getProfileId(),
        );
        syncSessionAndPlayIfPrompt(updated);
      } catch (err) {
        showToast(`Q7 난이도 조정 실패: ${err.message}`, "crit");
      }
    });
  });

  $("cbtExitBtn")?.addEventListener("click", async () => {
    stopActiveSpeech();
    if (recorder.isRecording) await recorder.stop();
    stopClocks();
    $("q7GateModal")?.classList.remove("open");
    arenaState = arenaReducer(arenaState, { type: "RESET_ARENA" });
    setArenaMode("none");
  });

  return {
    startExamWithOptions,
    refreshRecentSessions: hubCtl.refreshRecentSessions,
    onSilentModeChanged: () => {
      if (document.body.dataset.arena === "cbt") renderArena();
    },
    injectUnknownPhaseForTest: (rawPhase) => {
      arenaState = arenaReducer(arenaState, {
        type: "SESSION_SYNCED",
        session: { session_id: "test-blocked", state: { phase: rawPhase } },
      });
      renderArena();
    },
  };
}

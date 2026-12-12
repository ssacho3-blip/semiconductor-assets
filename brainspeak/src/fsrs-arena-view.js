/**
 * Destination 5 & Arena 4: BrainDeck-Grade 1-Card FSRS-5 Voice Retrieval Arena (`100dvh`).
 *
 * Implements:
 * - Zero-Chrome 1-card focus screen: Korean cue front, English answer hidden
 * - 3-second voice recall check (or silent recall in Silent Commute Mode)
 * - Reveal via `Space` or tap -> FSRS-5 next-interval preview (`10m / 1d / 3d / 16d` or `4d / 11d`)
 * - Touch swipe left (`Again=1`) / swipe right (`Good=3`)
 * - Keyboard shortcuts: `Space`, `1`~`4`, `H` (audio hint), `Esc` (exit), `Ctrl+Z` / `Cmd+Z` Undo
 * - 7-Day Weakness Deck 1-Tap Builder + Profile / Exam D-Day / Server Gateway Settings
 */

import {
  evaluateVoiceRecallMatch,
  previewFsrsIntervals,
  summarizeDueCards,
} from "./brainspeak-viewmodel.js";
import {
  $,
  apiForm,
  apiJson,
  escapeHtml,
  getApiBaseUrl,
  getCachedCapabilities,
  getSilentCommuteMode,
  negotiateCapabilities,
  setApiBaseUrl,
  showToast,
} from "./api-client.js";
import { MicrophoneRecorder, speakEnglishText, startSpeechDictation } from "./audio-bridge.js";
import { broadcastSyncEvent } from "./idb-outbox.js";

export function initFsrsArenaView({ getProfileId, setArenaMode, onActivityChanged }) {
  let allCards = [];
  let arenaQueue = [];
  let currentCard = null;
  let answerRevealed = false;
  let undoStack = []; // [{ card, snapshot }]
  let ratingInFlight = false;
  let swipeStartX = null;
  let currentProfile = null;
  const recallRecorder = new MicrophoneRecorder();

  async function refreshHubAndCards() {
    const pid = getProfileId();
    try {
      const [cards, prof] = await Promise.all([
        apiJson(`/api/v1/cards/${pid}`, {}, pid),
        apiJson(`/api/v1/profile/${pid}`, {}, pid),
      ]);
      allCards = cards;
      currentProfile = prof;

      const sum = summarizeDueCards(cards, Date.now());
      if ($("fsrsCountBadge")) $("fsrsCountBadge").textContent = `전체 ${sum.total}장 · 오늘 대기 ${sum.dueNow}장`;

      const prevBox = $("fsrsPreviewList");
      if (prevBox) {
        prevBox.innerHTML = cards
          .slice(0, 6)
          .map(
            (c) => `<div class="trend-row">
              <span><strong>${escapeHtml(c.meaning_ko)}</strong></span>
              <span class="mono text-muted-sm">${escapeHtml(c.phase)} · S=${Number(c.stability || 0).toFixed(1)}d</span>
            </div>`,
          )
          .join("");
      }

      if ($("profDisplayName")) $("profDisplayName").value = prof.display_name || "";
      if ($("profDdayInput")) $("profDdayInput").value = prof.exam_dday_ymd || "";
      if ($("profCurrentGrade")) $("profCurrentGrade").value = prof.current_grade || "IM2";
      if ($("profTargetGrade")) $("profTargetGrade").value = prof.target_grade || "IH";
      if ($("apiBaseInput")) $("apiBaseInput").value = getApiBaseUrl();

      const cap = getCachedCapabilities()?.capabilities;
      if (cap && $("capabilitiesSummary")) {
        $("capabilitiesSummary").textContent =
          `협상 상태: STT=${cap.stt?.status}(${cap.stt?.engine}) · LLM=${cap.llm?.status}(${cap.llm?.engine}) · TTS=${cap.tts?.engine} · GOP=${cap.gop?.status} · SYNC=${cap.sync?.status}`;
      }
    } catch {
      // Keep calm state offline
    }
  }

  function renderArenaCard() {
    if ($("fsrsUndoBtn")) $("fsrsUndoBtn").disabled = undoStack.length === 0;
    if ($("fsrsRemainingCounter")) $("fsrsRemainingCounter").textContent = `남은 카드 ${arenaQueue.length}장`;

    currentCard = arenaQueue[0] || null;
    answerRevealed = false;
    if ($("fsrsVoiceRecallResult")) $("fsrsVoiceRecallResult").textContent = "";

    if (!currentCard) {
      if ($("fsrsCueKo")) $("fsrsCueKo").textContent = "오늘 복습 큐를 모두 완료했습니다";
      $("fsrsCoverBox")?.classList.add("hidden");
      $("fsrsAnswerBox")?.classList.add("hidden");
      $("fsrsRatingDock")?.classList.add("hidden");
      $("fsrsVoiceRow")?.classList.add("hidden");
      return;
    }

    $("fsrsVoiceRow")?.classList.toggle("hidden", getSilentCommuteMode());
    $("fsrsCoverBox")?.classList.remove("hidden");
    $("fsrsAnswerBox")?.classList.add("hidden");
    $("fsrsRatingDock")?.classList.add("hidden");

    if ($("fsrsCardTag")) $("fsrsCardTag").textContent = currentCard.source_tag || "WEAKNESS";
    if ($("fsrsCardStats")) {
      $("fsrsCardStats").textContent = `${currentCard.phase} · reps=${currentCard.reps} · S=${Number(currentCard.stability || 0).toFixed(1)}d`;
    }
    if ($("fsrsCueKo")) $("fsrsCueKo").textContent = currentCard.meaning_ko;
    if ($("fsrsExprEn")) $("fsrsExprEn").textContent = currentCard.expression;
    if ($("fsrsExampleEn")) $("fsrsExampleEn").textContent = `"${currentCard.example_en}"`;

    const ivls = previewFsrsIntervals(currentCard, Date.now());
    if ($("fsrsIvl1")) $("fsrsIvl1").textContent = ivls["1"];
    if ($("fsrsIvl2")) $("fsrsIvl2").textContent = ivls["2"];
    if ($("fsrsIvl3")) $("fsrsIvl3").textContent = ivls["3"];
    if ($("fsrsIvl4")) $("fsrsIvl4").textContent = ivls["4"];
  }

  function revealCurrentAnswer() {
    if (!currentCard || answerRevealed) return;
    answerRevealed = true;
    $("fsrsCoverBox")?.classList.add("hidden");
    $("fsrsAnswerBox")?.classList.remove("hidden");
    $("fsrsRatingDock")?.classList.remove("hidden");
  }

  function setRatingButtonsDisabled(disabled) {
    document.querySelectorAll("[data-fsrs-rate]").forEach((btn) => {
      btn.disabled = disabled;
    });
  }

  async function rateCurrentCard(ratingVal) {
    if (ratingInFlight || !currentCard) return;
    if (!answerRevealed) revealCurrentAnswer();
    const targetCard = currentCard;
    const ratedCardId = targetCard.card_id;
    ratingInFlight = true;
    setRatingButtonsDisabled(true);
    if ($("fsrsUndoBtn")) $("fsrsUndoBtn").disabled = true;
    try {
      const res = await apiJson(
        `/api/v1/cards/${ratedCardId}/review`,
        { method: "POST", body: JSON.stringify({ rating: Number(ratingVal) }) },
        getProfileId(),
      );
      const snapshot = res.previous_snapshot || {
        difficulty: targetCard.difficulty,
        stability: targetCard.stability,
        reps: targetCard.reps,
        lapses: targetCard.lapses,
        phase: targetCard.phase,
        due_at_ms: targetCard.due_at_ms,
        last_review_ms: targetCard.last_review_ms,
      };
      undoStack.push({ card: targetCard, snapshot });
      arenaQueue = arenaQueue.filter((c) => c.card_id !== ratedCardId);
      renderArenaCard();
      broadcastSyncEvent("CARD_REVIEWED", { cardId: ratedCardId });
      onActivityChanged?.();
      refreshHubAndCards();
    } catch (err) {
      showToast(`카드 평가 저장 실패: ${err.message}`, "crit");
    } finally {
      ratingInFlight = false;
      setRatingButtonsDisabled(false);
      if ($("fsrsUndoBtn")) $("fsrsUndoBtn").disabled = undoStack.length === 0;
    }
  }

  async function undoLastReview() {
    if (ratingInFlight || !undoStack.length) return;
    const last = undoStack[undoStack.length - 1];
    ratingInFlight = true;
    setRatingButtonsDisabled(true);
    if ($("fsrsUndoBtn")) $("fsrsUndoBtn").disabled = true;
    try {
      const res = await apiJson(
        `/api/v1/cards/${last.card.card_id}/restore`,
        { method: "POST", body: JSON.stringify(last.snapshot) },
        getProfileId(),
      );
      undoStack.pop();
      const restoredCard = res.card || { ...last.card, ...last.snapshot };
      arenaQueue = [restoredCard, ...arenaQueue.filter((c) => c.card_id !== restoredCard.card_id)];
      renderArenaCard();
      showToast(`실행 취소 완료: "${restoredCard.expression}" 카드로 되돌렸습니다.`, "good");
      onActivityChanged?.();
      refreshHubAndCards();
    } catch (err) {
      showToast(`실행 취소 실패: ${err.message}`, "crit");
    } finally {
      ratingInFlight = false;
      setRatingButtonsDisabled(false);
      if ($("fsrsUndoBtn")) $("fsrsUndoBtn").disabled = undoStack.length === 0;
    }
  }

  async function openFsrsArenaWithCards(customCards = null) {
    if (!customCards && !allCards.length) await refreshHubAndCards();
    const pool = customCards || allCards;
    const now = Date.now();
    const due = pool.filter((c) => Number(c.due_at_ms) <= now);
    arenaQueue = [...(due.length ? due : pool)];
    undoStack = [];
    setArenaMode("fsrs");
    renderArenaCard();
    $("fsrsFocusCard")?.focus();
  }

  async function launchWeaknessDeck7d() {
    try {
      const res = await apiJson(
        "/api/v1/decks/weakness-7d",
        { method: "POST", body: JSON.stringify({ profile_id: getProfileId() }) },
        getProfileId(),
      );
      showToast(`최근 7일 약점 집중 덱(${res.deck_count}장)이 준비되었습니다.`, "good");
      await refreshHubAndCards();
      await openFsrsArenaWithCards(res.cards);
    } catch (err) {
      showToast(`약점 덱 생성 실패: ${err.message}`, "crit");
    }
  }

  // 3-Second Voice Recall Check
  $("fsrsVoiceRecallBtn")?.addEventListener("click", async () => {
    if (!currentCard) return;
    const out = $("fsrsVoiceRecallResult");
    if (recallRecorder.isRecording) {
      const stopped = await recallRecorder.stop();
      $("fsrsVoiceRecallBtn").textContent = "3초 안에 영어로 말해보기";
      let spoken = stopped.syntheticTranscript || "";
      if (stopped.wavBlob && !spoken) {
        const fd = new FormData();
        fd.append("audio", stopped.wavBlob, "recall.wav");
        const stt = await apiForm("/api/v1/stt/transcribe", fd, getProfileId()).catch(() => ({}));
        spoken = stt.transcript || "";
      }
      const ev = evaluateVoiceRecallMatch(currentCard.expression, spoken);
      if (out) {
        out.textContent = spoken
          ? `인식 "${spoken}" · 일치율 ${Math.round(ev.overlapRatio * 100)}% (${ev.matched ? "알맞음 3 권장" : "다시 1 권장"})`
          : "음성 저장됨 — 정답을 공개하고 스스로 비교하세요";
      }
      revealCurrentAnswer();
      return;
    }

    try {
      let liveDict = "";
      await recallRecorder.start({ sessionId: "fsrs_recall", questionNo: 1 });
      $("fsrsVoiceRecallBtn").textContent = "발화 완료 (확인)";
      if (out) out.textContent = "3초 내 영어로 말해보세요...";
      const sr = startSpeechDictation((txt) => { liveDict = txt; });
      setTimeout(async () => {
        if (recallRecorder.isRecording) {
          try { sr?.stop(); } catch { /* ignore */ }
          const stopped = await recallRecorder.stop();
          $("fsrsVoiceRecallBtn").textContent = "3초 안에 영어로 말해보기";
          const spoken = stopped.syntheticTranscript || liveDict;
          const ev = evaluateVoiceRecallMatch(currentCard.expression, spoken);
          if (out) {
            out.textContent = spoken
              ? `인식 "${spoken}" · 일치율 ${Math.round(ev.overlapRatio * 100)}%`
              : "3초 인출 종료 — 정답을 확인하세요";
          }
          revealCurrentAnswer();
        }
      }, 3200);
    } catch (err) {
      showToast(`마이크 인출 실패: ${err.message}`, "crit");
    }
  });

  $("fsrsRevealBtn")?.addEventListener("click", revealCurrentAnswer);
  $("fsrsPlayHintBtn")?.addEventListener("click", () => {
    if (currentCard) speakEnglishText(`${currentCard.expression}. ${currentCard.example_en}`, 0.95);
  });
  $("fsrsUndoBtn")?.addEventListener("click", undoLastReview);
  $("fsrsExitArenaBtn")?.addEventListener("click", async () => {
    if (recallRecorder.isRecording) await recallRecorder.stop();
    setArenaMode("none");
  });

  document.querySelectorAll("[data-fsrs-rate]").forEach((btn) => {
    btn.addEventListener("click", () => rateCurrentCard(Number(btn.dataset.fsrsRate)));
  });

  // Touch Swipe Left (Again=1) / Swipe Right (Good=3)
  const cardEl = $("fsrsFocusCard");
  cardEl?.addEventListener("pointerdown", (ev) => {
    swipeStartX = ev.clientX;
  });
  cardEl?.addEventListener("pointerup", (ev) => {
    if (swipeStartX === null) return;
    const dx = ev.clientX - swipeStartX;
    swipeStartX = null;
    if (Math.abs(dx) < 48 || !currentCard) return;
    if (!answerRevealed) revealCurrentAnswer();
    rateCurrentCard(dx < 0 ? 1 : 3);
  });

  // Keyboard Shortcuts inside FSRS Arena (`Space`, `1~4`, `H`, `Esc`, `Ctrl+Z`)
  window.addEventListener("keydown", (ev) => {
    if (document.body.dataset.arena !== "fsrs") return;
    const tag = document.activeElement?.tagName || "";
    if (tag === "INPUT" || tag === "SELECT") return;

    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "z") {
      ev.preventDefault();
      undoLastReview();
      return;
    }
    if (ev.key === "Escape") {
      ev.preventDefault();
      setArenaMode("none");
      return;
    }
    if (ev.code === "Space") {
      ev.preventDefault();
      revealCurrentAnswer();
      return;
    }
    if (ev.key.toLowerCase() === "h" && currentCard) {
      ev.preventDefault();
      speakEnglishText(currentCard.expression, 0.95);
      return;
    }
    if (["1", "2", "3", "4"].includes(ev.key) && currentCard) {
      ev.preventDefault();
      rateCurrentCard(Number(ev.key));
    }
  });

  // Hub Buttons: Enter Arena, 7-Day Weakness, Add Card, Save Profile/D-Day, Save Gateway URL
  $("enterFsrsArenaBtn")?.addEventListener("click", () => openFsrsArenaWithCards());
  $("buildWeakness7dBtn")?.addEventListener("click", launchWeaknessDeck7d);

  $("addCardBtn")?.addEventListener("click", async () => {
    const expression = $("newCardExpr")?.value.trim() || "";
    const meaning_ko = $("newCardMeaning")?.value.trim() || "";
    const example_en = $("newCardExample")?.value.trim() || "";
    if (!expression || !meaning_ko) {
      showToast("영어 표현과 한국어 상황 큐를 입력해 주세요.", "warn");
      return;
    }
    try {
      await apiJson(
        "/api/v1/cards",
        { method: "POST", body: JSON.stringify({ profile_id: getProfileId(), expression, meaning_ko, example_en }) },
        getProfileId(),
      );
      $("newCardExpr").value = "";
      $("newCardMeaning").value = "";
      $("newCardExample").value = "";
      showToast("복습 덱에 새 카드가 등록되었습니다.", "good");
      await refreshHubAndCards();
      onActivityChanged?.();
    } catch (err) {
      showToast(`카드 추가 실패: ${err.message}`, "crit");
    }
  });

  $("saveProfileBtn")?.addEventListener("click", async () => {
    try {
      if (!currentProfile) await refreshHubAndCards();
      await apiJson(
        "/api/v1/profile",
        {
          method: "PUT",
          body: JSON.stringify({
            profile_id: getProfileId(),
            display_name: $("profDisplayName")?.value.trim() || "Owner",
            current_grade: $("profCurrentGrade")?.value || "IM2",
            target_grade: $("profTargetGrade")?.value || "IH",
            default_difficulty: currentProfile?.default_difficulty || 5,
            exam_dday_ymd: $("profDdayInput")?.value || "",
            selected_surveys: currentProfile?.selected_surveys || ["home", "movies", "cafe", "music", "travel"],
            story_bank: currentProfile?.story_bank || [],
            mistake_patterns: currentProfile?.mistake_patterns || [],
          }),
        },
        getProfileId(),
      );
      showToast("프로파일과 시험 D-Day가 저장되었습니다.", "good");
      await refreshHubAndCards();
      onActivityChanged?.();
    } catch (err) {
      showToast(`프로파일 저장 실패: ${err.message}`, "crit");
    }
  });

  $("saveApiBaseBtn")?.addEventListener("click", async () => {
    try {
      const saved = setApiBaseUrl($("apiBaseInput")?.value || "");
      await negotiateCapabilities(getProfileId());
      await refreshHubAndCards();
      showToast(saved ? `게이트웨이 연결됨: ${saved}` : "기본 로컬 게이트웨이를 사용합니다.", "good");
    } catch (err) {
      showToast(err.message, "crit");
    }
  });

  return {
    refreshHubAndCards,
    openFsrsArenaWithCards,
    launchWeaknessDeck7d,
    onSilentModeChanged: () => {
      if (document.body.dataset.arena === "fsrs") renderArenaCard();
    },
  };
}

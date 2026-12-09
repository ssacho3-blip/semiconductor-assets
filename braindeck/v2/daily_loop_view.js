/* BrainDeck V2.6.4 — Thin Daily Study Loop Completion & Exam Study Plan View Binder (<= 450 LOC).
 * Renders: (1) Daily Goal / Queue Completion card (#v2-daily-complete-card) with +10 bonus, weak-focus, deck switch,
 * (2) Cram 1-pass completion summary, (3) Student/Pro Total Study Plan & 5-day Backlog Decompression banner,
 * and (4) Automatic initial/deck-switch daily queue sync so reload never loops back to completed cards.
 */
(function () {
  "use strict";

  const PreviewVM = window.BrainDeckV2FsrsPreviewVM;
  const Srs = window.BrainDeckV2SrsScheduler;
  const HomeVM = window.BrainDeckV2PersonaHomeVM;
  const AnalyticsVM = window.BrainDeckV2StudyAnalyticsVM;
  const bd = window.__braindeck;
  if (!PreviewVM || !bd || !bd.store) return;

  const store = bd.store;
  const KEY_STUDY_PREFS = "bd_v2_study_prefs";
  const KEY_EXAM_GOAL = "bd_v2_student_exam_goal";
  const KEY_DAILY_BONUS = "bd_v2_daily_bonus_v1";
  const aheadDaysByDeck = new Map();

  const el = {
    completeCard: document.getElementById("v2-daily-complete-card"),
    cardBody: document.querySelector("#v2-arena-section .v2-card-body"),
    cardFooter: document.querySelector("#v2-arena-section .v2-card-footer"),
    cardTools: document.querySelector("#v2-arena-section .v2-card-top .v2-brand-group"),
    flagRow: document.getElementById("v2-flag-row"),
    deckSelect: document.getElementById("v2-deck-select"),
    homeSection: document.getElementById("v2-persona-home"),
    btnResetDeck: document.getElementById("v2-btn-reset-deck-progress"),
    btnResetAll: document.getElementById("v2-btn-reset-all-progress"),
    btnDecksReset: document.getElementById("v2-btn-decks-reset-progress"),
  };
  const armTimers = new Map();

  function _readLocal(k) { try { return window.localStorage.getItem(k); } catch (_e) { return null; } }
  function _writeLocal(k, v) { try { window.localStorage.setItem(k, String(v)); return true; } catch (_e) { return false; } }
  function _todayKey() { return String(PreviewVM.studyDayIndex(Date.now(), new Date().getTimezoneOffset(), PreviewVM.DEFAULT_ROLLOVER_HOUR)); }
  function _todayIso() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }
  function _readBaseDailyGoal() {
    try { const p = JSON.parse(_readLocal(KEY_STUDY_PREFS) || "{}"); return Number(p.dailyGoal) > 0 ? Number(p.dailyGoal) : 20; } catch (_e) { return 20; }
  }
  function _saveDailyGoal(goal) {
    try {
      const prev = JSON.parse(_readLocal(KEY_STUDY_PREFS) || "{}");
      _writeLocal(KEY_STUDY_PREFS, JSON.stringify({ dailyGoal: 20, studyStyle: "auto", autoTts: false, ...prev, dailyGoal: goal }));
    } catch (_e) {
      _writeLocal(KEY_STUDY_PREFS, JSON.stringify({ dailyGoal: goal, studyStyle: "auto", autoTts: false }));
    }
  }
  function _readBonusMap() {
    try {
      const parsed = JSON.parse(_readLocal(KEY_DAILY_BONUS) || "{}");
      if (parsed && parsed.day === _todayKey() && parsed.byDeck && typeof parsed.byDeck === "object") return parsed.byDeck;
    } catch (_e) {}
    return {};
  }
  function getDailyBonus(deckId) {
    const map = _readBonusMap();
    return deckId && Number(map[deckId]) > 0 ? Math.floor(Number(map[deckId])) : 0;
  }
  function addDailyBonus(deckId, delta) {
    if (!deckId) return 0;
    const map = _readBonusMap();
    const next = Math.max(0, (Number(map[deckId]) || 0) + (Number(delta) || 10));
    map[deckId] = next;
    _writeLocal(KEY_DAILY_BONUS, JSON.stringify({ day: _todayKey(), byDeck: map }));
    return next;
  }
  function clearDailyBonus(deckId) {
    if (!deckId) return;
    const map = _readBonusMap();
    if (Object.prototype.hasOwnProperty.call(map, deckId)) {
      delete map[deckId];
      _writeLocal(KEY_DAILY_BONUS, JSON.stringify({ day: _todayKey(), byDeck: map }));
    }
  }
  function clearAllDailyBonus() { _writeLocal(KEY_DAILY_BONUS, JSON.stringify({ day: _todayKey(), byDeck: {} })); }
  function _effectiveGoal(deckId) { return _readBaseDailyGoal() + getDailyBonus(deckId); }

  function _disarmButton(btn, defaultLabel) {
    if (!btn) return;
    const prev = armTimers.get(btn);
    if (prev) { window.clearTimeout(prev); armTimers.delete(btn); }
    btn.removeAttribute("data-armed");
    if (defaultLabel) btn.textContent = defaultLabel;
  }

  function _runTwoStepReset(btn, defaultLabel, scopeLabel, onConfirm) {
    const snap = store.getSnapshot(Date.now());
    if (snap.mode === "kids" && !snap.parentUnlocked) {
      if (typeof bd.openParentGate === "function") bd.openParentGate(null);
      bd.showStatus("어린이 모드에서는 보호자 확인 후 학습을 초기화할 수 있습니다.", false);
      return;
    }
    if (btn && btn.getAttribute("data-armed") === "true") {
      _disarmButton(btn, defaultLabel);
      onConfirm(snap);
      return;
    }
    if (btn) {
      _disarmButton(btn, defaultLabel);
      btn.setAttribute("data-armed", "true");
      btn.textContent = "한 번 더 누르면 초기화";
      armTimers.set(btn, window.setTimeout(() => _disarmButton(btn, defaultLabel), 5000));
    }
    bd.showStatus(`실수 방지: 5초 안에 한 번 더 누르면 ${scopeLabel} 초기화됩니다.`, false);
  }

  function _executeDeckReset(snap) {
    if (typeof store.resetDeckProgress !== "function") return;
    const res = store.resetDeckProgress(snap.activeDeckId);
    if (!res || !res.ok) { bd.showStatus("초기화할 덱을 찾지 못했습니다.", true); return; }
    clearDailyBonus(snap.activeDeckId);
    _syncActiveDeckQueue();
    bd.persistState();
    bd.showStatus(`"${snap.activeDeckTitle}" 덱 학습 기록(${res.resetCards}장)을 처음 상태로 초기화했습니다.`, false);
    bd.render();
  }

  function _executeAllReset() {
    if (typeof store.resetAllStudyProgress !== "function") return;
    const res = store.resetAllStudyProgress();
    if (!res || !res.ok) return;
    clearAllDailyBonus();
    _syncActiveDeckQueue();
    bd.persistState();
    bd.showStatus(`전체 학습 기록(${res.deckCount}개 덱 · ${res.resetCards}장)을 초기화했습니다. 덱과 카드는 유지됩니다.`, false);
    bd.render();
  }

  function getReviewAheadDays(deckId) { return (deckId && aheadDaysByDeck.get(deckId)) || 0; }
  function getQueueOpts(deckId) {
    const snap = store.getSnapshot(Date.now());
    const deck = snap.decks.find((d) => d.id === (deckId || snap.activeDeckId));
    const baseGoal = _readBaseDailyGoal();
    const bonus = getDailyBonus(deck ? deck.id : deckId);
    const ahead = getReviewAheadDays(deck ? deck.id : deckId);
    const hasDeckOpts = Boolean(deck && deck.options && typeof deck.options === "object");
    const defaultSteps = snap.mode === "kids" ? [] : [1, 10];
    return {
      dailyGoal: baseGoal + bonus,
      newCardsPerDay: hasDeckOpts && deck.options.newCardsPerDay ? deck.options.newCardsPerDay : baseGoal,
      maxReviewsPerDay: hasDeckOpts && deck.options.maxReviewsPerDay ? deck.options.maxReviewsPerDay : 200,
      extraNewQuota: bonus,
      reviewAheadDays: ahead,
      learningStepsMin: hasDeckOpts && Array.isArray(deck.options.learningStepsMin) ? deck.options.learningStepsMin : defaultSteps,
      relearningStepsMin: hasDeckOpts && Array.isArray(deck.options.relearningStepsMin) ? deck.options.relearningStepsMin : [10],
      desiredRetention: hasDeckOpts && typeof deck.options.desiredRetention === "number" ? deck.options.desiredRetention : null,
      enableFuzzing: hasDeckOpts && typeof deck.options.enableFuzzing === "boolean" ? deck.options.enableFuzzing : true,
    };
  }

  bd.getDailyBonus = getDailyBonus;
  bd.addDailyBonus = addDailyBonus;
  bd.getQueueOpts = getQueueOpts;

  function _syncActiveDeckQueue() {
    if (typeof store.syncDailyQueue !== "function") return;
    const snap = store.getSnapshot(Date.now());
    store.syncDailyQueue(Date.now(), new Date().getTimezoneOffset(), getQueueOpts(snap.activeDeckId));
  }
  bd.syncQueue = _syncActiveDeckQueue;

  function _openWeakOrStats(snap) {
    const weak = AnalyticsVM ? AnalyticsVM.extractWeakCards(snap.decks, snap.reviewHistory, 20) : [];
    if (weak.length > 0 && AnalyticsVM && typeof AnalyticsVM.buildWeakFocusDeck === "function") {
      const built = AnalyticsVM.buildWeakFocusDeck(weak);
      if (built.ok) {
        store.upsertDeck(built.deck, true);
        _syncActiveDeckQueue();
        bd.persistState();
        bd.showStatus(`약점 카드 ${built.deck.cards.length}장 집중 복습을 시작합니다!`, false);
        bd.render();
        return;
      }
    }
    const route = snap.mode === "kids" ? "/kids/rewards" : snap.mode === "pro" ? "/pro/stats" : "/student/stats";
    store.navigate(route, Date.now(), "nav");
    bd.render();
  }

  function _openOtherDeck(snap) {
    if (snap.mode === "kids") {
      if (el.deckSelect && typeof el.deckSelect.focus === "function") el.deckSelect.focus();
      bd.showStatus("아래 덱 선택 목록에서 다른 과목을 골라보세요!", false);
      return;
    }
    store.navigate(snap.mode === "pro" ? "/pro/decks" : "/student/decks", Date.now(), "nav");
    bd.render();
  }

  function _renderCompletionCard(snap) {
    if (!el.completeCard) return;
    const activeDeck = snap.decks.find((d) => d.id === snap.activeDeckId);
    const cards = activeDeck ? activeDeck.cards : [];
    const tzMin = new Date().getTimezoneOffset();
    const baseGoal = _readBaseDailyGoal();
    const bonus = getDailyBonus(snap.activeDeckId);
    const qOpts = getQueueOpts(snap.activeDeckId);
    const summary = Srs
      ? Srs.computeThreeColorQueue(cards, snap.reviewHistory, Date.now(), tzMin, { ...(activeDeck && activeDeck.options ? activeDeck.options : {}), newCardsPerDay: qOpts.newCardsPerDay }, snap.activeDeckId, { extraNewQuota: bonus, reviewAheadDays: qOpts.reviewAheadDays })
      : PreviewVM.computeDeckQueueSummary(cards, snap.reviewHistory, Date.now(), tzMin, baseGoal, snap.activeDeckId, bonus);
    const showDailyDone = snap.allowFsrsWrite && (snap.dailyQueueCompleted || summary.isCompleted);
    const showCramDone = !snap.allowFsrsWrite && Boolean(snap.cramCompleted);
    const showComplete = showDailyDone || showCramDone;

    el.completeCard.hidden = !showComplete;
    if (el.cardBody) el.cardBody.hidden = showComplete;
    if (el.cardFooter) el.cardFooter.hidden = showComplete;
    if (el.cardTools) el.cardTools.hidden = showComplete;
    if (showComplete && el.flagRow) el.flagRow.hidden = true;
    if (!showComplete) return;

    el.completeCard.innerHTML = "";
    const badge = document.createElement("span");
    badge.className = "v2-answer-tag";
    badge.textContent = showCramDone ? "벼락치기 1회독 완료" : (snap.mode === "kids" ? "오늘의 학습 완료 ★" : "오늘의 학습 완료");

    const title = document.createElement("h2");
    title.className = "v2-complete-title";
    title.textContent = showCramDone
      ? `${snap.activeDeckTitle} ${snap.totalCards}장 1회독을 마쳤습니다!`
      : (snap.mode === "kids" ? "참 잘했어요! 오늘 목표를 모두 해냈어요!" : `${snap.activeDeckTitle} 오늘 목표를 완료했습니다!`);

    const meta = document.createElement("p");
    meta.className = "v2-mono-meta v2-complete-meta";
    if (showCramDone) {
      meta.textContent = "벼락치기 모드라 FSRS 복습 일정은 변경되지 않았습니다.";
    } else {
      const acc = summary.todayAccuracyPct === null ? "" : ` · 정답률 ${summary.todayAccuracyPct}%`;
      const fc = Array.isArray(summary.forecast7Days) ? summary.forecast7Days : [summary.nextDueCountTomorrow || 0, 0, 0];
      const forecastTxt = `예보: 내일 ${fc[0]}장 · 모레 ${fc[1]}장 · +3일 ${fc[2]}장`;
      const remNote = summary.unlearnedCount > 0 ? ` · 남은 새 카드 ${summary.unlearnedCount}장` : "";
      meta.textContent = `오늘 완료 ${summary.completedTodayCount}장${acc}${remNote} | ${forecastTxt}`;
    }

    const actions = document.createElement("div");
    actions.className = "v2-complete-actions";
    if (showCramDone) {
      const btnAgain = document.createElement("button");
      btnAgain.type = "button";
      btnAgain.id = "v2-btn-cram-restart";
      btnAgain.className = "v2-btn-primary";
      btnAgain.textContent = "한 번 더 1회독";
      btnAgain.addEventListener("click", () => {
        if (typeof store.resetCramPass === "function") store.resetCramPass();
        bd.render();
      });
      const btnReview = document.createElement("button");
      btnReview.type = "button";
      btnReview.className = "v2-btn-quiet";
      btnReview.textContent = "정규 복습으로 돌아가기";
      btnReview.addEventListener("click", () => {
        store.navigate("/student/review", Date.now(), "nav");
        _syncActiveDeckQueue();
        bd.render();
      });
      actions.append(btnAgain, btnReview);
    } else {
      if (summary.unlearnedCount > 0) {
        const btnMore = document.createElement("button");
        btnMore.type = "button";
        btnMore.id = "v2-btn-bonus-10";
        btnMore.className = "v2-btn-primary";
        btnMore.textContent = "새 카드 +10장 더 배우기";
        btnMore.addEventListener("click", () => {
          addDailyBonus(snap.activeDeckId, 10);
          _syncActiveDeckQueue();
          bd.showStatus("이 덱의 오늘 새 카드 한도를 +10장 늘렸습니다!", false);
          bd.render();
        });
        actions.appendChild(btnMore);
      }
      if ((summary.nextDueCountTomorrow || 0) > 0) {
        const btnAhead = document.createElement("button");
        btnAhead.type = "button";
        btnAhead.id = "v2-btn-review-ahead";
        btnAhead.className = "v2-btn-quiet";
        btnAhead.textContent = `내일 복습 미리 풀기 (${summary.nextDueCountTomorrow}장)`;
        btnAhead.addEventListener("click", () => {
          aheadDaysByDeck.set(snap.activeDeckId, getReviewAheadDays(snap.activeDeckId) + 1);
          _syncActiveDeckQueue();
          bd.showStatus("내일 예정된 복습 카드를 미리 당겨왔습니다!", false);
          bd.render();
        });
        actions.appendChild(btnAhead);
      }
      const wrongGuids = Array.isArray(summary.todayWrongGuids) ? summary.todayWrongGuids : [];
      if (wrongGuids.length > 0 && Srs && typeof Srs.buildTodayWrongDeck === "function") {
        const btnWrong = document.createElement("button");
        btnWrong.type = "button";
        btnWrong.id = "v2-btn-today-wrong";
        btnWrong.className = "v2-btn-quiet";
        btnWrong.textContent = `오늘 틀린 카드 복습 (${wrongGuids.length}장)`;
        btnWrong.addEventListener("click", () => {
          const built = Srs.buildTodayWrongDeck(cards, wrongGuids, snap.activeDeckTitle);
          if (built.ok) {
            store.upsertDeck(built.deck, true);
            _syncActiveDeckQueue();
            bd.persistState();
            bd.showStatus(`오늘 헷갈렸던 ${built.deck.cards.length}장만 모아 복습합니다!`, false);
            bd.render();
          }
        });
        actions.appendChild(btnWrong);
      }
      const btnWeak = document.createElement("button");
      btnWeak.type = "button";
      btnWeak.id = "v2-btn-complete-weak";
      btnWeak.className = "v2-btn-quiet";
      btnWeak.textContent = "약점 카드 복습";
      btnWeak.addEventListener("click", () => _openWeakOrStats(snap));

      const btnDecks = document.createElement("button");
      btnDecks.type = "button";
      btnDecks.id = "v2-btn-complete-decks";
      btnDecks.className = "v2-btn-quiet";
      btnDecks.textContent = "다른 덱 선택";
      btnDecks.addEventListener("click", () => _openOtherDeck(snap));

      const btnResetCur = document.createElement("button");
      btnResetCur.type = "button";
      btnResetCur.id = "v2-btn-complete-reset";
      btnResetCur.className = "v2-btn-quiet v2-btn-danger";
      btnResetCur.textContent = "처음부터 다시 풀기";
      btnResetCur.addEventListener("click", () => _runTwoStepReset(btnResetCur, "처음부터 다시 풀기", `"${snap.activeDeckTitle}" 학습 기록이`, _executeDeckReset));
      actions.append(btnWeak, btnDecks, btnResetCur);
    }
    el.completeCard.append(badge, title, meta, actions);
  }

  function _renderStudyPlanBanner(snap) {
    if (!HomeVM || typeof HomeVM.computeExamStudyPlan !== "function" || !el.homeSection || el.homeSection.hidden) return;
    if (snap.route !== "/student/home" && snap.route !== "/pro/home") return;
    const wrap = el.homeSection.querySelector(".v2-persona-wrap");
    if (!wrap) return;
    const existing = document.getElementById("v2-study-plan-banner");
    if (existing) existing.remove();

    let examGoal = { title: "", dateIso: "" };
    try { const raw = _readLocal(KEY_EXAM_GOAL); if (raw) examGoal = JSON.parse(raw); } catch (_e) {}
    const baseGoal = _readBaseDailyGoal();
    const plan = HomeVM.computeExamStudyPlan(snap, examGoal, _todayIso(), Date.now(), baseGoal);
    if (!plan.configured && !plan.backlogNeedsDecompression) return;

    const banner = document.createElement("div");
    banner.id = "v2-study-plan-banner";
    banner.className = "v2-plan-banner";

    const info = document.createElement("span");
    info.className = "v2-mono-meta v2-plan-text";
    if (plan.configured && plan.allCompleted) {
      info.textContent = `총 학습계획 (${plan.ddayLabel}) · 모든 카드 학습 완료!`;
    } else if (plan.configured) {
      const capWarn = plan.uncoveredByCap > 0 ? ` · 미커버 ${plan.uncoveredByCap}장` : "";
      info.textContent = `총 학습계획 (${plan.ddayLabel}) · 매일 권장 ${plan.recommendedDailyGoal}장 (약 ${plan.estimatedMinutesPerDay}분)${capWarn}`;
    } else {
      info.textContent = `밀린 복습 ${plan.overdueCount}장 감지 · 5일 자동 분산 권장`;
    }
    banner.appendChild(info);

    const btns = document.createElement("div");
    btns.className = "v2-plan-actions";
    if (plan.configured && !plan.allCompleted && plan.recommendedDailyGoal > 0) {
      const btnApply = document.createElement("button");
      btnApply.type = "button";
      btnApply.id = "v2-btn-apply-plan-goal";
      btnApply.className = "v2-btn-quiet";
      btnApply.textContent = `권장 ${plan.recommendedDailyGoal}장 적용`;
      btnApply.addEventListener("click", () => {
        _saveDailyGoal(plan.recommendedDailyGoal);
        _syncActiveDeckQueue();
        bd.showStatus(`오늘 목표를 권장 ${plan.recommendedDailyGoal}장으로 적용했습니다.`, false);
        bd.render();
      });
      btns.appendChild(btnApply);
    }
    if (plan.backlogNeedsDecompression && typeof store.applyBacklogDecompression === "function") {
      const btnDecomp = document.createElement("button");
      btnDecomp.type = "button";
      btnDecomp.id = "v2-btn-decompress-backlog";
      btnDecomp.className = "v2-btn-quiet";
      btnDecomp.textContent = "5일 자동 분산";
      btnDecomp.addEventListener("click", () => {
        const res = store.applyBacklogDecompression(Date.now(), baseGoal, 5);
        if (res && res.ok) {
          _syncActiveDeckQueue();
          bd.persistState();
          bd.showStatus(`밀린 복습 ${res.deferredCount}장을 향후 ${res.horizonDays}일로 자동 분산했습니다.`, false);
          bd.render();
        }
      });
      btns.appendChild(btnDecomp);
    }
    if (btns.childElementCount > 0) banner.appendChild(btns);
    wrap.appendChild(banner);
  }

  if (el.btnResetDeck) {
    el.btnResetDeck.addEventListener("click", () => _runTwoStepReset(el.btnResetDeck, "현재 덱 초기화", "현재 덱 학습 기록이", _executeDeckReset));
  }
  if (el.btnDecksReset) {
    el.btnDecksReset.addEventListener("click", () => _runTwoStepReset(el.btnDecksReset, "현재 덱 학습 초기화", "현재 덱 학습 기록이", _executeDeckReset));
  }
  if (el.btnResetAll) {
    el.btnResetAll.addEventListener("click", () => _runTwoStepReset(el.btnResetAll, "전체 학습 초기화", "전체 학습 기록이", _executeAllReset));
  }

  if (el.deckSelect) {
    el.deckSelect.addEventListener("change", () => {
      _syncActiveDeckQueue();
      bd.render();
    });
  }

  bd.onRender((snap) => {
    _renderCompletionCard(snap);
    _renderStudyPlanBanner(snap);
  });

  if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) { _syncActiveDeckQueue(); bd.render(); }
    });
  }

  // Initial sync on boot so reloading an already-completed deck preserves completion state
  _syncActiveDeckQueue();
  bd.render();
})();

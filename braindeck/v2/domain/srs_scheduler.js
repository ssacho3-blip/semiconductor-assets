// @ts-check
/* BrainDeck V2.8 — Pure SRS-6 Deck-Level Scheduler Domain (ZERO DOM / ZERO IO / <= 450 LOC).
 * Implements: Learning/Relearning steps (1m -> 10m), 3-color separated queues (New / Learning / Review),
 * 20m Learn-Ahead, 7-day forecast, deterministic +-5% fuzzing, Leech detection, and wasNew fallback.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.BrainDeckV2SrsScheduler = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const DAY_MS = 86_400_000;
  const HOUR_MS = 3_600_000;
  const MIN_MS = 60_000;
  const DEFAULT_ROLLOVER_HOUR = 4;
  const DEFAULT_LEARN_AHEAD_MS = 20 * MIN_MS;

  const DEFAULT_DECK_OPTIONS = Object.freeze({
    newCardsPerDay: 20,
    maxReviewsPerDay: 200,
    learningStepsMin: Object.freeze([1, 10]),
    relearningStepsMin: Object.freeze([10]),
    desiredRetention: null,
    studyStyle: "inherit",
    enableFuzzing: true,
    leechThreshold: 4,
  });

  function _cleanSteps(arr, fallback) {
    if (!Array.isArray(arr)) return fallback.slice();
    const out = arr
      .map((n) => Number(n))
      .filter((n) => Number.isFinite(n) && n > 0 && n <= 720)
      .map((n) => Math.round(n));
    return out.slice(0, 4);
  }

  function normalizeDeckOptions(raw, fallback) {
    const base = fallback && typeof fallback === "object" ? fallback : DEFAULT_DECK_OPTIONS;
    const src = raw && typeof raw === "object" ? raw : {};
    const newCap = Number.isFinite(Number(src.newCardsPerDay)) && Number(src.newCardsPerDay) > 0
      ? Math.min(500, Math.max(1, Math.floor(Number(src.newCardsPerDay)))) : base.newCardsPerDay;
    const revCap = Number.isFinite(Number(src.maxReviewsPerDay)) && Number(src.maxReviewsPerDay) > 0
      ? Math.min(9999, Math.max(10, Math.floor(Number(src.maxReviewsPerDay)))) : base.maxReviewsPerDay;
    const retNum = src.desiredRetention === null || src.desiredRetention === undefined || src.desiredRetention === ""
      ? base.desiredRetention : Number(src.desiredRetention);
    const desiredRetention = typeof retNum === "number" && Number.isFinite(retNum) && retNum >= 0.7 && retNum <= 0.97
      ? Math.round(retNum * 100) / 100 : null;
    const validStyles = ["inherit", "auto", "quiz", "flip", "typing"];
    const studyStyle = validStyles.includes(src.studyStyle) ? src.studyStyle : (base.studyStyle || "inherit");
    const leechThreshold = Number.isFinite(Number(src.leechThreshold)) && Number(src.leechThreshold) >= 2
      ? Math.min(20, Math.floor(Number(src.leechThreshold))) : (base.leechThreshold || 4);
    const baseL = base.learningStepsMin || DEFAULT_DECK_OPTIONS.learningStepsMin;
    const baseR = base.relearningStepsMin || DEFAULT_DECK_OPTIONS.relearningStepsMin;
    return Object.freeze({
      newCardsPerDay: newCap,
      maxReviewsPerDay: revCap,
      learningStepsMin: Object.freeze(_cleanSteps(src.learningStepsMin, baseL)),
      relearningStepsMin: Object.freeze(_cleanSteps(src.relearningStepsMin, baseR)),
      desiredRetention,
      studyStyle,
      enableFuzzing: typeof src.enableFuzzing === "boolean" ? src.enableFuzzing : Boolean(base.enableFuzzing !== false),
      leechThreshold,
    });
  }

  function studyDayIndex(epochMs, tzOffsetMin, rolloverHour) {
    if (typeof epochMs !== "number" || !Number.isFinite(epochMs)) return 0;
    const offsetMs = (typeof tzOffsetMin === "number" && Number.isFinite(tzOffsetMin) ? tzOffsetMin : 0) * MIN_MS;
    const rollHr = typeof rolloverHour === "number" && Number.isFinite(rolloverHour)
      ? rolloverHour : DEFAULT_ROLLOVER_HOUR;
    return Math.floor((epochMs - offsetMs - rollHr * HOUR_MS) / DAY_MS);
  }

  function _fnv1a(str) {
    let h = 2166136261;
    const s = String(str || "seed");
    for (let i = 0; i < s.length; i += 1) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function applyDeterministicFuzz(days, seedKey) {
    if (typeof days !== "number" || !Number.isFinite(days) || days < 2.5) return days;
    const rounded = Math.round(days);
    const delta = Math.max(1, Math.round(rounded * 0.05));
    const span = delta * 2 + 1;
    const offset = (_fnv1a(`${seedKey}|${rounded}`) % span) - delta;
    return Math.max(1, rounded + offset);
  }

  /* @legacy-signature */
  function computeNextCardSchedule(prevMem, wasmOutcome, rating, nowMs, deckOpts, seedKey) {
    const prev = prevMem && typeof prevMem === "object" ? prevMem : {};
    const outMem = wasmOutcome && wasmOutcome.memory ? { ...wasmOutcome.memory } : { ...prev };
    const opts = deckOpts && typeof deckOpts === "object" ? deckOpts : DEFAULT_DECK_OPTIONS;
    const lSteps = Array.isArray(opts.learningStepsMin) ? opts.learningStepsMin : [];
    const rSteps = Array.isArray(opts.relearningStepsMin) ? opts.relearningStepsMin : [];
    const r = Number(rating) || 3;
    const safeNow = typeof nowMs === "number" && Number.isFinite(nowMs) && nowMs > 0 ? nowMs : 0;
    const isNew = !prev.state || prev.state === "new" || (Number(prev.reps) || 0) <= 0;
    const isLearning = prev.state === "learning";
    const isRelearning = prev.state === "relearning";
    const curStep = Number.isInteger(prev.stepIndex) && prev.stepIndex >= 0 ? prev.stepIndex : 0;

    function _graduate() {
      const rawDays = wasmOutcome && typeof wasmOutcome.scheduled_days === "number" && wasmOutcome.scheduled_days > 0
        ? wasmOutcome.scheduled_days : 1;
      const finalDays = opts.enableFuzzing
        ? applyDeterministicFuzz(rawDays, `${seedKey}|${outMem.reps || 1}`) : rawDays;
      const nextMemory = safeNow > 0
        ? { ...outMem, state: "review", stepIndex: 0, lastReviewMs: safeNow, dueMs: Math.round(safeNow + finalDays * DAY_MS) }
        : { ...outMem, state: "review", stepIndex: 0 };
      return { memory: nextMemory, scheduledDays: finalDays, graduated: true };
    }

    function _inStep(stateName, stepIdx, mins) {
      const waitMin = Math.max(1, Math.round(mins));
      const nextMemory = safeNow > 0
        ? { ...outMem, state: stateName, stepIndex: stepIdx, lastReviewMs: safeNow, dueMs: Math.round(safeNow + waitMin * MIN_MS) }
        : { ...outMem, state: stateName, stepIndex: stepIdx };
      return { memory: nextMemory, scheduledDays: waitMin / 1440, graduated: false };
    }

    if (r === 4) return _graduate();

    if (isNew && lSteps.length > 0) {
      if (r === 1) return _inStep("learning", 0, lSteps[0]);
      if (r === 2) {
        const hardMin = lSteps.length >= 2
          ? Math.round((lSteps[0] + lSteps[1]) / 2)
          : Math.round(lSteps[0] * 1.5);
        return _inStep("learning", 0, hardMin);
      }
      if (lSteps.length >= 2) return _inStep("learning", 1, lSteps[1]);
      return _inStep("learning", 0, lSteps[0]);
    }

    if (isLearning && lSteps.length > 0) {
      if (r === 1) return _inStep("learning", 0, lSteps[0]);
      if (r === 2) return _inStep("learning", curStep, lSteps[Math.min(curStep, lSteps.length - 1)]);
      if (curStep + 1 < lSteps.length) return _inStep("learning", curStep + 1, lSteps[curStep + 1]);
      return _graduate();
    }

    if (isRelearning && rSteps.length > 0) {
      if (r === 1) return _inStep("relearning", 0, rSteps[0]);
      if (r === 2) return _inStep("relearning", curStep, rSteps[Math.min(curStep, rSteps.length - 1)]);
      if (curStep + 1 < rSteps.length) return _inStep("relearning", curStep + 1, rSteps[curStep + 1]);
      return _graduate();
    }

    if (r === 1) {
      const waitMin = rSteps.length > 0 ? rSteps[0] : 10;
      const ns = prev.state === "review" || isRelearning ? "relearning" : "learning";
      return _inStep(ns, 0, waitMin);
    }
    return _graduate();
  }

  function evaluateCardLeech(card, threshold) {
    const th = Number.isFinite(Number(threshold)) && Number(threshold) >= 2 ? Math.floor(Number(threshold)) : 4;
    const lapses = card && card.memory ? Math.max(0, Number(card.memory.lapses) || 0) : 0;
    if (lapses >= th * 2) {
      return Object.freeze({
        isLeech: true,
        severity: "critical",
        lapses,
        threshold: th,
        message: `거머리 카드 (${lapses}회 망각) — 힌트 보강 또는 일시 보류 권장`,
      });
    }
    if (lapses >= th) {
      return Object.freeze({
        isLeech: true,
        severity: "warning",
        lapses,
        threshold: th,
        message: `반복 오답 카드 (${lapses}회 망각) — 핵심 연상 메모를 추가해 보세요`,
      });
    }
    return Object.freeze({ isLeech: false, severity: "healthy", lapses, threshold: th, message: "" });
  }

  /* @legacy-signature */
  function computeThreeColorQueue(cards, reviewHistory, nowMs, tzOffsetMin, deckOpts, deckId, bonusOpts) {
    const list = Array.isArray(cards) ? cards : [];
    const safeNow = typeof nowMs === "number" && Number.isFinite(nowMs) && nowMs > 0 ? nowMs : 0;
    const opts = normalizeDeckOptions(deckOpts);
    const bonus = bonusOpts && typeof bonusOpts === "object" ? bonusOpts : {};
    const extraNew = Number.isFinite(bonus.extraNewQuota) && bonus.extraNewQuota > 0
      ? Math.floor(bonus.extraNewQuota) : 0;
    const aheadDays = Number.isFinite(bonus.reviewAheadDays) && bonus.reviewAheadDays > 0
      ? Math.min(7, Math.floor(bonus.reviewAheadDays)) : 0;
    const aheadMs = aheadDays * DAY_MS;
    const todayIdx = safeNow > 0 ? studyDayIndex(safeNow, tzOffsetMin, DEFAULT_ROLLOVER_HOUR) : 0;
    const guidSet = new Set(list.map((c) => (c && c.cardGuid ? c.cardGuid : "")).filter(Boolean));
    const filterDeck = typeof deckId === "string" && deckId.trim().length > 0 ? deckId.trim() : "";

    const newStartedSet = new Set();
    const revDoneSet = new Set();
    const passedAnySet = new Set();
    const todayWrongSet = new Set();
    let todayAttempts = 0;
    let todayGood = 0;

    if (safeNow > 0 && Array.isArray(reviewHistory)) {
      const firstSeenIdxByGuid = new Map();
      for (let i = 0; i < reviewHistory.length; i += 1) {
        const h = reviewHistory[i];
        if (!h || typeof h.ts !== "number" || h.ts <= 0) continue;
        const gKey = h.cardGuid || `idx_${i}`;
        if (!firstSeenIdxByGuid.has(gKey)) firstSeenIdxByGuid.set(gKey, i);
      }
      for (let i = 0; i < reviewHistory.length; i += 1) {
        const h = reviewHistory[i];
        if (!h || typeof h.ts !== "number" || h.ts <= 0) continue;
        if (filterDeck) {
          const hasDeck = typeof h.deckId === "string" && h.deckId.length > 0;
          if (hasDeck ? h.deckId !== filterDeck : !(h.cardGuid && guidSet.has(h.cardGuid))) continue;
        }
        if (studyDayIndex(h.ts, tzOffsetMin, DEFAULT_ROLLOVER_HOUR) !== todayIdx) continue;
        const gKey = h.cardGuid || `idx_${i}`;
        const rt = Number(h.rating) || 0;
        todayAttempts += 1;
        if (rt >= 3) todayGood += 1;
        if (rt <= 2 && h.cardGuid) todayWrongSet.add(h.cardGuid);
        const inferredWasNew = typeof h.wasNew === "boolean"
          ? h.wasNew
          : (firstSeenIdxByGuid.get(gKey) === i);
        if (inferredWasNew) newStartedSet.add(gKey);
        else revDoneSet.add(gKey);
        const isGrad = typeof h.graduated === "boolean" ? h.graduated : rt >= 2;
        if (isGrad) passedAnySet.add(gKey);
      }
    }

    let unlearnedCount = 0;
    let learningRemaining = 0;
    let dueReviewRaw = 0;
    let suspendedCount = 0;
    const forecast7Days = [0, 0, 0, 0, 0, 0, 0];

    for (let i = 0; i < list.length; i += 1) {
      const c = list[i];
      if (!c || typeof c !== "object") continue;
      if (c.suspended === true) { suspendedCount += 1; continue; }
      const mem = c.memory && typeof c.memory === "object" ? c.memory : {};
      const reps = Number(mem.reps) || 0;
      const isNew = reps <= 0 || mem.state === "new";
      const isLearning = mem.state === "learning" || mem.state === "relearning";
      const due = typeof mem.dueMs === "number" && Number.isFinite(mem.dueMs) && mem.dueMs > 0 ? mem.dueMs : 0;
      if (isNew) {
        unlearnedCount += 1;
      } else if (safeNow > 0 && isLearning && due <= safeNow + DEFAULT_LEARN_AHEAD_MS) {
        learningRemaining += 1;
      } else if (safeNow > 0 && due <= safeNow + aheadMs) {
        dueReviewRaw += 1;
      } else if (safeNow > 0 && due > safeNow) {
        const diff = studyDayIndex(due, tzOffsetMin, DEFAULT_ROLLOVER_HOUR) - todayIdx;
        if (diff >= 1 && diff <= 7) forecast7Days[diff - 1] += 1;
      }
    }

    const effectiveNewCap = opts.newCardsPerDay + extraNew;
    const newRemaining = Math.min(unlearnedCount, Math.max(0, effectiveNewCap - newStartedSet.size));
    const reviewRemaining = Math.min(dueReviewRaw, Math.max(0, opts.maxReviewsPerDay - revDoneSet.size));
    const remainingTotal = newRemaining + learningRemaining + reviewRemaining;

    return Object.freeze({
      totalCards: list.length,
      suspendedCount,
      unlearnedCount,
      newStartedToday: newStartedSet.size,
      reviewsDoneToday: revDoneSet.size,
      completedTodayCount: passedAnySet.size,
      effectiveNewCap,
      effectiveDailyGoal: effectiveNewCap,
      newRemaining,
      learningRemaining,
      reviewRemaining,
      dueReviewCount: reviewRemaining,
      learningCount: learningRemaining,
      remainingNewToday: newRemaining,
      remainingTotal,
      isCompleted: list.length > suspendedCount && remainingTotal === 0,
      todayAccuracyPct: todayAttempts > 0 ? Math.round((todayGood / todayAttempts) * 100) : null,
      nextDueCountTomorrow: forecast7Days[0],
      forecast7Days: Object.freeze(forecast7Days),
      todayWrongGuids: Object.freeze(Array.from(todayWrongSet)),
    });
  }

  /* @legacy-signature */
  function selectNextSrsCardIndex(cards, currentIdx, nowMs, params) {
    if (!Array.isArray(cards) || cards.length === 0) return -1;
    if (typeof nowMs !== "number" || !Number.isFinite(nowMs) || nowMs <= 0) return -1;
    const p = params && typeof params === "object" ? params : {};
    const allowNew = p.allowNew !== false;
    const allowReview = p.allowReview !== false;
    const aheadMs = Number.isFinite(p.reviewAheadDays) && p.reviewAheadDays > 0
      ? Math.floor(p.reviewAheadDays) * DAY_MS : 0;
    const learnAheadMs = Number.isFinite(p.learnAheadMs) && p.learnAheadMs >= 0
      ? Math.floor(p.learnAheadMs) : DEFAULT_LEARN_AHEAD_MS;
    const preferredGuid = typeof p.preferredGuid === "string" && p.preferredGuid ? p.preferredGuid : "";

    let dueLearnIdx = -1;
    let dueLearnDue = Infinity;
    let dueRevIdx = -1;
    let dueRevDue = Infinity;
    let firstNewIdx = -1;
    let aheadLearnIdx = -1;
    let aheadLearnDue = Infinity;
    let preferredEligibleIdx = -1;

    for (let i = 0; i < cards.length; i += 1) {
      const c = cards[i];
      if (!c || typeof c !== "object" || c.suspended === true) continue;
      const mem = c.memory && typeof c.memory === "object" ? c.memory : {};
      const reps = Number(mem.reps) || 0;
      const isNew = reps <= 0 || mem.state === "new";
      const isLearning = mem.state === "learning" || mem.state === "relearning";
      const due = typeof mem.dueMs === "number" && Number.isFinite(mem.dueMs) && mem.dueMs > 0 ? mem.dueMs : 0;

      if (preferredGuid && c.cardGuid === preferredGuid) {
        const eligible = (isNew && allowNew)
          || (isLearning && due <= nowMs + learnAheadMs)
          || (!isNew && !isLearning && allowReview && due <= nowMs + aheadMs);
        if (eligible) preferredEligibleIdx = i;
      }

      if (isLearning && due > nowMs && due <= nowMs + learnAheadMs) {
        if (due < aheadLearnDue || (due === aheadLearnDue && i !== currentIdx && aheadLearnIdx === currentIdx)) {
          aheadLearnDue = due;
          aheadLearnIdx = i;
        }
        continue;
      }
      if (cards.length > 1 && i === currentIdx) continue;
      if (isLearning && due <= nowMs) {
        if (due < dueLearnDue) { dueLearnDue = due; dueLearnIdx = i; }
      } else if (isNew) {
        if (allowNew && firstNewIdx < 0) firstNewIdx = i;
      } else if (allowReview && due <= nowMs + aheadMs) {
        if (due < dueRevDue) { dueRevDue = due; dueRevIdx = i; }
      }
    }
    if (preferredEligibleIdx >= 0) return preferredEligibleIdx;
    if (dueLearnIdx >= 0) return dueLearnIdx;
    if (dueRevIdx >= 0) return dueRevIdx;
    if (firstNewIdx >= 0) return firstNewIdx;
    return aheadLearnIdx;
  }

  function buildTodayWrongDeck(cards, wrongGuids, deckTitle) {
    const list = Array.isArray(cards) ? cards : [];
    const set = new Set(Array.isArray(wrongGuids) ? wrongGuids : []);
    const picked = list
      .filter((c) => c && !c.suspended && c.cardGuid && set.has(c.cardGuid))
      .map((c) => ({
        ...c,
        memory: c.memory ? { ...c.memory } : { state: "new", stability: 0, difficulty: 0, reps: 0, lapses: 0 },
      }));
    if (picked.length === 0) return { ok: false, error_code: "E_NO_WRONG_CARDS" };
    return {
      ok: true,
      deck: {
        id: "weak_focus_deck",
        title: `오늘 오답 복습 · ${deckTitle || "덱"} (${picked.length}장)`,
        category: "약점 집중",
        source: "weak_focus",
        cards: picked,
      },
    };
  }

  /* @legacy-signature */
  function planBacklogReschedule(decks, nowMs, dailyCap, horizonDays) {
    const safeNow = typeof nowMs === "number" && Number.isFinite(nowMs) && nowMs > 0 ? nowMs : 0;
    const cap = Number.isFinite(dailyCap) && dailyCap > 0 ? Math.floor(dailyCap) : 20;
    const reqH = Number.isFinite(horizonDays) && horizonDays > 0 ? Math.min(30, Math.floor(horizonDays)) : 5;
    if (safeNow <= 0) return { ok: false, error_code: "E_INVALID_TIME", deferredCount: 0, updates: [] };
    const overdue = [];
    (Array.isArray(decks) ? decks : []).forEach((d) => {
      if (!d || d.source === "weak_focus" || !Array.isArray(d.cards)) return;
      d.cards.forEach((c, ci) => {
        const m = c && c.memory ? c.memory : {};
        const due = Number(m.dueMs) || 0;
        if (m.state === "review" && (Number(m.reps) || 0) > 0 && due > 0 && due <= safeNow && !c.suspended) {
          const stab = Math.max(0.5, Number(m.stability) || 1);
          overdue.push({ deckId: d.id, ci, urgency: ((safeNow - due) / DAY_MS) / stab, due });
        }
      });
    });
    overdue.sort((a, b) => (b.urgency !== a.urgency ? b.urgency - a.urgency : a.due - b.due));
    const deferred = overdue.slice(cap);
    const effHorizon = Math.min(30, Math.max(reqH, Math.ceil(deferred.length / cap)));
    const updates = deferred.map((item, idx) => ({
      deckId: item.deckId,
      ci: item.ci,
      targetDueMs: safeNow + Math.min(effHorizon, Math.floor(idx / cap) + 1) * DAY_MS,
    }));
    return {
      ok: true,
      totalOverdue: overdue.length,
      todayCount: Math.min(cap, overdue.length),
      deferredCount: deferred.length,
      horizonDays: effHorizon,
      updates,
    };
  }

  return Object.freeze({
    DAY_MS,
    MIN_MS,
    DEFAULT_ROLLOVER_HOUR,
    DEFAULT_LEARN_AHEAD_MS,
    DEFAULT_DECK_OPTIONS,
    normalizeDeckOptions,
    studyDayIndex,
    applyDeterministicFuzz,
    computeNextCardSchedule,
    evaluateCardLeech,
    computeThreeColorQueue,
    selectNextSrsCardIndex,
    buildTodayWrongDeck,
    planBacklogReschedule,
  });
});

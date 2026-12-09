// @ts-check
/* BrainDeck V2.8 — Pure FSRS-6 Rating Interval Preview ViewModel (Zero DOM / Zero IO).
 * Computes read-only next-review interval labels per rating button from real Rust/WASM FSRS-6 core.
 * Zero Fabricated Status: returns null labels when WASM is unavailable or cram mode disables FSRS writes.
 */
(function (root, factory) {
  const srs = typeof module === "object" && module.exports
    ? require("../domain/srs_scheduler.js")
    : (root ? root.BrainDeckV2SrsScheduler : null);
  const api = factory(srs);
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.BrainDeckV2FsrsPreviewVM = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (SrsScheduler) {
  "use strict";

  const MS_PER_DAY = 86_400_000;
  const MS_PER_HOUR = 3_600_000;
  const DEFAULT_INTRADAY_DAYS = 10 / 1440;
  const DEFAULT_ROLLOVER_HOUR = 4;
  const DEFAULT_LEARN_AHEAD_MS = 20 * 60 * 1000;

  function formatKoreanInterval(days, style) {
    if (typeof days !== "number" || !Number.isFinite(days) || days < 0) return null;
    const friendly = style === "friendly_ko";
    const iso = style === "iso_short";
    if (days === 0) return iso ? "10m" : friendly ? "10분 뒤" : "10분";
    if (days < 1 / 24) {
      const mins = Math.max(1, Math.round(days * 1440));
      if (mins < 60) return iso ? `${mins}m` : friendly ? `${mins}분 뒤` : `${mins}분`;
      return iso ? "1h" : friendly ? "1시간 뒤" : "1시간";
    }
    if (days < 1) {
      const hrs = Math.max(1, Math.round(days * 24));
      if (hrs < 24) return iso ? `${hrs}h` : friendly ? `${hrs}시간 뒤` : `${hrs}시간`;
      return iso ? "1d" : friendly ? "내일" : "1일";
    }
    const roundedDays = Math.round(days);
    if (roundedDays === 1 && friendly) return "내일";
    if (roundedDays < 30) return iso ? `${roundedDays}d` : friendly ? `${roundedDays}일 뒤` : `${roundedDays}일`;
    if (roundedDays < 365) {
      const mo = Math.max(1, Math.round(roundedDays / 30));
      return iso ? `${mo}mo` : friendly ? `${mo}개월 뒤` : `${mo}개월`;
    }
    const yr = (days / 365).toFixed(1);
    return iso ? `${yr}y` : friendly ? `${yr}년 뒤` : `${yr}년`;
  }

  function resolveDesiredRetention(mode) {
    return mode === "kids" ? 0.85 : 0.9;
  }

  function studyDayIndex(epochMs, tzOffsetMin, rolloverHour) {
    if (typeof epochMs !== "number" || !Number.isFinite(epochMs)) return 0;
    const offsetMs = (typeof tzOffsetMin === "number" && Number.isFinite(tzOffsetMin) ? tzOffsetMin : 0) * 60_000;
    const rollHr = typeof rolloverHour === "number" && Number.isFinite(rolloverHour) ? rolloverHour : DEFAULT_ROLLOVER_HOUR;
    return Math.floor((epochMs - offsetMs - rollHr * MS_PER_HOUR) / MS_PER_DAY);
  }

  /* @legacy-signature */
  function countReviewedToday(reviewHistory, nowMs, tzOffsetMin, rolloverHour, deckId, passedOnly, deckCardGuids) {
    if (!Array.isArray(reviewHistory) || typeof nowMs !== "number" || !Number.isFinite(nowMs) || nowMs <= 0) return 0;
    const today = studyDayIndex(nowMs, tzOffsetMin, rolloverHour);
    const filterDeck = typeof deckId === "string" && deckId.trim().length > 0 ? deckId.trim() : "";
    const guidSet = deckCardGuids instanceof Set ? deckCardGuids : null;
    const seen = passedOnly ? new Set() : null;
    let count = 0;
    for (let i = 0; i < reviewHistory.length; i += 1) {
      const h = reviewHistory[i];
      if (!h || typeof h.ts !== "number" || !Number.isFinite(h.ts) || h.ts <= 0) continue;
      if (filterDeck) {
        const hasDeck = typeof h.deckId === "string" && h.deckId.length > 0;
        if (hasDeck ? h.deckId !== filterDeck : !(guidSet && h.cardGuid && guidSet.has(h.cardGuid))) continue;
      }
      if (studyDayIndex(h.ts, tzOffsetMin, rolloverHour) !== today) continue;
      if (passedOnly) {
        if ((Number(h.rating) || 0) < 2) continue;
        const key = typeof h.cardGuid === "string" && h.cardGuid ? h.cardGuid : `idx_${i}`;
        seen.add(key);
      } else {
        count += 1;
      }
    }
    return passedOnly ? seen.size : count;
  }

  function computeElapsedAndSameDay(cardMemory, nowMs, tzOffsetMin) {
    const mem = cardMemory && typeof cardMemory === "object" ? cardMemory : null;
    const lastMs = mem && typeof mem.lastReviewMs === "number" && Number.isFinite(mem.lastReviewMs) ? mem.lastReviewMs : 0;
    const isNew = !mem || mem.state === "new" || (Number(mem.reps) || 0) <= 0;
    if (isNew || typeof nowMs !== "number" || !Number.isFinite(nowMs) || nowMs <= 0 || lastMs <= 0) {
      return { elapsedDays: 0, sameDay: false };
    }
    if (nowMs < lastMs) {
      return { elapsedDays: 0, sameDay: true };
    }
    const elapsedDays = (nowMs - lastMs) / MS_PER_DAY;
    const prevDay = studyDayIndex(lastMs, tzOffsetMin, DEFAULT_ROLLOVER_HOUR);
    const currDay = studyDayIndex(nowMs, tzOffsetMin, DEFAULT_ROLLOVER_HOUR);
    return { elapsedDays, sameDay: prevDay === currDay };
  }

  function computeNextDueMs(nowMs, scheduledDays) {
    if (typeof nowMs !== "number" || !Number.isFinite(nowMs) || nowMs <= 0) return 0;
    const days = typeof scheduledDays === "number" && Number.isFinite(scheduledDays) && scheduledDays > 0
      ? scheduledDays
      : DEFAULT_INTRADAY_DAYS;
    return Math.round(nowMs + days * MS_PER_DAY);
  }

  /* @legacy-signature */
  function selectNextDueCardIndex(cards, currentIdx, nowMs, options) {
    if (!Array.isArray(cards) || cards.length === 0) return -1;
    if (typeof nowMs !== "number" || !Number.isFinite(nowMs) || nowMs <= 0) return -1;
    const opts = options && typeof options === "object" ? options : null;
    const dailyGoal = opts && Number.isFinite(opts.dailyGoal) && opts.dailyGoal > 0 ? Math.floor(opts.dailyGoal) : 0;
    const reviewedToday = opts && Number.isFinite(opts.reviewedTodayCount) && opts.reviewedTodayCount >= 0
      ? Math.floor(opts.reviewedTodayCount) : 0;
    const learnAheadMs = opts && Number.isFinite(opts.learnAheadMs) && opts.learnAheadMs >= 0
      ? Math.floor(opts.learnAheadMs) : DEFAULT_LEARN_AHEAD_MS;
    const allowNew = dailyGoal <= 0 || reviewedToday < dailyGoal;
    let bestReviewIdx = -1;
    let bestReviewDue = Infinity;
    let bestNewIdx = -1;
    let bestLearnAheadIdx = -1;
    let bestLearnAheadDue = Infinity;
    for (let i = 0; i < cards.length; i += 1) {
      const c = cards[i];
      if (!c || typeof c !== "object") continue;
      const mem = c.memory && typeof c.memory === "object" ? c.memory : {};
      const reps = Number(mem.reps) || 0;
      const isNew = reps <= 0 || mem.state === "new";
      const isLearning = mem.state === "learning" || mem.state === "relearning";
      const hasRawDue = Object.prototype.hasOwnProperty.call(mem, "dueMs") && typeof mem.dueMs !== "undefined";
      const validDue = typeof mem.dueMs === "number" && Number.isFinite(mem.dueMs) && mem.dueMs >= 0;
      if (!isNew && hasRawDue && !validDue) continue;
      const due = validDue && mem.dueMs > 0 ? mem.dueMs : 0;
      if (isLearning && due > nowMs && due <= nowMs + learnAheadMs) {
        if (due < bestLearnAheadDue || (due === bestLearnAheadDue && i !== currentIdx && bestLearnAheadIdx === currentIdx)) {
          bestLearnAheadDue = due;
          bestLearnAheadIdx = i;
        }
        continue;
      }
      if (cards.length > 1 && i === currentIdx) continue;
      if (due > nowMs) continue;
      if (isNew) {
        if (allowNew && bestNewIdx < 0) bestNewIdx = i;
      } else if (due < bestReviewDue) {
        bestReviewDue = due;
        bestReviewIdx = i;
      }
    }
    if (bestReviewIdx >= 0) return bestReviewIdx;
    if (bestNewIdx >= 0) return bestNewIdx;
    return bestLearnAheadIdx;
  }

  /* @legacy-signature */
  function computeDeckQueueSummary(cards, reviewHistory, nowMs, tzOffsetMin, dailyGoal, deckId, extraQuota) {
    const list = Array.isArray(cards) ? cards : [];
    const safeNow = typeof nowMs === "number" && Number.isFinite(nowMs) && nowMs > 0 ? nowMs : 0;
    const baseGoal = Number.isFinite(dailyGoal) && dailyGoal > 0 ? Math.floor(dailyGoal) : 20;
    const bonus = Number.isFinite(extraQuota) && extraQuota > 0 ? Math.floor(extraQuota) : 0;
    const effectiveDailyGoal = baseGoal + bonus;
    const guidSet = new Set(list.map((c) => (c && c.cardGuid ? c.cardGuid : "")).filter(Boolean));
    const completedTodayCount = safeNow > 0
      ? countReviewedToday(reviewHistory, safeNow, tzOffsetMin, DEFAULT_ROLLOVER_HOUR, deckId, true, guidSet)
      : 0;
    const todayIdx = safeNow > 0 ? studyDayIndex(safeNow, tzOffsetMin, DEFAULT_ROLLOVER_HOUR) : 0;
    let dueReviewCount = 0;
    let learningCount = 0;
    let unlearnedCount = 0;
    let nextDueCountTomorrow = 0;
    for (let i = 0; i < list.length; i += 1) {
      const c = list[i];
      if (!c || typeof c !== "object") continue;
      const mem = c.memory && typeof c.memory === "object" ? c.memory : {};
      const reps = Number(mem.reps) || 0;
      const isNew = reps <= 0 || mem.state === "new";
      const isLearning = mem.state === "learning" || mem.state === "relearning";
      const validDue = typeof mem.dueMs === "number" && Number.isFinite(mem.dueMs) && mem.dueMs >= 0;
      const due = validDue && mem.dueMs > 0 ? mem.dueMs : 0;
      if (isNew) {
        unlearnedCount += 1;
      } else if (safeNow > 0 && isLearning && due <= safeNow + DEFAULT_LEARN_AHEAD_MS) {
        learningCount += 1;
      } else if (safeNow > 0 && due <= safeNow) {
        dueReviewCount += 1;
      } else if (safeNow > 0 && due > safeNow && studyDayIndex(due, tzOffsetMin, DEFAULT_ROLLOVER_HOUR) === todayIdx + 1) {
        nextDueCountTomorrow += 1;
      }
    }
    const remainingNewToday = Math.min(unlearnedCount, Math.max(0, effectiveDailyGoal - completedTodayCount));
    const remainingTotal = dueReviewCount + learningCount + remainingNewToday;
    const history = Array.isArray(reviewHistory) ? reviewHistory : [];
    const filterDeck = typeof deckId === "string" && deckId.trim().length > 0 ? deckId.trim() : "";
    let todayTotalAttempts = 0;
    let todayGoodAttempts = 0;
    if (safeNow > 0) {
      for (let i = 0; i < history.length; i += 1) {
        const h = history[i];
        if (!h || typeof h.ts !== "number" || h.ts <= 0) continue;
        if (filterDeck && h.deckId !== filterDeck) continue;
        if (studyDayIndex(h.ts, tzOffsetMin, DEFAULT_ROLLOVER_HOUR) !== todayIdx) continue;
        todayTotalAttempts += 1;
        if ((Number(h.rating) || 0) >= 3) todayGoodAttempts += 1;
      }
    }
    return Object.freeze({
      totalCards: list.length,
      dueReviewCount,
      learningCount,
      unlearnedCount,
      completedTodayCount,
      effectiveDailyGoal,
      remainingNewToday,
      remainingTotal,
      isCompleted: list.length > 0 && remainingTotal === 0,
      todayAccuracyPct: todayTotalAttempts > 0 ? Math.round((todayGoodAttempts / todayTotalAttempts) * 100) : null,
      nextDueCountTomorrow,
    });
  }

  /* @legacy-signature */
  function computeRatingPreviews(cardMemory, wasmCore, ratingButtons, allowFsrsWrite, nowMs, mode, tzOffsetMin, deckOpts, cardGuid) {
    const out = {};
    if (!allowFsrsWrite || !Array.isArray(ratingButtons)) return out;
    if (!wasmCore || typeof wasmCore.stepFsrs6Wasm !== "function" || !wasmCore.isWasmLoaded()) {
      return out;
    }
    const mem = cardMemory && typeof cardMemory === "object" ? cardMemory : {};
    const safeNow = typeof nowMs === "number" && Number.isFinite(nowMs) && nowMs > 0 ? nowMs : 0;
    const { elapsedDays, sameDay } = computeElapsedAndSameDay(mem, safeNow, tzOffsetMin);
    const opts = deckOpts && typeof deckOpts === "object" ? deckOpts : null;
    const retention = opts && typeof opts.desiredRetention === "number"
      ? opts.desiredRetention : resolveDesiredRetention(mode);
    const srs = SrsScheduler || (typeof globalThis !== "undefined" ? globalThis.BrainDeckV2SrsScheduler : null);
    const useSrs = Boolean(srs && typeof srs.computeNextCardSchedule === "function" && safeNow > 0 && opts);
    const seed = typeof cardGuid === "string" && cardGuid.trim() ? cardGuid.trim() : "preview";
    const style = opts && typeof opts.previewStyle === "string" ? opts.previewStyle : "compact_ko";
    for (let i = 0; i < ratingButtons.length; i += 1) {
      const rb = ratingButtons[i];
      if (!rb || !Number.isInteger(rb.rating)) continue;
      const step = wasmCore.stepFsrs6Wasm(mem, rb.rating, elapsedDays, retention, sameDay);
      if (step && typeof step.scheduled_days === "number") {
        let days = step.scheduled_days;
        if (useSrs) {
          const sched = srs.computeNextCardSchedule(mem, step, rb.rating, safeNow, opts, seed);
          if (sched && typeof sched.scheduledDays === "number") days = sched.scheduledDays;
        }
        const label = formatKoreanInterval(days, style);
        if (label) out[String(rb.rating)] = label;
      }
    }
    return out;
  }

  return Object.freeze({
    MS_PER_DAY,
    DEFAULT_ROLLOVER_HOUR,
    DEFAULT_LEARN_AHEAD_MS,
    formatKoreanInterval,
    resolveDesiredRetention,
    studyDayIndex,
    countReviewedToday,
    computeElapsedAndSameDay,
    computeNextDueMs,
    selectNextDueCardIndex,
    computeDeckQueueSummary,
    computeRatingPreviews,
  });
});

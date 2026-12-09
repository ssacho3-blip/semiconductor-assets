/* BrainDeck V2 — Pure FSRS-6 Rating Interval Preview ViewModel (Zero DOM / Zero IO).
 * Computes read-only next-review interval labels per rating button from real Rust/WASM FSRS-6 core.
 * Zero Fabricated Status: returns null labels when WASM is unavailable or cram mode disables FSRS writes.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.BrainDeckV2FsrsPreviewVM = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const MS_PER_DAY = 86_400_000;
  const MS_PER_HOUR = 3_600_000;
  const DEFAULT_INTRADAY_DAYS = 10 / 1440;
  const DEFAULT_ROLLOVER_HOUR = 4;

  function formatKoreanInterval(days) {
    if (typeof days !== "number" || !Number.isFinite(days) || days < 0) return null;
    if (days === 0) return "10분";
    if (days < 1 / 24) {
      const mins = Math.max(1, Math.round(days * 1440));
      if (mins < 60) return `${mins}분`;
      return "1시간";
    }
    if (days < 1) {
      const hrs = Math.max(1, Math.round(days * 24));
      if (hrs < 24) return `${hrs}시간`;
      return "1일";
    }
    const roundedDays = Math.round(days);
    if (roundedDays < 30) return `${roundedDays}일`;
    if (roundedDays < 365) return `${Math.max(1, Math.round(roundedDays / 30))}개월`;
    return `${(days / 365).toFixed(1)}년`;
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

  function countReviewedToday(reviewHistory, nowMs, tzOffsetMin, rolloverHour) {
    if (!Array.isArray(reviewHistory) || typeof nowMs !== "number" || !Number.isFinite(nowMs) || nowMs <= 0) return 0;
    const today = studyDayIndex(nowMs, tzOffsetMin, rolloverHour);
    let count = 0;
    for (let i = 0; i < reviewHistory.length; i += 1) {
      const h = reviewHistory[i];
      if (!h || typeof h.ts !== "number" || !Number.isFinite(h.ts) || h.ts <= 0) continue;
      if (studyDayIndex(h.ts, tzOffsetMin, rolloverHour) === today) count += 1;
    }
    return count;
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

  function selectNextDueCardIndex(cards, currentIdx, nowMs, options) {
    if (!Array.isArray(cards) || cards.length === 0) return -1;
    if (typeof nowMs !== "number" || !Number.isFinite(nowMs) || nowMs <= 0) return -1;
    const opts = options && typeof options === "object" ? options : null;
    const dailyGoal = opts && Number.isFinite(opts.dailyGoal) && opts.dailyGoal > 0 ? Math.floor(opts.dailyGoal) : 0;
    const reviewedToday = opts && Number.isFinite(opts.reviewedTodayCount) && opts.reviewedTodayCount >= 0
      ? Math.floor(opts.reviewedTodayCount) : 0;
    const allowNew = dailyGoal <= 0 || reviewedToday < dailyGoal;
    let bestReviewIdx = -1;
    let bestReviewDue = Infinity;
    let bestNewIdx = -1;
    for (let i = 0; i < cards.length; i += 1) {
      if (cards.length > 1 && i === currentIdx) continue;
      const c = cards[i];
      if (!c || typeof c !== "object") continue;
      const mem = c.memory && typeof c.memory === "object" ? c.memory : {};
      const reps = Number(mem.reps) || 0;
      const isNew = reps <= 0 || mem.state === "new";
      const hasRawDue = Object.prototype.hasOwnProperty.call(mem, "dueMs") && typeof mem.dueMs !== "undefined";
      const validDue = typeof mem.dueMs === "number" && Number.isFinite(mem.dueMs) && mem.dueMs >= 0;
      if (!isNew && hasRawDue && !validDue) continue;
      const due = validDue && mem.dueMs > 0 ? mem.dueMs : 0;
      if (due > nowMs) continue;
      if (isNew) {
        if (allowNew && bestNewIdx < 0) bestNewIdx = i;
      } else if (due < bestReviewDue) {
        bestReviewDue = due;
        bestReviewIdx = i;
      }
    }
    if (bestReviewIdx >= 0) return bestReviewIdx;
    return bestNewIdx;
  }

  function computeRatingPreviews(cardMemory, wasmCore, ratingButtons, allowFsrsWrite, nowMs, mode, tzOffsetMin) {
    const out = {};
    if (!allowFsrsWrite || !Array.isArray(ratingButtons)) return out;
    if (!wasmCore || typeof wasmCore.stepFsrs6Wasm !== "function" || !wasmCore.isWasmLoaded()) {
      return out;
    }
    const mem = cardMemory && typeof cardMemory === "object" ? cardMemory : {};
    const { elapsedDays, sameDay } = computeElapsedAndSameDay(mem, nowMs, tzOffsetMin);
    const retention = resolveDesiredRetention(mode);
    for (let i = 0; i < ratingButtons.length; i += 1) {
      const rb = ratingButtons[i];
      if (!rb || !Number.isInteger(rb.rating)) continue;
      const step = wasmCore.stepFsrs6Wasm(mem, rb.rating, elapsedDays, retention, sameDay);
      if (step && typeof step.scheduled_days === "number") {
        const label = formatKoreanInterval(step.scheduled_days);
        if (label) out[String(rb.rating)] = label;
      }
    }
    return out;
  }

  return Object.freeze({
    MS_PER_DAY,
    DEFAULT_ROLLOVER_HOUR,
    formatKoreanInterval,
    resolveDesiredRetention,
    studyDayIndex,
    countReviewedToday,
    computeElapsedAndSameDay,
    computeNextDueMs,
    selectNextDueCardIndex,
    computeRatingPreviews,
  });
});

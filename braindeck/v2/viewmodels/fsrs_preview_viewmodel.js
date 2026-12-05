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
  const DEFAULT_INTRADAY_DAYS = 10 / 1440;

  function formatKoreanInterval(days) {
    if (typeof days !== "number" || !Number.isFinite(days) || days < 0) return null;
    if (days === 0) return "10분";
    if (days < 30) return `${Math.round(days)}일`;
    if (days < 365) return `${Math.max(1, Math.round(days / 30))}개월`;
    return `${(days / 365).toFixed(1)}년`;
  }

  function resolveDesiredRetention(mode) {
    return mode === "kids" ? 0.85 : 0.9;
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
    const offsetMs = (typeof tzOffsetMin === "number" && Number.isFinite(tzOffsetMin) ? tzOffsetMin : 0) * 60_000;
    const prevDay = Math.floor((lastMs - offsetMs) / MS_PER_DAY);
    const currDay = Math.floor((nowMs - offsetMs) / MS_PER_DAY);
    return { elapsedDays, sameDay: prevDay === currDay };
  }

  function computeNextDueMs(nowMs, scheduledDays) {
    if (typeof nowMs !== "number" || !Number.isFinite(nowMs) || nowMs <= 0) return 0;
    const days = typeof scheduledDays === "number" && Number.isFinite(scheduledDays) && scheduledDays > 0
      ? scheduledDays
      : DEFAULT_INTRADAY_DAYS;
    return Math.round(nowMs + days * MS_PER_DAY);
  }

  function selectNextDueCardIndex(cards, currentIdx, nowMs) {
    if (!Array.isArray(cards) || cards.length === 0) return -1;
    if (typeof nowMs !== "number" || !Number.isFinite(nowMs) || nowMs <= 0) return -1;
    let bestIdx = -1;
    let bestDue = Infinity;
    for (let i = 0; i < cards.length; i += 1) {
      if (cards.length > 1 && i === currentIdx) continue;
      const c = cards[i];
      const mem = c && c.memory && typeof c.memory === "object" ? c.memory : {};
      const due = typeof mem.dueMs === "number" && Number.isFinite(mem.dueMs) && mem.dueMs > 0 ? mem.dueMs : 0;
      if (due <= nowMs && due < bestDue) {
        bestDue = due;
        bestIdx = i;
      }
    }
    return bestIdx;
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
    formatKoreanInterval,
    resolveDesiredRetention,
    computeElapsedAndSameDay,
    computeNextDueMs,
    selectNextDueCardIndex,
    computeRatingPreviews,
  });
});

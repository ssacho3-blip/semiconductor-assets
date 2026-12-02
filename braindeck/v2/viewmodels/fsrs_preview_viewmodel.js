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

  function formatKoreanInterval(days) {
    if (typeof days !== "number" || !Number.isFinite(days) || days < 0) return null;
    if (days === 0) return "10분";
    if (days < 30) return `${Math.round(days)}일`;
    if (days < 365) return `${Math.max(1, Math.round(days / 30))}개월`;
    return `${(days / 365).toFixed(1)}년`;
  }

  function computeRatingPreviews(cardMemory, wasmCore, ratingButtons, allowFsrsWrite) {
    const out = {};
    if (!allowFsrsWrite || !Array.isArray(ratingButtons)) return out;
    if (!wasmCore || typeof wasmCore.stepFsrs6Wasm !== "function" || !wasmCore.isWasmLoaded()) {
      return out;
    }
    const mem = cardMemory && typeof cardMemory === "object" ? cardMemory : {};
    for (let i = 0; i < ratingButtons.length; i += 1) {
      const rb = ratingButtons[i];
      if (!rb || !Number.isInteger(rb.rating)) continue;
      const step = wasmCore.stepFsrs6Wasm(mem, rb.rating, 0, 0.9, false);
      if (step && typeof step.scheduled_days === "number") {
        const label = formatKoreanInterval(step.scheduled_days);
        if (label) out[String(rb.rating)] = label;
      }
    }
    return out;
  }

  return Object.freeze({ formatKoreanInterval, computeRatingPreviews });
});

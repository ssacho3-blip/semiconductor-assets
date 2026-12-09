// @ts-check
/* BrainDeck V2.8 — Pure Study Policy & Sparse Deck Override Domain (ZERO DOM / ZERO IO / <= 450 LOC).
 * Single source of truth for 3-mode SRS-6 defaults, mission presets, sparse deck overrides,
 * and lossless v2 -> v3 polluted deck.options migration.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.BrainDeckV2StudyPolicy = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  /**
   * @typedef {number & { readonly __brand?: "WallMs" }} WallMs
   * @typedef {number & { readonly __brand?: "MonoMs" }} MonoMs
   * @typedef {"kids" | "student" | "pro"} StudyMode
   * @typedef {"inherit" | "auto" | "quiz" | "flip" | "typing"} StudyStyle
   * @typedef {{
   *   readonly wallMs: () => WallMs,
   *   readonly monoMs: () => MonoMs,
   *   readonly tzOffsetMin: () => number,
   * }} ClockPort
   * @typedef {{
   *   readonly _schema?: 3,
   *   readonly newCardsPerDay?: number,
   *   readonly maxReviewsPerDay?: number,
   *   readonly learningStepsMin?: readonly number[],
   *   readonly relearningStepsMin?: readonly number[],
   *   readonly desiredRetention?: number | null,
   *   readonly studyStyle?: StudyStyle,
   *   readonly enableFuzzing?: boolean,
   *   readonly leechThreshold?: number,
   * }} DeckSparseOverrides
   */

  const VALID_MODES = Object.freeze(["kids", "student", "pro"]);
  const VALID_STYLES = Object.freeze(["inherit", "auto", "quiz", "flip", "typing"]);
  const SPARSE_KEYS = Object.freeze([
    "newCardsPerDay",
    "maxReviewsPerDay",
    "learningStepsMin",
    "relearningStepsMin",
    "desiredRetention",
    "studyStyle",
    "enableFuzzing",
    "leechThreshold",
  ]);

  const MODE_DEFAULTS = Object.freeze({
    kids: Object.freeze({
      newCardsPerDay: 10,
      maxReviewsPerDay: 100,
      learningStepsMin: Object.freeze([1, 10]),
      relearningStepsMin: Object.freeze([10]),
      desiredRetention: 0.85,
      studyStyle: "auto",
      enableFuzzing: false,
      leechThreshold: 4,
      showThreeColorQueue: true,
      showIntervalPreview: true,
      previewStyle: "friendly_ko",
    }),
    student: Object.freeze({
      newCardsPerDay: 20,
      maxReviewsPerDay: 200,
      learningStepsMin: Object.freeze([1, 10]),
      relearningStepsMin: Object.freeze([10]),
      desiredRetention: 0.9,
      studyStyle: "auto",
      enableFuzzing: true,
      leechThreshold: 4,
      showThreeColorQueue: true,
      showIntervalPreview: true,
      previewStyle: "compact_ko",
    }),
    pro: Object.freeze({
      newCardsPerDay: 20,
      maxReviewsPerDay: 200,
      learningStepsMin: Object.freeze([1, 10]),
      relearningStepsMin: Object.freeze([10]),
      desiredRetention: 0.9,
      studyStyle: "auto",
      enableFuzzing: true,
      leechThreshold: 4,
      showThreeColorQueue: true,
      showIntervalPreview: true,
      previewStyle: "compact_ko",
    }),
  });

  function _mkMission(cfg) {
    const mins = Math.max(1, Math.round(Number(cfg.durationMin) || 5));
    return Object.freeze({
      id: String(cfg.id),
      mode: String(cfg.mode || "kids"),
      durationMin: mins,
      durationMs: mins * 60_000,
      title: String(cfg.title),
      packId: cfg.packId ? String(cfg.packId) : null,
      targetCards: Math.max(1, Math.floor(Number(cfg.targetCards) || 10)),
    });
  }

  const MISSION_PRESETS = Object.freeze({
    mission_eng: _mkMission({
      id: "mission_eng",
      mode: "kids",
      durationMin: 10,
      title: "오늘 영어 10분",
      packId: "eng_elem34",
      targetCards: 10,
    }),
    mission_hanja: _mkMission({
      id: "mission_hanja",
      mode: "kids",
      durationMin: 5,
      title: "오늘 한자 5분",
      packId: "hanja_8geup",
      targetCards: 10,
    }),
    mission_homework: _mkMission({
      id: "mission_homework",
      mode: "kids",
      durationMin: 10,
      title: "부모님 숙제",
      packId: null,
      targetCards: 10,
    }),
    student_sprint_10m: _mkMission({
      id: "student_sprint_10m",
      mode: "student",
      durationMin: 10,
      title: "10분 내신 핵심 스프린트",
      packId: null,
      targetCards: 20,
    }),
    pro_deep_15m: _mkMission({
      id: "pro_deep_15m",
      mode: "pro",
      durationMin: 15,
      title: "15분 FSRS 고밀도 복습",
      packId: null,
      targetCards: 30,
    }),
  });

  function _eqNumArray(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (Number(a[i]) !== Number(b[i])) return false;
    }
    return true;
  }

  function _cleanSteps(arr) {
    if (!Array.isArray(arr)) return null;
    const out = arr
      .map((n) => Number(n))
      .filter((n) => Number.isFinite(n) && n > 0 && n <= 720)
      .map((n) => Math.round(n))
      .slice(0, 4);
    return Object.freeze(out);
  }

  function _validateField(key, val) {
    if (val === undefined) return { ok: false, reset: false };
    if (val === null || val === "__reset__") return { ok: true, reset: true };
    if (key === "newCardsPerDay") {
      const n = Number(val);
      if (!Number.isFinite(n) || n <= 0) return { ok: false, reset: false };
      return { ok: true, reset: false, value: Math.min(500, Math.max(1, Math.floor(n))) };
    }
    if (key === "maxReviewsPerDay") {
      const n = Number(val);
      if (!Number.isFinite(n) || n <= 0) return { ok: false, reset: false };
      return { ok: true, reset: false, value: Math.min(9999, Math.max(10, Math.floor(n))) };
    }
    if (key === "learningStepsMin" || key === "relearningStepsMin") {
      const cleaned = _cleanSteps(val);
      if (!cleaned) return { ok: false, reset: false };
      return { ok: true, reset: false, value: cleaned };
    }
    if (key === "desiredRetention") {
      if (val === "") return { ok: true, reset: true };
      const n = Number(val);
      if (!Number.isFinite(n) || n < 0.7 || n > 0.97) return { ok: false, reset: false };
      return { ok: true, reset: false, value: Math.round(n * 100) / 100 };
    }
    if (key === "studyStyle") {
      if (!VALID_STYLES.includes(String(val))) return { ok: false, reset: false };
      return { ok: true, reset: false, value: String(val) };
    }
    if (key === "enableFuzzing") {
      if (typeof val !== "boolean") return { ok: false, reset: false };
      return { ok: true, reset: false, value: val };
    }
    if (key === "leechThreshold") {
      const n = Number(val);
      if (!Number.isFinite(n) || n < 2) return { ok: false, reset: false };
      return { ok: true, reset: false, value: Math.min(20, Math.floor(n)) };
    }
    return { ok: false, reset: false };
  }

  /**
   * Persist ONLY explicitly patched sparse override keys (never bake in untouched defaults).
   * @param {Record<string, any> | null | undefined} patch
   * @param {DeckSparseOverrides | null | undefined} currentSparse
   * @returns {DeckSparseOverrides | undefined}
   */
  function sanitizeSparseDeckOverrides(patch, currentSparse) {
    /** @type {Record<string, any>} */
    const next = {};
    if (currentSparse && typeof currentSparse === "object") {
      for (const k of SPARSE_KEYS) {
        if (Object.prototype.hasOwnProperty.call(currentSparse, k)) {
          const check = _validateField(k, currentSparse[k]);
          if (check.ok && !check.reset) next[k] = check.value;
        }
      }
    }
    if (patch && typeof patch === "object") {
      for (const k of SPARSE_KEYS) {
        if (!Object.prototype.hasOwnProperty.call(patch, k)) continue;
        const check = _validateField(k, patch[k]);
        if (!check.ok) continue;
        if (check.reset) delete next[k];
        else next[k] = check.value;
      }
    }
    if (Object.keys(next).length === 0) return undefined;
    return Object.freeze({ _schema: 3, ...next });
  }

  /**
   * Losslessly strip legacy v2.7 normalizeDeckOptions default bake-in pollution while preserving custom choices.
   * @param {Record<string, any> | null | undefined} rawOptions
   * @returns {DeckSparseOverrides | undefined}
   */
  function migrateDeckOptionsToSparseV3(rawOptions) {
    if (!rawOptions || typeof rawOptions !== "object") return undefined;
    if (rawOptions._schema === 3) return sanitizeSparseDeckOverrides(null, rawOptions);
    /** @type {Record<string, any>} */
    const kept = {};
    for (const k of SPARSE_KEYS) {
      if (!Object.prototype.hasOwnProperty.call(rawOptions, k)) continue;
      const v = rawOptions[k];
      if (k === "learningStepsMin" && _eqNumArray(v, [1, 10])) continue;
      if (k === "relearningStepsMin" && _eqNumArray(v, [10])) continue;
      if (k === "maxReviewsPerDay" && Number(v) === 200) continue;
      if (k === "newCardsPerDay" && Number(v) === 20) continue;
      if (k === "desiredRetention" && (v === null || v === undefined || v === "")) continue;
      if (k === "studyStyle" && v === "inherit") continue;
      if (k === "enableFuzzing" && v === true) continue;
      if (k === "leechThreshold" && Number(v) === 4) continue;
      const check = _validateField(k, v);
      if (check.ok && !check.reset) kept[k] = check.value;
    }
    if (Object.keys(kept).length === 0) return undefined;
    return Object.freeze({ _schema: 3, ...kept });
  }

  function findMission(missionId) {
    if (typeof missionId !== "string" || !missionId.trim()) return null;
    const key = missionId.trim();
    return Object.prototype.hasOwnProperty.call(MISSION_PRESETS, key) ? MISSION_PRESETS[key] : null;
  }

  function getModeDefault(mode) {
    const m = VALID_MODES.includes(mode) ? mode : "kids";
    return MODE_DEFAULTS[m];
  }

  /**
   * Resolve effective study policy from mode defaults -> globalPrefs -> sparse deck overrides -> daily bonus.
   * @param {{
   *   mode?: string,
   *   allowFsrsWrite?: boolean,
   *   deckOverrides?: DeckSparseOverrides | Record<string, any> | null,
   *   globalPrefs?: Record<string, any> | null,
   *   dailyBonus?: { extraNewQuota?: number, reviewAheadDays?: number } | null,
   * }} params
   */
  function resolveStudyPolicy(params) {
    const p = params && typeof params === "object" ? params : {};
    const mode = VALID_MODES.includes(p.mode) ? p.mode : "kids";
    const base = MODE_DEFAULTS[mode];
    const g = p.globalPrefs && typeof p.globalPrefs === "object" ? p.globalPrefs : {};
    const rawOv = p.deckOverrides && typeof p.deckOverrides === "object" ? p.deckOverrides : null;
    const ov = rawOv ? (rawOv._schema === 3 ? rawOv : migrateDeckOptionsToSparseV3(rawOv)) : undefined;
    const bonus = p.dailyBonus && typeof p.dailyBonus === "object" ? p.dailyBonus : {};

    let newCardsPerDay = base.newCardsPerDay;
    const byMode = g.dailyGoalByMode && typeof g.dailyGoalByMode === "object" ? g.dailyGoalByMode : null;
    const modeGoal = byMode && Number.isFinite(Number(byMode[mode])) && Number(byMode[mode]) > 0
      ? Math.floor(Number(byMode[mode])) : 0;
    const flatGoal = Number.isFinite(Number(g.dailyGoal)) && Number(g.dailyGoal) > 0
      ? Math.floor(Number(g.dailyGoal)) : 0;
    const recGoal = Number.isFinite(Number(g.recommendedDailyNew)) && Number(g.recommendedDailyNew) > 0
      ? Math.floor(Number(g.recommendedDailyNew)) : 0;
    if (modeGoal > 0) newCardsPerDay = Math.min(500, Math.max(1, modeGoal));
    else if (flatGoal > 0) newCardsPerDay = Math.min(500, Math.max(1, flatGoal));
    else if (recGoal > 0 && mode !== "kids") newCardsPerDay = Math.min(500, Math.max(1, recGoal));

    let maxReviewsPerDay = base.maxReviewsPerDay;
    let learningStepsMin = base.learningStepsMin;
    let relearningStepsMin = base.relearningStepsMin;
    let desiredRetention = base.desiredRetention;
    let studyStyle = typeof g.studyStyle === "string" && VALID_STYLES.includes(g.studyStyle) && g.studyStyle !== "inherit"
      ? g.studyStyle : base.studyStyle;
    let enableFuzzing = base.enableFuzzing;
    let leechThreshold = base.leechThreshold;
    const overrideKeys = [];

    if (ov) {
      if (Object.prototype.hasOwnProperty.call(ov, "newCardsPerDay")) {
        newCardsPerDay = Number(ov.newCardsPerDay);
        overrideKeys.push("newCardsPerDay");
      }
      if (Object.prototype.hasOwnProperty.call(ov, "maxReviewsPerDay")) {
        maxReviewsPerDay = Number(ov.maxReviewsPerDay);
        overrideKeys.push("maxReviewsPerDay");
      }
      if (Object.prototype.hasOwnProperty.call(ov, "learningStepsMin") && Array.isArray(ov.learningStepsMin)) {
        learningStepsMin = Object.freeze(ov.learningStepsMin.slice());
        overrideKeys.push("learningStepsMin");
      }
      if (Object.prototype.hasOwnProperty.call(ov, "relearningStepsMin") && Array.isArray(ov.relearningStepsMin)) {
        relearningStepsMin = Object.freeze(ov.relearningStepsMin.slice());
        overrideKeys.push("relearningStepsMin");
      }
      if (Object.prototype.hasOwnProperty.call(ov, "desiredRetention") && typeof ov.desiredRetention === "number") {
        desiredRetention = ov.desiredRetention;
        overrideKeys.push("desiredRetention");
      }
      if (Object.prototype.hasOwnProperty.call(ov, "studyStyle") && ov.studyStyle !== "inherit") {
        studyStyle = ov.studyStyle;
        overrideKeys.push("studyStyle");
      }
      if (Object.prototype.hasOwnProperty.call(ov, "enableFuzzing") && typeof ov.enableFuzzing === "boolean") {
        enableFuzzing = ov.enableFuzzing;
        overrideKeys.push("enableFuzzing");
      }
      if (Object.prototype.hasOwnProperty.call(ov, "leechThreshold")) {
        leechThreshold = Number(ov.leechThreshold);
        overrideKeys.push("leechThreshold");
      }
    }

    const extraNewQuota = Number.isFinite(Number(bonus.extraNewQuota)) && Number(bonus.extraNewQuota) > 0
      ? Math.floor(Number(bonus.extraNewQuota)) : 0;
    const reviewAheadDays = Number.isFinite(Number(bonus.reviewAheadDays)) && Number(bonus.reviewAheadDays) > 0
      ? Math.min(7, Math.floor(Number(bonus.reviewAheadDays))) : 0;

    return Object.freeze({
      mode,
      isCramMode: p.allowFsrsWrite === false,
      newCardsPerDay,
      effectiveNewCap: newCardsPerDay + extraNewQuota,
      maxReviewsPerDay,
      learningStepsMin,
      relearningStepsMin,
      desiredRetention,
      studyStyle,
      enableFuzzing,
      leechThreshold,
      extraNewQuota,
      reviewAheadDays,
      showThreeColorQueue: base.showThreeColorQueue,
      showIntervalPreview: base.showIntervalPreview,
      previewStyle: base.previewStyle,
      hasDeckNewCapOverride: overrideKeys.includes("newCardsPerDay"),
      overrideKeys: Object.freeze(overrideKeys),
    });
  }

  return Object.freeze({
    VALID_MODES,
    VALID_STYLES,
    SPARSE_KEYS,
    MODE_DEFAULTS,
    MISSION_PRESETS,
    findMission,
    getModeDefault,
    sanitizeSparseDeckOverrides,
    migrateDeckOptionsToSparseV3,
    resolveStudyPolicy,
  });
});

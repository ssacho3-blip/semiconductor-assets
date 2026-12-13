// AUTO-GENERATED FROM TypeScript SSOT via scripts/compile_ts_ssot.mjs — DO NOT EDIT MANUALLY.
/**
 * Pure MVVM Core ViewModel for BrainSpeak v3.0 Learning OS (ATDD-10 compliant).
 * Pure deterministic transforms only — zero browser globals, audio APIs, network, storage, or wall-clock access.
 */

import { EXAM_PHASES, SSOT_REPLAY_WINDOW_MS } from "./generated/exam-phases.js";

export * from "./v3-arena-viewmodel.js";

export const SUPPORTED_GRADES                         = ["IL", "IM1", "IM2", "IM3", "IH", "AL"];

export const GUKRUL_SURVEY_TOPICS                    = [
  "home",
  "family",
  "movies",
  "cafe",
  "music",
  "travel",
  "parks",
  "shopping",
  "jogging",
  "concerts",
  "staycation",
  "cooking",
];

export const REPLAY_WINDOW_MS = SSOT_REPLAY_WINDOW_MS;
export const EXAM_TOTAL_LIMIT_SEC = 40 * 60;

export function plannedQuestionCountForDifficulty(difficulty        )         {
  return difficulty <= 2 ? 12 : 15;
}

export function resolveResponsiveLayout(viewportWidthPx        , userPreference            )             {
  if (viewportWidthPx < 840) return "one-pane";
  return userPreference;
}

export function computeReplayEligibility(
  phase        ,
  promptFinishedAtMs               ,
  replayUsed         ,
  nowMs        ,
)                    {
  if (phase !== EXAM_PHASES.RECORDING) return { allowed: false, remainingMs: 0, reason: "NOT_RECORDING" };
  if (replayUsed) return { allowed: false, remainingMs: 0, reason: "ALREADY_USED" };
  if (promptFinishedAtMs === null) return { allowed: false, remainingMs: 0, reason: "WINDOW_EXCEEDED" };
  const elapsed = nowMs - promptFinishedAtMs;
  if (elapsed < 0 || elapsed > REPLAY_WINDOW_MS) return { allowed: false, remainingMs: 0, reason: "WINDOW_EXCEEDED" };
  return { allowed: true, remainingMs: Math.max(0, REPLAY_WINDOW_MS - elapsed), reason: "OK" };
}

export function formatGradeBadge(
  overallGradeBand               ,
  engine        ,
  degraded                   ,
)                    {
  if (overallGradeBand && engine !== "RULE_BASED" && !degraded.includes("QUALITATIVE_LLM_DISCOURSE")) {
    return { label: `루브릭 참고 구간: ${overallGradeBand} (${engine})`, tone: "good", isDegraded: false };
  }
  return { label: "정량·규칙 분석 모드 (LLM 정성 등급 미산출)", tone: "warn", isDegraded: true };
}

export function formatOptionalMetric(value                           , unit        )         {
  if (value === null || value === undefined || Number.isNaN(value)) return "UNAVAILABLE";
  return `${value}${unit}`;
}

export function formatElapsedTimer(elapsedSec        )         {
  const safe = Math.max(0, Math.floor(elapsedSec));
  const mm = String(Math.floor(safe / 60)).padStart(2, "0");
  const ss = String(safe % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

export function formatRemainingExamClock(elapsedExamSec        )

  {
  const rem = Math.max(0, EXAM_TOTAL_LIMIT_SEC - Math.max(0, Math.floor(elapsedExamSec)));
  return { label: `남은 시험 ${formatElapsedTimer(rem)}`, remainingSec: rem, warning: rem <= 300 };
}

export function computeQuestionPaceTone(elapsedQuestionSec        )

  {
  if (elapsedQuestionSec < 45) return { tone: "accent", hintKo: "도입·전개" };
  if (elapsedQuestionSec <= 120) return { tone: "good", hintKo: "권장 90~120초 구간" };
  return { tone: "warn", hintKo: "120초 초과 — 마무리 권장" };
}

export function computeSkeletonVisibility(blindLevel            )                      {
  if (blindLevel === 1) {
    return { showMainPoint: true, showKeywords: true, showDetailAndClosing: true, guideLabel: "Lv.1 전체 4-Block 뼈대 참고" };
  }
  if (blindLevel === 2) {
    return { showMainPoint: true, showKeywords: true, showDetailAndClosing: false, guideLabel: "Lv.2 MP 1줄 + 키워드 3개만 보며 확장" };
  }
  return { showMainPoint: false, showKeywords: false, showDetailAndClosing: false, guideLabel: "Lv.3 완전 블라인드 즉흥 발화" };
}

export function summarizeDueCards(
  cards                                                     ,
  nowMs        ,
)                                                         {
  let dueNow = 0;
  let reviewCount = 0;
  for (const c of cards) {
    if (c.due_at_ms <= nowMs) dueNow += 1;
    if (c.phase === "review") reviewCount += 1;
  }
  return { total: cards.length, dueNow, reviewCount };
}

export function mapHallNoiseGain(levelPercent        )         {
  if (levelPercent <= 0) return 0.0;
  if (levelPercent <= 30) return 0.035;
  return 0.085;
}

export function formatReplayButtonLabel(elig                   )         {
  if (elig.allowed) return `다시 듣기 (${(elig.remainingMs / 1000).toFixed(1)}s 남음)`;
  if (elig.reason === "ALREADY_USED") return "다시 듣기 완료 (1/1)";
  if (elig.reason === "WINDOW_EXCEEDED") return "다시 듣기 만료 (5초 경과)";
  return "다시 듣기 (5초 내 1회)";
}

export function evaluateVoiceRecallMatch(
  expectedExpression        ,
  spokenText        ,
)                                                                       {
  const norm = (s        ) =>
    s
      .toLowerCase()
      .replace(/[^a-z'\s]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length >= 2 && w !== "a" && w !== "b");
  const targetWords = norm(expectedExpression);
  const spokenSet = new Set(norm(spokenText));
  if (targetWords.length === 0 || spokenSet.size === 0) return { matched: false, recommendedRating: 1, overlapRatio: 0 };
  let hits = 0;
  for (const w of targetWords) if (spokenSet.has(w)) hits += 1;
  const ratio = Math.round((hits / targetWords.length) * 100) / 100;
  const matched = ratio >= 0.6;
  return { matched, recommendedRating: matched ? 3 : 1, overlapRatio: ratio };
}

export function computeMasteryBarSegments(mastery

 )                     {
  if (!mastery || mastery.total <= 0) return { lv1Pct: 100, lv2Pct: 0, lv3Pct: 0, lv4Pct: 0 };
  const t = mastery.total;
  return {
    lv1Pct: Math.round((mastery.lv1_new / t) * 1000) / 10,
    lv2Pct: Math.round((mastery.lv2_learning / t) * 1000) / 10,
    lv3Pct: Math.round((mastery.lv3_review / t) * 1000) / 10,
    lv4Pct: Math.round((mastery.lv4_mastered / t) * 1000) / 10,
  };
}

const SEVEN_FACTOR_LABELS                         = {
  discourse_structure: "담화 구조 (문단)",
  fluency_rhythm: "유창성 · 리듬",
  fluency: "유창성 · 리듬",
  pronunciation_intonation: "발음 · 억양 DSP",
  prosody_intonation: "억양 · 말끝 유지",
  pronunciation_gop: "음소 GOP",
  vocabulary_precision: "어휘 다양성",
  vocabulary_grammar: "어휘 · 문법",
  grammar_tense: "문법 · 시제",
  tense_consistency: "시제 일관성",
  context_alignment: "질문 의도 부합",
  task_completion: "과제 완수력",
};

export function mapSevenFactorsToBars(
  factors                                           ,
)                  {
  return Object.entries(factors || {}).map(([key, rawVal]) => {
    const measured = rawVal !== null && rawVal !== undefined && !Number.isNaN(rawVal);
    const val = measured ? Math.max(0, Math.min(100, Number(rawVal))) : null;
    return {
      key,
      labelKo: SEVEN_FACTOR_LABELS[key] || key,
      score: val,
      widthPct: val !== null ? Math.round(val) : 0,
      displayValue: val !== null ? `${Math.round(val)}점` : "UNAVAILABLE",
    };
  });
}

export function buildStarSlotStates(filledCount        , totalSlots = 10)            {
  const safeTotal = Math.max(1, totalSlots);
  const clamped = Math.max(0, Math.min(safeTotal, Math.floor(filledCount)));
  return Array.from({ length: safeTotal }, (_, i) => i < clamped);
}

//# sourceURL=web/src/brainspeak-viewmodel.ts

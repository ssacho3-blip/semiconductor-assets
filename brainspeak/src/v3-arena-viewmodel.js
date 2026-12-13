// AUTO-GENERATED FROM TypeScript SSOT via scripts/compile_ts_ssot.mjs — DO NOT EDIT MANUALLY.
/**
 * Pure MVVM v3 Arena, Inline Diff, FSRS Preview & Silent Commute ViewModel (ATDD-10 compliant).
 * Zero browser globals, audio APIs, network, storage, or wall-clock access.
 */

import {
  ALLOWED_PHASE_TRANSITIONS,
  ARENA_BLOCKED_PHASE,
  EXAM_PHASES,
  SSOT_MAX_AUDIO_RETRY,
  SSOT_REPLAY_WINDOW_MS,
  VALID_EXAM_PHASES,
  isKnownExamPhase,
} from "./generated/exam-phases.js";

export {
  ALLOWED_PHASE_TRANSITIONS,
  ARENA_BLOCKED_PHASE,
  EXAM_PHASES,
  SSOT_MAX_AUDIO_RETRY,
  SSOT_REPLAY_WINDOW_MS,
  VALID_EXAM_PHASES,
  isKnownExamPhase,
};

const VALID_GRADES = ["IL", "IM1", "IM2", "IM3", "IH", "AL"];
export const MAX_LCS_WORDS = 300;
const FSRS5_W                    = [
  0.40255, 1.18385, 3.173, 15.69105, 7.1949, 0.5345, 1.4604, 0.0046, 1.54575,
  0.1192, 1.01925, 1.9395, 0.11, 0.29605, 2.2698, 0.2315, 2.9898, 0.51655, 0.6621,
];
const DAY_MS = 86_400_000;

export function createInitialArenaState(mode           = "real")                 {
  return {
    sessionId: null,
    phase: EXAM_PHASES.READY,
    mode,
    currentQuestionNo: 0,
    totalQuestions: 15,
    initialDifficulty: 5,
    adjustedDifficulty: null,
    promptFinishedAtMs: null,
    replayUsed: false,
    isRecording: false,
    hintRevealed: false,
    showQ7Modal: false,
    blocked: false,
    blockedReason: null,
  };
}

export function shouldShowPromptTranscript(mode          , hintRevealed         )          {
  return mode === "practice" && Boolean(hintRevealed);
}

export function arenaReducer(state                , event            )                 {
  if (!event || !event.type) return state;
  if (event.type === "RESET_ARENA") return createInitialArenaState(event.mode || state.mode);
  if (state.blocked || state.phase === ARENA_BLOCKED_PHASE) return state;
  if (event.type === "RECORDING_STARTED") return { ...state, isRecording: true };
  if (event.type === "RECORDING_STOPPED") return { ...state, isRecording: false };
  if (event.type === "TOGGLE_PRACTICE_HINT") {
    return { ...state, hintRevealed: state.mode === "practice" ? !state.hintRevealed : false };
  }
  if (event.type === "SESSION_SYNCED") {
    const sess = event.session;
    const rawPhase = sess?.state?.phase;
    const nextMode           = event.mode || state.mode;
    if (!rawPhase || !isKnownExamPhase(rawPhase)) {
      return {
        ...state,
        mode: nextMode,
        phase: ARENA_BLOCKED_PHASE,
        isRecording: false,
        showQ7Modal: false,
        hintRevealed: false,
        blocked: true,
        blockedReason: `UNKNOWN_EXAM_PHASE:${String(rawPhase ?? "MISSING")}`,
      };
    }
    const nextQ = Number(sess?.state?.current_question_no ?? state.currentQuestionNo);
    const questionChanged = nextQ !== state.currentQuestionNo;
    const rawFinished = sess?.state?.prompt_finished_at_ms;
    let nextPromptFinished                = state.promptFinishedAtMs;
    if (rawFinished === null) {
      nextPromptFinished = null;
    } else if (rawFinished !== undefined) {
      if (typeof event.nowMs === "number") {
        const enteredRecording =
          rawPhase === EXAM_PHASES.RECORDING &&
          (state.phase !== EXAM_PHASES.RECORDING || questionChanged || state.promptFinishedAtMs === null);
        nextPromptFinished = enteredRecording ? event.nowMs : state.promptFinishedAtMs;
      } else {
        nextPromptFinished = rawFinished;
      }
    }
    return {
      sessionId: sess?.session_id ?? state.sessionId,
      phase: rawPhase,
      mode: nextMode,
      currentQuestionNo: nextQ,
      totalQuestions: Number(sess?.total_questions ?? state.totalQuestions),
      initialDifficulty: Number(sess?.state?.initial_difficulty ?? state.initialDifficulty),
      adjustedDifficulty:
        sess?.state?.adjusted_difficulty !== undefined ? sess.state.adjusted_difficulty : state.adjustedDifficulty,
      promptFinishedAtMs: nextPromptFinished,
      replayUsed: Boolean(sess?.state?.replay_used_for_current),
      isRecording: rawPhase === EXAM_PHASES.RECORDING ? state.isRecording : false,
      hintRevealed: nextMode === "practice" && !questionChanged ? state.hintRevealed : false,
      showQ7Modal: rawPhase === EXAM_PHASES.Q7_GATE,
      blocked: false,
      blockedReason: null,
    };
  }
  return state;
}

export function wrapMeasuredMetric                           (
  value                      ,
  source        ,
  measuredAt                         = null,
  isPending = false,
)                        {
  if (isPending) return { value: null, status: "PENDING", source: source || "pending_queue", measured_at: measuredAt };
  if (value === null || value === undefined || (typeof value === "number" && !Number.isFinite(value))) {
    return { value: null, status: "UNAVAILABLE", source: source || "none", measured_at: null };
  }
  return { value, status: "MEASURED", source: source || "deterministic", measured_at: measuredAt };
}

function normalizeDiffToken(tok        )         {
  const stripped = tok.replace(/^[^A-Za-z0-9가-힣']+|[^A-Za-z0-9가-힣']+$/g, "").toLowerCase();
  return stripped || tok.trim().toLowerCase();
}

export function computeInlineWordDiff(originalText        , revisedText        )             {
  const allOrig = String(originalText || "").trim().split(/\s+/).filter(Boolean);
  const allRev = String(revisedText || "").trim().split(/\s+/).filter(Boolean);
  if (!allOrig.length && !allRev.length) return [];
  if (!allOrig.length) return [{ op: "add", text: allRev.join(" ") }];
  if (!allRev.length) return [{ op: "del", text: allOrig.join(" ") }];

  const orig = allOrig.slice(0, MAX_LCS_WORDS);
  const rev = allRev.slice(0, MAX_LCS_WORDS);
  const origTail = allOrig.slice(MAX_LCS_WORDS);
  const revTail = allRev.slice(MAX_LCS_WORDS);

  const origKeys = orig.map(normalizeDiffToken);
  const revKeys = rev.map(normalizeDiffToken);
  const m = orig.length;
  const n = rev.length;
  const dp             = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));

  for (let i = m - 1; i >= 0; i -= 1) {
    for (let j = n - 1; j >= 0; j -= 1) {
      dp[i][j] = origKeys[i] && origKeys[i] === revKeys[j] ? 1 + dp[i + 1][j + 1] : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const raw             = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (origKeys[i] && origKeys[i] === revKeys[j]) {
      raw.push({ op: "keep", text: orig[i] });
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      raw.push({ op: "del", text: orig[i] });
      i += 1;
    } else {
      raw.push({ op: "add", text: rev[j] });
      j += 1;
    }
  }
  while (i < m) raw.push({ op: "del", text: orig[i++] });
  while (j < n) raw.push({ op: "add", text: rev[j++] });
  for (const tok of origTail) raw.push({ op: "del", text: tok });
  for (const tok of revTail) raw.push({ op: "add", text: tok });

  const merged             = [];
  for (const item of raw) {
    const prev = merged[merged.length - 1];
    if (prev && prev.op === item.op) prev.text = `${prev.text} ${item.text}`;
    else merged.push({ op: item.op, text: item.text });
  }
  return merged;
}

export function computeWordMatchRatio(targetText                           , spokenText                           )                {
  const tWords = String(targetText || "").trim().split(/\s+/).map(normalizeDiffToken).filter(Boolean).slice(0, MAX_LCS_WORDS);
  const sWords = String(spokenText || "").trim().split(/\s+/).map(normalizeDiffToken).filter(Boolean).slice(0, MAX_LCS_WORDS);
  if (!tWords.length || !sWords.length) return null;
  const m = tWords.length;
  const n = sWords.length;
  const dp             = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i -= 1) {
    for (let j = n - 1; j >= 0; j -= 1) {
      dp[i][j] = tWords[i] === sWords[j] ? 1 + dp[i + 1][j + 1] : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  return Math.round((dp[0][0] / m) * 1000) / 10;
}

export function sortAnswersLowestScoreFirst

 (answers              )      {
  const rankScore = (a   )         => {
    const r = a.report;
    if (!r) return 999;
    let base =
      typeof r.composite_score === "number"
        ? r.composite_score
        : typeof r.tense_consistency_score === "number"
          ? r.tense_consistency_score * 100
          : 50;
    if (r.off_topic_warning) base -= 30;
    if (r.roleplay_check && r.roleplay_check.passed === false) base -= 25;
    return base;
  };
  return [...answers].sort((a, b) => rankScore(a) - rankScore(b) || a.question_no - b.question_no);
}

export function previewFsrsIntervals(
  card

   ,
  nowMs        ,
)                                        {
  if (card?.interval_preview?.["1"] && card.interval_preview["2"] && card.interval_preview["3"] && card.interval_preview["4"]) {
    return {
      "1": card.interval_preview["1"],
      "2": card.interval_preview["2"],
      "3": card.interval_preview["3"],
      "4": card.interval_preview["4"],
    };
  }
  const reps = Number(card?.reps ?? 0);
  const s = Number(card?.stability ?? 0);
  const d = Number(card?.difficulty ?? 0);
  const isNew = !card?.phase || card.phase === "new" || reps === 0 || s <= 0;
  const ivlFromS = (stab        )         => Math.max(1, Math.min(36500, Math.round((stab / (19 / 81)) * (Math.pow(0.9, -2) - 1))));
  if (isNew) return { "1": "10m", "2": "1d", "3": `${ivlFromS(FSRS5_W[2])}d`, "4": `${ivlFromS(FSRS5_W[3])}d` };

  const elapsed = Math.max(0, (nowMs - Number(card?.last_review_ms ?? nowMs)) / DAY_MS);
  const safeS = Math.max(0.1, s);
  const safeD = Math.max(1, Math.min(10, d > 0 ? d : 5));
  const r = Math.pow(1 + (19 / 81) * (elapsed / safeS), -0.5);
  const recallNext = (rating           )         => {
    const hardPen = rating === 2 ? FSRS5_W[15] : 1;
    const easyBon = rating === 4 ? FSRS5_W[16] : 1;
    const inc = Math.exp(FSRS5_W[8]) * (11 - safeD) * Math.pow(safeS, -FSRS5_W[9]) * (Math.exp(FSRS5_W[10] * (1 - r)) - 1) * hardPen * easyBon;
    return `${ivlFromS(safeS * (1 + inc))}d`;
  };
  return { "1": "10m", "2": recallNext(2), "3": recallNext(3), "4": recallNext(4) };
}

export function buildSilentCommuteQuiz(
  sentencesOrChunks                   ,
  seed = 1,
)                                                                            {
  const clean = sentencesOrChunks.map((s) => String(s || "").trim()).filter(Boolean).slice(0, 4);
  const items = clean.map((text, idx) => ({ id: `blk-${idx}`, text }));
  const expectedOrder = items.map((it) => it.id);
  const shuffled = [...items];
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = (seed * 7 + i * 3) % (i + 1);
    const tmp = shuffled[i];
    shuffled[i] = shuffled[j];
    shuffled[j] = tmp;
  }
  if (shuffled.length > 1 && shuffled.every((it, idx) => it.id === expectedOrder[idx])) {
    const first = shuffled[0];
    shuffled[0] = shuffled[1];
    shuffled[1] = first;
  }
  return { options: shuffled, expectedOrder };
}

export function verifySilentCommuteQuiz(selectedOrder                   , expectedOrder                   )          {
  if (!expectedOrder.length || selectedOrder.length !== expectedOrder.length) return false;
  return expectedOrder.every((id, idx) => selectedOrder[idx] === id);
}

function ymdToCivilOrdinal(ymd        )                {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || "").trim());
  if (!m) return null;
  let y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  if (mo <= 2) y -= 1;
  const era = Math.floor((y >= 0 ? y : y - 399) / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (mo + (mo > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe;
}

export function formatDdayHeader(examDdayYmd                           , todayYmd        , targetGrade        )         {
  const grade = VALID_GRADES.includes(targetGrade) ? targetGrade : "IH";
  const targetOrd = ymdToCivilOrdinal(examDdayYmd || "");
  const todayOrd = ymdToCivilOrdinal(todayYmd || "");
  if (targetOrd === null || todayOrd === null) return `일정 미설정 · 목표 ${grade}`;
  const diff = targetOrd - todayOrd;
  if (diff === 0) return `D-Day · 목표 ${grade}`;
  return diff > 0 ? `D-${diff} · 목표 ${grade}` : `D+${Math.abs(diff)} · 목표 ${grade}`;
}

export function tokenizeSpokenBeat(text                           , keywords                    = [])                    {
  const raw = String(text || "");
  if (!raw) return [];
  const escapedKws = [...new Set((keywords || []).map((k) => String(k || "").trim()).filter(Boolean))]
    .sort((a, b) => b.length - a.length)
    .map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const slashParts = raw.split(/(\s+\/\s+)/);
  const tokens                    = [];
  const kwRe = escapedKws.length ? new RegExp(`(${escapedKws.join("|")})`, "gi") : null;
  for (const part of slashParts) {
    if (!part) continue;
    if (/^\s+\/\s+$/.test(part)) {
      tokens.push({ kind: "slash", value: "/" });
      continue;
    }
    if (!kwRe) {
      tokens.push({ kind: "text", value: part });
      continue;
    }
    let lastIdx = 0;
    kwRe.lastIndex = 0;
    let m                        ;
    while ((m = kwRe.exec(part)) !== null) {
      if (m.index > lastIdx) tokens.push({ kind: "text", value: part.slice(lastIdx, m.index) });
      tokens.push({ kind: "kw", value: m[0] });
      lastIdx = m.index + m[0].length;
    }
    if (lastIdx < part.length) tokens.push({ kind: "text", value: part.slice(lastIdx) });
  }
  return tokens;
}

//# sourceURL=web/src/v3-arena-viewmodel.ts

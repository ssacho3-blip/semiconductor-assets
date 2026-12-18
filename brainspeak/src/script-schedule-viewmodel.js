// AUTO-GENERATED FROM TypeScript SSOT via scripts/compile_ts_ssot.mjs — DO NOT EDIT MANUALLY.
/**
 * Pure-Domain Step 2 Types, Scheduling & Memory-Science Selectors.
 * ZERO DOM, ZERO I/O, ZERO Timers — compiled to .js via scripts/compile_ts_ssot.mjs.
 */

export const SPEED_CYCLE                       = [0.85, 1.0, 1.15];
export const MIN_CRITERION_GAP_MS = 43_200_000;

export function createInitialPracticeState(mode               = "VOICE")                      {
  return {
    phase: "DRAFT_INPUT",
    mode,
    draft: {
      topicId: "home",
      questionRole: "description",
      targetGrade: "IH",
      personalAnchorCue: "",
      keywords: [],
      customNote: "",
    },
    script: null,
    beatIndex: 0,
    selectedTokenId: null,
    playbackEpoch: 0,
    playbackStatus: "IDLE",
    activePlaybackId: null,
    activePlaybackKind: null,
    repeatEnabled: false,
    loopSingleBeat: false,
    handsfreeActive: false,
    playbackRate: 1.0,
    fadeLevel: 0,
    pretestAttempted: false,
    microRestRemainingSec: 0,
    microRestCompleted: false,
    paragraphMode: false,
    shadowingGapEnabled: true,
    weakBeatIndices: [],
    smartReviewOnly: false,
    gradeCompareOpen: false,
    bedtimeQueueOnly: false,
    recordingStatus: "IDLE",
    completedLoopCount: 0,
    pendingCompletionId: null,
    savedCardKeys: [],
    lastHandledEndId: null,
  };
}

export function isCurrentPlayback(
  state                     ,
  epoch        ,
  playbackId
)          {
  return (
    state.mode === "VOICE" &&
    state.playbackEpoch === epoch &&
    state.activePlaybackId === playbackId &&
    state.playbackStatus === "PLAYING"
  );
}

export function cycleSpeed(current           )            {
  const idx = SPEED_CYCLE.indexOf(current);
  return SPEED_CYCLE[(idx + 1) % SPEED_CYCLE.length];
}

export function cycleFadeLevel(current           )            {
  return ((current + 1) % 4)             ;
}

export function isDraftValid(draft            )          {
  const anchor = String(draft.personalAnchorCue || "").trim();
  const kws = (draft.keywords || []).map((k) => String(k || "").trim()).filter(Boolean);
  return anchor.length >= 1 && anchor.length <= 120 && kws.length >= 3 && kws.length <= 5;
}

export function canPromoteCriterionToday(
  lastCriterionYmd        ,
  lastCriterionAtMs        ,
  studyDayYmd        ,
  nowMs
)          {
  if (!studyDayYmd || studyDayYmd === lastCriterionYmd) return false;
  if (lastCriterionAtMs > 0 && nowMs - lastCriterionAtMs < MIN_CRITERION_GAP_MS) return false;
  return true;
}

export function sortScriptsByRetrievability

 (scripts              , nowMs        )      {
  return [...scripts].sort((a, b) => {
    const dueA = Number(a.schedule?.next_review_at_ms || 0);
    const dueB = Number(b.schedule?.next_review_at_ms || 0);
    const isDueA = dueA > 0 && dueA <= nowMs ? 0 : 1;
    const isDueB = dueB > 0 && dueB <= nowMs ? 0 : 1;
    if (isDueA !== isDueB) return isDueA - isDueB;
    const relA = Number(a.schedule?.relearning_sessions_completed || 0);
    const relB = Number(b.schedule?.relearning_sessions_completed || 0);
    const inProgA = relA > 0 && relA < 3 ? 0 : 1;
    const inProgB = relB > 0 && relB < 3 ? 0 : 1;
    if (inProgA !== inProgB) return inProgA - inProgB;
    return Number(b.updated_at_ms || 0) - Number(a.updated_at_ms || 0);
  });
}

export function computeDailyRoutineModel(args

 )                        {
  const now = Number(args?.nowMs || 0);
  const scripts = Array.isArray(args?.scripts) ? args.scripts : [];
  const personalCards = Array.isArray(args?.personalCards) ? args.personalCards : [];
  const dueCards = personalCards.filter((c) => c && !c.deleted_at_ms && Number(c.due_at_ms || 0) <= now).length;
  const activeSurveys = (Array.isArray(args?.selectedSurveys) ? args.selectedSurveys : [])
    .map((tid) => String(tid || "").trim().toLowerCase())
    .filter((tid) => tid && tid !== "no_sports");
  const surveySet = new Set(activeSurveys);
  const readyScripts = scripts.filter(
    (s) => s && !s.deleted_at_ms && s.state !== "archived" && !(s.state === "draft" && !String(s.natural_script_en || "").trim())
  );
  const gradeNorm = String(args?.targetGrade || "").trim().toUpperCase();
  const dueScripts = readyScripts
    .filter((s) => {
      const comp = Number(s?.schedule?.relearning_sessions_completed || 0);
      const nextAt = Number(s?.schedule?.next_review_at_ms || 0);
      return comp < 3 || (nextAt > 0 && nextAt <= now);
    })
    .sort((a, b) => {
      const aMatch = (surveySet.has(String(a.topic_id || "").toLowerCase()) ? 2 : 0) + (gradeNorm && String(a.target_grade || "").toUpperCase() === gradeNorm ? 1 : 0);
      const bMatch = (surveySet.has(String(b.topic_id || "").toLowerCase()) ? 2 : 0) + (gradeNorm && String(b.target_grade || "").toUpperCase() === gradeNorm ? 1 : 0);
      return bMatch - aMatch;
    });
  const directByTopic = new Map                ();
  const coveredByTopic = new Map                ();
  for (const s of readyScripts) {
    const tid = String(s?.topic_id || "").toLowerCase();
    if (tid) {
      directByTopic.set(tid, (directByTopic.get(tid) || 0) + 1);
      coveredByTopic.set(tid, (coveredByTopic.get(tid) || 0) + 1);
    }
    for (const rt of Array.isArray(s?.reusable_topics) ? s.reusable_topics : []) {
      const rk = String(rt || "").trim().toLowerCase();
      if (rk && rk !== tid) coveredByTopic.set(rk, (coveredByTopic.get(rk) || 0) + 1);
    }
  }
  const coverageItems = activeSurveys.map((topicId) => ({
    topicId,
    directCount: directByTopic.get(topicId) || 0,
    totalCount: coveredByTopic.get(topicId) || 0,
  }));
  const uncoveredCount = coverageItems.filter((it) => it.totalCount === 0).length;
  return { dueCards, dueScripts, activeSurveys, uncoveredCount, coverageItems };
}

const TRAILING_DANGLING_WORDS = new Set([
  "a", "an", "the", "to", "of", "in", "on", "at", "by", "for", "with", "from",
  "into", "onto", "after", "before", "about", "over", "under", "through", "during",
  "my", "our", "your", "his", "her", "their", "its", "this", "that", "these", "those",
  "me", "us", "him", "them", "you", "it",
  "is", "are", "was", "were", "be", "been", "being", "am", "have", "has", "had",
  "do", "does", "did", "can", "could", "will", "would", "should", "may", "might",
  "make", "makes", "made", "get", "gets", "got", "keep", "keeps", "stay", "feel", "feels", "become",
  "very", "really", "quite", "too", "so", "and", "or", "but", "as", "not", "cold", "hot",
]);
const CLAUSE_CONJUNCTIONS = new Set([
  "and", "but", "so", "because", "when", "while", "which", "where", "although", "since", "if",
]);
const NONTERMINAL_ABBREV_RE = /\b(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|vs|e\.g|i\.e)\.$/i;
const CONTEXT_ABBREV_RE = /\b(?:etc|U\.S|U\.K|a\.m|p\.m)\.$/i;
const LEADING_OPENER_RE = /^(?:hi|hey|hello|well|sure|okay|ok|oh|yes|no|actually|honestly|excuse\s+me|good\s+(?:morning|afternoon|evening))\b/i;

export function normalizeSpeechText(text        )         {
  return String(text || "")
    .replace(/([,;])\s+\/\s+/g, "$1 ")
    .replace(/\s+\/\s+/g, ", ")
    .replace(/\s+/g, " ")
    .trim();
}

function shouldKeepAbbrevAttached(prevPart        , nextPart        )          {
  if (NONTERMINAL_ABBREV_RE.test(prevPart)) return true;
  if (CONTEXT_ABBREV_RE.test(prevPart)) {
    const nxt = nextPart.replace(/^["'“‘(\[]+/, "");
    return nxt.length > 0 && /^[a-z0-9]/.test(nxt);
  }
  return false;
}

export function splitRawSentences(scriptEn        )           {
  const normalized = String(scriptEn || "").replace(/\s+\/\s+/g, " ").replace(/\s+/g, " ").trim();
  if (!normalized) return [];
  const rawParts = normalized.split(/(?<=[.!?]["”’)\]])\s+|(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
  const merged           = [];
  for (const part of rawParts) {
    if (merged.length > 0 && shouldKeepAbbrevAttached(merged[merged.length - 1], part)) {
      merged[merged.length - 1] = `${merged[merged.length - 1]} ${part}`;
    } else {
      merged.push(part);
    }
  }
  return merged;
}

function mergeShortOpeners(sentences                   , maxMergedWords = 24)           {
  if (sentences.length <= 1) return [...sentences];
  const first = sentences[0];
  const firstWords = first.split(/\s+/);
  if (firstWords.length <= 2 && LEADING_OPENER_RE.test(first)) {
    const nxt = sentences[1];
    if (firstWords.length + nxt.split(/\s+/).length <= maxMergedWords) {
      return [`${first} ${nxt}`, ...sentences.slice(2)];
    }
  }
  return [...sentences];
}

function isSafeCutBoundary(words                   , absCut        )          {
  if (absCut <= 0 || absCut >= words.length) return true;
  const prev = words[absCut - 1];
  if (/[,;—]$/.test(prev)) return true;
  const strippedPunct = prev.replace(/[,;:"'“”‘’()]+$/, "");
  if (/['’]$/.test(prev) || /['’]s$/i.test(strippedPunct)) return false;
  const tok = prev.toLowerCase().replace(/^[,;:"'“”‘’()]+|[,;:"'“”‘’()]+$/g, "");
  return !TRAILING_DANGLING_WORDS.has(tok);
}

function chooseClauseCut(words                   , idx        , limit        )         {
  const remaining = words.length - idx;
  if (remaining <= limit) return remaining;
  let minCut = Math.max(4, Math.floor(limit / 2));
  const maxCut = remaining >= minCut + 4 ? Math.min(limit, remaining - 4) : Math.min(limit, remaining - 1);
  if (maxCut < minCut) minCut = Math.max(1, Math.min(minCut, maxCut));
  const rawTarget = remaining <= limit * 2 ? Math.floor((remaining + 1) / 2) : maxCut;
  const target = Math.max(minCut, Math.min(maxCut, rawTarget));
  const pickNearest = (cands          ) =>
    cands.reduce((a, b) => (Math.abs(b - target) < Math.abs(a - target) ? b : a), cands[0]);

  const punct           = [];
  const conj           = [];
  const safe           = [];
  for (let c = minCut; c <= maxCut; c += 1) {
    if (!isSafeCutBoundary(words, idx + c)) continue;
    safe.push(c);
    if (/[,;—-]$/.test(words[idx + c - 1])) punct.push(c);
    if (CLAUSE_CONJUNCTIONS.has(words[idx + c].toLowerCase().replace(/^[,;:]+|[,;:]+$/g, ""))) conj.push(c);
  }
  if (punct.length > 0) return pickNearest(punct);
  if (conj.length > 0) return pickNearest(conj);
  if (safe.length > 0) return pickNearest(safe);
  const wideSafe           = [];
  const wideMax = Math.min(limit, remaining - 1);
  for (let c = 1; c <= wideMax; c += 1) {
    if (isSafeCutBoundary(words, idx + c)) wideSafe.push(c);
  }
  if (wideSafe.length > 0) return pickNearest(wideSafe);
  return target;
}

function insertBreathSlash(sentence        )         {
  const clean = sentence.trim();
  if (clean.includes(" / ")) return clean;
  const words = clean.split(/\s+/);
  if (words.length < 10) return clean;
  const mid = Math.floor(words.length / 2);
  const commas           = [];
  for (let i = 2; i <= words.length - 4; i += 1) {
    if (words[i].endsWith(",")) commas.push(i);
  }
  if (commas.length > 0) {
    const best = commas.reduce((a, b) => (Math.abs(b - mid) < Math.abs(a - mid) ? b : a), commas[0]);
    return `${words.slice(0, best + 1).join(" ")} / ${words.slice(best + 1).join(" ")}`;
  }
  const conjs           = [];
  for (let i = 3; i <= words.length - 4; i += 1) {
    if (CLAUSE_CONJUNCTIONS.has(words[i].toLowerCase()) && isSafeCutBoundary(words, i)) conjs.push(i);
  }
  if (conjs.length > 0) {
    const best = conjs.reduce((a, b) => (Math.abs(b - mid) < Math.abs(a - mid) ? b : a), conjs[0]);
    return `${words.slice(0, best).join(" ")} / ${words.slice(best).join(" ")}`;
  }
  return clean;
}

export function splitSentenceBeats(scriptEn        , maxWords = 30)           {
  const limit = Math.max(8, Math.floor(Number(maxWords) || 30));
  const sentences = mergeShortOpeners(splitRawSentences(scriptEn));
  const chunks           = [];
  for (const sent of sentences) {
    const words = sent.split(/\s+/).filter(Boolean);
    if (words.length <= limit) {
      chunks.push(sent);
      continue;
    }
    let idx = 0;
    while (idx < words.length) {
      if (words.length - idx <= limit) {
        chunks.push(words.slice(idx).join(" "));
        break;
      }
      const cut = chooseClauseCut(words, idx, limit);
      chunks.push(words.slice(idx, idx + cut).join(" "));
      idx += cut;
    }
  }
  return chunks.map(insertBreathSlash);
}

function parseDeliveryFormatVersion(raw         )         {
  if (typeof raw === "number" && Number.isSafeInteger(raw) && raw >= 0 && raw <= 1_000_000_000) return raw;
  if (typeof raw === "string") {
    const s = raw.trim();
    if (/^[0-9]{1,9}$/.test(s)) return Number(s);
  }
  return 0;
}

export function resolvePracticeBeats(script

 )           {
  const delivery = script?.delivery && typeof script.delivery === "object" ? script.delivery : null;
  const rawBeats = Array.isArray(delivery?.spoken_beats) ? delivery.spoken_beats : [];
  const allValidStrings = rawBeats.length > 0 && rawBeats.every((b) => typeof b === "string" && b.trim().length > 0);
  const ver = parseDeliveryFormatVersion(delivery?.format_version);
  if (ver >= 3 && allValidStrings) {
    return (rawBeats            ).map((b) => b.trim());
  }
  const rawEn = String(script?.natural_script_en || "").trim();
  if (rawEn) return splitSentenceBeats(rawEn, 30);
  return rawBeats.filter((b)              => typeof b === "string" && b.trim().length > 0).map((b) => b.trim());
}

//# sourceURL=web/src/script-schedule-viewmodel.ts

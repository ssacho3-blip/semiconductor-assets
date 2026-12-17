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

//# sourceURL=web/src/script-schedule-viewmodel.ts

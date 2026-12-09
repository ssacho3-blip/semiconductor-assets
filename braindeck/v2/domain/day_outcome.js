// @ts-check
/* BrainDeck V2.8 — Pure Unified Day Outcome Model (ZERO DOM / ZERO IO / <= 450 LOC).
 * Single pure derivation for 3-color queue, partitioned workload badge (INV-5),
 * timer/mission celebration state, non-vanishing 10-slot stamp board (INV-6), and cram progress.
 */
(function (root, factory) {
  const srs = typeof module === "object" && module.exports
    ? require("./srs_scheduler.js")
    : (root ? root.BrainDeckV2SrsScheduler : null);
  const policyMod = typeof module === "object" && module.exports
    ? require("./study_policy.js")
    : (root ? root.BrainDeckV2StudyPolicy : null);
  const api = factory(srs, policyMod);
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.BrainDeckV2DayOutcome = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (SrsScheduler, StudyPolicy) {
  "use strict";

  const STAMP_BOARD_SIZE = 10;

  function _countStamps(reviewHistory, wallNowMs, tzOffsetMin) {
    const hist = Array.isArray(reviewHistory) ? reviewHistory : [];
    const rollover = SrsScheduler ? SrsScheduler.DEFAULT_ROLLOVER_HOUR : 4;
    const dayFn = SrsScheduler ? SrsScheduler.studyDayIndex : () => 0;
    const todayIdx = wallNowMs > 0 ? dayFn(wallNowMs, tzOffsetMin, rollover) : 0;
    const totalPairs = new Set();
    const todayGuids = new Set();
    for (let i = 0; i < hist.length; i += 1) {
      const h = hist[i];
      if (!h || typeof h !== "object") continue;
      const isGrad = typeof h.graduated === "boolean" ? h.graduated : (Number(h.rating) || 0) >= 2;
      if (!isGrad) continue;
      const gKey = typeof h.cardGuid === "string" && h.cardGuid ? h.cardGuid : `idx_${i}`;
      const ts = typeof h.ts === "number" && Number.isFinite(h.ts) && h.ts > 0 ? h.ts : 0;
      const dIdx = ts > 0 ? dayFn(ts, tzOffsetMin, rollover) : 0;
      totalPairs.add(`${dIdx}|${gKey}`);
      if (wallNowMs > 0 && ts > 0 && dIdx === todayIdx) todayGuids.add(gKey);
    }
    const totalStamps = totalPairs.size;
    const completedBoards = Math.floor(totalStamps / STAMP_BOARD_SIZE);
    const boardJustCompleted = totalStamps > 0 && totalStamps % STAMP_BOARD_SIZE === 0;
    const filledSlots = totalStamps === 0 ? 0 : (boardJustCompleted ? STAMP_BOARD_SIZE : totalStamps % STAMP_BOARD_SIZE);
    const nextMilestoneRemaining = boardJustCompleted ? STAMP_BOARD_SIZE : STAMP_BOARD_SIZE - filledSlots;
    const todayCount = todayGuids.size;
    const todayBoards = Math.floor(todayCount / STAMP_BOARD_SIZE);
    const todayJustCompleted = todayCount > 0 && todayCount % STAMP_BOARD_SIZE === 0;
    const todayFilledSlots = todayCount === 0 ? 0 : (todayJustCompleted ? STAMP_BOARD_SIZE : todayCount % STAMP_BOARD_SIZE);
    return Object.freeze({
      totalStamps,
      todayCount,
      boardSize: STAMP_BOARD_SIZE,
      filledSlots,
      completedBoards,
      boardJustCompleted,
      nextMilestoneRemaining,
      todayFilledSlots,
      todayBoards,
      todayJustCompleted,
    });
  }

  function _countDisjointGraduatedToday(p) {
    const { cards, reviewHistory, deckId, wallNowMs, tzOffsetMin, aheadMs } = p;
    if (!SrsScheduler || wallNowMs <= 0) return 0;
    const list = Array.isArray(cards) ? cards : [];
    const hist = Array.isArray(reviewHistory) ? reviewHistory : [];
    const cardByGuid = new Map();
    for (let i = 0; i < list.length; i += 1) {
      const c = list[i];
      if (c && c.cardGuid) cardByGuid.set(c.cardGuid, c);
    }
    const todayIdx = SrsScheduler.studyDayIndex(wallNowMs, tzOffsetMin, SrsScheduler.DEFAULT_ROLLOVER_HOUR);
    const learnAhead = SrsScheduler.DEFAULT_LEARN_AHEAD_MS;
    const filterDeck = typeof deckId === "string" && deckId.trim() ? deckId.trim() : "";
    const gradSet = new Set();
    for (let i = 0; i < hist.length; i += 1) {
      const h = hist[i];
      if (!h || typeof h.ts !== "number" || h.ts <= 0) continue;
      if (filterDeck) {
        const hasDeck = typeof h.deckId === "string" && h.deckId.length > 0;
        if (hasDeck ? h.deckId !== filterDeck : !(h.cardGuid && cardByGuid.has(h.cardGuid))) continue;
      }
      if (SrsScheduler.studyDayIndex(h.ts, tzOffsetMin, SrsScheduler.DEFAULT_ROLLOVER_HOUR) !== todayIdx) continue;
      const isGrad = typeof h.graduated === "boolean" ? h.graduated : (Number(h.rating) || 0) >= 2;
      if (!isGrad) continue;
      const gKey = typeof h.cardGuid === "string" && h.cardGuid ? h.cardGuid : `idx_${i}`;
      const card = cardByGuid.get(gKey);
      if (card) {
        if (card.suspended === true) continue;
        const mem = card.memory && typeof card.memory === "object" ? card.memory : {};
        const isLearn = mem.state === "learning" || mem.state === "relearning";
        const due = typeof mem.dueMs === "number" && Number.isFinite(mem.dueMs) && mem.dueMs > 0 ? mem.dueMs : 0;
        if (isLearn && due <= wallNowMs + learnAhead) continue;
        if (!isLearn && (Number(mem.reps) || 0) > 0 && due <= wallNowMs + aheadMs) continue;
      }
      gradSet.add(gKey);
    }
    return gradSet.size;
  }

  /**
   * Compute unified day outcome from pure state snapshots (INV-5 & INV-6).
   * @param {{
   *   cards?: any[],
   *   deckId?: string,
   *   reviewHistory?: any[],
   *   policy?: any,
   *   sessionState?: any,
   *   completedMissionIdsToday?: string[],
   *   wallNowMs?: number,
   *   tzOffsetMin?: number,
   *   cramSeenCount?: number,
   * }} context
   */
  function computeDayOutcome(context) {
    const ctx = context && typeof context === "object" ? context : {};
    const cards = Array.isArray(ctx.cards) ? ctx.cards : [];
    const deckId = typeof ctx.deckId === "string" ? ctx.deckId : "";
    const history = Array.isArray(ctx.reviewHistory) ? ctx.reviewHistory : [];
    const policy = ctx.policy && typeof ctx.policy === "object"
      ? ctx.policy
      : (StudyPolicy ? StudyPolicy.resolveStudyPolicy({ mode: "kids", allowFsrsWrite: true }) : {});
    const session = ctx.sessionState && typeof ctx.sessionState === "object" ? ctx.sessionState : { status: "idle" };
    const wallNowMs = typeof ctx.wallNowMs === "number" && Number.isFinite(ctx.wallNowMs) && ctx.wallNowMs > 0
      ? ctx.wallNowMs : 0;
    const tzOffsetMin = typeof ctx.tzOffsetMin === "number" && Number.isFinite(ctx.tzOffsetMin) ? ctx.tzOffsetMin : 0;
    const cramSeen = Math.max(0, Math.floor(Number(ctx.cramSeenCount) || 0));
    const aheadDays = Number.isFinite(Number(policy.reviewAheadDays)) && Number(policy.reviewAheadDays) > 0
      ? Math.min(7, Math.floor(Number(policy.reviewAheadDays))) : 0;
    const aheadMs = aheadDays * (SrsScheduler ? SrsScheduler.DAY_MS : 86_400_000);

    const q3 = SrsScheduler
      ? SrsScheduler.computeThreeColorQueue(
        cards,
        history,
        wallNowMs,
        tzOffsetMin,
        policy,
        deckId,
        { extraNewQuota: policy.extraNewQuota || 0, reviewAheadDays: aheadDays }
      )
      : {
        totalCards: cards.length,
        suspendedCount: 0,
        unlearnedCount: cards.length,
        newRemaining: cards.length,
        learningRemaining: 0,
        reviewRemaining: 0,
        remainingTotal: cards.length,
        completedTodayCount: 0,
        isCompleted: false,
        todayAccuracyPct: null,
        nextDueCountTomorrow: 0,
        forecast7Days: [0, 0, 0, 0, 0, 0, 0],
        todayWrongGuids: [],
      };

    const activeCards = Math.max(0, cards.length - (Number(q3.suspendedCount) || 0));
    const graduatedTodayCount = _countDisjointGraduatedToday({
      cards, reviewHistory: history, deckId, wallNowMs, tzOffsetMin, aheadMs,
    });
    const plannedWorkloadTotal = graduatedTodayCount + (Number(q3.remainingTotal) || 0);
    const isCram = Boolean(policy.isCramMode);
    const queueDone = !isCram && activeCards > 0 && (Number(q3.remainingTotal) || 0) === 0;
    const cramDone = isCram && activeCards > 0 && cramSeen >= activeCards;

    const badgeCurrent = isCram ? Math.min(cramSeen, activeCards) : graduatedTodayCount;
    const badgeTotal = isCram ? activeCards : plannedWorkloadTotal;
    const badgePct = badgeTotal > 0 ? Math.min(100, Math.round((badgeCurrent / badgeTotal) * 100)) : 100;
    const badge = Object.freeze({
      current: badgeCurrent,
      total: badgeTotal,
      pct: badgePct,
      newLeft: Number(q3.newRemaining) || 0,
      learningLeft: Number(q3.learningRemaining) || 0,
      reviewLeft: Number(q3.reviewRemaining) || 0,
      label: isCram ? `벼락치기 ${badgeCurrent} / ${badgeTotal}` : `오늘 ${badgeCurrent} / ${badgeTotal}`,
    });

    const timerDone = session.status === "completed" && Number(session.remainingMs) === 0;
    const activeMission = StudyPolicy && session.missionId ? StudyPolicy.findMission(session.missionId) : null;
    const answered = Math.max(0, Number(session.completedCards) || 0);
    const missionTargetMet = activeMission ? (timerDone || answered >= activeMission.targetCards) : false;
    const completedSet = new Set(Array.isArray(ctx.completedMissionIdsToday) ? ctx.completedMissionIdsToday : []);
    if (activeMission && missionTargetMet) completedSet.add(activeMission.id);

    let celebrationKind = "none";
    if (activeMission && missionTargetMet && !session.celebrationDismissed) celebrationKind = "mission_complete";
    else if (!activeMission && timerDone && !session.celebrationDismissed) celebrationKind = "timer_complete";
    else if (cramDone) celebrationKind = "cram_pass_complete";
    else if (queueDone) celebrationKind = "daily_goal_complete";

    const stamps = _countStamps(history, wallNowMs, tzOffsetMin);

    return Object.freeze({
      queue: q3,
      queueDone,
      cramDone,
      badge,
      timer: Object.freeze({
        status: String(session.status || "idle"),
        timerDone,
        justCompleted: Boolean(session.justCompleted),
        celebrationDismissed: Boolean(session.celebrationDismissed),
        celebrationKind,
        missionId: session.missionId || null,
        missionTitle: activeMission ? activeMission.title : "",
        missionTargetMet,
      }),
      completedMissionIdsToday: Object.freeze(Array.from(completedSet)),
      stamps,
    });
  }

  return Object.freeze({
    STAMP_BOARD_SIZE,
    computeDayOutcome,
  });
});

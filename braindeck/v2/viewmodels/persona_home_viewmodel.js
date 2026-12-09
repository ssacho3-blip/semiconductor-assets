// @ts-check
/* BrainDeck V2.8 — Pure MVVM 3-Mode Persona Home ViewModel (ZERO DOM, ZERO I/O).
 * Produces distinct home models for Kids (Missions + Non-Vanishing 10-Stamp Board), Student (Exam D-Day + Print/Cram),
 * and Pro (Per-Deck Due/New/Flagged Overview) with Zero Fabricated Status.
 */
(function (root, factory) {
  const policyMod = typeof module === "object" && module.exports
    ? require("../domain/study_policy.js")
    : (root ? root.BrainDeckV2StudyPolicy : null);
  const api = factory(policyMod);
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.BrainDeckV2PersonaHomeVM = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (StudyPolicy) {
  "use strict";

  const STAMP_SLOTS = 10;

  function computeExamDDay(targetIsoDate, todayIsoDate) {
    if (typeof targetIsoDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(targetIsoDate.trim())) {
      return { configured: false, label: "시험일 미설정", daysLeft: null };
    }
    if (typeof todayIsoDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(todayIsoDate.trim())) {
      return { configured: false, label: "날짜 확인 불가", daysLeft: null };
    }
    const targetUtc = Date.parse(`${targetIsoDate.trim()}T00:00:00Z`);
    const todayUtc = Date.parse(`${todayIsoDate.trim()}T00:00:00Z`);
    if (!Number.isFinite(targetUtc) || !Number.isFinite(todayUtc)) {
      return { configured: false, label: "시험일 미설정", daysLeft: null };
    }
    const diffDays = Math.round((targetUtc - todayUtc) / 86400000);
    const label = diffDays > 0 ? `D-${diffDays}` : diffDays === 0 ? "D-Day" : `D+${Math.abs(diffDays)}`;
    return { configured: true, label, daysLeft: diffDays };
  }

  function _studyDayIdx(epochMs, tzOffsetMin) {
    const offsetMs = (typeof tzOffsetMin === "number" && Number.isFinite(tzOffsetMin) ? tzOffsetMin : 0) * 60000;
    return Math.floor((epochMs - offsetMs - 4 * 3600000) / 86400000);
  }

  /* @legacy-signature */
  function buildKidsHomeModel(snap, homeworkDeckId, nowMs, tzOffsetMin) {
    const decks = Array.isArray(snap && snap.decks) ? snap.decks : [];
    const history = Array.isArray(snap && snap.reviewHistory) ? snap.reviewHistory : [];
    const hwDeck = homeworkDeckId ? decks.find((d) => d.id === homeworkDeckId) : null;
    const engDeck = decks.find((d) => d.id === "pack_eng_elem34" || d.category === "영어") || decks[0];
    const hanjaDeck = decks.find((d) => d.id === "pack_hanja_8geup" || d.category === "한자") || decks[0];
    const doneIds = new Set(
      snap && snap.dayOutcome && Array.isArray(snap.dayOutcome.completedMissionIdsToday)
        ? snap.dayOutcome.completedMissionIdsToday : []
    );
    const pEng = StudyPolicy ? StudyPolicy.MISSION_PRESETS.mission_eng : { durationMs: 600000, title: "오늘 영어 10분" };
    const pHanja = StudyPolicy ? StudyPolicy.MISSION_PRESETS.mission_hanja : { durationMs: 300000, title: "오늘 한자 5분" };
    const pHw = StudyPolicy ? StudyPolicy.MISSION_PRESETS.mission_homework : { durationMs: 600000, title: "부모님 숙제" };

    const missions = [
      {
        id: "mission_eng",
        title: pEng.title,
        subtitle: engDeck && engDeck.id !== "starter"
          ? `${engDeck.title} · ${engDeck.cards.length}장` : "초등 필수 영단어 · 1탭 바로 시작",
        durationMs: pEng.durationMs,
        deckId: engDeck ? engDeck.id : "starter",
        packId: "eng_elem34",
        completed: doneIds.has("mission_eng"),
      },
      {
        id: "mission_hanja",
        title: pHanja.title,
        subtitle: hanjaDeck && hanjaDeck.id !== "starter"
          ? `${hanjaDeck.title} · ${hanjaDeck.cards.length}장` : "공인 급수한자 8급 · 1탭 바로 시작",
        durationMs: pHanja.durationMs,
        deckId: hanjaDeck ? hanjaDeck.id : "starter",
        packId: "hanja_8geup",
        completed: doneIds.has("mission_hanja"),
      },
      {
        id: "mission_homework",
        title: hwDeck ? `부모님 숙제 · ${hwDeck.title}` : pHw.title,
        subtitle: hwDeck ? `${hwDeck.cards.length}장 · 바로 시작` : "부모님이 숙제를 배정하면 열려요",
        durationMs: pHw.durationMs,
        deckId: hwDeck ? hwDeck.id : null,
        packId: null,
        completed: doneIds.has("mission_homework"),
      },
    ];

    const completedCount = history.length;
    const hasNow = typeof nowMs === "number" && Number.isFinite(nowMs) && nowMs > 0;
    let todayCount = completedCount;
    if (hasNow) {
      const todayKey = _studyDayIdx(nowMs, tzOffsetMin);
      todayCount = history.filter(
        (h) => h && typeof h.ts === "number" && h.ts > 0 && _studyDayIdx(h.ts, tzOffsetMin) === todayKey
      ).length;
    }
    const stamps = snap && snap.dayOutcome && snap.dayOutcome.stamps ? snap.dayOutcome.stamps : null;
    const filledStamps = stamps
      ? stamps.todayFilledSlots
      : (todayCount === 0 ? 0 : ((todayCount - 1) % STAMP_SLOTS) + 1);
    const boardJustCompleted = stamps ? stamps.todayJustCompleted : (todayCount > 0 && todayCount % STAMP_SLOTS === 0);
    const completedBoards = stamps ? stamps.todayBoards : Math.floor(todayCount / STAMP_SLOTS);
    const rewardCount = snap && snap.session ? Number(snap.session.rewardCount) || 0 : 0;

    return Object.freeze({
      missions,
      stampSlots: STAMP_SLOTS,
      filledStamps,
      boardJustCompleted,
      completedBoards,
      todayCount,
      completedCount,
      rewardCount,
    });
  }

  function buildStudentHomeModel(snap, examGoal, todayIsoDate) {
    const goal = examGoal && typeof examGoal === "object" ? examGoal : {};
    const examTitle = typeof goal.title === "string" && goal.title.trim() ? goal.title.trim() : "다음 시험 목표";
    const dday = computeExamDDay(goal.dateIso || "", todayIsoDate);
    const decks = Array.isArray(snap && snap.decks) ? snap.decks : [];
    const totalCards = decks.reduce((acc, d) => acc + (Array.isArray(d.cards) ? d.cards.length : 0), 0);
    return Object.freeze({
      examTitle,
      examDateIso: typeof goal.dateIso === "string" ? goal.dateIso : "",
      dday,
      deckCount: decks.length,
      totalCards,
      quickPresets: Object.freeze([
        { label: "3분 컷", durationMs: 180000 },
        { label: "10분 컷", durationMs: 600000 },
        { label: "20분 컷", durationMs: 1200000 },
      ]),
    });
  }

  function buildProHomeModel(snap) {
    const decks = Array.isArray(snap && snap.decks) ? snap.decks : [];
    const history = Array.isArray(snap && snap.reviewHistory) ? snap.reviewHistory : [];
    const rows = decks.map((d) => {
      const cards = Array.isArray(d.cards) ? d.cards : [];
      let newCount = 0;
      let learnedCount = 0;
      let flaggedCount = 0;
      cards.forEach((c) => {
        const reps = c && c.memory ? Number(c.memory.reps) || 0 : 0;
        if (reps > 0) learnedCount += 1;
        else newCount += 1;
        if (c && Number.isInteger(c.flag) && c.flag > 0) flaggedCount += 1;
      });
      return {
        id: d.id,
        title: d.title,
        category: d.category || "일반",
        total: cards.length,
        newCount,
        learnedCount,
        flaggedCount,
        metaText: flaggedCount > 0 ? `미학습 ${newCount} · 학습 ${learnedCount} · ★${flaggedCount}` : `미학습 ${newCount} · 학습 ${learnedCount}`,
        isActive: snap && d.id === snap.activeDeckId,
      };
    });
    return Object.freeze({
      rows,
      totalReviews: history.length,
      fsrsWriteCount: snap ? Number(snap.fsrsWriteCount) || 0 : 0,
    });
  }

  function buildWidgetStatePayload(snap, nowMs) {
    const decks = Array.isArray(snap && snap.decks) ? snap.decks : [];
    const safeNow = typeof nowMs === "number" && Number.isFinite(nowMs) && nowMs > 0 ? nowMs : 0;
    let totalCards = 0;
    let dueTodayCount = 0;
    for (let i = 0; i < decks.length; i += 1) {
      const d = decks[i];
      if (!d || d.source === "weak_focus") continue;
      const cards = Array.isArray(d.cards) ? d.cards : [];
      totalCards += cards.length;
      for (let j = 0; j < cards.length; j += 1) {
        const card = cards[j];
        if (!card || typeof card !== "object") continue;
        const mem = card.memory && typeof card.memory === "object" ? card.memory : {};
        const isNew = (Number(mem.reps) || 0) <= 0 || mem.state === "new";
        const hasRawDue = Object.prototype.hasOwnProperty.call(mem, "dueMs") && typeof mem.dueMs !== "undefined";
        const validDue = typeof mem.dueMs === "number" && Number.isFinite(mem.dueMs) && mem.dueMs >= 0;
        if (!isNew && hasRawDue && !validDue) continue;
        const dueMs = validDue && mem.dueMs > 0 ? mem.dueMs : 0;
        if (safeNow <= 0 || dueMs <= safeNow) dueTodayCount += 1;
      }
    }
    const history = Array.isArray(snap && snap.reviewHistory) ? snap.reviewHistory : [];
    return Object.freeze({
      schema: "braindeck.v2.widget.s3",
      mode: snap && snap.mode ? snap.mode : "kids",
      activeDeckTitle: snap && snap.activeDeckTitle ? snap.activeDeckTitle : "",
      totalCards,
      dueTodayCount,
      completedReviews: history.length,
      sessionStatus: snap && snap.session ? snap.session.status : "idle",
      updatedAtMs: safeNow,
    });
  }

  /* @legacy-signature */
  function computeExamStudyPlan(snap, examGoal, todayIsoDate, nowMs, currentDailyGoal) {
    const dday = computeExamDDay(examGoal && examGoal.dateIso ? examGoal.dateIso : "", todayIsoDate);
    const decks = Array.isArray(snap && snap.decks) ? snap.decks : [];
    const safeNow = typeof nowMs === "number" && Number.isFinite(nowMs) && nowMs > 0 ? nowMs : 0;
    const baseGoal = Number.isFinite(currentDailyGoal) && currentDailyGoal > 0 ? Math.floor(currentDailyGoal) : 20;
    let unlearnedCount = 0;
    let overdueCount = 0;
    for (let i = 0; i < decks.length; i += 1) {
      const d = decks[i];
      if (!d || d.source === "weak_focus") continue;
      const cards = Array.isArray(d.cards) ? d.cards : [];
      for (let j = 0; j < cards.length; j += 1) {
        const c = cards[j];
        if (!c || typeof c !== "object") continue;
        const mem = c.memory && typeof c.memory === "object" ? c.memory : {};
        const reps = Number(mem.reps) || 0;
        if (reps <= 0 || mem.state === "new") {
          unlearnedCount += 1;
        } else if (safeNow > 0 && typeof mem.dueMs === "number" && Number.isFinite(mem.dueMs) && mem.dueMs > 0 && mem.dueMs <= safeNow) {
          overdueCount += 1;
        }
      }
    }
    const remainingWork = unlearnedCount + overdueCount;
    const studyDays = dday.configured && Number.isInteger(dday.daysLeft) && dday.daysLeft > 1 ? dday.daysLeft - 1 : 1;
    const allCompleted = remainingWork === 0;
    const rawDaily = remainingWork > 0 ? Math.ceil(remainingWork / studyDays) : 0;
    const recommendedDailyGoal = allCompleted ? 0 : Math.max(10, Math.min(100, rawDaily));
    const uncoveredByCap = allCompleted ? 0 : Math.max(0, remainingWork - recommendedDailyGoal * studyDays);
    const estimatedMinutesPerDay = allCompleted ? 0 : Math.max(3, Math.ceil(recommendedDailyGoal * 0.45));
    const backlogNeedsDecompression = overdueCount > Math.max(20, baseGoal * 2);
    return Object.freeze({
      configured: dday.configured,
      daysLeft: dday.daysLeft,
      ddayLabel: dday.label,
      allCompleted,
      unlearnedCount,
      overdueCount,
      dueTodayCount: remainingWork,
      recommendedDailyGoal,
      uncoveredByCap,
      estimatedMinutesPerDay,
      backlogNeedsDecompression,
    });
  }

  /* @legacy-signature */
  function planBacklogDecompression(decks, nowMs, dailyCap, horizonDays) {
    const safeDecks = Array.isArray(decks) ? decks : [];
    const safeNow = typeof nowMs === "number" && Number.isFinite(nowMs) && nowMs > 0 ? nowMs : 0;
    const cap = Number.isFinite(dailyCap) && dailyCap > 0 ? Math.floor(dailyCap) : 20;
    const horizon = Number.isFinite(horizonDays) && horizonDays > 0 ? Math.min(14, Math.floor(horizonDays)) : 5;
    const DAY_MS = 86_400_000;
    const overdue = [];
    for (let i = 0; i < safeDecks.length; i += 1) {
      const d = safeDecks[i];
      if (!d || d.source === "weak_focus") continue;
      const cards = Array.isArray(d.cards) ? d.cards : [];
      for (let j = 0; j < cards.length; j += 1) {
        const c = cards[j];
        if (!c || typeof c !== "object" || !c.cardGuid) continue;
        const mem = c.memory && typeof c.memory === "object" ? c.memory : {};
        const reps = Number(mem.reps) || 0;
        const dueMs = typeof mem.dueMs === "number" && Number.isFinite(mem.dueMs) ? mem.dueMs : 0;
        if (reps > 0 && dueMs > 0 && safeNow > 0 && dueMs <= safeNow) {
          const overdueDays = (safeNow - dueMs) / DAY_MS;
          const stab = Math.max(0.5, Number(mem.stability) || 1);
          overdue.push({ deckId: d.id, cardGuid: c.cardGuid, urgency: overdueDays / stab, dueMs });
        }
      }
    }
    overdue.sort((a, b) => (b.urgency !== a.urgency ? b.urgency - a.urgency : a.dueMs - b.dueMs));
    const todayItems = overdue.slice(0, cap);
    const deferred = overdue.slice(cap);
    const schedule = deferred.map((item, idx) => {
      const dayOffset = (idx % horizon) + 1;
      return { deckId: item.deckId, cardGuid: item.cardGuid, dayOffset, targetDueMs: safeNow + dayOffset * DAY_MS };
    });
    return Object.freeze({
      totalOverdue: overdue.length,
      todayCount: todayItems.length,
      deferredCount: deferred.length,
      horizonDays: horizon,
      schedule,
    });
  }

  return Object.freeze({
    STAMP_SLOTS,
    computeExamDDay,
    buildKidsHomeModel,
    buildStudentHomeModel,
    buildProHomeModel,
    buildWidgetStatePayload,
    computeExamStudyPlan,
    planBacklogDecompression,
  });
});

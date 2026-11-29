/* BrainDeck V2 — Pure MVVM 3-Mode Persona Home ViewModel (ZERO DOM, ZERO I/O).
 * Produces distinct home models for Kids (Missions + 10-Stamp Board), Student (Exam D-Day + Print/Cram),
 * and Pro (Per-Deck Due/New/Flagged Overview) with Zero Fabricated Status.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.BrainDeckV2PersonaHomeVM = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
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

  function buildKidsHomeModel(snap, homeworkDeckId) {
    const decks = Array.isArray(snap && snap.decks) ? snap.decks : [];
    const history = Array.isArray(snap && snap.reviewHistory) ? snap.reviewHistory : [];
    const hwDeck = homeworkDeckId ? decks.find((d) => d.id === homeworkDeckId) : null;
    const engDeck = decks.find((d) => d.id === "pack_eng_elem34" || d.category === "영어") || decks[0];
    const hanjaDeck = decks.find((d) => d.id === "pack_hanja_8geup" || d.category === "한자") || decks[0];

    const missions = [
      {
        id: "mission_eng",
        title: "오늘 영어 10분",
        subtitle: engDeck && engDeck.id !== "starter" ? `${engDeck.title} · ${engDeck.cards.length}장` : "초등 필수 영단어 · 1탭 바로 시작",
        durationMs: 600000,
        deckId: engDeck ? engDeck.id : "starter",
        packId: "eng_elem34",
      },
      {
        id: "mission_hanja",
        title: "오늘 한자 5분",
        subtitle: hanjaDeck && hanjaDeck.id !== "starter" ? `${hanjaDeck.title} · ${hanjaDeck.cards.length}장` : "공인 급수한자 8급 · 1탭 바로 시작",
        durationMs: 180000,
        deckId: hanjaDeck ? hanjaDeck.id : "starter",
        packId: "hanja_8geup",
      },
      {
        id: "mission_homework",
        title: hwDeck ? `부모님 숙제 · ${hwDeck.title}` : "부모님 숙제",
        subtitle: hwDeck ? `${hwDeck.cards.length}장 · 바로 시작` : "부모님이 숙제를 배정하면 열려요",
        durationMs: 600000,
        deckId: hwDeck ? hwDeck.id : null,
        packId: null,
      },
    ];

    const completedCount = history.length;
    const filledStamps = completedCount === 0 ? 0 : ((completedCount - 1) % STAMP_SLOTS) + 1;
    const rewardCount = snap && snap.session ? Number(snap.session.rewardCount) || 0 : 0;

    return Object.freeze({
      missions,
      stampSlots: STAMP_SLOTS,
      filledStamps,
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
        isActive: snap && d.id === snap.activeDeckId,
      };
    });
    return Object.freeze({
      rows,
      totalReviews: history.length,
      fsrsWriteCount: snap ? Number(snap.fsrsWriteCount) || 0 : 0,
    });
  }

  return Object.freeze({
    STAMP_SLOTS,
    computeExamDDay,
    buildKidsHomeModel,
    buildStudentHomeModel,
    buildProHomeModel,
  });
});

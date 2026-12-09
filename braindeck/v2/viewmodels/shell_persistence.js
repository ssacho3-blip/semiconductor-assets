// @ts-check
/* BrainDeck V2.8 — Pure Shell Persistence, Deck Ops & Lossless v2->v3 Migration Helper (<= 450 LOC).
 * Owns starter/mode metadata, deck upsert/reset/quick-card mutations, v3 serialization/hydration,
 * polluted deck.options sparse cleanup, and legacy reviewHistory wasNew/graduated repair.
 */
(function (root, factory) {
  const srs = typeof module === "object" && module.exports
    ? require("../domain/srs_scheduler.js")
    : (root ? root.BrainDeckV2SrsScheduler : null);
  const policyMod = typeof module === "object" && module.exports
    ? require("../domain/study_policy.js")
    : (root ? root.BrainDeckV2StudyPolicy : null);
  const interactions = typeof module === "object" && module.exports
    ? require("../domain/study_interactions.js")
    : (root ? root.BrainDeckV2StudyInteractions : null);
  const api = factory(srs, policyMod, interactions);
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.BrainDeckV2ShellPersistence = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (SrsScheduler, StudyPolicy, StudyInteractions) {
  "use strict";

  const MAX_REVIEW_HISTORY = 5000;
  const ZERO_MEM = Object.freeze({ state: "new", stability: 0, difficulty: 0, reps: 0, lapses: 0 });

  const MODE_METADATA = Object.freeze({
    kids: Object.freeze({
      id: "kids", label: "어린이", subtitle: "초등 집중 암기", accentToken: "kids",
      ratingButtons: Object.freeze([
        { rating: 1, label: "다시 보기", keyHint: "1" },
        { rating: 2, label: "조금 헷갈림", keyHint: "2" },
        { rating: 3, label: "알고 있음", keyHint: "3" },
      ]),
      navItems: Object.freeze([
        { route: "/kids/home", label: "오늘 학습" },
        { route: "/kids/review", label: "카드 풀이" },
        { route: "/kids/rewards", label: "완료 기록" },
      ]),
      showRawFsrs: false, showSettingsChrome: false,
    }),
    student: Object.freeze({
      id: "student", label: "중고등", subtitle: "내신 · 수능 집중", accentToken: "student",
      ratingButtons: Object.freeze([
        { rating: 1, label: "다시", keyHint: "1" },
        { rating: 2, label: "어려움", keyHint: "2" },
        { rating: 3, label: "알맞음", keyHint: "3" },
        { rating: 4, label: "쉬움", keyHint: "4" },
      ]),
      navItems: Object.freeze([
        { route: "/student/home", label: "홈" },
        { route: "/student/review", label: "복습" },
        { route: "/student/decks", label: "내 덱 · 팩" },
        { route: "/student/cram", label: "벼락치기" },
        { route: "/student/print", label: "프린트" },
        { route: "/student/stats", label: "통계" },
      ]),
      showRawFsrs: false, showSettingsChrome: false,
    }),
    pro: Object.freeze({
      id: "pro", label: "성인·프로", subtitle: "자격증 · 어학 · FSRS", accentToken: "pro",
      ratingButtons: Object.freeze([
        { rating: 1, label: "Again", keyHint: "1" },
        { rating: 2, label: "Hard", keyHint: "2" },
        { rating: 3, label: "Good", keyHint: "3" },
        { rating: 4, label: "Easy", keyHint: "4" },
      ]),
      navItems: Object.freeze([
        { route: "/pro/home", label: "개요" },
        { route: "/pro/review", label: "복습" },
        { route: "/pro/decks", label: "내 덱" },
        { route: "/pro/store", label: "팩 스토어" },
        { route: "/pro/print", label: "프린트" },
        { route: "/pro/stats", label: "지표" },
        { route: "/pro/settings", label: "설정" },
      ]),
      showRawFsrs: true, showSettingsChrome: true,
    }),
  });

  function _mkStarter(cfg) {
    return Object.freeze({
      cardGuid: cfg.id, front: cfg.f, back: cfg.b, hint: cfg.h,
      choices: Object.freeze(cfg.c), correctChoice: cfg.c[0], memory: ZERO_MEM,
    });
  }

  const DEFAULT_STARTER_CARDS = Object.freeze([
    _mkStarter({
      id: "card_s2_starter_01", f: "photosynthesis",
      b: "광합성 — 빛 에너지를 화학 에너지로 전환하는 과정",
      h: "photo(빛) + synthesis(합성)", c: ["광합성", "삼투압", "증산 작용", "세포 호흡"],
    }),
    _mkStarter({
      id: "card_s2_starter_02", f: "學 (배울 학)",
      b: "배울 학 · 16획 · 부수 子(아들 자)",
      h: "학교(學校) · 학습(學習)", c: ["배울 학", "가르칠 교", "글 서", "생각 사"],
    }),
    _mkStarter({
      id: "card_s2_starter_03", f: "inertia",
      b: "관성 — 외부 힘이 없으면 운동 상태를 유지하려는 성질",
      h: "뉴턴 제1운동법칙", c: ["관성", "마찰력", "탄성", "부력"],
    }),
    _mkStarter({
      id: "card_s2_starter_04", f: "ecosystem",
      b: "생태계 — 생물과 환경이 서로 영향을 주고받는 체계",
      h: "eco(환경) + system(체계)", c: ["생태계", "먹이사슬", "광합성", "기후대"],
    }),
    _mkStarter({
      id: "card_s2_starter_05", f: "訓民正音 (훈민정음)",
      b: "백성을 가르치는 바른 소리 — 1443년 세종대왕 창제",
      h: "1446년 반포 · 유네스코 세계기록유산",
      c: ["백성을 가르치는 바른 소리", "경국대전 편찬", "측우기 발명", "직지심체요절"],
    }),
    _mkStarter({
      id: "card_s2_starter_06", f: "democracy",
      b: "민주주의 — 국민이 주권을 가지고 스스로 다스리는 정치 체제",
      h: "demos(국민) + kratia(지배)", c: ["민주주의", "입헌군주제", "삼권분립", "지방자치"],
    }),
  ]);

  function buildCapabilityManifest(platform) {
    const isAndroidNative = platform === "android_capacitor";
    const isIosPwa = platform === "ios_pwa";
    return Object.freeze({
      platform: isAndroidNative ? "android_capacitor" : isIosPwa ? "ios_pwa" : "web_pwa",
      OcrPort: isAndroidNative ? "mlkit_bbox_offline" : "manual_occlusion_and_table_import",
      StoragePort: isAndroidNative ? "capacitor_sqlite_wal" : "sqlite_wasm_opfs_or_local",
      WidgetPort: isAndroidNative ? "android_glance_widget_json" : "unsupported_web",
      AlarmPort: isAndroidNative ? "android_workmanager" : "web_badge_only",
      ServiceWorker: isAndroidNative ? "disabled_native_webview" : "enabled_web_only",
    });
  }

  function cloneCards(list) {
    return (Array.isArray(list) ? list : []).map((c) => {
      const occ = c && c.occlusion && typeof c.occlusion === "object"
        ? { ...c.occlusion, masks: Array.isArray(c.occlusion.masks) ? c.occlusion.masks.map((m) => ({ ...m })) : [] }
        : undefined;
      return {
        ...c,
        choices: Array.isArray(c.choices) ? c.choices.slice() : undefined,
        occlusion: occ,
        memory: { ...ZERO_MEM, ...(c.memory || {}) },
      };
    });
  }

  function upsertDeckInList(decks, deck) {
    if (!deck || !deck.id || !Array.isArray(deck.cards) || deck.cards.length === 0) {
      return { ok: false, error_code: "E_INVALID_DECK" };
    }
    const cleanOpts = deck.options && typeof deck.options === "object"
      ? (StudyPolicy ? StudyPolicy.migrateDeckOptionsToSparseV3(deck.options) : { ...deck.options })
      : undefined;
    const cleanDeck = {
      id: String(deck.id),
      title: String(deck.title || deck.id),
      category: String(deck.category || "일반"),
      source: String(deck.source || "user"),
      packExpandedVersion: Number(deck.packExpandedVersion) || 0,
      ...(cleanOpts ? { options: cleanOpts } : {}),
      ...(typeof deck.lastCardGuid === "string" && deck.lastCardGuid ? { lastCardGuid: deck.lastCardGuid } : {}),
      cards: cloneCards(deck.cards),
    };
    const existingIdx = decks.findIndex((d) => d.id === cleanDeck.id);
    if (existingIdx >= 0) {
      const prevDeck = decks[existingIdx];
      if (!cleanDeck.options && prevDeck.options) cleanDeck.options = prevDeck.options;
      const prevMem = new Map(prevDeck.cards.map((c) => [c.cardGuid, c]));
      cleanDeck.cards = cleanDeck.cards.map((c) => {
        const saved = prevMem.get(c.cardGuid);
        return saved && ((saved.memory && Number(saved.memory.reps) > 0) || saved.suspended)
          ? { ...c, memory: { ...saved.memory }, ...(saved.suspended ? { suspended: true } : {}) } : c;
      });
      const nextIds = new Set(cleanDeck.cards.map((c) => c.cardGuid));
      prevDeck.cards.forEach((c) => {
        if (String(c.cardGuid).startsWith("custom_") && !nextIds.has(c.cardGuid)) cleanDeck.cards.push(c);
      });
      decks[existingIdx] = cleanDeck;
    } else {
      decks.push(cleanDeck);
    }
    return { ok: true, deckId: cleanDeck.id, count: cleanDeck.cards.length };
  }

  function addQuickCardToDeck(deck, payload) {
    const p = payload && typeof payload === "object" ? payload : {};
    const f = String(p.front || "").trim();
    const b = String(p.back || "").trim();
    if (!f || !b || !deck) return { ok: false, error_code: "E_EMPTY_CARD" };
    const ts = typeof p.wallMs === "number" && Number.isFinite(p.wallMs) ? Math.floor(p.wallMs) : 0;
    const distractors = deck.cards.map((c) => c.correctChoice || c.back).filter((x) => x && x !== b);
    const seed = `custom_${ts}_${deck.cards.length + 1}_${f}`;
    const choices = StudyInteractions && typeof StudyInteractions.buildBalancedChoices === "function"
      ? StudyInteractions.buildBalancedChoices(b, distractors, seed, 4)
      : Array.from(new Set([b, ...distractors])).slice(0, 4);
    const newCard = {
      cardGuid: `custom_${ts}_${deck.cards.length + 1}`,
      front: f, back: b, hint: String(p.hint || "").trim() || "내가 만든 카드",
      choices, correctChoice: b, memory: { ...ZERO_MEM },
    };
    deck.cards.push(newCard);
    deck.lastCardGuid = newCard.cardGuid;
    return { ok: true, cardGuid: newCard.cardGuid, total: deck.cards.length, newIndex: deck.cards.length - 1 };
  }

  function resetDeckProgressInPlace(decks, reviewHistory, targetDeck) {
    const guids = new Set(targetDeck.cards.map((c) => (c && c.cardGuid ? c.cardGuid : "")).filter(Boolean));
    targetDeck.cards = targetDeck.cards.map((c) => ({ ...c, suspended: false, memory: { ...ZERO_MEM } }));
    delete targetDeck.lastCardGuid;
    decks.forEach((d) => {
      if (d.id !== targetDeck.id && d.source === "weak_focus") {
        d.cards = d.cards.map((c) => (c && guids.has(c.cardGuid) ? { ...c, memory: { ...ZERO_MEM } } : c));
      }
    });
    const nextHistory = reviewHistory.filter((h) => h && (typeof h.deckId === "string" && h.deckId.length > 0
      ? h.deckId !== targetDeck.id : !(h.cardGuid && guids.has(h.cardGuid))));
    return {
      nextHistory,
      resetCards: targetDeck.cards.length,
      removedHistory: reviewHistory.length - nextHistory.length,
    };
  }

  function repairReviewHistoryV3(history, decks, tzOffsetMin) {
    const raw = Array.isArray(history) ? history.filter((h) => h && typeof h === "object") : [];
    if (raw.length === 0) return [];
    const cardByGuid = new Map();
    (Array.isArray(decks) ? decks : []).forEach((d) => {
      if (!d || !Array.isArray(d.cards)) return;
      d.cards.forEach((c) => { if (c && c.cardGuid) cardByGuid.set(c.cardGuid, c); });
    });
    const indexed = raw.map((h, i) => ({ h, i }));
    indexed.sort((a, b) => {
      const ta = Number(a.h.ts) || 0;
      const tb = Number(b.h.ts) || 0;
      return ta !== tb ? ta - tb : a.i - b.i;
    });
    const dayFn = SrsScheduler ? SrsScheduler.studyDayIndex : () => 0;
    const roll = SrsScheduler ? SrsScheduler.DEFAULT_ROLLOVER_HOUR : 4;
    const totalCountByGuid = new Map();
    const lastIdxByDayGuid = new Map();
    for (let i = 0; i < indexed.length; i += 1) {
      const h = indexed[i].h;
      const gKey = typeof h.cardGuid === "string" && h.cardGuid ? h.cardGuid : `idx_${i}`;
      totalCountByGuid.set(gKey, (totalCountByGuid.get(gKey) || 0) + 1);
      const ts = typeof h.ts === "number" && Number.isFinite(h.ts) && h.ts > 0 ? h.ts : 0;
      lastIdxByDayGuid.set(`${ts > 0 ? dayFn(ts, tzOffsetMin, roll) : 0}|${gKey}`, i);
    }
    const seenCountByGuid = new Map();
    const repaired = [];
    for (let i = 0; i < indexed.length; i += 1) {
      const h = indexed[i].h;
      const gKey = typeof h.cardGuid === "string" && h.cardGuid ? h.cardGuid : `idx_${i}`;
      const seenBefore = seenCountByGuid.get(gKey) || 0;
      seenCountByGuid.set(gKey, seenBefore + 1);
      const card = cardByGuid.get(gKey);
      const cardReps = card && card.memory ? Number(card.memory.reps) || 0 : 0;
      const cardState = card && card.memory ? String(card.memory.state || "new") : "new";
      const totalHist = totalCountByGuid.get(gKey) || 1;
      const ts = typeof h.ts === "number" && Number.isFinite(h.ts) && h.ts > 0 ? h.ts : 0;
      const isLastOfDay = lastIdxByDayGuid.get(`${ts > 0 ? dayFn(ts, tzOffsetMin, roll) : 0}|${gKey}`) === i;
      const rt = Number(h.rating) || 3;
      const wasNew = typeof h.wasNew === "boolean" ? h.wasNew : (seenBefore === 0 && cardReps <= totalHist + 1);
      const graduated = typeof h.graduated === "boolean"
        ? h.graduated : (isLastOfDay && (rt >= 3 || (rt === 2 && cardState === "review")));
      repaired.push({ deckId: String(h.deckId || ""), cardGuid: String(h.cardGuid || ""), rating: rt, wasNew, graduated, ts });
    }
    return repaired.slice(-MAX_REVIEW_HISTORY);
  }

  function mergeReviewHistoryEntries(existing, entries) {
    const base = Array.isArray(existing) ? existing.slice() : [];
    if (!Array.isArray(entries) || entries.length === 0) return { history: base, added: 0 };
    const seen = new Set(base.map((r) => `${r.deckId}|${r.cardGuid}|${r.rating}|${r.ts}`));
    let added = 0;
    entries.forEach((r) => {
      if (!r || !r.cardGuid) return;
      const key = `${r.deckId || ""}|${r.cardGuid}|${r.rating}|${r.ts || 0}`;
      if (seen.has(key)) return;
      seen.add(key);
      const entry = {
        deckId: String(r.deckId || ""), cardGuid: String(r.cardGuid),
        rating: Number(r.rating) || 3, ts: Number(r.ts) || 0,
      };
      if (typeof r.wasNew === "boolean") entry.wasNew = r.wasNew;
      if (typeof r.graduated === "boolean") entry.graduated = r.graduated;
      base.push(entry);
      added += 1;
    });
    if (added > 0) base.sort((a, b) => (a.ts || 0) - (b.ts || 0));
    return { history: base.length > MAX_REVIEW_HISTORY ? base.slice(-MAX_REVIEW_HISTORY) : base, added };
  }

  function serializeLibraryPayload(state) {
    const s = state && typeof state === "object" ? state : {};
    const hist = Array.isArray(s.reviewHistory) ? s.reviewHistory.slice(-MAX_REVIEW_HISTORY) : [];
    return JSON.stringify({
      version: 3, activeDeckId: String(s.activeDeckId || ""),
      decks: Array.isArray(s.decks) ? s.decks : [], reviewHistory: hist,
      globalPrefs: s.globalPrefs && typeof s.globalPrefs === "object" ? s.globalPrefs : {},
      dailyBonus: s.dailyBonus && typeof s.dailyBonus === "object" ? s.dailyBonus : { day: "", byDeck: {} },
      completedMissions: s.completedMissions && typeof s.completedMissions === "object"
        ? s.completedMissions : { day: "", ids: [] },
    });
  }

  function hydrateLibraryPayload(rawJson, tzOffsetMin) {
    if (typeof rawJson !== "string" || !rawJson.trim()) return { ok: false };
    try {
      const parsed = JSON.parse(rawJson);
      if (!parsed || !Array.isArray(parsed.decks) || parsed.decks.length === 0) return { ok: false };
      const valid = parsed.decks.filter((d) => d && d.id && Array.isArray(d.cards) && d.cards.length > 0);
      if (valid.length === 0) return { ok: false };
      const decks = valid.map((d) => {
        const cleanOpts = d.options && typeof d.options === "object"
          ? (StudyPolicy ? StudyPolicy.migrateDeckOptionsToSparseV3(d.options) : { ...d.options })
          : undefined;
        return {
          id: String(d.id), title: String(d.title || d.id),
          category: String(d.category || "일반"), source: String(d.source || "user"),
          packExpandedVersion: Number(d.packExpandedVersion) || 0,
          ...(cleanOpts ? { options: cleanOpts } : {}),
          ...(typeof d.lastCardGuid === "string" && d.lastCardGuid ? { lastCardGuid: d.lastCardGuid } : {}),
          cards: cloneCards(d.cards),
        };
      });
      const activeDeckId = decks.some((d) => d.id === parsed.activeDeckId) ? parsed.activeDeckId : decks[0].id;
      const tz = typeof tzOffsetMin === "number" && Number.isFinite(tzOffsetMin) ? tzOffsetMin : 0;
      return {
        ok: true, deckCount: decks.length, activeDeckId, decks,
        reviewHistory: repairReviewHistoryV3(parsed.reviewHistory, decks, tz),
        globalPrefs: parsed.globalPrefs && typeof parsed.globalPrefs === "object" ? { ...parsed.globalPrefs } : null,
        dailyBonus: parsed.dailyBonus && typeof parsed.dailyBonus === "object" ? parsed.dailyBonus : null,
        completedMissions: parsed.completedMissions && typeof parsed.completedMissions === "object"
          ? parsed.completedMissions : null,
      };
    } catch (_e) {
      return { ok: false };
    }
  }

  function resetAllDecksInPlace(decks) {
    let totalCards = 0;
    decks.forEach((d) => {
      if (!d || !Array.isArray(d.cards)) return;
      totalCards += d.cards.length;
      d.cards = d.cards.map((c) => ({ ...c, suspended: false, memory: { ...ZERO_MEM } }));
      delete d.lastCardGuid;
    });
    return totalCards;
  }

  function resolvePolicyForDeck(params) {
    const p = params && typeof params === "object" ? params : {};
    const q = p.legacyQueueOpts && typeof p.legacyQueueOpts === "object" ? p.legacyQueueOpts : null;
    const bonus = p.dailyBonus || { extraNewQuota: 0, reviewAheadDays: 0 };
    const effBonus = q
      ? {
        extraNewQuota: Math.max(bonus.extraNewQuota || 0, Math.floor(Number(q.extraNewQuota) || 0)),
        reviewAheadDays: Math.max(bonus.reviewAheadDays || 0, Math.floor(Number(q.reviewAheadDays) || 0)),
      } : bonus;
    let ov = p.deck && p.deck.options ? p.deck.options : null;
    if (q && StudyPolicy) {
      const patch = {};
      if (Number.isFinite(q.newCardsPerDay) && q.newCardsPerDay > 0) patch.newCardsPerDay = q.newCardsPerDay;
      else if (Number.isFinite(q.dailyGoal) && q.dailyGoal > 0 && !ov) patch.newCardsPerDay = q.dailyGoal;
      if (Number.isFinite(q.maxReviewsPerDay) && q.maxReviewsPerDay > 0) patch.maxReviewsPerDay = q.maxReviewsPerDay;
      if (Array.isArray(q.learningStepsMin)) patch.learningStepsMin = q.learningStepsMin;
      if (Array.isArray(q.relearningStepsMin)) patch.relearningStepsMin = q.relearningStepsMin;
      if (typeof q.desiredRetention === "number") patch.desiredRetention = q.desiredRetention;
      if (typeof q.enableFuzzing === "boolean") patch.enableFuzzing = q.enableFuzzing;
      if (Object.keys(patch).length > 0) ov = StudyPolicy.sanitizeSparseDeckOverrides(patch, ov);
    }
    return StudyPolicy.resolveStudyPolicy({
      mode: p.mode,
      allowFsrsWrite: p.allowFsrsWrite,
      deckOverrides: ov,
      globalPrefs: p.globalPrefs,
      dailyBonus: effBonus,
    });
  }

  /* @deprecated-block-start */
  function buildLegacyStoreAdapters(dispatch) {
    return {
      selectDeck: (deckId, nowMs, tzOffsetMin, queueOpts) =>
        dispatch({ type: "DECK/SELECT", deckId, wallMs: nowMs, tzOffsetMin, queueOpts }),
      upsertDeck: (deck, activate) => dispatch({ type: "DECK/UPSERT", deck, activate }),
      addQuickCard: (front, back, hint, nowMs) => dispatch({ type: "CARD/ADD_QUICK", front, back, hint, wallMs: nowMs }),
      navigate: (route, nowMs, entryKind) => dispatch({ type: "NAV/GO", route, wallMs: nowMs, entryKind }),
      back: (nowMs) => dispatch({ type: "NAV/BACK", wallMs: nowMs }),
      requestModeSwitch: (targetMode, nowMs) => dispatch({ type: "MODE/SWITCH", targetMode, wallMs: nowMs }),
      submitParentGate: (rawInput, nowMs, tokenTtlMs) =>
        dispatch({ type: "GATE/SUBMIT", rawInput, wallMs: nowMs, tokenTtlMs }),
      revokeParentGate: () => dispatch({ type: "GATE/REVOKE" }),
      startMiniSession: (durationMs, nowMs, deckId, monotonicNowMs) =>
        dispatch({ type: "SESSION/START", durationMs, wallMs: nowMs, deckId, monoMs: monotonicNowMs }),
      tickMiniSession: (monotonicNowMs) => dispatch({ type: "SESSION/TICK", monoMs: monotonicNowMs }),
      pauseMiniSession: (monotonicNowMs) => dispatch({ type: "SESSION/PAUSE", monoMs: monotonicNowMs }),
      resumeMiniSession: (wallNowMs, monotonicNowMs) =>
        dispatch({ type: "SESSION/RESUME", wallMs: wallNowMs, monoMs: monotonicNowMs }),
      revealAnswer: (choiceText) => dispatch({ type: "STUDY/REVEAL_ANSWER", choiceText }),
      setCurrentCardFlag: (flag) => dispatch({ type: "CARD/SET_FLAG", flag }),
      setCardSuspended: (cardGuid, suspended) => dispatch({ type: "CARD/SET_SUSPENDED", cardGuid, suspended }),
      updateDeckOptions: (deckId, patch) => dispatch({ type: "DECK/PATCH_OVERRIDES", deckId, patch }),
      gradeCurrentCard: (rating, nowMs, tzOffsetMin, queueOpts) =>
        dispatch({ type: "STUDY/GRADE_CARD", rating, wallMs: nowMs, tzOffsetMin, queueOpts }),
      undoLastGrade: () => dispatch({ type: "STUDY/UNDO_GRADE" }),
      syncDailyQueue: (nowMs, tzOffsetMin, queueOpts) =>
        dispatch({ type: "QUEUE/SYNC", wallMs: nowMs, tzOffsetMin, queueOpts }),
      resetCramPass: () => dispatch({ type: "STUDY/RESET_CRAM" }),
      resetDeckProgress: (deckId) => dispatch({ type: "PROGRESS/RESET_DECK", deckId }),
      resetAllStudyProgress: () => dispatch({ type: "PROGRESS/RESET_ALL" }),
      applyBacklogDecompression: (nowMs, dailyCap, horizonDays) =>
        dispatch({ type: "BACKLOG/DECOMPRESS", wallMs: nowMs, dailyCap, horizonDays }),
    };
  }
  /* @deprecated-block-end */

  function mirrorCardMemory(params) {
    const { decks, activeDeckId, cardGuid, nextMem } = params;
    const copies = [];
    if (typeof cardGuid !== "string" || !cardGuid.trim()) return copies;
    decks.forEach((d) => {
      if (d.id === activeDeckId) return;
      d.cards.forEach((c, ci) => {
        if (c && c.cardGuid === cardGuid) {
          copies.push({ deck: d, ci, prev: { ...c, memory: { ...c.memory } } });
          d.cards[ci] = { ...c, memory: { ...nextMem } };
        }
      });
    });
    return copies;
  }

  return Object.freeze({
    MAX_REVIEW_HISTORY, ZERO_MEM, MODE_METADATA, DEFAULT_STARTER_CARDS,
    buildCapabilityManifest, cloneCards, upsertDeckInList, addQuickCardToDeck,
    resetDeckProgressInPlace, resetAllDecksInPlace, resolvePolicyForDeck,
    mirrorCardMemory, buildLegacyStoreAdapters, repairReviewHistoryV3,
    mergeReviewHistoryEntries, serializeLibraryPayload, hydrateLibraryPayload,
  });
});

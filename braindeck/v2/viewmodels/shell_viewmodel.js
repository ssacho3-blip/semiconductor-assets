/* BrainDeck V2 — Pure MVVM 3-Mode Shell ViewModel (ZERO DOM, ZERO Fabricated Status).
 * Orchestrates RouteGuard + ParentalGate + MiniSessionFsm + Multi-Deck Library + RustWasmCore FSRS-6/5.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("../domain/route_guard.js"), require("../domain/parental_gate.js"), require("../domain/mini_session_fsm.js"), require("./fsrs_preview_viewmodel.js"), require("../domain/study_interactions.js"), require("../domain/srs_scheduler.js"));
  } else {
    root.BrainDeckV2ShellViewModel = factory(root.BrainDeckV2RouteGuard, root.BrainDeckV2ParentalGate, root.BrainDeckV2MiniSession, root.BrainDeckV2FsrsPreviewVM, root.BrainDeckV2StudyInteractions, root.BrainDeckV2SrsScheduler);
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (RouteGuard, ParentalGate, MiniSession, FsrsHelper, StudyInteractions, SrsScheduler) {
  "use strict";

  const STORAGE_KEYS = Object.freeze({
    MODE: "bd_v2_shell_mode", ACTIVE_SESSION: "bd_v2_active_session",
    CARDS_STATE: "bd_v2_cards_state", GATE_STATE: "bd_v2_gate_state", FEATURE_FLAG: "bd_v2_shell_enabled",
  });
  const MAX_REVIEW_HISTORY = 5000;

  const MODE_METADATA = Object.freeze({
    kids: Object.freeze({
      id: "kids", label: "어린이", subtitle: "초등 집중 암기", accentToken: "kids",
      ratingButtons: Object.freeze([{ rating: 1, label: "다시 보기", keyHint: "1" }, { rating: 2, label: "조금 헷갈림", keyHint: "2" }, { rating: 3, label: "알고 있음", keyHint: "3" }]),
      navItems: Object.freeze([{ route: "/kids/home", label: "오늘 학습" }, { route: "/kids/review", label: "카드 풀이" }, { route: "/kids/rewards", label: "완료 기록" }]),
      showRawFsrs: false, showSettingsChrome: false,
    }),
    student: Object.freeze({
      id: "student", label: "중고등", subtitle: "내신 · 수능 집중", accentToken: "student",
      ratingButtons: Object.freeze([{ rating: 1, label: "다시", keyHint: "1" }, { rating: 2, label: "어려움", keyHint: "2" }, { rating: 3, label: "알맞음", keyHint: "3" }, { rating: 4, label: "쉬움", keyHint: "4" }]),
      navItems: Object.freeze([{ route: "/student/home", label: "홈" }, { route: "/student/review", label: "복습" }, { route: "/student/decks", label: "내 덱 · 팩" }, { route: "/student/cram", label: "벼락치기" }, { route: "/student/print", label: "프린트" }, { route: "/student/stats", label: "통계" }]),
      showRawFsrs: false, showSettingsChrome: false,
    }),
    pro: Object.freeze({
      id: "pro", label: "성인·프로", subtitle: "자격증 · 어학 · FSRS", accentToken: "pro",
      ratingButtons: Object.freeze([{ rating: 1, label: "Again", keyHint: "1" }, { rating: 2, label: "Hard", keyHint: "2" }, { rating: 3, label: "Good", keyHint: "3" }, { rating: 4, label: "Easy", keyHint: "4" }]),
      navItems: Object.freeze([{ route: "/pro/home", label: "개요" }, { route: "/pro/review", label: "복습" }, { route: "/pro/decks", label: "내 덱" }, { route: "/pro/store", label: "팩 스토어" }, { route: "/pro/print", label: "프린트" }, { route: "/pro/stats", label: "지표" }, { route: "/pro/settings", label: "설정" }]),
      showRawFsrs: true, showSettingsChrome: true,
    }),
  });

  const ZERO_MEM = Object.freeze({ state: "new", stability: 0, difficulty: 0, reps: 0, lapses: 0 });
  function _mkStarter(cardGuid, front, back, hint, choices) {
    return Object.freeze({ cardGuid, front, back, hint, choices: Object.freeze(choices), correctChoice: choices[0], memory: ZERO_MEM });
  }

  const DEFAULT_STARTER_CARDS = Object.freeze([
    _mkStarter("card_s2_starter_01", "photosynthesis", "광합성 — 빛 에너지를 화학 에너지로 전환하는 과정", "photo(빛) + synthesis(합성)", ["광합성", "삼투압", "증산 작용", "세포 호흡"]),
    _mkStarter("card_s2_starter_02", "學 (배울 학)", "배울 학 · 16획 · 부수 子(아들 자)", "학교(學校) · 학습(學習)", ["배울 학", "가르칠 교", "글 서", "생각 사"]),
    _mkStarter("card_s2_starter_03", "inertia", "관성 — 외부 힘이 없으면 운동 상태를 유지하려는 성질", "뉴턴 제1운동법칙", ["관성", "마찰력", "탄성", "부력"]),
    _mkStarter("card_s2_starter_04", "ecosystem", "생태계 — 생물과 환경이 서로 영향을 주고받는 체계", "eco(환경) + system(체계)", ["생태계", "먹이사슬", "광합성", "기후대"]),
    _mkStarter("card_s2_starter_05", "訓民正音 (훈민정음)", "백성을 가르치는 바른 소리 — 1443년 세종대왕 창제", "1446년 반포 · 유네스코 세계기록유산", ["백성을 가르치는 바른 소리", "경국대전 편찬", "측우기 발명", "직지심체요절"]),
    _mkStarter("card_s2_starter_06", "democracy", "민주주의 — 국민이 주권을 가지고 스스로 다스리는 정치 체제", "demos(국민) + kratia(지배)", ["민주주의", "입헌군주제", "삼권분립", "지방자치"]),
  ]);

  function _cloneCards(list) {
    return list.map((c) => ({
      ...c,
      choices: Array.isArray(c.choices) ? c.choices.slice() : undefined,
      occlusion: c.occlusion && typeof c.occlusion === "object" ? { ...c.occlusion, masks: Array.isArray(c.occlusion.masks) ? c.occlusion.masks.map((m) => ({ ...m })) : [] } : undefined,
      memory: { state: "new", stability: 0, difficulty: 0, reps: 0, lapses: 0, ...(c.memory || {}) },
    }));
  }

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

  function createShellStore(options) {
    const opts = options && typeof options === "object" ? options : {};
    const initialMode = RouteGuard.isValidMode(opts.initialMode) ? opts.initialMode : "kids";
    const wasmCore = opts.wasmCore || null;
    const platform = opts.platform || "web_pwa";
    const capabilities = buildCapabilityManifest(platform);
    const seedCards = Array.isArray(opts.cards) && opts.cards.length > 0 ? _cloneCards(opts.cards) : _cloneCards(DEFAULT_STARTER_CARDS);

    let decks = [{ id: "starter", title: "기초 맛보기 (영어·한자·과학)", category: "기본", source: "starter", cards: seedCards }];
    let activeDeckId = "starter";
    let reviewHistory = [];
    let routerState = RouteGuard.createRouterState(initialMode);
    let gateState = ParentalGate.createGateState(opts.initialChallenge || 0);
    let sessionState = MiniSession.createIdleSession();
    let parentToken = null;
    let activeCardIndex = 0;
    let answerRevealed = false;
    let selectedChoice = null;
    let lastReviewOutcome = null;
    let lastError = null;
    let fsrsWriteCount = 0;
    let dailyQueueCompleted = false;
    let cramSeenGuids = new Set();
    let cramCompleted = false;
    let lastUndo = null;

    function _getActiveDeck() { return decks.find((d) => d.id === activeDeckId) || decks[0]; }
    function _resolveDeckOpts(deck, queueOpts) {
      const q = queueOpts && typeof queueOpts === "object" ? queueOpts : {};
      const hasDeckOpts = Boolean(deck && deck.options && typeof deck.options === "object");
      const base = hasDeckOpts ? deck.options : {};
      const merged = {
        ...base,
        ...(Number.isFinite(q.newCardsPerDay) && q.newCardsPerDay > 0 ? { newCardsPerDay: q.newCardsPerDay } : (Number.isFinite(q.dailyGoal) && q.dailyGoal > 0 && !hasDeckOpts ? { newCardsPerDay: q.dailyGoal } : {})),
        ...(Number.isFinite(q.maxReviewsPerDay) && q.maxReviewsPerDay > 0 ? { maxReviewsPerDay: q.maxReviewsPerDay } : {}),
        ...(Array.isArray(q.learningStepsMin) ? { learningStepsMin: q.learningStepsMin } : (!hasDeckOpts ? { learningStepsMin: [] } : {})),
        ...(Array.isArray(q.relearningStepsMin) ? { relearningStepsMin: q.relearningStepsMin } : {}),
        ...(typeof q.desiredRetention === "number" ? { desiredRetention: q.desiredRetention } : {}),
        ...(typeof q.enableFuzzing === "boolean" ? { enableFuzzing: q.enableFuzzing } : (!hasDeckOpts ? { enableFuzzing: false } : {})),
      };
      return SrsScheduler ? SrsScheduler.normalizeDeckOptions(merged) : merged;
    }

    function getSnapshot(nowMs) {
      const safeNow = typeof nowMs === "number" && Number.isFinite(nowMs) ? nowMs : 0;
      const modeMeta = MODE_METADATA[routerState.mode] || MODE_METADATA.kids;
      const tokenValid = RouteGuard.isParentTokenValid(parentToken, safeNow);
      const lockInfo = ParentalGate.isGateLocked(gateState, safeNow);
      const activeDeck = _getActiveDeck();
      const cards = activeDeck ? activeDeck.cards : [];
      const cardPos = cards.length > 0 ? activeCardIndex % cards.length : 0;
      const currentCard = cards.length > 0 ? cards[cardPos] : null;
      const progressPct = sessionState.plannedMs > 0 ? Math.min(100, Math.round((sessionState.activeElapsedMs / sessionState.plannedMs) * 100)) : 0;
      return Object.freeze({
        mode: routerState.mode, modeMeta, route: routerState.activeRoute,
        backstackDepth: (routerState.backstacks[routerState.mode] || []).length,
        allowFsrsWrite: routerState.allowFsrsWrite, parentUnlocked: tokenValid,
        gateChallengePrompt: gateState.challenge.prompt, gateLocked: lockInfo.locked,
        gateLockRemainingMs: lockInfo.remainingMs, gateFailedAttempts: gateState.failedAttempts,
        session: sessionState, sessionClock: MiniSession.formatRemainingClock(sessionState.remainingMs),
        sessionProgressPct: progressPct, decks,
        activeDeckId: activeDeck ? activeDeck.id : "", activeDeckTitle: activeDeck ? activeDeck.title : "",
        activeDeckOptions: activeDeck && activeDeck.options ? activeDeck.options : null,
        cardIndex: cardPos, totalCards: cards.length, currentCard, dailyQueueCompleted, cramReviewedCount: cramSeenGuids.size, cramCompleted,
        canUndo: Boolean(lastUndo), answerRevealed, selectedChoice, reviewHistory, lastReviewOutcome, fsrsWriteCount, lastError, capabilities,
      });
    }

    function selectDeck(deckId, nowMs, tzOffsetMin, queueOpts) {
      const prev = _getActiveDeck();
      if (prev && prev.cards && prev.cards.length > 0) {
        const curCard = prev.cards[activeCardIndex % prev.cards.length];
        if (curCard && curCard.cardGuid) prev.lastCardGuid = curCard.cardGuid;
      }
      const found = decks.find((d) => d.id === deckId);
      if (!found) return { ok: false, error_code: "E_DECK_NOT_FOUND" };
      activeDeckId = found.id;
      activeCardIndex = 0; dailyQueueCompleted = false; cramSeenGuids = new Set(); cramCompleted = false;
      answerRevealed = false; selectedChoice = null; lastUndo = null;
      if (typeof nowMs === "number" && Number.isFinite(nowMs) && nowMs > 0) syncDailyQueue(nowMs, tzOffsetMin, queueOpts);
      return { ok: true, deckId: found.id };
    }

    function updateDeckOptions(deckId, patch) {
      const target = deckId ? decks.find((d) => d.id === deckId) : _getActiveDeck();
      if (!target) return { ok: false, error_code: "E_DECK_NOT_FOUND" };
      const cur = target.options && typeof target.options === "object" ? target.options : {};
      target.options = SrsScheduler ? SrsScheduler.normalizeDeckOptions({ ...cur, ...(patch || {}) }) : { ...cur, ...(patch || {}) };
      return { ok: true, deckId: target.id, options: target.options };
    }

    function setCardSuspended(cardGuid, suspended) {
      const deck = _getActiveDeck();
      if (!deck || !cardGuid) return { ok: false, error_code: "E_CARD_NOT_FOUND" };
      const ci = deck.cards.findIndex((c) => c && c.cardGuid === cardGuid);
      if (ci < 0) return { ok: false, error_code: "E_CARD_NOT_FOUND" };
      const flag = Boolean(suspended);
      deck.cards[ci] = { ...deck.cards[ci], suspended: flag };
      return { ok: true, cardGuid, suspended: flag };
    }

    function upsertDeck(deck, activate) {
      if (!deck || !deck.id || !Array.isArray(deck.cards) || deck.cards.length === 0) {
        return { ok: false, error_code: "E_INVALID_DECK" };
      }
      const cleanDeck = {
        id: String(deck.id), title: String(deck.title || deck.id), category: String(deck.category || "일반"),
        source: String(deck.source || "user"), packExpandedVersion: Number(deck.packExpandedVersion) || 0,
        ...(deck.options && typeof deck.options === "object" ? { options: SrsScheduler ? SrsScheduler.normalizeDeckOptions(deck.options) : { ...deck.options } } : {}),
        ...(typeof deck.lastCardGuid === "string" && deck.lastCardGuid ? { lastCardGuid: deck.lastCardGuid } : {}),
        cards: _cloneCards(deck.cards),
      };
      const existingIdx = decks.findIndex((d) => d.id === cleanDeck.id);
      if (existingIdx >= 0) {
        const prevDeck = decks[existingIdx];
        if (!cleanDeck.options && prevDeck.options) cleanDeck.options = prevDeck.options;
        if (!cleanDeck.lastCardGuid && prevDeck.lastCardGuid) cleanDeck.lastCardGuid = prevDeck.lastCardGuid;
        const prevCards = prevDeck.cards;
        const prevMem = new Map(prevCards.map((c) => [c.cardGuid, c]));
        cleanDeck.cards = cleanDeck.cards.map((c) => {
          const saved = prevMem.get(c.cardGuid);
          return saved && ((saved.memory && Number(saved.memory.reps) > 0) || saved.suspended)
            ? { ...c, memory: { ...saved.memory }, ...(saved.suspended ? { suspended: true } : {}) } : c;
        });
        const nextIds = new Set(cleanDeck.cards.map((c) => c.cardGuid));
        prevCards.forEach((c) => { if (String(c.cardGuid).startsWith("custom_") && !nextIds.has(c.cardGuid)) cleanDeck.cards.push(c); });
        decks[existingIdx] = cleanDeck;
      } else { decks.push(cleanDeck); }
      if (activate !== false) { activeDeckId = cleanDeck.id; activeCardIndex = 0; dailyQueueCompleted = false; answerRevealed = false; selectedChoice = null; }
      return { ok: true, deckId: cleanDeck.id, count: cleanDeck.cards.length };
    }

    function addQuickCard(front, back, hint, nowMs) {
      const f = String(front || "").trim();
      const b = String(back || "").trim();
      if (!f || !b) return { ok: false, error_code: "E_EMPTY_CARD" };
      const deck = _getActiveDeck();
      const ts = typeof nowMs === "number" && Number.isFinite(nowMs) ? Math.floor(nowMs) : 0;
      const distractors = deck.cards.map((c) => c.correctChoice || c.back).filter((x) => x && x !== b);
      const uniqueChoices = StudyInteractions && typeof StudyInteractions.buildBalancedChoices === "function"
        ? StudyInteractions.buildBalancedChoices(b, distractors, `custom_${ts}_${deck.cards.length + 1}_${f}`, 4) : Array.from(new Set([b, ...distractors])).slice(0, 4);
      const newCard = {
        cardGuid: `custom_${ts}_${deck.cards.length + 1}`,
        front: f, back: b, hint: String(hint || "").trim() || "내가 만든 카드",
        choices: uniqueChoices, correctChoice: b, memory: { ...ZERO_MEM },
      };
      deck.cards.push(newCard);
      activeCardIndex = deck.cards.length - 1;
      answerRevealed = false;
      selectedChoice = null;
      return { ok: true, cardGuid: newCard.cardGuid, total: deck.cards.length };
    }

    function serializeLibraryState() {
      return JSON.stringify({ version: 2, activeDeckId, decks, reviewHistory: reviewHistory.slice(-MAX_REVIEW_HISTORY) });
    }

    function mergeReviewHistory(entries) {
      if (!Array.isArray(entries) || entries.length === 0) return 0;
      const seen = new Set(reviewHistory.map((r) => `${r.deckId}|${r.cardGuid}|${r.rating}|${r.ts}`));
      let added = 0;
      entries.forEach((r) => {
        if (!r || !r.cardGuid) return;
        const key = `${r.deckId || ""}|${r.cardGuid}|${r.rating}|${r.ts || 0}`;
        if (!seen.has(key)) { seen.add(key); reviewHistory.push({ deckId: String(r.deckId || ""), cardGuid: String(r.cardGuid), rating: Number(r.rating) || 3, ts: Number(r.ts) || 0 }); added += 1; }
      });
      if (added > 0) reviewHistory.sort((a, b) => (a.ts || 0) - (b.ts || 0));
      if (reviewHistory.length > MAX_REVIEW_HISTORY) reviewHistory = reviewHistory.slice(-MAX_REVIEW_HISTORY);
      return added;
    }

    function hydrateLibraryState(rawJson) {
      if (typeof rawJson !== "string" || !rawJson.trim()) return { ok: false };
      try {
        const parsed = JSON.parse(rawJson);
        if (!parsed || !Array.isArray(parsed.decks) || parsed.decks.length === 0) return { ok: false };
        const valid = parsed.decks.filter((d) => d && d.id && Array.isArray(d.cards) && d.cards.length > 0);
        if (valid.length === 0) return { ok: false };
        decks = valid.map((d) => ({
          id: String(d.id), title: String(d.title || d.id), category: String(d.category || "일반"),
          source: String(d.source || "user"), packExpandedVersion: Number(d.packExpandedVersion) || 0,
          ...(d.options && typeof d.options === "object" ? { options: SrsScheduler ? SrsScheduler.normalizeDeckOptions(d.options) : { ...d.options } } : {}),
          ...(typeof d.lastCardGuid === "string" && d.lastCardGuid ? { lastCardGuid: d.lastCardGuid } : {}),
          cards: _cloneCards(d.cards),
        }));
        activeDeckId = decks.some((d) => d.id === parsed.activeDeckId) ? parsed.activeDeckId : decks[0].id;
        reviewHistory = Array.isArray(parsed.reviewHistory) ? parsed.reviewHistory.slice(-MAX_REVIEW_HISTORY) : [];
        return { ok: true, deckCount: decks.length };
      } catch (_e) { return { ok: false }; }
    }

    function serializeGateState() { return ParentalGate.serializeGateState ? ParentalGate.serializeGateState(gateState) : ""; }
    function hydrateGateState(rawJson, nowMs) { if (ParentalGate.hydrateGateState) gateState = ParentalGate.hydrateGateState(rawJson, nowMs); return gateState; }

    function navigate(route, nowMs, entryKind) { const res = RouteGuard.navigateRoute(routerState, route, { nowMs, entryKind: entryKind || "nav", parentGateToken: parentToken }); routerState = res.state; lastError = res.ok ? null : res.error_code; return res; }
    function back(nowMs) { const res = RouteGuard.popBackstack(routerState, { nowMs, parentGateToken: parentToken }); routerState = res.state; lastError = res.ok ? null : res.error_code; return res; }
    function requestModeSwitch(targetMode, nowMs) { const res = RouteGuard.switchMode(routerState, targetMode, { nowMs, parentGateToken: parentToken }); routerState = res.state; lastError = res.ok ? null : res.error_code; return res; }
    function submitParentGate(rawInput, nowMs, tokenTtlMs) { const res = ParentalGate.verifyParentalAnswer(gateState, rawInput, nowMs, { tokenTtlMs }); gateState = res.state; if (res.ok) { parentToken = res.token; lastError = null; } else { lastError = res.error_code; } return res; }
    function revokeParentGate() { parentToken = null; }
    function startMiniSession(durationMs, nowMs, deckId, monotonicNowMs) { const res = MiniSession.startSession(sessionState, { mode: routerState.mode, deckId: deckId || activeDeckId || "starter", durationMs, nowMs, monotonicNowMs }); sessionState = res.state; lastError = res.ok ? null : res.error_code; return res; }
    function tickMiniSession(monotonicNowMs) { if (sessionState.status === "idle") return { ok: true, state: sessionState }; const res = MiniSession.tickSession(sessionState, monotonicNowMs); sessionState = res.state; return res; }
    function pauseMiniSession(monotonicNowMs) { const res = MiniSession.pauseSession(sessionState, monotonicNowMs); sessionState = res.state; lastError = res.ok ? null : res.error_code; return res; }
    function resumeMiniSession(wallNowMs, monotonicNowMs) { const res = MiniSession.resumeSession(sessionState, wallNowMs, monotonicNowMs); sessionState = res.state; lastError = res.ok ? null : res.error_code; return res; }
    function hydratePersistedSession(rawJson, wallNowMs, monotonicNowMs) { const res = MiniSession.hydrateSession(rawJson, wallNowMs, monotonicNowMs); sessionState = res.state; lastError = res.ok ? null : res.error_code; return res; }
    function serializeCurrentSession() { return MiniSession.serializeSession(sessionState); }
    function revealAnswer(choiceText) { if (typeof choiceText === "string") selectedChoice = choiceText; answerRevealed = true; }

    function setCurrentCardFlag(flag) {
      if (!Number.isInteger(flag) || flag < 0 || flag > 7) return { ok: false, error_code: "E_INVALID_FLAG" };
      const deck = _getActiveDeck();
      if (!deck || deck.cards.length === 0) return { ok: false, error_code: "E_NO_CARDS" };
      const idx = activeCardIndex % deck.cards.length;
      deck.cards[idx] = { ...deck.cards[idx], flag };
      return { ok: true, flag };
    }

    function gradeCurrentCard(rating, nowMs, tzOffsetMin, queueOpts) {
      const deck = _getActiveDeck();
      const cards = deck ? deck.cards : [];
      if (cards.length === 0) return { ok: false, error_code: "E_NO_CARDS" };
      const idx = activeCardIndex % cards.length;
      const card = cards[idx];
      let outcome = null;

      const prevCardCopy = { ...card, memory: { ...card.memory } };
      const mirrorCopies = [];
      const wasNew = !card.memory || card.memory.state === "new" || (Number(card.memory.reps) || 0) <= 0;
      const effOpts = _resolveDeckOpts(deck, queueOpts);

      if (routerState.allowFsrsWrite) {
        if (!wasmCore || typeof wasmCore.stepFsrs6Wasm !== "function" || !wasmCore.isWasmLoaded()) {
          lastError = "E_WASM_NOT_LOADED"; return { ok: false, error_code: "E_WASM_NOT_LOADED" };
        }
        const safeNow = typeof nowMs === "number" && Number.isFinite(nowMs) && nowMs > 0 ? nowMs : 0;
        const timing = FsrsHelper ? FsrsHelper.computeElapsedAndSameDay(card.memory, safeNow, tzOffsetMin) : { elapsedDays: 0, sameDay: false };
        const retention = effOpts && typeof effOpts.desiredRetention === "number" ? effOpts.desiredRetention : (FsrsHelper ? FsrsHelper.resolveDesiredRetention(routerState.mode) : 0.9);
        outcome = wasmCore.stepFsrs6Wasm(card.memory, rating, timing.elapsedDays, retention, timing.sameDay);
        if (!outcome) { lastError = "E_FSRS_STEP_FAILED"; return { ok: false, error_code: "E_FSRS_STEP_FAILED" }; }
        let nextMem;
        let wasGraduated = rating >= 2;
        if (SrsScheduler && safeNow > 0 && (effOpts.learningStepsMin.length > 0 || effOpts.enableFuzzing)) {
          const sched = SrsScheduler.computeNextCardSchedule(card.memory, outcome, rating, safeNow, effOpts, card.cardGuid || `idx_${idx}`);
          nextMem = sched && sched.memory ? sched.memory : { ...outcome.memory, lastReviewMs: safeNow };
          wasGraduated = Boolean(sched && sched.graduated);
        } else {
          nextMem = safeNow > 0 ? { ...outcome.memory, lastReviewMs: safeNow, dueMs: FsrsHelper ? FsrsHelper.computeNextDueMs(safeNow, outcome.scheduled_days) : 0 } : { ...outcome.memory };
        }
        cards[idx] = { ...card, memory: nextMem };
        if (typeof card.cardGuid === "string" && card.cardGuid.trim().length > 0) {
          decks.forEach((d) => { if (d.id !== deck.id) d.cards.forEach((c, ci) => { if (c && c.cardGuid === card.cardGuid) { mirrorCopies.push({ deck: d, ci, prev: { ...c, memory: { ...c.memory } } }); d.cards[ci] = { ...c, memory: { ...nextMem } }; } }); });
        }
        lastUndo = { deckId: deck.id, idx, prevCardCopy, mirrorCopies, prevHistLen: reviewHistory.length, prevFsrsWrites: fsrsWriteCount, prevDailyDone: dailyQueueCompleted, prevCramGuids: new Set(cramSeenGuids), prevCramDone: cramCompleted, prevOutcome: lastReviewOutcome };
        fsrsWriteCount += 1;
        reviewHistory.push({ deckId: deck.id, cardGuid: card.cardGuid, rating, wasNew, graduated: wasGraduated, ts: safeNow });
        if (reviewHistory.length > MAX_REVIEW_HISTORY) reviewHistory = reviewHistory.slice(-MAX_REVIEW_HISTORY);
      } else {
        outcome = { rating, engine: "cram-readonly", scheduled_label: "벼락치기(스케줄 무변경)" };
        lastUndo = { deckId: deck.id, idx, prevCardCopy, mirrorCopies, prevHistLen: reviewHistory.length, prevFsrsWrites: fsrsWriteCount, prevDailyDone: dailyQueueCompleted, prevCramGuids: new Set(cramSeenGuids), prevCramDone: cramCompleted, prevOutcome: lastReviewOutcome };
      }

      if (sessionState.status === "active" || sessionState.status === "completed") {
        const sRes = MiniSession.recordCardAnswer(sessionState, { cardId: card.cardGuid, rating, nowMs });
        if (sRes.ok) sessionState = sRes.state;
      }

      lastReviewOutcome = outcome;
      if (!routerState.allowFsrsWrite) {
        cramSeenGuids.add(card.cardGuid || `idx_${idx}`);
        cramCompleted = cramSeenGuids.size >= cards.length;
        activeCardIndex = (idx + 1) % cards.length;
        answerRevealed = false; selectedChoice = null; lastError = null;
        return { ok: true, outcome, fsrsWritten: false, allDueCompleted: false, cramCompleted };
      }
      const q = queueOpts && typeof queueOpts === "object" ? queueOpts : {};
      let nextDueIdx = -1;
      const safeNow = typeof nowMs === "number" && Number.isFinite(nowMs) && nowMs > 0 ? nowMs : 0;
      if (SrsScheduler && safeNow > 0) {
        const q3 = SrsScheduler.computeThreeColorQueue(cards, reviewHistory, safeNow, tzOffsetMin, effOpts, deck.id, { extraNewQuota: q.extraNewQuota || 0, reviewAheadDays: q.reviewAheadDays || 0 });
        nextDueIdx = SrsScheduler.selectNextSrsCardIndex(cards, idx, safeNow, { allowNew: q3.newRemaining > 0, allowReview: q3.reviewRemaining > 0, reviewAheadDays: q.reviewAheadDays || 0 });
      }
      const allDueCompleted = Boolean(SrsScheduler && safeNow > 0 && nextDueIdx < 0);
      dailyQueueCompleted = allDueCompleted;
      activeCardIndex = nextDueIdx >= 0 ? nextDueIdx : (idx + 1) % cards.length;
      if (cards[activeCardIndex] && cards[activeCardIndex].cardGuid) deck.lastCardGuid = cards[activeCardIndex].cardGuid;
      answerRevealed = false; selectedChoice = null; lastError = null;
      return { ok: true, outcome, fsrsWritten: true, allDueCompleted };
    }

    function undoLastGrade() {
      if (!lastUndo) return { ok: false, error_code: "E_NOTHING_TO_UNDO" };
      const u = lastUndo; lastUndo = null;
      const deck = decks.find((d) => d.id === u.deckId);
      if (!deck || !deck.cards[u.idx]) return { ok: false, error_code: "E_DECK_NOT_FOUND" };
      deck.cards[u.idx] = u.prevCardCopy;
      u.mirrorCopies.forEach((m) => { if (m.deck && m.deck.cards[m.ci]) m.deck.cards[m.ci] = m.prev; });
      if (reviewHistory.length > u.prevHistLen) reviewHistory = reviewHistory.slice(0, u.prevHistLen);
      fsrsWriteCount = u.prevFsrsWrites; dailyQueueCompleted = u.prevDailyDone;
      cramSeenGuids = u.prevCramGuids; cramCompleted = u.prevCramDone; lastReviewOutcome = u.prevOutcome;
      activeDeckId = deck.id; activeCardIndex = u.idx; deck.lastCardGuid = u.prevCardCopy.cardGuid || ""; answerRevealed = false; selectedChoice = null;
      return { ok: true, cardGuid: u.prevCardCopy.cardGuid };
    }

    function syncDailyQueue(nowMs, tzOffsetMin, queueOpts) {
      const deck = _getActiveDeck();
      const cards = deck ? deck.cards : [];
      if (cards.length === 0 || !routerState.allowFsrsWrite || !SrsScheduler) { dailyQueueCompleted = false; return { ok: true, dailyQueueCompleted: false }; }
      const safeNow = typeof nowMs === "number" && Number.isFinite(nowMs) && nowMs > 0 ? nowMs : 0;
      if (safeNow <= 0) return { ok: true, dailyQueueCompleted };
      const q = queueOpts && typeof queueOpts === "object" ? queueOpts : {};
      const effOpts = _resolveDeckOpts(deck, q);
      const q3 = SrsScheduler.computeThreeColorQueue(cards, reviewHistory, safeNow, tzOffsetMin, effOpts, deck.id, { extraNewQuota: q.extraNewQuota || 0, reviewAheadDays: q.reviewAheadDays || 0 });
      const nextIdx = SrsScheduler.selectNextSrsCardIndex(cards, -1, safeNow, { allowNew: q3.newRemaining > 0, allowReview: q3.reviewRemaining > 0, reviewAheadDays: q.reviewAheadDays || 0, preferredGuid: deck.lastCardGuid || "" });
      dailyQueueCompleted = nextIdx < 0;
      if (nextIdx >= 0) { activeCardIndex = nextIdx; deck.lastCardGuid = cards[nextIdx].cardGuid || ""; answerRevealed = false; selectedChoice = null; }
      return { ok: true, dailyQueueCompleted, activeCardIndex };
    }

    function resetCramPass() { cramSeenGuids = new Set(); cramCompleted = false; activeCardIndex = 0; answerRevealed = false; selectedChoice = null; return { ok: true }; }

    function resetDeckProgress(deckId) {
      const target = deckId ? decks.find((d) => d.id === deckId) : _getActiveDeck();
      if (!target) return { ok: false, error_code: "E_DECK_NOT_FOUND" };
      const guids = new Set(target.cards.map((c) => (c && c.cardGuid ? c.cardGuid : "")).filter(Boolean));
      target.cards = target.cards.map((c) => ({ ...c, suspended: false, memory: { ...ZERO_MEM } }));
      delete target.lastCardGuid;
      decks.forEach((d) => { if (d.id !== target.id && d.source === "weak_focus") d.cards = d.cards.map((c) => (c && guids.has(c.cardGuid) ? { ...c, memory: { ...ZERO_MEM } } : c)); });
      const beforeLen = reviewHistory.length;
      reviewHistory = reviewHistory.filter((h) => h && (typeof h.deckId === "string" && h.deckId.length > 0 ? h.deckId !== target.id : !(h.cardGuid && guids.has(h.cardGuid))));
      if (target.id === activeDeckId) { activeCardIndex = 0; dailyQueueCompleted = false; cramSeenGuids = new Set(); cramCompleted = false; lastUndo = null; answerRevealed = false; selectedChoice = null; }
      return { ok: true, deckId: target.id, resetCards: target.cards.length, removedHistory: beforeLen - reviewHistory.length };
    }

    function resetAllStudyProgress() {
      let totalCards = 0;
      decks.forEach((d) => { if (!d || !Array.isArray(d.cards)) return; totalCards += d.cards.length; d.cards = d.cards.map((c) => ({ ...c, suspended: false, memory: { ...ZERO_MEM } })); delete d.lastCardGuid; });
      reviewHistory = []; fsrsWriteCount = 0; lastReviewOutcome = null; lastUndo = null;
      activeCardIndex = 0; dailyQueueCompleted = false; cramSeenGuids = new Set(); cramCompleted = false;
      answerRevealed = false; selectedChoice = null; sessionState = MiniSession.createIdleSession();
      return { ok: true, deckCount: decks.length, resetCards: totalCards };
    }

    function applyBacklogDecompression(nowMs, dailyCap, horizonDays) {
      if (!SrsScheduler || typeof SrsScheduler.planBacklogReschedule !== "function") return { ok: false, error_code: "E_NO_SCHEDULER", deferredCount: 0 };
      const res = SrsScheduler.planBacklogReschedule(decks, nowMs, dailyCap, horizonDays);
      if (!res.ok) return res;
      res.updates.forEach((u) => {
        const d = decks.find((x) => x.id === u.deckId);
        if (d && d.cards[u.ci]) d.cards[u.ci] = { ...d.cards[u.ci], memory: { ...d.cards[u.ci].memory, dueMs: u.targetDueMs } };
      });
      return { ok: true, totalOverdue: res.totalOverdue, todayCount: res.todayCount, deferredCount: res.deferredCount, horizonDays: res.horizonDays };
    }

    function buildDiagnostics(nowMs) {
      const wasmOk = Boolean(wasmCore && typeof wasmCore.isWasmLoaded === "function" && wasmCore.isWasmLoaded());
      const routerOk = RouteGuard.isValidMode(routerState.mode) && RouteGuard.ALL_KNOWN_ROUTES.includes(routerState.activeRoute);
      const gateOk = Boolean(gateState && gateState.challenge && Number.isInteger(gateState.challenge.expected));
      const sessionOk = Boolean(sessionState && typeof sessionState.status === "string");
      return Object.freeze({ schema: "braindeck.v2.diag.s2", fsrs6: wasmOk ? "ok" : "unavailable", router: routerOk ? "ok" : "error", parental_gate: gateOk ? "ok" : "error", session: sessionOk ? "ok" : "error", mode: routerState.mode, route: routerState.activeRoute, capabilities, timestampMs: typeof nowMs === "number" && Number.isFinite(nowMs) ? nowMs : 0 });
    }

    return Object.freeze({
      STORAGE_KEYS, getSnapshot, selectDeck, upsertDeck, addQuickCard, serializeLibraryState, hydrateLibraryState, mergeReviewHistory,
      serializeGateState, hydrateGateState, navigate, back, requestModeSwitch, submitParentGate, revokeParentGate,
      startMiniSession, tickMiniSession, pauseMiniSession, resumeMiniSession, hydratePersistedSession, serializeCurrentSession,
      revealAnswer, setCurrentCardFlag, setCardSuspended, updateDeckOptions, gradeCurrentCard, undoLastGrade, syncDailyQueue, resetCramPass, resetDeckProgress, resetAllStudyProgress, applyBacklogDecompression, buildDiagnostics,
    });
  }

  return Object.freeze({ STORAGE_KEYS, MODE_METADATA, DEFAULT_STARTER_CARDS, buildCapabilityManifest, createShellStore });
});

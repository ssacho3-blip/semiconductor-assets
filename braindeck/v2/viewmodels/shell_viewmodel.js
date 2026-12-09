// @ts-check
/* BrainDeck V2.8 — Pure MVVM 3-Mode Shell ViewModel (ZERO DOM, ZERO I/O, <= 450 LOC).
 * Orchestrates ClockPort + StudyPolicy + DayOutcome + MiniSession + SrsScheduler + RustWasmCore FSRS-6.
 */
(function (root, factory) {
  const isNode = typeof module === "object" && module.exports;
  const g = root || {};
  const api = factory({
    RouteGuard: isNode ? require("../domain/route_guard.js") : g.BrainDeckV2RouteGuard,
    ParentalGate: isNode ? require("../domain/parental_gate.js") : g.BrainDeckV2ParentalGate,
    MiniSession: isNode ? require("../domain/mini_session_fsm.js") : g.BrainDeckV2MiniSession,
    FsrsHelper: isNode ? require("./fsrs_preview_viewmodel.js") : g.BrainDeckV2FsrsPreviewVM,
    SrsScheduler: isNode ? require("../domain/srs_scheduler.js") : g.BrainDeckV2SrsScheduler,
    StudyPolicy: isNode ? require("../domain/study_policy.js") : g.BrainDeckV2StudyPolicy,
    DayOutcome: isNode ? require("../domain/day_outcome.js") : g.BrainDeckV2DayOutcome,
    Persistence: isNode ? require("./shell_persistence.js") : g.BrainDeckV2ShellPersistence,
  });
  if (isNode) module.exports = api;
  if (root) root.BrainDeckV2ShellViewModel = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (deps) {
  "use strict";

  const {
    RouteGuard, ParentalGate, MiniSession, FsrsHelper,
    SrsScheduler, StudyPolicy, DayOutcome, Persistence,
  } = deps;

  const STORAGE_KEYS = Object.freeze({
    MODE: "bd_v2_shell_mode", ACTIVE_SESSION: "bd_v2_active_session",
    CARDS_STATE: "bd_v2_cards_state", GATE_STATE: "bd_v2_gate_state", FEATURE_FLAG: "bd_v2_shell_enabled",
  });
  const MODE_METADATA = Persistence.MODE_METADATA;
  const DEFAULT_STARTER_CARDS = Persistence.DEFAULT_STARTER_CARDS;
  const buildCapabilityManifest = Persistence.buildCapabilityManifest;

  function createShellStore(options) {
    const opts = options && typeof options === "object" ? options : {};
    const initialMode = RouteGuard.isValidMode(opts.initialMode) ? opts.initialMode : "kids";
    const wasmCore = opts.wasmCore || null;
    const capabilities = buildCapabilityManifest(opts.platform || "web_pwa");
    const seedCards = Array.isArray(opts.cards) && opts.cards.length > 0
      ? Persistence.cloneCards(opts.cards) : Persistence.cloneCards(DEFAULT_STARTER_CARDS);
    const defaultClock = Object.freeze({
      wallMs: () => Date.now(),
      monoMs: () => (typeof globalThis.performance !== "undefined" && typeof globalThis.performance.now === "function"
        ? globalThis.performance.now() : 0),
      tzOffsetMin: () => new Date().getTimezoneOffset(),
    });
    const clock = opts.clock && typeof opts.clock === "object" ? opts.clock : defaultClock;

    let decks = [{ id: "starter", title: "기초 맛보기 (영어·한자·과학)", category: "기본", source: "starter", cards: seedCards }];
    let activeDeckId = "starter", reviewHistory = [], parentToken = null, activeCardIndex = 0;
    let globalPrefs = opts.initialPrefs && typeof opts.initialPrefs === "object" ? { ...opts.initialPrefs } : {};
    let dailyBonus = { day: "", byDeck: {} }, completedMissions = { day: "", ids: [] };
    let routerState = RouteGuard.createRouterState(initialMode);
    let gateState = ParentalGate.createGateState(opts.initialChallenge || 0);
    let sessionState = MiniSession.createIdleSession();
    let answerRevealed = false, selectedChoice = null, lastReviewOutcome = null, lastError = null;
    let fsrsWriteCount = 0, dailyQueueCompleted = false, cramSeenGuids = new Set(), cramCompleted = false, lastUndo = null;

    const _wallNow = (v) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : clock.wallMs());
    const _monoNow = (v) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : clock.monoMs());
    const _tzNow = (v) => (typeof v === "number" && Number.isFinite(v) ? v : clock.tzOffsetMin());
    const _todayKey = (w, tz) => (SrsScheduler ? String(SrsScheduler.studyDayIndex(w, tz, 4)) : "0");
    const _getActiveDeck = () => decks.find((d) => d.id === activeDeckId) || decks[0];

    function _getDeckBonus(deckId, w, tz) {
      const raw = dailyBonus.day === _todayKey(w, tz) && dailyBonus.byDeck && deckId ? dailyBonus.byDeck[deckId] : null;
      if (typeof raw === "number") return { extraNewQuota: Math.max(0, Math.floor(raw)), reviewAheadDays: 0 };
      if (!raw || typeof raw !== "object") return { extraNewQuota: 0, reviewAheadDays: 0 };
      return {
        extraNewQuota: Math.max(0, Math.floor(Number(raw.extraNewQuota) || 0)),
        reviewAheadDays: Math.min(7, Math.max(0, Math.floor(Number(raw.reviewAheadDays) || 0))),
      };
    }
    function _recordCompletedMission(missionId, w, tz) {
      if (!missionId) return;
      const tk = _todayKey(w, tz);
      if (completedMissions.day !== tk) completedMissions = { day: tk, ids: [] };
      if (!completedMissions.ids.includes(missionId)) completedMissions.ids.push(missionId);
    }
    function _resolvePolicy(deck, ctx) {
      return Persistence.resolvePolicyForDeck({
        mode: routerState.mode, allowFsrsWrite: routerState.allowFsrsWrite, deck, globalPrefs,
        dailyBonus: _getDeckBonus(deck ? deck.id : "", ctx.w, ctx.tz), legacyQueueOpts: ctx.q,
      });
    }
    function _captureUndo(info) {
      return {
        deckId: info.deckId, idx: info.idx, prevCardCopy: info.prevCardCopy, mirrorCopies: info.mirrorCopies,
        prevHistLen: reviewHistory.length, prevFsrsWrites: fsrsWriteCount, prevDailyDone: dailyQueueCompleted,
        prevCramGuids: new Set(cramSeenGuids), prevCramDone: cramCompleted, prevOutcome: lastReviewOutcome,
      };
    }
    function _resetViewCursor() {
      activeCardIndex = 0; dailyQueueCompleted = false; cramSeenGuids = new Set(); cramCompleted = false;
      lastUndo = null; answerRevealed = false; selectedChoice = null;
    }

    function _syncQueue(ctx) {
      const deck = _getActiveDeck();
      const cards = deck ? deck.cards : [];
      if (cards.length === 0 || !routerState.allowFsrsWrite || !SrsScheduler) {
        dailyQueueCompleted = false;
        return { ok: true, dailyQueueCompleted: false };
      }
      if (ctx.w <= 0) return { ok: true, dailyQueueCompleted };
      const policy = _resolvePolicy(deck, ctx);
      const q3 = SrsScheduler.computeThreeColorQueue(
        cards, reviewHistory, ctx.w, ctx.tz, policy, deck.id,
        { extraNewQuota: policy.extraNewQuota, reviewAheadDays: policy.reviewAheadDays }
      );
      const nextIdx = SrsScheduler.selectNextSrsCardIndex(cards, -1, ctx.w, {
        allowNew: q3.newRemaining > 0, allowReview: q3.reviewRemaining > 0,
        reviewAheadDays: policy.reviewAheadDays, preferredGuid: deck.lastCardGuid || "",
      });
      dailyQueueCompleted = nextIdx < 0;
      if (nextIdx >= 0) {
        activeCardIndex = nextIdx;
        deck.lastCardGuid = cards[nextIdx].cardGuid || "";
        answerRevealed = false; selectedChoice = null;
      }
      return { ok: true, dailyQueueCompleted, activeCardIndex };
    }

    function _gradeCard(rating, ctx) {
      const deck = _getActiveDeck();
      const cards = deck ? deck.cards : [];
      if (cards.length === 0) return { ok: false, error_code: "E_NO_CARDS" };
      const idx = activeCardIndex % cards.length;
      const card = cards[idx];
      const prevCardCopy = { ...card, memory: { ...card.memory } };
      const mirrorCopies = [];
      const wasNew = !card.memory || card.memory.state === "new" || (Number(card.memory.reps) || 0) <= 0;
      const policy = _resolvePolicy(deck, ctx);
      let outcome = null;

      if (routerState.allowFsrsWrite) {
        if (!wasmCore || typeof wasmCore.stepFsrs6Wasm !== "function" || !wasmCore.isWasmLoaded()) {
          lastError = "E_WASM_NOT_LOADED";
          return { ok: false, error_code: "E_WASM_NOT_LOADED" };
        }
        const timing = FsrsHelper
          ? FsrsHelper.computeElapsedAndSameDay(card.memory, ctx.w, ctx.tz) : { elapsedDays: 0, sameDay: false };
        outcome = wasmCore.stepFsrs6Wasm(card.memory, rating, timing.elapsedDays, policy.desiredRetention, timing.sameDay);
        if (!outcome) { lastError = "E_FSRS_STEP_FAILED"; return { ok: false, error_code: "E_FSRS_STEP_FAILED" }; }
        let nextMem = { ...outcome.memory };
        let wasGraduated = rating >= 2;
        if (SrsScheduler && ctx.w > 0) {
          const sched = SrsScheduler.computeNextCardSchedule(
            card.memory, outcome, rating, ctx.w, policy, card.cardGuid || `idx_${idx}`
          );
          nextMem = sched && sched.memory ? sched.memory : { ...outcome.memory, lastReviewMs: ctx.w };
          wasGraduated = Boolean(sched && sched.graduated);
        }
        cards[idx] = { ...card, memory: nextMem };
        const copies = Persistence.mirrorCardMemory({ decks, activeDeckId: deck.id, cardGuid: card.cardGuid, nextMem });
        copies.forEach((cp) => mirrorCopies.push(cp));
        lastUndo = _captureUndo({ deckId: deck.id, idx, prevCardCopy, mirrorCopies });
        fsrsWriteCount += 1;
        reviewHistory.push({ deckId: deck.id, cardGuid: card.cardGuid, rating, wasNew, graduated: wasGraduated, ts: ctx.w });
        if (reviewHistory.length > Persistence.MAX_REVIEW_HISTORY) {
          reviewHistory = reviewHistory.slice(-Persistence.MAX_REVIEW_HISTORY);
        }
      } else {
        outcome = { rating, engine: "cram-readonly", scheduled_label: "벼락치기(스케줄 무변경)" };
        lastUndo = _captureUndo({ deckId: deck.id, idx, prevCardCopy, mirrorCopies });
      }

      if (sessionState.status === "active" || sessionState.status === "completed") {
        const sRes = MiniSession.recordCardAnswer(sessionState, { cardId: card.cardGuid, rating });
        if (sRes.ok) sessionState = sRes.state;
        const mPreset = sessionState.missionId ? StudyPolicy.findMission(sessionState.missionId) : null;
        if (mPreset && sessionState.completedCards >= mPreset.targetCards) _recordCompletedMission(mPreset.id, ctx.w, ctx.tz);
      }

      lastReviewOutcome = outcome;
      if (!routerState.allowFsrsWrite) {
        cramSeenGuids.add(card.cardGuid || `idx_${idx}`);
        cramCompleted = cramSeenGuids.size >= cards.length;
        activeCardIndex = (idx + 1) % cards.length;
        answerRevealed = false; selectedChoice = null; lastError = null;
        return { ok: true, outcome, fsrsWritten: false, allDueCompleted: false, cramCompleted };
      }

      let nextDueIdx = -1;
      if (SrsScheduler && ctx.w > 0) {
        const q3 = SrsScheduler.computeThreeColorQueue(
          cards, reviewHistory, ctx.w, ctx.tz, policy, deck.id,
          { extraNewQuota: policy.extraNewQuota, reviewAheadDays: policy.reviewAheadDays }
        );
        nextDueIdx = SrsScheduler.selectNextSrsCardIndex(cards, idx, ctx.w, {
          allowNew: q3.newRemaining > 0, allowReview: q3.reviewRemaining > 0, reviewAheadDays: policy.reviewAheadDays,
        });
      }
      const allDueCompleted = Boolean(SrsScheduler && ctx.w > 0 && nextDueIdx < 0);
      dailyQueueCompleted = allDueCompleted;
      activeCardIndex = nextDueIdx >= 0 ? nextDueIdx : (idx + 1) % cards.length;
      if (cards[activeCardIndex] && cards[activeCardIndex].cardGuid) deck.lastCardGuid = cards[activeCardIndex].cardGuid;
      answerRevealed = false; selectedChoice = null; lastError = null;
      return { ok: true, outcome, fsrsWritten: true, allDueCompleted };
    }

    function getSnapshot(overrideWallMs) {
      const w = typeof overrideWallMs === "number" && Number.isFinite(overrideWallMs) ? overrideWallMs : clock.wallMs();
      const tz = clock.tzOffsetMin();
      const modeMeta = MODE_METADATA[routerState.mode] || MODE_METADATA.kids;
      const activeDeck = _getActiveDeck();
      const cards = activeDeck ? activeDeck.cards : [];
      const cardPos = cards.length > 0 ? activeCardIndex % cards.length : 0;
      const lockInfo = ParentalGate.isGateLocked(gateState, w);
      const progressPct = sessionState.plannedMs > 0
        ? Math.min(100, Math.round((sessionState.activeElapsedMs / sessionState.plannedMs) * 100)) : 0;
      const resolvedPolicy = _resolvePolicy(activeDeck, { w, tz, q: null });
      const tk = _todayKey(w, tz);
      const dayOutcome = DayOutcome.computeDayOutcome({
        cards, deckId: activeDeck ? activeDeck.id : "", reviewHistory, policy: resolvedPolicy,
        sessionState, completedMissionIdsToday: completedMissions.day === tk ? completedMissions.ids : [],
        wallNowMs: w, tzOffsetMin: tz, cramSeenCount: cramSeenGuids.size,
      });
      return Object.freeze({
        mode: routerState.mode, modeMeta, route: routerState.activeRoute,
        backstackDepth: (routerState.backstacks[routerState.mode] || []).length,
        allowFsrsWrite: routerState.allowFsrsWrite, parentUnlocked: RouteGuard.isParentTokenValid(parentToken, w),
        gateChallengePrompt: gateState.challenge.prompt, gateLocked: lockInfo.locked,
        gateLockRemainingMs: lockInfo.remainingMs, gateFailedAttempts: gateState.failedAttempts,
        session: sessionState, sessionClock: MiniSession.formatRemainingClock(sessionState.remainingMs),
        sessionProgressPct: progressPct, decks, globalPrefs: Object.freeze({ ...globalPrefs }),
        activeDeckId: activeDeck ? activeDeck.id : "", activeDeckTitle: activeDeck ? activeDeck.title : "",
        activeDeckOptions: activeDeck && activeDeck.options ? activeDeck.options : null,
        resolvedPolicy, dayOutcome, cardIndex: cardPos, totalCards: cards.length,
        currentCard: cards.length > 0 ? cards[cardPos] : null,
        dailyQueueCompleted, cramReviewedCount: cramSeenGuids.size, cramCompleted,
        canUndo: Boolean(lastUndo), answerRevealed, selectedChoice,
        reviewHistory, lastReviewOutcome, fsrsWriteCount, lastError, capabilities,
      });
    }

    function dispatch(command) {
      const cmd = command && typeof command === "object" ? command : {};
      const type = String(cmd.type || "");
      const w = _wallNow(cmd.wallMs);
      const m = _monoNow(cmd.monoMs);
      const tz = _tzNow(cmd.tzOffsetMin);
      const ctx = { w, tz, q: cmd.queueOpts || null };

      if (type === "NAV/GO" || type === "NAV/BACK" || type === "MODE/SWITCH") {
        const res = type === "NAV/GO"
          ? RouteGuard.navigateRoute(routerState, cmd.route, { nowMs: w, entryKind: cmd.entryKind || "nav", parentGateToken: parentToken })
          : type === "NAV/BACK"
            ? RouteGuard.popBackstack(routerState, { nowMs: w, parentGateToken: parentToken })
            : RouteGuard.switchMode(routerState, cmd.targetMode, { nowMs: w, parentGateToken: parentToken });
        routerState = res.state; lastError = res.ok ? null : res.error_code;
        if (res.ok) _syncQueue(ctx);
        return res;
      }
      if (type === "GATE/SUBMIT") {
        const res = ParentalGate.verifyParentalAnswer(gateState, cmd.rawInput, w, { tokenTtlMs: cmd.tokenTtlMs });
        gateState = res.state;
        if (res.ok) { parentToken = res.token; lastError = null; } else { lastError = res.error_code; }
        return res;
      }
      if (type === "GATE/REVOKE") { parentToken = null; return { ok: true }; }
      if (type === "DECK/SELECT") {
        const prev = _getActiveDeck();
        if (prev && prev.cards.length > 0 && prev.cards[activeCardIndex % prev.cards.length]) {
          prev.lastCardGuid = prev.cards[activeCardIndex % prev.cards.length].cardGuid || "";
        }
        const found = decks.find((d) => d.id === cmd.deckId);
        if (!found) return { ok: false, error_code: "E_DECK_NOT_FOUND" };
        activeDeckId = found.id; _resetViewCursor();
        if (w > 0) _syncQueue(ctx);
        return { ok: true, deckId: found.id };
      }
      if (type === "DECK/UPSERT") {
        const res = Persistence.upsertDeckInList(decks, cmd.deck);
        if (res.ok && cmd.activate !== false) {
          activeDeckId = res.deckId; activeCardIndex = 0; dailyQueueCompleted = false; answerRevealed = false; selectedChoice = null;
          if (w > 0) _syncQueue(ctx);
        }
        return res;
      }
      if (type === "DECK/PATCH_OVERRIDES" || type === "DECK/RESET_OVERRIDES") {
        const target = cmd.deckId ? decks.find((d) => d.id === cmd.deckId) : _getActiveDeck();
        if (!target) return { ok: false, error_code: "E_DECK_NOT_FOUND" };
        const nextSp = type === "DECK/RESET_OVERRIDES" ? undefined : StudyPolicy.sanitizeSparseDeckOverrides(cmd.patch, target.options);
        if (nextSp) target.options = nextSp; else delete target.options;
        if (target.id === activeDeckId && w > 0) _syncQueue(ctx);
        return { ok: true, deckId: target.id, options: target.options || null };
      }
      if (type === "PREFS/UPDATE_GLOBAL") {
        globalPrefs = { ...globalPrefs, ...(cmd.patch && typeof cmd.patch === "object" ? cmd.patch : {}) };
        if (w > 0) _syncQueue(ctx);
        return { ok: true, globalPrefs };
      }
      if (type === "BONUS/APPLY_TODAY") {
        const did = cmd.deckId || activeDeckId;
        const tk = _todayKey(w, tz);
        if (dailyBonus.day !== tk) dailyBonus = { day: tk, byDeck: {} };
        const cur = _getDeckBonus(did, w, tz);
        const dNew = Number.isFinite(Number(cmd.addNewQuota)) ? Math.max(0, Math.floor(Number(cmd.addNewQuota))) : 0;
        const dAhead = Number.isFinite(Number(cmd.addReviewAheadDays)) ? Math.max(0, Math.floor(Number(cmd.addReviewAheadDays))) : 0;
        dailyBonus.byDeck[did] = { extraNewQuota: cur.extraNewQuota + dNew, reviewAheadDays: Math.min(7, cur.reviewAheadDays + dAhead) };
        if (w > 0) _syncQueue(ctx);
        return { ok: true, deckId: did, bonus: dailyBonus.byDeck[did] };
      }
      if (type === "STUDY/REVEAL_ANSWER") {
        if (typeof cmd.choiceText === "string") selectedChoice = cmd.choiceText;
        answerRevealed = true;
        return { ok: true };
      }
      if (type === "STUDY/GRADE_CARD") return _gradeCard(Number(cmd.rating) || 3, ctx);
      if (type === "STUDY/UNDO_GRADE") {
        if (!lastUndo) return { ok: false, error_code: "E_NOTHING_TO_UNDO" };
        const u = lastUndo; lastUndo = null;
        const deck = decks.find((d) => d.id === u.deckId);
        if (!deck || !deck.cards[u.idx]) return { ok: false, error_code: "E_DECK_NOT_FOUND" };
        deck.cards[u.idx] = u.prevCardCopy;
        u.mirrorCopies.forEach((mc) => { if (mc.deck && mc.deck.cards[mc.ci]) mc.deck.cards[mc.ci] = mc.prev; });
        if (reviewHistory.length > u.prevHistLen) reviewHistory = reviewHistory.slice(0, u.prevHistLen);
        fsrsWriteCount = u.prevFsrsWrites; dailyQueueCompleted = u.prevDailyDone; cramSeenGuids = u.prevCramGuids;
        cramCompleted = u.prevCramDone; lastReviewOutcome = u.prevOutcome; activeDeckId = deck.id; activeCardIndex = u.idx;
        deck.lastCardGuid = u.prevCardCopy.cardGuid || ""; answerRevealed = false; selectedChoice = null;
        return { ok: true, cardGuid: u.prevCardCopy.cardGuid };
      }
      if (type === "STUDY/RESET_CRAM") { _resetViewCursor(); return { ok: true }; }
      if (type === "CARD/ADD_QUICK") {
        const res = Persistence.addQuickCardToDeck(_getActiveDeck(), { front: cmd.front, back: cmd.back, hint: cmd.hint, wallMs: w });
        if (res.ok) { activeCardIndex = res.newIndex; answerRevealed = false; selectedChoice = null; }
        return res;
      }
      if (type === "CARD/SET_FLAG") {
        if (!Number.isInteger(cmd.flag) || cmd.flag < 0 || cmd.flag > 7) return { ok: false, error_code: "E_INVALID_FLAG" };
        const deck = _getActiveDeck();
        if (!deck || deck.cards.length === 0) return { ok: false, error_code: "E_NO_CARDS" };
        const ci = activeCardIndex % deck.cards.length;
        deck.cards[ci] = { ...deck.cards[ci], flag: cmd.flag };
        return { ok: true, flag: cmd.flag };
      }
      if (type === "CARD/SET_SUSPENDED") {
        const deck = _getActiveDeck();
        const ci = deck && cmd.cardGuid ? deck.cards.findIndex((c) => c && c.cardGuid === cmd.cardGuid) : -1;
        if (ci < 0) return { ok: false, error_code: "E_CARD_NOT_FOUND" };
        deck.cards[ci] = { ...deck.cards[ci], suspended: Boolean(cmd.suspended) };
        if (w > 0) _syncQueue(ctx);
        return { ok: true, cardGuid: cmd.cardGuid, suspended: Boolean(cmd.suspended) };
      }
      if (type === "SESSION/START") {
        const preset = cmd.missionId ? StudyPolicy.findMission(cmd.missionId) : null;
        const res = MiniSession.startSession(sessionState, {
          mode: routerState.mode, deckId: cmd.deckId || activeDeckId || "starter",
          missionId: preset ? preset.id : (cmd.missionId || null), durationMs: preset ? preset.durationMs : cmd.durationMs,
          nowMs: w, monotonicNowMs: m, replaceActive: Boolean(cmd.replaceActive),
        });
        sessionState = res.state; lastError = res.ok ? null : res.error_code;
        return res;
      }
      if (type === "SESSION/TICK") {
        if (sessionState.status === "idle") return { ok: true, state: sessionState };
        const res = MiniSession.tickSession(sessionState, m);
        sessionState = res.state;
        if (res.completedNow && sessionState.missionId) _recordCompletedMission(sessionState.missionId, w, tz);
        return res;
      }
      if (type === "SESSION/PAUSE" || type === "SESSION/RESUME" || type === "SESSION/REANCHOR") {
        const res = type === "SESSION/PAUSE" ? MiniSession.pauseSession(sessionState, m)
          : type === "SESSION/RESUME" ? MiniSession.resumeSession(sessionState, w, m) : MiniSession.reanchorClock(sessionState, m);
        sessionState = res.state; lastError = res.ok ? null : res.error_code;
        return res;
      }
      if (type === "SESSION/DISMISS_CELEBRATION") {
        sessionState = MiniSession.dismissCelebration(sessionState).state;
        return { ok: true, state: sessionState };
      }
      if (type === "PROGRESS/RESET_DECK") {
        const target = cmd.deckId ? decks.find((d) => d.id === cmd.deckId) : _getActiveDeck();
        if (!target) return { ok: false, error_code: "E_DECK_NOT_FOUND" };
        const res = Persistence.resetDeckProgressInPlace(decks, reviewHistory, target);
        reviewHistory = res.nextHistory;
        if (dailyBonus.byDeck && dailyBonus.byDeck[target.id]) delete dailyBonus.byDeck[target.id];
        if (target.id === activeDeckId) _resetViewCursor();
        return { ok: true, deckId: target.id, resetCards: res.resetCards, removedHistory: res.removedHistory };
      }
      if (type === "PROGRESS/RESET_ALL") {
        const totalCards = Persistence.resetAllDecksInPlace(decks);
        reviewHistory = []; fsrsWriteCount = 0; lastReviewOutcome = null;
        dailyBonus = { day: "", byDeck: {} }; completedMissions = { day: "", ids: [] };
        _resetViewCursor(); sessionState = MiniSession.createIdleSession();
        return { ok: true, deckCount: decks.length, resetCards: totalCards };
      }
      if (type === "BACKLOG/DECOMPRESS") {
        const res = SrsScheduler.planBacklogReschedule(decks, w, cmd.dailyCap, cmd.horizonDays);
        if (!res.ok) return res;
        res.updates.forEach((u) => {
          const d = decks.find((x) => x.id === u.deckId);
          if (d && d.cards[u.ci]) d.cards[u.ci] = { ...d.cards[u.ci], memory: { ...d.cards[u.ci].memory, dueMs: u.targetDueMs } };
        });
        _syncQueue(ctx);
        const { totalOverdue, todayCount, deferredCount, horizonDays } = res;
        return { ok: true, totalOverdue, todayCount, deferredCount, horizonDays };
      }
      if (type === "QUEUE/SYNC") return _syncQueue(ctx);
      return { ok: false, error_code: "E_UNKNOWN_COMMAND" };
    }

    const serializeLibraryState = () => Persistence.serializeLibraryPayload({
      activeDeckId, decks, reviewHistory, globalPrefs, dailyBonus, completedMissions,
    });
    function hydrateLibraryState(rawJson) {
      const hyd = Persistence.hydrateLibraryPayload(rawJson, clock.tzOffsetMin());
      if (!hyd.ok) return { ok: false };
      decks = hyd.decks; activeDeckId = hyd.activeDeckId; reviewHistory = hyd.reviewHistory;
      if (hyd.globalPrefs) globalPrefs = { ...globalPrefs, ...hyd.globalPrefs };
      if (hyd.dailyBonus) dailyBonus = hyd.dailyBonus;
      if (hyd.completedMissions) completedMissions = hyd.completedMissions;
      return { ok: true, deckCount: hyd.deckCount };
    }
    const mergeReviewHistory = (entries) => {
      const res = Persistence.mergeReviewHistoryEntries(reviewHistory, entries);
      reviewHistory = res.history; return res.added;
    };
    const serializeGateState = () => (ParentalGate.serializeGateState ? ParentalGate.serializeGateState(gateState) : "");
    const hydrateGateState = (raw, t) => (ParentalGate.hydrateGateState ? (gateState = ParentalGate.hydrateGateState(raw, t)) : gateState);
    const hydratePersistedSession = (rawJson, wallNowMs, monotonicNowMs) => {
      const res = MiniSession.hydrateSession(rawJson, wallNowMs, monotonicNowMs);
      sessionState = res.state; lastError = res.ok ? null : res.error_code;
      return res;
    };
    const serializeCurrentSession = () => MiniSession.serializeSession(sessionState);
    function buildDiagnostics(nowMs) {
      const wasmOk = Boolean(wasmCore && typeof wasmCore.isWasmLoaded === "function" && wasmCore.isWasmLoaded());
      const routerOk = RouteGuard.isValidMode(routerState.mode) && RouteGuard.ALL_KNOWN_ROUTES.includes(routerState.activeRoute);
      const gateOk = Boolean(gateState && gateState.challenge && Number.isInteger(gateState.challenge.expected));
      return Object.freeze({
        schema: "braindeck.v2.diag.s2", fsrs6: wasmOk ? "ok" : "unavailable", router: routerOk ? "ok" : "error",
        parental_gate: gateOk ? "ok" : "error", session: typeof sessionState.status === "string" ? "ok" : "error",
        policy: StudyPolicy && DayOutcome ? "ok" : "E_MISSING_V28_MODULE", mode: routerState.mode,
        route: routerState.activeRoute, capabilities, timestampMs: Number.isFinite(nowMs) ? nowMs : 0,
      });
    }

    return Object.freeze({
      STORAGE_KEYS, getSnapshot, dispatch, serializeLibraryState, hydrateLibraryState, mergeReviewHistory,
      serializeGateState, hydrateGateState, hydratePersistedSession, serializeCurrentSession, buildDiagnostics,
      ...Persistence.buildLegacyStoreAdapters(dispatch),
    });
  }

  return Object.freeze({ STORAGE_KEYS, MODE_METADATA, DEFAULT_STARTER_CARDS, buildCapabilityManifest, createShellStore });
});

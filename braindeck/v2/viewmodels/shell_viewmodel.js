/* BrainDeck V2 Stage S2 — Pure MVVM 3-Mode Shell ViewModel (ZERO DOM, ZERO Fabricated Status).
 * Orchestrates RouteGuard + ParentalGate + MiniSessionFsm + RustWasmCore FSRS-6/5 + Capability Manifest.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    const rg = require("../domain/route_guard.js");
    const pg = require("../domain/parental_gate.js");
    const ms = require("../domain/mini_session_fsm.js");
    module.exports = factory(rg, pg, ms);
  } else {
    root.BrainDeckV2ShellViewModel = factory(
      root.BrainDeckV2RouteGuard,
      root.BrainDeckV2ParentalGate,
      root.BrainDeckV2MiniSession
    );
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (RouteGuard, ParentalGate, MiniSession) {
  "use strict";

  const STORAGE_KEYS = Object.freeze({
    MODE: "bd_v2_shell_mode",
    ACTIVE_SESSION: "bd_v2_active_session",
    CARDS_STATE: "bd_v2_cards_state",
    FEATURE_FLAG: "bd_v2_shell_enabled",
  });

  const MODE_METADATA = Object.freeze({
    kids: Object.freeze({
      id: "kids",
      label: "어린이",
      subtitle: "초등 집중 암기",
      accentToken: "kids",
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
      showRawFsrs: false,
      showSettingsChrome: false,
    }),
    student: Object.freeze({
      id: "student",
      label: "중고등",
      subtitle: "내신 · 수능 집중",
      accentToken: "student",
      ratingButtons: Object.freeze([
        { rating: 1, label: "다시", keyHint: "1" },
        { rating: 2, label: "어려움", keyHint: "2" },
        { rating: 3, label: "알맞음", keyHint: "3" },
        { rating: 4, label: "쉬움", keyHint: "4" },
      ]),
      navItems: Object.freeze([
        { route: "/student/home", label: "홈" },
        { route: "/student/review", label: "복습" },
        { route: "/student/cram", label: "벼락치기" },
        { route: "/student/print", label: "프린트" },
        { route: "/student/stats", label: "통계" },
      ]),
      showRawFsrs: false,
      showSettingsChrome: false,
    }),
    pro: Object.freeze({
      id: "pro",
      label: "성인·프로",
      subtitle: "자격증 · 어학 · FSRS",
      accentToken: "pro",
      ratingButtons: Object.freeze([
        { rating: 1, label: "Again", keyHint: "1" },
        { rating: 2, label: "Hard", keyHint: "2" },
        { rating: 3, label: "Good", keyHint: "3" },
        { rating: 4, label: "Easy", keyHint: "4" },
      ]),
      navItems: Object.freeze([
        { route: "/pro/home", label: "개요" },
        { route: "/pro/review", label: "복습" },
        { route: "/pro/print", label: "프린트" },
        { route: "/pro/store", label: "팩 스토어" },
        { route: "/pro/stats", label: "지표" },
        { route: "/pro/settings", label: "설정" },
      ]),
      showRawFsrs: true,
      showSettingsChrome: true,
    }),
  });

  const DEFAULT_STARTER_CARDS = Object.freeze([
    Object.freeze({
      cardGuid: "card_s2_starter_01",
      front: "photosynthesis",
      back: "광합성 — 빛 에너지를 화학 에너지로 전환하는 과정",
      hint: "photo(빛) + synthesis(합성)",
      choices: Object.freeze(["광합성", "삼투압", "증산 작용", "세포 호흡"]),
      correctChoice: "광합성",
      memory: Object.freeze({ state: "new", stability: 0, difficulty: 0, reps: 0, lapses: 0 }),
    }),
    Object.freeze({
      cardGuid: "card_s2_starter_02",
      front: "學 (배울 학)",
      back: "배울 학 · 16획 · 부수 子(아들 자)",
      hint: "학교(學校) · 학습(學習)",
      choices: Object.freeze(["배울 학", "가르칠 교", "글 서", "생각 사"]),
      correctChoice: "배울 학",
      memory: Object.freeze({ state: "new", stability: 0, difficulty: 0, reps: 0, lapses: 0 }),
    }),
    Object.freeze({
      cardGuid: "card_s2_starter_03",
      front: "inertia",
      back: "관성 — 외부 힘이 없으면 운동 상태를 유지하려는 성질",
      hint: "뉴턴 제1운동법칙",
      choices: Object.freeze(["관성", "마찰력", "탄성", "부력"]),
      correctChoice: "관성",
      memory: Object.freeze({ state: "new", stability: 0, difficulty: 0, reps: 0, lapses: 0 }),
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

  function createShellStore(options) {
    const opts = options && typeof options === "object" ? options : {};
    const initialMode = RouteGuard.isValidMode(opts.initialMode) ? opts.initialMode : "kids";
    const wasmCore = opts.wasmCore || null;
    const platform = opts.platform || "web_pwa";
    const capabilities = buildCapabilityManifest(platform);
    const cards = Array.isArray(opts.cards) && opts.cards.length > 0 ? opts.cards.map((c) => ({ ...c, memory: { ...c.memory } })) : DEFAULT_STARTER_CARDS.map((c) => ({ ...c, memory: { ...c.memory } }));

    let routerState = RouteGuard.createRouterState(initialMode);
    let gateState = ParentalGate.createGateState(opts.initialChallenge || 0);
    let sessionState = MiniSession.createIdleSession();
    let parentToken = null;
    let activeCardIndex = 0;
    let answerRevealed = false;
    let lastReviewOutcome = null;
    let lastError = null;
    let fsrsWriteCount = 0;

    function getSnapshot(nowMs) {
      const safeNow = typeof nowMs === "number" && Number.isFinite(nowMs) ? nowMs : 0;
      const modeMeta = MODE_METADATA[routerState.mode] || MODE_METADATA.kids;
      const tokenValid = RouteGuard.isParentTokenValid(parentToken, safeNow);
      const lockInfo = ParentalGate.isGateLocked(gateState, safeNow);
      const currentCard = cards.length > 0 ? cards[activeCardIndex % cards.length] : null;
      const progressPct =
        sessionState.plannedMs > 0
          ? Math.min(100, Math.round((sessionState.activeElapsedMs / sessionState.plannedMs) * 100))
          : 0;
      return Object.freeze({
        mode: routerState.mode,
        modeMeta,
        route: routerState.activeRoute,
        backstackDepth: (routerState.backstacks[routerState.mode] || []).length,
        allowFsrsWrite: routerState.allowFsrsWrite,
        parentUnlocked: tokenValid,
        gateChallengePrompt: gateState.challenge.prompt,
        gateLocked: lockInfo.locked,
        gateLockRemainingMs: lockInfo.remainingMs,
        gateFailedAttempts: gateState.failedAttempts,
        session: sessionState,
        sessionClock: MiniSession.formatRemainingClock(sessionState.remainingMs),
        sessionProgressPct: progressPct,
        totalCards: cards.length,
        currentCard,
        answerRevealed,
        lastReviewOutcome,
        fsrsWriteCount,
        lastError,
        capabilities,
      });
    }

    function navigate(route, nowMs, entryKind) {
      const res = RouteGuard.navigateRoute(routerState, route, {
        nowMs,
        entryKind: entryKind || "nav",
        parentGateToken: parentToken,
      });
      routerState = res.state;
      lastError = res.ok ? null : res.error_code;
      return res;
    }

    function back(nowMs) {
      const res = RouteGuard.popBackstack(routerState, { nowMs, parentGateToken: parentToken });
      routerState = res.state;
      lastError = res.ok ? null : res.error_code;
      return res;
    }

    function requestModeSwitch(targetMode, nowMs) {
      const res = RouteGuard.switchMode(routerState, targetMode, { nowMs, parentGateToken: parentToken });
      routerState = res.state;
      lastError = res.ok ? null : res.error_code;
      return res;
    }

    function submitParentGate(rawInput, nowMs, tokenTtlMs) {
      const res = ParentalGate.verifyParentalAnswer(gateState, rawInput, nowMs, { tokenTtlMs });
      gateState = res.state;
      if (res.ok) {
        parentToken = res.token;
        lastError = null;
      } else {
        lastError = res.error_code;
      }
      return res;
    }

    function revokeParentGate() {
      parentToken = null;
    }

    function startMiniSession(durationMs, nowMs, deckId, monotonicNowMs) {
      const res = MiniSession.startSession(sessionState, {
        mode: routerState.mode,
        deckId: deckId || "starter",
        durationMs,
        nowMs,
        monotonicNowMs,
      });
      sessionState = res.state;
      lastError = res.ok ? null : res.error_code;
      return res;
    }

    function tickMiniSession(monotonicNowMs) {
      if (sessionState.status === "idle") return { ok: true, state: sessionState };
      const res = MiniSession.tickSession(sessionState, monotonicNowMs);
      sessionState = res.state;
      return res;
    }

    function pauseMiniSession(monotonicNowMs) {
      const res = MiniSession.pauseSession(sessionState, monotonicNowMs);
      sessionState = res.state;
      lastError = res.ok ? null : res.error_code;
      return res;
    }

    function resumeMiniSession(wallNowMs, monotonicNowMs) {
      const res = MiniSession.resumeSession(sessionState, wallNowMs, monotonicNowMs);
      sessionState = res.state;
      lastError = res.ok ? null : res.error_code;
      return res;
    }

    function hydratePersistedSession(rawJson, wallNowMs, monotonicNowMs) {
      const res = MiniSession.hydrateSession(rawJson, wallNowMs, monotonicNowMs);
      sessionState = res.state;
      lastError = res.ok ? null : res.error_code;
      return res;
    }

    function serializeCurrentSession() {
      return MiniSession.serializeSession(sessionState);
    }

    function revealAnswer() {
      answerRevealed = true;
    }

    function gradeCurrentCard(rating, nowMs) {
      if (cards.length === 0) return { ok: false, error_code: "E_NO_CARDS" };
      const idx = activeCardIndex % cards.length;
      const card = cards[idx];
      let outcome = null;

      // Invariant I4: Cram route NEVER writes to FSRS memory schedule (`allowFsrsWrite === false`).
      if (routerState.allowFsrsWrite) {
        if (!wasmCore || typeof wasmCore.stepFsrs6Wasm !== "function" || !wasmCore.isWasmLoaded()) {
          lastError = "E_WASM_NOT_LOADED";
          return { ok: false, error_code: "E_WASM_NOT_LOADED" };
        }
        outcome = wasmCore.stepFsrs6Wasm(card.memory, rating, 0, 0.9, false);
        if (!outcome) {
          lastError = "E_FSRS_STEP_FAILED";
          return { ok: false, error_code: "E_FSRS_STEP_FAILED" };
        }
        cards[idx] = { ...card, memory: { ...outcome.memory } };
        fsrsWriteCount += 1;
      } else {
        outcome = { rating, engine: "cram-readonly", scheduled_label: "벼락치기(스케줄 무변경)" };
      }

      if (sessionState.status === "active" || sessionState.status === "completed") {
        const sRes = MiniSession.recordCardAnswer(sessionState, { cardId: card.cardGuid, rating, nowMs });
        if (sRes.ok) sessionState = sRes.state;
      }

      lastReviewOutcome = outcome;
      activeCardIndex = (idx + 1) % cards.length;
      answerRevealed = false;
      lastError = null;
      return { ok: true, outcome, fsrsWritten: routerState.allowFsrsWrite };
    }

    function buildDiagnostics(nowMs) {
      const wasmOk = Boolean(wasmCore && typeof wasmCore.isWasmLoaded === "function" && wasmCore.isWasmLoaded());
      const routerOk = RouteGuard.isValidMode(routerState.mode) && RouteGuard.ALL_KNOWN_ROUTES.includes(routerState.activeRoute);
      const gateOk = Boolean(gateState && gateState.challenge && Number.isInteger(gateState.challenge.expected));
      const sessionOk = Boolean(sessionState && typeof sessionState.status === "string");
      return Object.freeze({
        schema: "braindeck.v2.diag.s2",
        fsrs6: wasmOk ? "ok" : "unavailable",
        router: routerOk ? "ok" : "error",
        parental_gate: gateOk ? "ok" : "error",
        session: sessionOk ? "ok" : "error",
        mode: routerState.mode,
        route: routerState.activeRoute,
        capabilities,
        timestampMs: typeof nowMs === "number" && Number.isFinite(nowMs) ? nowMs : 0,
      });
    }

    return Object.freeze({
      STORAGE_KEYS,
      getSnapshot,
      navigate,
      back,
      requestModeSwitch,
      submitParentGate,
      revokeParentGate,
      startMiniSession,
      tickMiniSession,
      pauseMiniSession,
      resumeMiniSession,
      hydratePersistedSession,
      serializeCurrentSession,
      revealAnswer,
      gradeCurrentCard,
      buildDiagnostics,
    });
  }

  return Object.freeze({
    STORAGE_KEYS,
    MODE_METADATA,
    DEFAULT_STARTER_CARDS,
    buildCapabilityManifest,
    createShellStore,
  });
});

/* BrainDeck V2 Stage S2 — Pure 3/10/20/30-Min Mini-Session State Machine (M2-15..M2-23, Mutation M4).
 * ZERO DOM, ZERO I/O. Enforces monotonic clock-jump defense, exact ms completion boundary,
 * single-reward idempotency, singleton start(), 24h stale-session TTL, and in-flight answer acceptance.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.BrainDeckV2MiniSession = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const SESSION_PRESETS_MS = Object.freeze({
    burst3: 180_000,    // 3분 버스트
    commute10: 600_000, // 10분 통학
    focus20: 1_200_000, // 20분 집중
    max30: 1_800_000,   // 30분 상한
  });

  const MAX_DURATION_MS = 1_800_000;
  const MAX_SAFE_TICK_JUMP_MS = 1_800_000; // Forward jump > 30m (e.g. +1h wall-clock jump) is anomalous -> 0 credit!
  const STALE_SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24h

  function createIdleSession() {
    return Object.freeze({
      sessionId: null,
      mode: "kids",
      deckId: null,
      status: "idle", // idle | active | paused | completed | aborted
      plannedMs: 0,
      startedAtMs: 0,
      lastTickMs: 0,
      pausedAtMs: null,
      activeElapsedMs: 0,
      pauseAccumMs: 0,
      remainingMs: 0,
      completedCards: 0,
      rewardCount: 0,
      clockAnomalyCount: 0,
      abortReason: null,
    });
  }

  function startSession(currentState, params) {
    const p = params && typeof params === "object" ? params : {};
    const durationMs = p.durationMs;
    const nowMs = p.nowMs;
    const tickNowMs = typeof p.monotonicNowMs === "number" && Number.isFinite(p.monotonicNowMs) && p.monotonicNowMs >= 0 ? p.monotonicNowMs : nowMs;

    if (typeof durationMs !== "number" || !Number.isFinite(durationMs) || durationMs <= 0 || durationMs > MAX_DURATION_MS) {
      return { ok: false, error_code: "E_DURATION", state: currentState || createIdleSession() };
    }
    if (typeof nowMs !== "number" || !Number.isFinite(nowMs) || nowMs < 0) {
      return { ok: false, error_code: "E_INVALID_TIME", state: currentState || createIdleSession() };
    }

    // M2-20: Singleton idempotent start() when a session is already active.
    if (currentState && currentState.status === "active") {
      return { ok: true, idempotentReused: true, state: currentState };
    }

    const planned = Math.trunc(durationMs);
    const sid =
      typeof p.sessionId === "string" && p.sessionId.trim()
        ? p.sessionId.trim()
        : `sess_${Math.trunc(nowMs)}_${planned}`;

    return {
      ok: true,
      idempotentReused: false,
      state: Object.freeze({
        sessionId: sid,
        mode: String(p.mode || "kids"),
        deckId: p.deckId != null ? String(p.deckId) : null,
        status: "active",
        plannedMs: planned,
        startedAtMs: nowMs,
        lastTickMs: tickNowMs,
        pausedAtMs: null,
        activeElapsedMs: 0,
        pauseAccumMs: 0,
        remainingMs: planned,
        completedCards: 0,
        rewardCount: 0,
        clockAnomalyCount: 0,
        abortReason: null,
      }),
    };
  }

  function tickSession(state, nowMs) {
    if (!state || state.status === "idle") {
      return { ok: false, error_code: "E_ILLEGAL_TRANSITION", state: state || createIdleSession() };
    }
    if (typeof nowMs !== "number" || !Number.isFinite(nowMs) || nowMs < 0) {
      return { ok: false, error_code: "E_INVALID_TIME", state };
    }
    if (state.status === "completed" || state.status === "aborted") {
      // Idempotent terminal state: NEVER double-reward on repeated ticks (Mutation M4 / M2-19).
      return { ok: true, completedNow: false, clockAnomaly: false, state };
    }
    if (state.status === "paused") {
      return { ok: true, completedNow: false, clockAnomaly: false, state };
    }

    // Monotonic clock-jump defense:
    // - Backward jump (`-1h`): rawDelta < 0 -> 0 credit (never negative elapsed).
    // - Anomalous forward wall-clock jump (`+1h` > MAX_SAFE_TICK_JUMP_MS): 0 credit, re-anchor baseline,
    //   NEVER complete session or grant reward prematurely!
    const rawDelta = nowMs - state.lastTickMs;
    if (rawDelta > MAX_SAFE_TICK_JUMP_MS) {
      return {
        ok: true,
        completedNow: false,
        clockAnomaly: true,
        state: Object.freeze({
          ...state,
          lastTickMs: nowMs,
          clockAnomalyCount: (state.clockAnomalyCount || 0) + 1,
        }),
      };
    }
    const safeDelta = rawDelta > 0 ? rawDelta : 0;
    const nextActiveElapsed = Math.min(state.plannedMs, state.activeElapsedMs + safeDelta);
    const nextRemaining = Math.max(0, state.plannedMs - nextActiveElapsed);
    const nextLastTick = rawDelta > 0 ? nowMs : state.lastTickMs;

    // Exact completion boundary (kills Mutation M4: `179_999` active, `180_000` completed).
    if (nextActiveElapsed >= state.plannedMs) {
      const nextRewardCount = state.rewardCount === 0 ? 1 : state.rewardCount;
      return {
        ok: true,
        completedNow: state.rewardCount === 0,
        clockAnomaly: false,
        state: Object.freeze({
          ...state,
          status: "completed",
          lastTickMs: nextLastTick,
          activeElapsedMs: state.plannedMs,
          remainingMs: 0,
          rewardCount: nextRewardCount,
        }),
      };
    }

    return {
      ok: true,
      completedNow: false,
      clockAnomaly: false,
      state: Object.freeze({
        ...state,
        lastTickMs: nextLastTick,
        activeElapsedMs: nextActiveElapsed,
        remainingMs: nextRemaining,
      }),
    };
  }

  function pauseSession(state, nowMs) {
    if (!state || state.status !== "active") {
      return { ok: false, error_code: "E_ILLEGAL_TRANSITION", state: state || createIdleSession() };
    }
    const ticked = tickSession(state, nowMs);
    if (!ticked.ok) return ticked;
    if (ticked.state.status === "completed") {
      return { ok: true, state: ticked.state };
    }
    return {
      ok: true,
      state: Object.freeze({
        ...ticked.state,
        status: "paused",
        pausedAtMs: nowMs,
      }),
    };
  }

  function resumeSession(state, wallNowMs, monotonicNowMs) {
    if (!state || state.status !== "paused") {
      return { ok: false, error_code: "E_ILLEGAL_TRANSITION", state: state || createIdleSession() };
    }
    if (typeof wallNowMs !== "number" || !Number.isFinite(wallNowMs) || wallNowMs < 0) {
      return { ok: false, error_code: "E_INVALID_TIME", state };
    }
    if (wallNowMs - state.startedAtMs > STALE_SESSION_TTL_MS) {
      return {
        ok: true,
        expired: true,
        state: Object.freeze({
          ...state,
          status: "aborted",
          pausedAtMs: null,
          abortReason: "E_SESSION_EXPIRED_24H",
        }),
      };
    }
    const tickNow =
      typeof monotonicNowMs === "number" && Number.isFinite(monotonicNowMs) && monotonicNowMs >= 0
        ? monotonicNowMs
        : wallNowMs;
    const pauseDelta = state.pausedAtMs !== null && tickNow > state.pausedAtMs ? tickNow - state.pausedAtMs : 0;
    const clampedPauseAccum = Math.min(state.plannedMs, state.pauseAccumMs + pauseDelta);
    return {
      ok: true,
      expired: false,
      state: Object.freeze({
        ...state,
        status: "active",
        pausedAtMs: null,
        pauseAccumMs: clampedPauseAccum,
        lastTickMs: tickNow,
      }),
    };
  }

  function completeSession(state, nowMs) {
    if (!state || (state.status !== "active" && state.status !== "paused")) {
      return { ok: false, error_code: "E_ILLEGAL_TRANSITION", state: state || createIdleSession() };
    }
    const nextRewardCount = state.rewardCount === 0 ? 1 : state.rewardCount;
    return {
      ok: true,
      state: Object.freeze({
        ...state,
        status: "completed",
        pausedAtMs: null,
        lastTickMs: typeof nowMs === "number" && Number.isFinite(nowMs) ? Math.max(state.lastTickMs, nowMs) : state.lastTickMs,
        remainingMs: 0,
        rewardCount: nextRewardCount,
      }),
    };
  }

  function abortSession(state, reason) {
    if (!state || (state.status !== "active" && state.status !== "paused")) {
      return { ok: false, error_code: "E_ILLEGAL_TRANSITION", state: state || createIdleSession() };
    }
    return {
      ok: true,
      state: Object.freeze({
        ...state,
        status: "aborted",
        pausedAtMs: null,
        abortReason: String(reason || "USER_ABORTED"),
      }),
    };
  }

  function recordCardAnswer(state, options) {
    const opts = options && typeof options === "object" ? options : {};
    if (!state || state.status === "idle" || state.status === "aborted") {
      return { ok: false, error_code: "E_ILLEGAL_TRANSITION", state: state || createIdleSession() };
    }
    // Policy: in-flight answer submitted right after timer expiry is ACCEPTED without blocking UI!
    const nextState =
      state.status === "active" && typeof opts.nowMs === "number" && Number.isFinite(opts.nowMs)
        ? tickSession(state, opts.nowMs).state
        : state;
    return {
      ok: true,
      state: Object.freeze({
        ...nextState,
        completedCards: nextState.completedCards + 1,
      }),
    };
  }

  function serializeSession(state) {
    return JSON.stringify(state || createIdleSession());
  }

  function hydrateSession(rawJson, wallNowMs, monotonicNowMs) {
    if (typeof rawJson !== "string" || !rawJson.trim()) {
      return { ok: true, hydrated: false, state: createIdleSession() };
    }
    let parsed;
    try {
      parsed = JSON.parse(rawJson);
    } catch (_e) {
      return { ok: false, error_code: "E_CORRUPT_SESSION", state: createIdleSession() };
    }
    if (!parsed || typeof parsed !== "object" || !parsed.status) {
      return { ok: false, error_code: "E_CORRUPT_SESSION", state: createIdleSession() };
    }
    if (parsed.status === "idle" || parsed.status === "completed" || parsed.status === "aborted") {
      return { ok: true, hydrated: true, state: Object.freeze(parsed) };
    }
    if (typeof wallNowMs !== "number" || !Number.isFinite(wallNowMs) || wallNowMs < 0) {
      return { ok: false, error_code: "E_INVALID_TIME", state: createIdleSession() };
    }
    // M2-21: Session older than 24h on resume -> aborted cleanly.
    if (wallNowMs - Number(parsed.startedAtMs || 0) > STALE_SESSION_TTL_MS) {
      return {
        ok: true,
        hydrated: true,
        expired: true,
        state: Object.freeze({
          ...parsed,
          status: "aborted",
          pausedAtMs: null,
          abortReason: "E_SESSION_EXPIRED_24H",
        }),
      };
    }
    // Instant Resume preserves exact persisted `activeElapsedMs` / `remainingMs` WITHOUT crediting
    // wall-clock jumps while closed (prevents +1h system clock jump from completing & rewarding early!).
    const anchorTick =
      typeof monotonicNowMs === "number" && Number.isFinite(monotonicNowMs) && monotonicNowMs >= 0
        ? monotonicNowMs
        : wallNowMs;
    const restoredElapsed = Math.max(0, Math.min(Number(parsed.plannedMs || 0), Number(parsed.activeElapsedMs || 0)));
    const restoredRemaining = Math.max(0, Number(parsed.plannedMs || 0) - restoredElapsed);
    return {
      ok: true,
      hydrated: true,
      expired: false,
      state: Object.freeze({
        ...parsed,
        activeElapsedMs: restoredElapsed,
        remainingMs: restoredRemaining,
        lastTickMs: anchorTick,
      }),
    };
  }

  function formatRemainingClock(remainingMs) {
    const safe = Math.max(0, Math.ceil(Number(remainingMs || 0) / 1000));
    const mins = Math.floor(safe / 60);
    const secs = safe % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }

  return Object.freeze({
    SESSION_PRESETS_MS,
    MAX_DURATION_MS,
    STALE_SESSION_TTL_MS,
    createIdleSession,
    startSession,
    tickSession,
    pauseSession,
    resumeSession,
    completeSession,
    abortSession,
    recordCardAnswer,
    serializeSession,
    hydrateSession,
    formatRemainingClock,
  });
});

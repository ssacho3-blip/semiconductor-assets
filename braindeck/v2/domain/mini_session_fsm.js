// @ts-check
/* BrainDeck V2.8 — Pure Dual-Clock Mini-Session State Machine (ZERO DOM, ZERO I/O, <= 450 LOC).
 * Enforces monotonic clock isolation (INV-1), exact ms completion boundary, single-reward idempotency,
 * singleton start(), 24h stale-session TTL, v1->v2 frozen-session recovery, and celebration state.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.BrainDeckV2MiniSession = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const SESSION_SCHEMA_VERSION = 2;
  const SESSION_PRESETS_MS = Object.freeze({
    burst3: 180_000,
    commute10: 600_000,
    focus20: 1_200_000,
    max30: 1_800_000,
  });

  const MAX_DURATION_MS = 1_800_000;
  const MAX_SAFE_TICK_JUMP_MS = 1_800_000;
  const STALE_SESSION_TTL_MS = 24 * 60 * 60 * 1000;
  const PAUSE_ABANDONED_TTL_MS = 6 * 60 * 60 * 1000;

  function _readMonoAnchor(state) {
    if (!state || typeof state !== "object") return 0;
    if (typeof state.lastTickMonoMs === "number" && Number.isFinite(state.lastTickMonoMs)) {
      return state.lastTickMonoMs;
    }
    return typeof state.lastTickMs === "number" && Number.isFinite(state.lastTickMs) ? state.lastTickMs : 0;
  }

  function createIdleSession() {
    return Object.freeze({
      schemaVersion: SESSION_SCHEMA_VERSION,
      sessionId: null,
      mode: "kids",
      deckId: null,
      missionId: null,
      status: "idle",
      plannedMs: 0,
      startedAtMs: 0,
      lastTickMs: 0,
      lastTickMonoMs: 0,
      pausedAtMs: null,
      activeElapsedMs: 0,
      pauseAccumMs: 0,
      remainingMs: 0,
      completedCards: 0,
      correctCount: 0,
      rewardCount: 0,
      justCompleted: false,
      celebrationDismissed: false,
      clockAnomalyCount: 0,
      abortReason: null,
    });
  }

  function startSession(currentState, params) {
    const p = params && typeof params === "object" ? params : {};
    const durationMs = p.durationMs;
    const nowMs = p.nowMs;
    const tickNowMs = typeof p.monotonicNowMs === "number" && Number.isFinite(p.monotonicNowMs) && p.monotonicNowMs >= 0
      ? p.monotonicNowMs : nowMs;

    if (typeof durationMs !== "number" || !Number.isFinite(durationMs) || durationMs <= 0 || durationMs > MAX_DURATION_MS) {
      return { ok: false, error_code: "E_DURATION", state: currentState || createIdleSession() };
    }
    if (typeof nowMs !== "number" || !Number.isFinite(nowMs) || nowMs < 0) {
      return { ok: false, error_code: "E_INVALID_TIME", state: currentState || createIdleSession() };
    }

    if (currentState && currentState.status === "active" && !p.replaceActive) {
      return { ok: true, idempotentReused: true, state: currentState };
    }

    const planned = Math.trunc(durationMs);
    const sid = typeof p.sessionId === "string" && p.sessionId.trim()
      ? p.sessionId.trim()
      : `sess_${Math.trunc(nowMs)}_${planned}`;
    const missionId = typeof p.missionId === "string" && p.missionId.trim() ? p.missionId.trim() : null;

    return {
      ok: true,
      idempotentReused: false,
      state: Object.freeze({
        schemaVersion: SESSION_SCHEMA_VERSION,
        sessionId: sid,
        mode: String(p.mode || "kids"),
        deckId: p.deckId != null ? String(p.deckId) : null,
        missionId,
        status: "active",
        plannedMs: planned,
        startedAtMs: nowMs,
        lastTickMs: tickNowMs,
        lastTickMonoMs: tickNowMs,
        pausedAtMs: null,
        activeElapsedMs: 0,
        pauseAccumMs: 0,
        remainingMs: planned,
        completedCards: 0,
        correctCount: 0,
        rewardCount: 0,
        justCompleted: false,
        celebrationDismissed: false,
        clockAnomalyCount: 0,
        abortReason: null,
      }),
    };
  }

  function tickSession(state, currentMonoMs) {
    if (!state || state.status === "idle") {
      return { ok: false, error_code: "E_ILLEGAL_TRANSITION", state: state || createIdleSession() };
    }
    if (typeof currentMonoMs !== "number" || !Number.isFinite(currentMonoMs) || currentMonoMs < 0) {
      return { ok: false, error_code: "E_INVALID_TIME", state };
    }
    if (state.status === "completed" || state.status === "aborted") {
      const next = state.justCompleted ? Object.freeze({ ...state, justCompleted: false }) : state;
      return { ok: true, completedNow: false, clockAnomaly: false, state: next };
    }
    if (state.status === "paused") {
      return { ok: true, completedNow: false, clockAnomaly: false, state };
    }

    const prevMono = _readMonoAnchor(state);
    const rawDelta = currentMonoMs - prevMono;
    if (rawDelta > MAX_SAFE_TICK_JUMP_MS) {
      return {
        ok: true,
        completedNow: false,
        clockAnomaly: true,
        state: Object.freeze({
          ...state,
          schemaVersion: SESSION_SCHEMA_VERSION,
          lastTickMs: currentMonoMs,
          lastTickMonoMs: currentMonoMs,
          justCompleted: false,
          clockAnomalyCount: (state.clockAnomalyCount || 0) + 1,
        }),
      };
    }

    const safeDelta = rawDelta > 0 ? rawDelta : 0;
    const nextActiveElapsed = Math.min(state.plannedMs, state.activeElapsedMs + safeDelta);
    const nextRemaining = Math.max(0, state.plannedMs - nextActiveElapsed);
    const nextLastTick = rawDelta > 0 ? currentMonoMs : prevMono;

    if (nextActiveElapsed >= state.plannedMs) {
      const firstReward = state.rewardCount === 0;
      return {
        ok: true,
        completedNow: firstReward,
        clockAnomaly: false,
        state: Object.freeze({
          ...state,
          schemaVersion: SESSION_SCHEMA_VERSION,
          status: "completed",
          lastTickMs: nextLastTick,
          lastTickMonoMs: nextLastTick,
          activeElapsedMs: state.plannedMs,
          remainingMs: 0,
          rewardCount: firstReward ? 1 : state.rewardCount,
          justCompleted: firstReward,
          celebrationDismissed: false,
        }),
      };
    }

    return {
      ok: true,
      completedNow: false,
      clockAnomaly: false,
      state: Object.freeze({
        ...state,
        schemaVersion: SESSION_SCHEMA_VERSION,
        lastTickMs: nextLastTick,
        lastTickMonoMs: nextLastTick,
        activeElapsedMs: nextActiveElapsed,
        remainingMs: nextRemaining,
        justCompleted: false,
      }),
    };
  }

  function pauseSession(state, currentMonoMs) {
    if (!state || state.status !== "active") {
      return { ok: false, error_code: "E_ILLEGAL_TRANSITION", state: state || createIdleSession() };
    }
    const ticked = tickSession(state, currentMonoMs);
    if (!ticked.ok) return ticked;
    if (ticked.state.status === "completed") {
      return { ok: true, state: ticked.state };
    }
    return {
      ok: true,
      state: Object.freeze({
        ...ticked.state,
        status: "paused",
        pausedAtMs: currentMonoMs,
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
    const tickNow = typeof monotonicNowMs === "number" && Number.isFinite(monotonicNowMs) && monotonicNowMs >= 0
      ? monotonicNowMs : wallNowMs;
    const pauseDelta = state.pausedAtMs !== null && tickNow > state.pausedAtMs ? tickNow - state.pausedAtMs : 0;
    const clampedPauseAccum = Math.min(state.plannedMs, state.pauseAccumMs + pauseDelta);
    return {
      ok: true,
      expired: false,
      state: Object.freeze({
        ...state,
        schemaVersion: SESSION_SCHEMA_VERSION,
        status: "active",
        pausedAtMs: null,
        pauseAccumMs: clampedPauseAccum,
        lastTickMs: tickNow,
        lastTickMonoMs: tickNow,
      }),
    };
  }

  function completeSession(state, currentMonoMs) {
    if (!state || (state.status !== "active" && state.status !== "paused")) {
      return { ok: false, error_code: "E_ILLEGAL_TRANSITION", state: state || createIdleSession() };
    }
    const firstReward = state.rewardCount === 0;
    const prevMono = _readMonoAnchor(state);
    const nextTick = typeof currentMonoMs === "number" && Number.isFinite(currentMonoMs)
      ? Math.max(prevMono, currentMonoMs) : prevMono;
    return {
      ok: true,
      state: Object.freeze({
        ...state,
        schemaVersion: SESSION_SCHEMA_VERSION,
        status: "completed",
        pausedAtMs: null,
        lastTickMs: nextTick,
        lastTickMonoMs: nextTick,
        remainingMs: 0,
        rewardCount: firstReward ? 1 : state.rewardCount,
        justCompleted: firstReward,
        celebrationDismissed: false,
      }),
    };
  }

  function reanchorClock(state, currentMonoMs) {
    if (!state || state.status !== "active") return { ok: true, state: state || createIdleSession() };
    if (typeof currentMonoMs !== "number" || !Number.isFinite(currentMonoMs) || currentMonoMs < 0) {
      return { ok: false, error_code: "E_INVALID_TIME", state };
    }
    return {
      ok: true,
      state: Object.freeze({ ...state, schemaVersion: SESSION_SCHEMA_VERSION, lastTickMs: currentMonoMs, lastTickMonoMs: currentMonoMs }),
    };
  }

  function dismissCelebration(state) {
    if (!state || typeof state !== "object") {
      return { ok: true, state: createIdleSession() };
    }
    return {
      ok: true,
      state: Object.freeze({
        ...state,
        justCompleted: false,
        celebrationDismissed: true,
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
        justCompleted: false,
        abortReason: String(reason || "USER_ABORTED"),
      }),
    };
  }

  /**
   * Pure answer counter update — NEVER touches monotonic timer anchor (INV-1).
   * @param {any} state
   * @param {{ cardId?: string, rating?: number } | null | undefined} options
   */
  function recordCardAnswer(state, options) {
    const opts = options && typeof options === "object" ? options : {};
    if (!state || state.status === "idle" || state.status === "aborted") {
      return { ok: false, error_code: "E_ILLEGAL_TRANSITION", state: state || createIdleSession() };
    }
    const rating = Number(opts.rating) || 0;
    return {
      ok: true,
      state: Object.freeze({
        ...state,
        completedCards: (Number(state.completedCards) || 0) + 1,
        correctCount: (Number(state.correctCount) || 0) + (rating >= 3 ? 1 : 0),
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
    const base = {
      ...createIdleSession(),
      ...parsed,
      schemaVersion: SESSION_SCHEMA_VERSION,
      missionId: typeof parsed.missionId === "string" && parsed.missionId.trim() ? parsed.missionId.trim() : null,
      correctCount: Number.isFinite(Number(parsed.correctCount)) ? Math.max(0, Math.floor(Number(parsed.correctCount))) : 0,
      justCompleted: Boolean(parsed.justCompleted),
      celebrationDismissed: Boolean(parsed.celebrationDismissed),
    };
    if (parsed.status === "idle" || parsed.status === "completed" || parsed.status === "aborted") {
      return { ok: true, hydrated: true, state: Object.freeze(base) };
    }
    if (typeof wallNowMs !== "number" || !Number.isFinite(wallNowMs) || wallNowMs < 0) {
      return { ok: false, error_code: "E_INVALID_TIME", state: createIdleSession() };
    }
    const ageMs = wallNowMs - Number(parsed.startedAtMs || 0);
    if (ageMs > STALE_SESSION_TTL_MS) {
      return {
        ok: true,
        hydrated: true,
        expired: true,
        state: Object.freeze({
          ...base,
          status: "aborted",
          pausedAtMs: null,
          abortReason: "E_SESSION_EXPIRED_24H",
        }),
      };
    }
    const anchorTick = typeof monotonicNowMs === "number" && Number.isFinite(monotonicNowMs) && monotonicNowMs >= 0
      ? monotonicNowMs : wallNowMs;
    const planned = Math.max(0, Number(parsed.plannedMs || 0));
    const restoredElapsed = Math.max(0, Math.min(planned, Number(parsed.activeElapsedMs || 0)));
    const restoredRemaining = Math.max(0, planned - restoredElapsed);
    const isLegacyV1 = Number(parsed.schemaVersion) !== SESSION_SCHEMA_VERSION;
    const nextStatus = isLegacyV1 && parsed.status === "active" && ageMs > PAUSE_ABANDONED_TTL_MS
      ? "paused" : parsed.status;
    return {
      ok: true,
      hydrated: true,
      expired: false,
      state: Object.freeze({
        ...base,
        status: nextStatus,
        pausedAtMs: nextStatus === "paused" ? anchorTick : base.pausedAtMs,
        activeElapsedMs: restoredElapsed,
        remainingMs: restoredRemaining,
        lastTickMs: anchorTick,
        lastTickMonoMs: anchorTick,
        clockAnomalyCount: isLegacyV1 ? 0 : base.clockAnomalyCount,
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
    SESSION_SCHEMA_VERSION,
    SESSION_PRESETS_MS,
    MAX_DURATION_MS,
    STALE_SESSION_TTL_MS,
    createIdleSession,
    startSession,
    tickSession,
    pauseSession,
    resumeSession,
    completeSession,
    reanchorClock,
    dismissCelebration,
    abortSession,
    recordCardAnswer,
    serializeSession,
    hydrateSession,
    formatRemainingClock,
  });
});

/* BrainDeck V2 Stage S2 — Pure Text-Arithmetic Parental Gate (M2-06..M2-14, I4, Mutation M5).
 * ZERO DOM, ZERO I/O. Enforces NFKC normalization, strict ASCII digit parity (rejecting Arabic-Indic
 * homoglyphs), 3-failure 60,000 ms lockout (`59.999s` locked, `60.000s` unlocked), and strict token TTL.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.BrainDeckV2ParentalGate = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const MAX_FAILURES = 3;
  const LOCKOUT_DURATION_MS = 60_000;
  const DEFAULT_TOKEN_TTL_MS = 300_000; // 5 minutes
  const MAX_INPUT_LENGTH = 64;
  const ASCII_DIGITS_ONLY_RE = /^[0-9]+$/;
  const NON_ASCII_DIGIT_HOMOGLYPH_RE = /[\u0660-\u0669\u06F0-\u06F9\u0966-\u096F\u09E6-\u09EF\u0E50-\u0E59]/;

  const DETERMINISTIC_CHALLENGES = Object.freeze([
    Object.freeze({ a: 12, b: 5, op: "*", expected: 60, prompt: "12 × 5 = ?" }),
    Object.freeze({ a: 14, b: 4, op: "*", expected: 56, prompt: "14 × 4 = ?" }),
    Object.freeze({ a: 13, b: 6, op: "*", expected: 78, prompt: "13 × 6 = ?" }),
    Object.freeze({ a: 16, b: 5, op: "*", expected: 80, prompt: "16 × 5 = ?" }),
    Object.freeze({ a: 15, b: 6, op: "*", expected: 90, prompt: "15 × 6 = ?" }),
    Object.freeze({ a: 17, b: 4, op: "*", expected: 68, prompt: "17 × 4 = ?" }),
  ]);

  function createChallenge(seedOrCustom) {
    if (
      seedOrCustom &&
      typeof seedOrCustom === "object" &&
      Number.isInteger(seedOrCustom.a) &&
      Number.isInteger(seedOrCustom.b)
    ) {
      const op = seedOrCustom.op === "+" ? "+" : "*";
      const expected = op === "+" ? seedOrCustom.a + seedOrCustom.b : seedOrCustom.a * seedOrCustom.b;
      const sym = op === "+" ? "+" : "×";
      return Object.freeze({
        a: seedOrCustom.a,
        b: seedOrCustom.b,
        op,
        expected,
        prompt: `${seedOrCustom.a} ${sym} ${seedOrCustom.b} = ?`,
      });
    }
    const idx =
      typeof seedOrCustom === "number" && Number.isFinite(seedOrCustom)
        ? Math.abs(Math.trunc(seedOrCustom)) % DETERMINISTIC_CHALLENGES.length
        : 0;
    return DETERMINISTIC_CHALLENGES[idx];
  }

  function createGateState(challenge) {
    return Object.freeze({
      challenge: challenge ? createChallenge(challenge) : DETERMINISTIC_CHALLENGES[0],
      failedAttempts: 0,
      lockedUntilMs: null,
      tokenCounter: 0,
    });
  }

  function normalizeParentalInput(rawInput) {
    if (typeof rawInput !== "string") {
      return { ok: false, error_code: "E_EMPTY_INPUT" };
    }
    if (rawInput.length > MAX_INPUT_LENGTH) {
      return { ok: false, error_code: "E_INPUT_TOO_LONG" };
    }
    if (NON_ASCII_DIGIT_HOMOGLYPH_RE.test(rawInput)) {
      return { ok: false, error_code: "E_HOMOGLYPH_REJECTED" };
    }
    const trimmed = rawInput.trim();
    if (!trimmed) {
      return { ok: false, error_code: "E_EMPTY_INPUT" };
    }
    // NFKC normalizes fullwidth ASCII digits (`６０` -> `60`) while keeping Arabic-Indic rejected.
    const nfkc = trimmed.normalize("NFKC").trim();
    if (!nfkc || !ASCII_DIGITS_ONLY_RE.test(nfkc)) {
      return { ok: false, error_code: "E_INVALID_DIGITS" };
    }
    const value = Number.parseInt(nfkc, 10);
    if (!Number.isSafeInteger(value)) {
      return { ok: false, error_code: "E_INVALID_DIGITS" };
    }
    return { ok: true, value, normalized: nfkc };
  }

  function isGateLocked(state, nowMs) {
    if (!state || state.lockedUntilMs === null) {
      return { locked: false, remainingMs: 0 };
    }
    if (typeof nowMs !== "number" || !Number.isFinite(nowMs)) {
      return { locked: true, remainingMs: LOCKOUT_DURATION_MS };
    }
    // Exact boundary: `59.999s` (`nowMs < lockedUntilMs`) is LOCKED; `60.000s` (`nowMs >= lockedUntilMs`) is UNLOCKED.
    if (nowMs < state.lockedUntilMs) {
      return { locked: true, remainingMs: Math.min(LOCKOUT_DURATION_MS, state.lockedUntilMs - nowMs) };
    }
    return { locked: false, remainingMs: 0 };
  }

  function verifyParentalAnswer(state, rawInput, nowMs, options) {
    const opts = options && typeof options === "object" ? options : {};
    const tokenTtlMs =
      typeof opts.tokenTtlMs === "number" && Number.isFinite(opts.tokenTtlMs) && opts.tokenTtlMs > 0
        ? opts.tokenTtlMs
        : DEFAULT_TOKEN_TTL_MS;

    if (!state || !state.challenge) {
      return { ok: false, error_code: "E_INVALID_STATE", state: createGateState() };
    }
    if (typeof nowMs !== "number" || !Number.isFinite(nowMs) || nowMs < 0) {
      return { ok: false, error_code: "E_INVALID_TIME", state };
    }

    const lockCheck = isGateLocked(state, nowMs);
    if (lockCheck.locked) {
      return {
        ok: false,
        error_code: "E_GATE_LOCKED",
        remainingMs: lockCheck.remainingMs,
        state,
      };
    }

    // Lockout window elapsed -> reset failure counter cleanly before evaluating new attempt.
    const activeState =
      state.lockedUntilMs !== null && nowMs >= state.lockedUntilMs
        ? Object.freeze({ ...state, failedAttempts: 0, lockedUntilMs: null })
        : state;

    const parsed = normalizeParentalInput(rawInput);
    if (!parsed.ok) {
      return _recordFailure(activeState, parsed.error_code, nowMs);
    }

    if (parsed.value !== activeState.challenge.expected) {
      return _recordFailure(activeState, "E_WRONG_ANSWER", nowMs);
    }

    const nextCounter = activeState.tokenCounter + 1;
    const token = Object.freeze({
      id: `pg_${nowMs}_${nextCounter}`,
      issuedAt: nowMs,
      expiresAt: nowMs + tokenTtlMs,
      scope: "parent_zone",
    });
    const nextChallenge = createChallenge(nextCounter);
    return {
      ok: true,
      token,
      state: Object.freeze({
        challenge: nextChallenge,
        failedAttempts: 0,
        lockedUntilMs: null,
        tokenCounter: nextCounter,
      }),
    };
  }

  function _recordFailure(state, errorCode, nowMs) {
    const nextFails = state.failedAttempts + 1;
    const locked = nextFails >= MAX_FAILURES;
    const lockedUntilMs = locked ? nowMs + LOCKOUT_DURATION_MS : null;
    return {
      ok: false,
      error_code: locked ? "E_GATE_LOCKED" : errorCode,
      reason_code: errorCode,
      failedAttempts: nextFails,
      remainingMs: locked ? LOCKOUT_DURATION_MS : 0,
      state: Object.freeze({
        ...state,
        failedAttempts: nextFails,
        lockedUntilMs,
      }),
    };
  }

  function serializeGateState(state) {
    const s = state && typeof state === "object" ? state : createGateState(0);
    return JSON.stringify({
      v: 1,
      failedAttempts: Number.isInteger(s.failedAttempts) && s.failedAttempts >= 0 ? s.failedAttempts : 0,
      lockedUntilMs: typeof s.lockedUntilMs === "number" && Number.isFinite(s.lockedUntilMs) ? s.lockedUntilMs : null,
      tokenCounter: Number.isInteger(s.tokenCounter) && s.tokenCounter >= 0 ? s.tokenCounter : 0,
    });
  }

  function hydrateGateState(rawJson, nowMs) {
    if (typeof rawJson !== "string" || !rawJson.trim()) return createGateState(0);
    try {
      const parsed = JSON.parse(rawJson);
      if (!parsed || typeof parsed !== "object") return createGateState(0);
      const tokenCounter = Number.isInteger(parsed.tokenCounter) && parsed.tokenCounter >= 0 ? parsed.tokenCounter : 0;
      const failedAttempts = Number.isInteger(parsed.failedAttempts) && parsed.failedAttempts >= 0
        ? Math.min(parsed.failedAttempts, MAX_FAILURES) : 0;
      const rawLock = typeof parsed.lockedUntilMs === "number" && Number.isFinite(parsed.lockedUntilMs)
        ? parsed.lockedUntilMs : null;
      const validNow = typeof nowMs === "number" && Number.isFinite(nowMs);
      const expired = rawLock !== null && validNow && nowMs >= rawLock;
      const clampedLock = rawLock !== null && !expired && validNow
        ? Math.min(rawLock, nowMs + LOCKOUT_DURATION_MS) : (expired ? null : rawLock);
      return Object.freeze({
        challenge: createChallenge(tokenCounter),
        failedAttempts: expired ? 0 : failedAttempts,
        lockedUntilMs: clampedLock,
        tokenCounter,
      });
    } catch (_e) {
      return createGateState(0);
    }
  }

  return Object.freeze({
    MAX_FAILURES,
    LOCKOUT_DURATION_MS,
    DEFAULT_TOKEN_TTL_MS,
    MAX_INPUT_LENGTH,
    createChallenge,
    createGateState,
    serializeGateState,
    hydrateGateState,
    normalizeParentalInput,
    isGateLocked,
    verifyParentalAnswer,
  });
});

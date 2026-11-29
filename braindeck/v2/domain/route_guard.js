/* BrainDeck V2 Stage S2 — Pure Fail-Closed 3-Mode Shell RouteGuard (M2-01..M2-05, I4, Mutation M6).
 * ZERO DOM, ZERO I/O, ZERO external side effects.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.BrainDeckV2RouteGuard = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const VALID_MODES = Object.freeze(["kids", "student", "pro"]);

  const MODE_HOME_ROUTES = Object.freeze({
    kids: "/kids/home",
    student: "/student/home",
    pro: "/pro/home",
  });

  const MODE_ALLOWED_ROUTES = Object.freeze({
    kids: Object.freeze(["/kids/home", "/kids/review", "/kids/session", "/kids/rewards"]),
    student: Object.freeze([
      "/student/home",
      "/student/review",
      "/student/session",
      "/student/cram",
      "/student/print",
      "/student/decks",
      "/student/stats",
    ]),
    pro: Object.freeze([
      "/pro/home",
      "/pro/review",
      "/pro/session",
      "/pro/print",
      "/pro/decks",
      "/pro/stats",
      "/pro/store",
      "/pro/settings",
      "/pro/backup",
    ]),
  });

  const PARENT_ZONE_ROUTES = Object.freeze([
    "/parent/gate",
    "/parent/settings",
    "/parent/mode-switch",
    "/parent/import",
    "/parent/backup",
  ]);

  const ALL_KNOWN_ROUTES = Object.freeze(
    Array.from(
      new Set([
        ...MODE_ALLOWED_ROUTES.kids,
        ...MODE_ALLOWED_ROUTES.student,
        ...MODE_ALLOWED_ROUTES.pro,
        ...PARENT_ZONE_ROUTES,
      ])
    )
  );

  function normalizeRoute(rawRoute) {
    if (typeof rawRoute !== "string") return "";
    const trimmed = rawRoute.trim();
    if (!trimmed) return "";
    const clean = trimmed.split("?")[0].split("#")[0].replace(/\/+$/, "");
    return clean === "" ? "/" : clean;
  }

  function isValidMode(mode) {
    return typeof mode === "string" && VALID_MODES.includes(mode);
  }

  function isParentTokenValid(token, nowMs) {
    if (!token || typeof token !== "object") return false;
    if (typeof token.id !== "string" || !token.id) return false;
    if (typeof token.expiresAt !== "number" || !Number.isFinite(token.expiresAt)) return false;
    if (typeof nowMs !== "number" || !Number.isFinite(nowMs)) return false;
    // Strict inequality: at `nowMs === expiresAt`, token is EXPIRED (Invariant I4 Fail-Closed).
    return nowMs < token.expiresAt;
  }

  function createRouterState(initialMode) {
    const safeMode = isValidMode(initialMode) ? initialMode : "kids";
    const failClosedFallback = !isValidMode(initialMode);
    return Object.freeze({
      mode: safeMode,
      corruptedModeFallback: failClosedFallback,
      backstacks: Object.freeze({
        kids: Object.freeze([MODE_HOME_ROUTES.kids]),
        student: Object.freeze([MODE_HOME_ROUTES.student]),
        pro: Object.freeze([MODE_HOME_ROUTES.pro]),
      }),
      activeRoute: MODE_HOME_ROUTES[safeMode],
      allowFsrsWrite: true,
    });
  }

  function _resolveModeFromRoute(route) {
    if (route.startsWith("/kids/")) return "kids";
    if (route.startsWith("/student/")) return "student";
    if (route.startsWith("/pro/")) return "pro";
    if (route.startsWith("/parent/")) return "parent";
    return "unknown";
  }

  function canAccessRoute(mode, rawRoute, options) {
    const opts = options && typeof options === "object" ? options : {};
    const nowMs = typeof opts.nowMs === "number" ? opts.nowMs : NaN;
    const entryKind = String(opts.entryKind || "nav");
    const hasParentToken = isParentTokenValid(opts.parentGateToken, nowMs);

    if (!isValidMode(mode)) {
      return {
        ok: false,
        error_code: "E_MODE_ISOLATION",
        reason: "Corrupted or null mode defaults Fail-Closed",
        allow_fsrs_write: false,
      };
    }

    // External intents / bdshare1 deep links / widgets in Kids mode are Fail-Closed unless parent unlocked.
    if (
      mode === "kids" &&
      (entryKind === "send_intent" || entryKind === "bdshare1" || entryKind === "external_link") &&
      !hasParentToken
    ) {
      return {
        ok: false,
        error_code: "E_MODE_ISOLATION",
        reason: `External entry '${entryKind}' blocked in kids mode without valid parent gate token`,
        allow_fsrs_write: false,
      };
    }

    const route = normalizeRoute(rawRoute);
    if (!ALL_KNOWN_ROUTES.includes(route)) {
      return {
        ok: false,
        error_code: "E_NOT_FOUND",
        reason: `Unknown route '${route}'`,
        allow_fsrs_write: false,
      };
    }

    const routeDomain = _resolveModeFromRoute(route);

    // Parent zone routes require valid unexpired parent gate token in kids mode (or explicit gate entry).
    if (routeDomain === "parent") {
      if (route === "/parent/gate") {
        return { ok: true, route, allow_fsrs_write: false };
      }
      if (mode === "kids" && !hasParentToken) {
        return {
          ok: false,
          error_code: "E_MODE_ISOLATION",
          reason: "Parent zone requires valid unexpired Parental Gate token",
          allow_fsrs_write: false,
        };
      }
      return { ok: true, route, allow_fsrs_write: false };
    }

    // Strict mode isolation: a mode can ONLY access its own allowlisted routes (M2-02, Mutation M6).
    const allowed = MODE_ALLOWED_ROUTES[mode];
    if (!allowed || !allowed.includes(route)) {
      return {
        ok: false,
        error_code: "E_MODE_ISOLATION",
        reason: `Route '${route}' is isolated from active mode '${mode}'`,
        allow_fsrs_write: false,
      };
    }

    // Invariant I4: Student Cram mode NEVER writes to FSRS schedule (`allow_fsrs_write: false`).
    const allowFsrsWrite = route !== "/student/cram";
    return { ok: true, route, allow_fsrs_write: allowFsrsWrite };
  }

  function navigateRoute(state, rawRoute, options) {
    if (!state || !isValidMode(state.mode)) {
      const safe = createRouterState("kids");
      return {
        ok: false,
        error_code: "E_MODE_ISOLATION",
        state: safe,
      };
    }
    const decision = canAccessRoute(state.mode, rawRoute, options);
    if (!decision.ok) {
      return {
        ok: false,
        error_code: decision.error_code,
        reason: decision.reason,
        state,
      };
    }
    const mode = state.mode;
    const prevStack = state.backstacks[mode] || [MODE_HOME_ROUTES[mode]];
    const nextStack =
      prevStack[prevStack.length - 1] === decision.route
        ? prevStack
        : Object.freeze([...prevStack, decision.route]);
    const nextBackstacks = Object.freeze({
      kids: mode === "kids" ? nextStack : state.backstacks.kids,
      student: mode === "student" ? nextStack : state.backstacks.student,
      pro: mode === "pro" ? nextStack : state.backstacks.pro,
    });
    return {
      ok: true,
      route: decision.route,
      allow_fsrs_write: decision.allow_fsrs_write,
      state: Object.freeze({
        ...state,
        backstacks: nextBackstacks,
        activeRoute: decision.route,
        allowFsrsWrite: decision.allow_fsrs_write,
      }),
    };
  }

  function popBackstack(state, options) {
    if (!state || !isValidMode(state.mode)) {
      return { ok: false, error_code: "E_MODE_ISOLATION", state: createRouterState("kids") };
    }
    const mode = state.mode;
    const curStack = state.backstacks[mode] || [MODE_HOME_ROUTES[mode]];
    if (curStack.length <= 1) {
      return {
        ok: true,
        popped: false,
        route: curStack[0],
        state,
      };
    }
    const targetRoute = curStack[curStack.length - 2];
    const check = canAccessRoute(mode, targetRoute, { ...(options || {}), entryKind: "backstack_pop" });
    if (!check.ok) {
      // If a parent-zone route sits in backstack after token expiry, drop back to safe home (Fail-Closed).
      const safeHome = MODE_HOME_ROUTES[mode];
      const resetBackstacks = Object.freeze({
        ...state.backstacks,
        [mode]: Object.freeze([safeHome]),
      });
      return {
        ok: false,
        error_code: check.error_code,
        route: safeHome,
        state: Object.freeze({
          ...state,
          backstacks: resetBackstacks,
          activeRoute: safeHome,
          allowFsrsWrite: true,
        }),
      };
    }
    const nextStack = Object.freeze(curStack.slice(0, -1));
    const nextBackstacks = Object.freeze({
      kids: mode === "kids" ? nextStack : state.backstacks.kids,
      student: mode === "student" ? nextStack : state.backstacks.student,
      pro: mode === "pro" ? nextStack : state.backstacks.pro,
    });
    return {
      ok: true,
      popped: true,
      route: targetRoute,
      state: Object.freeze({
        ...state,
        backstacks: nextBackstacks,
        activeRoute: targetRoute,
        allowFsrsWrite: check.allow_fsrs_write,
      }),
    };
  }

  function switchMode(state, targetMode, options) {
    const opts = options && typeof options === "object" ? options : {};
    const nowMs = typeof opts.nowMs === "number" ? opts.nowMs : NaN;
    if (!isValidMode(targetMode)) {
      return { ok: false, error_code: "E_INVALID_MODE", state };
    }
    if (!state || !isValidMode(state.mode)) {
      return { ok: false, error_code: "E_MODE_ISOLATION", state: createRouterState("kids") };
    }
    if (state.mode === targetMode) {
      return { ok: true, switched: false, state };
    }
    // Leaving Kids mode into Student or Pro ALWAYS requires a valid unexpired Parental Gate token (Invariant I4).
    if (state.mode === "kids" && targetMode !== "kids") {
      if (!isParentTokenValid(opts.parentGateToken, nowMs)) {
        return {
          ok: false,
          error_code: "E_MODE_ISOLATION",
          reason: "Leaving kids mode requires valid unexpired Parental Gate token",
          state,
        };
      }
    }
    const targetStack = state.backstacks[targetMode] || [MODE_HOME_ROUTES[targetMode]];
    const resumedRoute = targetStack[targetStack.length - 1] || MODE_HOME_ROUTES[targetMode];
    const check = canAccessRoute(targetMode, resumedRoute, opts);
    const safeRoute = check.ok ? resumedRoute : MODE_HOME_ROUTES[targetMode];
    return {
      ok: true,
      switched: true,
      mode: targetMode,
      route: safeRoute,
      state: Object.freeze({
        ...state,
        mode: targetMode,
        activeRoute: safeRoute,
        allowFsrsWrite: safeRoute !== "/student/cram",
      }),
    };
  }

  return Object.freeze({
    VALID_MODES,
    MODE_HOME_ROUTES,
    MODE_ALLOWED_ROUTES,
    PARENT_ZONE_ROUTES,
    ALL_KNOWN_ROUTES,
    normalizeRoute,
    isValidMode,
    isParentTokenValid,
    createRouterState,
    canAccessRoute,
    navigateRoute,
    popBackstack,
    switchMode,
  });
});

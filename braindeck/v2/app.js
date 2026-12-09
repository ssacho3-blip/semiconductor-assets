/* BrainDeck V2.8 — Declarative 3-Mode Shell View Binder (MVVM, Single Dispatch + Clock Port).
 * Binds BrainDeckV2ShellViewModel + BrainDeckRustWasm + `bd_v2_*` storage + DI mount for sub-views.
 */
(function () {
  "use strict";

  const VM = window.BrainDeckV2ShellViewModel;
  const Wasm = window.BrainDeckRustWasmCore;
  if (!VM) return;

  function _readStorage(key) { try { return window.localStorage.getItem(key); } catch (_e) { return null; } }
  function _writeStorage(key, val) { try { window.localStorage.setItem(key, String(val)); return true; } catch (_e) { return false; } }

  function _detectPlatform() {
    const ab = window.BrainDeckAndroidBridge;
    const cap = window.Capacitor;
    if ((ab && typeof ab.isNativePlatform === "function" && ab.isNativePlatform())
      || (cap && typeof cap.isNativePlatform === "function" && cap.isNativePlatform())) {
      return "android_capacitor";
    }
    return /iPhone|iPad|iPod/i.test(String(navigator.userAgent || "")) ? "ios_pwa" : "web_pwa";
  }

  const clock = Object.freeze({
    wallMs: () => Date.now(),
    monoMs: () => (typeof performance !== "undefined" && typeof performance.now === "function" ? performance.now() : 0),
    tzOffsetMin: () => new Date().getTimezoneOffset(),
  });

  function _readInitialPrefs() {
    try {
      const raw = _readStorage("bd_v2_study_prefs");
      return raw ? JSON.parse(raw) : {};
    } catch (_e) { return {}; }
  }

  const savedMode = _readStorage(VM.STORAGE_KEYS.MODE);
  const store = VM.createShellStore({
    initialMode: savedMode || "kids",
    wasmCore: Wasm,
    platform: _detectPlatform(),
    clock,
    initialPrefs: _readInitialPrefs(),
  });

  const BlobStore = window.BrainDeckV2BlobStore || null;
  const CARDS_TS_KEY = "bd_v2_cards_ts";
  const savedCards = _readStorage(VM.STORAGE_KEYS.CARDS_STATE);
  const savedCardsTs = Number(_readStorage(CARDS_TS_KEY)) || 0;
  if (savedCards) store.hydrateLibraryState(savedCards);
  if (BlobStore && BlobStore.isSupported() && typeof BlobStore.getStateRecord === "function") {
    BlobStore.getStateRecord(VM.STORAGE_KEYS.CARDS_STATE).then((rec) => {
      const pick = BlobStore.selectNewerState(savedCards, savedCardsTs, rec);
      if (pick.source === "idb" && pick.value && store.hydrateLibraryState(pick.value).ok) {
        if (_writeStorage(VM.STORAGE_KEYS.CARDS_STATE, pick.value)) _writeStorage(CARDS_TS_KEY, pick.updatedAtMs);
        store.dispatch({ type: "QUEUE/SYNC" });
        render();
      }
    });
    if (typeof BlobStore.onExternalRevision === "function") {
      BlobStore.onExternalRevision(() => {
        BlobStore.getStateRecord(VM.STORAGE_KEYS.CARDS_STATE).then((rec) => {
          if (rec && rec.value && store.hydrateLibraryState(rec.value).ok) {
            store.dispatch({ type: "QUEUE/SYNC" });
            render();
          }
        });
      });
    }
  }
  const savedSession = _readStorage(VM.STORAGE_KEYS.ACTIVE_SESSION);
  if (savedSession) store.hydratePersistedSession(savedSession, clock.wallMs(), clock.monoMs());
  const savedGate = _readStorage(VM.STORAGE_KEYS.GATE_STATE);
  if (savedGate && typeof store.hydrateGateState === "function") store.hydrateGateState(savedGate, clock.wallMs());

  let pendingModeSwitch = null, statusTimer = null, lastGateFocus = null, forceStoreDrawerOpen = false;
  const renderListeners = [];

  const $ = (id) => document.getElementById(id);
  const el = {
    modePill: $("v2-mode-pill"), routeReadout: $("v2-route-readout"), statusBar: $("v2-status-bar"),
    navList: $("v2-nav-list"), sessionClock: $("v2-session-clock"), sessionStatus: $("v2-session-status"),
    sessionProgress: $("v2-session-progress-bar"), sessionCards: $("v2-session-cards-count"),
    sessionRewards: $("v2-session-reward-count"), arenaSection: $("v2-arena-section"),
    decksPanel: $("v2-decks-panel"), storePanel: $("v2-store-panel"), statsPanel: $("v2-stats-panel"),
    cardBadge: $("v2-card-index-badge"), cramBadge: $("v2-cram-indicator"), engineReadout: $("v2-engine-readout"),
    cardFront: $("v2-card-front"), cardHint: $("v2-card-hint"), kidsChoices: $("v2-kids-choices"),
    answerBox: $("v2-card-answer-box"), cardBack: $("v2-card-back"), cardMeta: $("v2-card-meta"),
    cardNote: $("v2-card-note"), answerDetails: $("v2-answer-details"),
    answerDetailsSummary: $("v2-answer-details-summary"), fsrsMetrics: $("v2-fsrs-metrics"),
    btnReveal: $("v2-btn-reveal"), ratingRow: $("v2-rating-row"), capPanel: $("v2-capability-panel"),
    capList: $("v2-capability-list"), gateModal: $("v2-parent-gate-modal"), gatePrompt: $("v2-gate-prompt"),
    gateInput: $("v2-gate-input"), gateFeedback: $("v2-gate-feedback"), btnGateCancel: $("v2-gate-cancel"),
    btnGateSubmit: $("v2-gate-submit"), btnParentGate: $("v2-btn-parent-gate"), btnBack: $("v2-btn-back"),
    btnPause: $("v2-btn-session-pause"), btnResume: $("v2-btn-session-resume"), btnThemeToggle: $("v2-btn-theme-toggle"),
  };

  function _applyTheme(theme) {
    const dark = theme === "dark";
    const val = dark ? "dark" : "light";
    document.documentElement.dataset.theme = val;
    document.body.dataset.theme = val;
    if (el.btnThemeToggle) {
      const label = dark ? "라이트 모드로 전환" : "다크 모드로 전환";
      el.btnThemeToggle.textContent = dark ? "라이트" : "다크 모드";
      el.btnThemeToggle.setAttribute("aria-label", label);
      el.btnThemeToggle.setAttribute("title", label);
    }
    const ab = window.BrainDeckAndroidBridge;
    if (ab && typeof ab.syncSystemBarsTheme === "function") { try { ab.syncSystemBarsTheme(dark); } catch (_e) {} }
  }
  const savedTheme = _readStorage("bd_v2_theme");
  const prefersDark = Boolean(window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
  _applyTheme(savedTheme === "dark" || (savedTheme !== "light" && prefersDark) ? "dark" : "light");
  if (el.btnThemeToggle) {
    el.btnThemeToggle.addEventListener("click", () => {
      const n = document.body.dataset.theme === "dark" ? "light" : "dark";
      _writeStorage("bd_v2_theme", n); _applyTheme(n);
    });
  }

  function _persistSessionOnly() {
    const ok = _writeStorage(VM.STORAGE_KEYS.ACTIVE_SESSION, store.serializeCurrentSession());
    if (!ok) _showStatus("저장 공간 부족으로 세션 상태가 저장되지 않았습니다.", true);
    return ok;
  }
  function _persistState() {
    const nowTs = clock.wallMs(), snap = store.getSnapshot(), libJson = store.serializeLibraryState();
    const ok1 = _writeStorage(VM.STORAGE_KEYS.MODE, snap.mode);
    const ok2 = _writeStorage(VM.STORAGE_KEYS.ACTIVE_SESSION, store.serializeCurrentSession());
    const ok3 = _writeStorage(VM.STORAGE_KEYS.CARDS_STATE, libJson);
    if (ok3) _writeStorage(CARDS_TS_KEY, nowTs);
    const ok4 = _writeStorage(VM.STORAGE_KEYS.GATE_STATE, store.serializeGateState());
    const hasIdb = Boolean(BlobStore && BlobStore.isSupported() && typeof BlobStore.putState === "function");
    if (hasIdb) {
      Promise.resolve().then(() => BlobStore.putState(VM.STORAGE_KEYS.CARDS_STATE, libJson, nowTs))
        .then((r) => { if (!ok3 && (!r || !r.ok)) _showStatus("저장 공간 부족으로 변경사항이 저장되지 않았습니다.", true); })
        .catch(() => { if (!ok3) _showStatus("저장 공간 부족으로 일부 변경사항이 저장되지 않았습니다.", true); });
    }
    if (!ok1 || !ok2 || (!ok3 && !hasIdb) || !ok4) {
      _showStatus("저장 공간 부족으로 일부 변경사항이 저장되지 않았습니다. JSON 백업을 권장합니다.", true);
      return false;
    }
    return true;
  }
  function _showStatus(msg, isError) {
    if (!el.statusBar) return;
    if (statusTimer) { clearTimeout(statusTimer); statusTimer = null; }
    if (!msg) { el.statusBar.hidden = true; el.statusBar.textContent = ""; return; }
    el.statusBar.hidden = false; el.statusBar.dataset.tone = isError ? "error" : "info";
    el.statusBar.textContent = `${msg} ✕`; el.statusBar.onclick = () => _showStatus("", false);
    if (!isError) statusTimer = setTimeout(() => _showStatus("", false), 4500);
  }
  function _openParentGate(targetMode) {
    lastGateFocus = document.activeElement; pendingModeSwitch = targetMode || null;
    const snap = store.getSnapshot();
    el.gatePrompt.textContent = snap.gateChallengePrompt; el.gateInput.value = "";
    el.gateFeedback.textContent = snap.gateLocked ? `잠금 대기 중 (${Math.ceil(snap.gateLockRemainingMs / 1000)}초)` : "";
    el.gateModal.hidden = false; el.gateInput.focus();
  }
  function _closeParentGate() {
    el.gateModal.hidden = true; pendingModeSwitch = null;
    if (lastGateFocus && typeof lastGateFocus.focus === "function") lastGateFocus.focus();
    lastGateFocus = null;
  }

  function _gradeFromInput(rawRating, source) {
    const PVM = window.BrainDeckV2CardPresenterVM;
    const eff = PVM ? PVM.gradeWithHint(rawRating, Boolean(appCtx.hintUsed)) : rawRating;
    const res = store.dispatch({ type: "STUDY/GRADE_CARD", rating: eff, source });
    if (!res.ok) _showStatus(`평가 오류: ${res.error_code}`, true);
    else if (res.allDueCompleted) _showStatus("오늘 예정된 복습을 모두 마쳤습니다!", false);
    else if (eff !== rawRating) _showStatus("힌트를 확인해 [좋음] 간격으로 정직하게 기록했습니다.", false);
    _persistState();
    render();
    return res;
  }

  function render() {
    const snap = store.getSnapshot();
    document.body.dataset.mode = snap.mode;
    el.modePill.textContent = snap.modeMeta.label;
    el.routeReadout.textContent = snap.route;

    document.querySelectorAll(".v2-mode-btn").forEach((btn) => {
      btn.setAttribute("aria-pressed", btn.dataset.targetMode === snap.mode ? "true" : "false");
    });

    el.navList.innerHTML = "";
    snap.modeMeta.navItems.forEach((item) => {
      const btn = document.createElement("button");
      btn.type = "button"; btn.className = "v2-nav-btn"; btn.textContent = item.label; btn.dataset.route = item.route;
      if (snap.route === item.route) btn.setAttribute("aria-current", "page");
      btn.addEventListener("click", () => {
        forceStoreDrawerOpen = false;
        const res = store.dispatch({ type: "NAV/GO", route: item.route, entryKind: "nav" });
        _showStatus(res.ok ? "" : `접근 제한: ${res.error_code}`, !res.ok);
        _persistState(); render();
      });
      el.navList.appendChild(btn);
    });

    el.sessionClock.textContent = snap.sessionClock;
    el.sessionStatus.textContent = snap.session.status; el.sessionStatus.dataset.status = snap.session.status;
    el.sessionProgress.style.transform = `scaleX(${Math.max(0, Math.min(1, snap.sessionProgressPct / 100))})`;
    el.sessionCards.textContent = String(snap.session.completedCards);
    el.sessionRewards.textContent = String(snap.session.rewardCount);
    el.btnPause.hidden = snap.session.status !== "active"; el.btnResume.hidden = snap.session.status !== "paused";

    el.cramBadge.hidden = snap.allowFsrsWrite;
    const wasmReady = Boolean(Wasm && typeof Wasm.isWasmLoaded === "function" && Wasm.isWasmLoaded());
    el.engineReadout.hidden = !snap.modeMeta.showRawFsrs;
    el.engineReadout.textContent = wasmReady ? "FSRS-6 준비됨" : "엔진 로드 중";

    const canManageCatalog = snap.mode !== "kids" || snap.parentUnlocked;
    if (!canManageCatalog) forceStoreDrawerOpen = false;
    const isPrintRoute = snap.route === "/student/print" || snap.route === "/pro/print";
    const isStatsRoute = snap.route === "/kids/rewards" || snap.route === "/student/stats" || snap.route === "/pro/stats";
    const isDecksRoute = snap.route === "/student/decks" || snap.route === "/pro/decks";
    const isStoreRoute = canManageCatalog && (snap.route === "/pro/store" || snap.route === "/student/decks" || forceStoreDrawerOpen);
    const isSettingsRoute = snap.route === "/pro/settings";
    const isFocusRoute = snap.route.endsWith("/review") || snap.route === "/student/cram";
    const showArena = !isPrintRoute && !isStatsRoute && !isDecksRoute && snap.route !== "/pro/store" && !isSettingsRoute;

    const deckStrip = document.getElementById("v2-deck-strip");
    if (deckStrip) deckStrip.hidden = isFocusRoute || isPrintRoute || isStatsRoute || isSettingsRoute;
    if (el.arenaSection) el.arenaSection.hidden = !showArena;
    if (el.decksPanel) el.decksPanel.hidden = !isDecksRoute;
    if (el.storePanel) el.storePanel.hidden = !isStoreRoute;
    if (el.statsPanel) el.statsPanel.hidden = !isStatsRoute;
    const printPanel = document.getElementById("v2-print-studio");
    if (printPanel) printPanel.hidden = !isPrintRoute;

    const card = snap.currentCard;
    if (card) {
      const PVM = window.BrainDeckV2CardPresenterVM;
      const badge = PVM
        ? PVM.formatDailyBadge(snap.cardIndex, snap.totalCards, snap.resolvedPolicy.effectiveNewCap, snap.activeDeckTitle, snap.dayOutcome)
        : { text: `${snap.cardIndex + 1} / ${snap.totalCards} · ${snap.activeDeckTitle}`, tooltip: "" };
      el.cardBadge.textContent = badge.text;
      if (badge.tooltip) el.cardBadge.title = badge.tooltip;
      const fmt = PVM ? PVM.presentCard(card) : { front: card.front, hint: card.hint, primary: card.back, meta: "", note: "" };
      const det = PVM && PVM.buildAnswerDetails
        ? PVM.buildAnswerDetails(fmt) : { hasDetails: Boolean(fmt.meta || fmt.note), label: "비고 보기", example: fmt.meta, note: fmt.note };
      el.cardFront.textContent = fmt.front || card.front;
      el.cardHint.textContent = fmt.hint;
      el.cardBack.textContent = fmt.primary;
      if (el.cardMeta) { el.cardMeta.textContent = det.example; el.cardMeta.hidden = !det.example; }
      if (el.cardNote) { el.cardNote.textContent = det.note; el.cardNote.hidden = !det.note; }
      if (el.answerDetailsSummary && det.label) el.answerDetailsSummary.textContent = det.label;
      if (el.answerDetails) {
        el.answerDetails.hidden = !(snap.answerRevealed && det.hasDetails);
        if (!snap.answerRevealed) el.answerDetails.open = false;
      }
      el.answerBox.hidden = !snap.answerRevealed;
      el.btnReveal.hidden = snap.answerRevealed;
      el.ratingRow.hidden = !snap.answerRevealed;

      if (snap.modeMeta.showRawFsrs && snap.answerRevealed) {
        el.fsrsMetrics.hidden = false;
        const m = card.memory;
        el.fsrsMetrics.textContent = `state=${m.state} · S=${Number(m.stability || 0).toFixed(2)} · D=${Number(m.difficulty || 0).toFixed(2)} · reps=${m.reps}`;
      } else {
        el.fsrsMetrics.hidden = true;
      }

      el.kidsChoices.innerHTML = "";
      const prefStyle = snap.resolvedPolicy.studyStyle || "auto";
      const showQuizChoices = prefStyle === "quiz" || (prefStyle === "auto" && snap.mode === "kids");
      if (showQuizChoices && Array.isArray(card.choices) && card.choices.length > 0) {
        el.kidsChoices.hidden = false;
        card.choices.forEach((choice) => {
          const cBtn = document.createElement("button");
          cBtn.type = "button"; cBtn.className = "v2-choice-btn";
          cBtn.textContent = PVM ? PVM.presentCard({ front: "", back: choice }).primary : choice;
          if (snap.answerRevealed) {
            if (choice === card.correctChoice) cBtn.dataset.state = "correct";
            else if (choice === snap.selectedChoice) cBtn.dataset.state = "wrong";
          }
          cBtn.addEventListener("click", () => {
            if (snap.answerRevealed) return;
            store.dispatch({ type: "STUDY/REVEAL_ANSWER", choiceText: choice }); render();
          });
          el.kidsChoices.appendChild(cBtn);
        });
      } else { el.kidsChoices.hidden = true; }
    }

    el.ratingRow.innerHTML = "";
    snap.modeMeta.ratingButtons.forEach((rb) => {
      const btn = document.createElement("button");
      btn.type = "button"; btn.className = "v2-rate-btn"; btn.dataset.rating = String(rb.rating);
      const lbl = document.createElement("span"); lbl.textContent = rb.label; btn.appendChild(lbl);
      if (snap.mode !== "kids") {
        const kbd = document.createElement("kbd"); kbd.className = "v2-keycap"; kbd.textContent = rb.keyHint;
        btn.appendChild(kbd);
      }
      btn.addEventListener("click", () => _gradeFromInput(rb.rating, "button"));
      el.ratingRow.appendChild(btn);
    });

    el.capPanel.hidden = !snap.modeMeta.showSettingsChrome;
    if (snap.modeMeta.showSettingsChrome) {
      el.capList.innerHTML = "";
      Object.entries(snap.capabilities).forEach(([k, v]) => {
        const dt = document.createElement("dt"); dt.textContent = k;
        const dd = document.createElement("dd"); dd.textContent = String(v);
        el.capList.append(dt, dd);
      });
    }

    if (window.__braindeck) {
      const baseDiag = store.buildDiagnostics(clock.wallMs());
      window.__braindeck.diag = appCtx.printStore ? { ...baseDiag, print: "ok", occlusion: "ok" } : baseDiag;
    }
    renderListeners.forEach((fn) => fn(snap));
  }

  document.querySelectorAll(".v2-mode-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.dataset.targetMode;
      forceStoreDrawerOpen = false;
      const res = store.dispatch({ type: "MODE/SWITCH", targetMode: target });
      if (!res.ok && res.error_code === "E_MODE_ISOLATION") { _openParentGate(target); return; }
      _showStatus(res.ok ? "" : `모드 전환 거부: ${res.error_code}`, !res.ok);
      _persistState(); render();
    });
  });

  document.querySelectorAll(".v2-preset-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const ms = Number(btn.dataset.durationMs);
      const res = store.dispatch({ type: "SESSION/START", durationMs: ms, replaceActive: true });
      _showStatus(res.ok ? "" : `세션 오류: ${res.error_code}`, !res.ok);
      _persistState(); render();
    });
  });

  el.btnPause.addEventListener("click", () => { store.dispatch({ type: "SESSION/PAUSE" }); _persistState(); render(); });
  el.btnResume.addEventListener("click", () => { store.dispatch({ type: "SESSION/RESUME" }); _persistState(); render(); });
  el.btnBack.addEventListener("click", () => { forceStoreDrawerOpen = false; store.dispatch({ type: "NAV/BACK" }); _persistState(); render(); });
  el.btnReveal.addEventListener("click", () => { store.dispatch({ type: "STUDY/REVEAL_ANSWER" }); render(); });
  el.btnParentGate.addEventListener("click", () => _openParentGate(null));
  el.btnGateCancel.addEventListener("click", _closeParentGate);
  el.gateModal.addEventListener("click", (ev) => { if (ev.target === el.gateModal) _closeParentGate(); });
  el.gateInput.addEventListener("keydown", (ev) => { if (ev.key === "Enter") { ev.preventDefault(); el.btnGateSubmit.click(); } });
  el.btnGateSubmit.addEventListener("click", () => {
    const res = store.dispatch({ type: "GATE/SUBMIT", rawInput: el.gateInput.value });
    if (!res.ok) {
      el.gateFeedback.textContent = res.error_code === "E_GATE_LOCKED"
        ? `3회 오류로 잠겼습니다 (${Math.ceil(res.remainingMs / 1000)}초 대기)` : `확인 실패 (${res.error_code})`;
      _writeStorage(VM.STORAGE_KEYS.GATE_STATE, store.serializeGateState());
      render();
      return;
    }
    const target = pendingModeSwitch;
    _closeParentGate();
    if (target) store.dispatch({ type: "MODE/SWITCH", targetMode: target });
    _showStatus("보호자 확인이 완료되었습니다", false);
    _persistState(); render();
  });

  window.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") {
      if (!el.gateModal.hidden) { ev.preventDefault(); _closeParentGate(); return; }
      const ep = document.getElementById("v2-easy-settings-panel");
      if (ep && !ep.hidden) { const cb = document.getElementById("v2-btn-close-easy-setup"); if (cb) cb.click(); return; }
      if (el.statusBar && !el.statusBar.hidden) { _showStatus("", false); return; }
      const ub = document.getElementById("v2-update-banner"); if (ub && !ub.hidden) ub.hidden = true;
      return;
    }
    if (!el.gateModal.hidden) return;
    if (ev.target && ["INPUT", "TEXTAREA", "SELECT"].includes(ev.target.tagName)) return;
    if (ev.code === "Space") {
      const snap = store.getSnapshot();
      if (!snap.answerRevealed && el.arenaSection && !el.arenaSection.hidden) {
        ev.preventDefault(); store.dispatch({ type: "STUDY/REVEAL_ANSWER" }); render();
      }
    } else if (["1", "2", "3", "4"].includes(ev.key)) {
      const snap = store.getSnapshot();
      const validBtn = snap.modeMeta.ratingButtons.some((b) => String(b.rating) === ev.key);
      if (snap.answerRevealed && el.arenaSection && !el.arenaSection.hidden && validBtn) {
        _gradeFromInput(Number(ev.key), "keyboard");
      }
    }
  });

  window.setInterval(() => {
    const prev = store.getSnapshot();
    if (document.hidden || prev.session.status !== "active") return;
    const tickRes = store.dispatch({ type: "SESSION/TICK" });
    _persistSessionOnly();
    const cur = store.getSnapshot();
    if (cur.session.status !== "active" || tickRes.completedNow) {
      if (tickRes.completedNow) _showStatus("미니 세션 목표 시간을 완주했습니다!", false);
      render();
      return;
    }
    el.sessionClock.textContent = cur.sessionClock;
    el.sessionCards.textContent = String(cur.session.completedCards);
    el.sessionRewards.textContent = String(cur.session.rewardCount);
    el.sessionProgress.style.transform = `scaleX(${Math.max(0, Math.min(1, cur.sessionProgressPct / 100))})`;
  }, 1000);

  window.__braindeck = { version: "2.8.0",
    store,
    persistState: _persistState,
    showStatus: _showStatus,
    openParentGate: _openParentGate,
    gradeFromInput: _gradeFromInput,
    hintUsed: false,
    printStore: null,
    getDiag: () => window.__braindeck.diag,
    refreshDiag: () => {
      const base = store.buildDiagnostics(clock.wallMs());
      const next = window.__braindeck.printStore ? { ...base, print: "ok", occlusion: "ok" } : base;
      window.__braindeck.diag = next;
      return next;
    },
    toggleStoreDrawer: (open) => {
      const snap = store.getSnapshot();
      if (open && snap.mode === "kids" && !snap.parentUnlocked) { _openParentGate(null); return; }
      forceStoreDrawerOpen = Boolean(open);
      render();
    },
    onRender: (fn) => { if (typeof fn === "function") renderListeners.push(fn); },
    render,
    diag: store.buildDiagnostics(clock.wallMs()),
  };
  const appCtx = window.__braindeck;
  window.BrainDeckV2MountView = (initFn) => { if (typeof initFn === "function") initFn(appCtx); };

  render();
  const rollbackLink = document.getElementById("v2-link-rollback-v1");
  if (rollbackLink) {
    rollbackLink.addEventListener("click", (ev) => {
      const snap = store.getSnapshot();
      if (snap.mode === "kids" && !snap.parentUnlocked) { ev.preventDefault(); _openParentGate(null); return; }
      const ab = window.BrainDeckAndroidBridge;
      if (ab && typeof ab.launchLegacyV1 === "function") { ev.preventDefault(); ab.launchLegacyV1(); }
    });
  }
  if (Wasm && typeof Wasm.initBrowserWasm === "function") {
    Wasm.initBrowserWasm("../wasm/braindeck_core.wasm")
      .then(() => { appCtx.refreshDiag(); render(); })
      .catch(() => { appCtx.refreshDiag(); render(); });
  }
})();

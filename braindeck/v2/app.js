/* BrainDeck V2 — Declarative 3-Mode Shell View Binder (MVVM).
 * Binds BrainDeckV2ShellViewModel + BrainDeckRustWasm + `bd_v2_*` namespaced localStorage + `window.__braindeck.diag`.
 */
(function () {
  "use strict";

  const VM = window.BrainDeckV2ShellViewModel;
  const Wasm = window.BrainDeckRustWasmCore;
  if (!VM) return;

  function _readDailyGoal(deckId) {
    let base = 20; try { const p = JSON.parse(_readStorage("bd_v2_study_prefs") || "{}"); base = Number(p.dailyGoal) > 0 ? Number(p.dailyGoal) : 20; } catch (_e) { base = 20; }
    return base + (deckId && window.__braindeck && window.__braindeck.getDailyBonus ? window.__braindeck.getDailyBonus(deckId) : 0);
  }
  function _readStorage(key) { try { return window.localStorage.getItem(key); } catch (_e) { return null; } }
  function _writeStorage(key, val) { try { window.localStorage.setItem(key, String(val)); return true; } catch (_e) { return false; } }

  function _detectPlatform() {
    if (
      (window.BrainDeckAndroidBridge && typeof window.BrainDeckAndroidBridge.isNativePlatform === "function" && window.BrainDeckAndroidBridge.isNativePlatform()) ||
      (window.Capacitor && typeof window.Capacitor.isNativePlatform === "function" && window.Capacitor.isNativePlatform())
    ) {
      return "android_capacitor";
    }
    const ua = String(navigator.userAgent || "");
    if (/iPhone|iPad|iPod/i.test(ua)) return "ios_pwa";
    return "web_pwa";
  }

  const savedMode = _readStorage(VM.STORAGE_KEYS.MODE);
  const store = VM.createShellStore({
    initialMode: savedMode || "kids",
    wasmCore: Wasm,
    platform: _detectPlatform(),
  });

  function _monoNow() {
    return typeof performance !== "undefined" && typeof performance.now === "function"
      ? performance.now()
      : Date.now();
  }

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
        if (window.__braindeck && window.__braindeck.syncQueue) window.__braindeck.syncQueue(); render();
      }
    });
    if (typeof BlobStore.onExternalRevision === "function") BlobStore.onExternalRevision(() => { BlobStore.getStateRecord(VM.STORAGE_KEYS.CARDS_STATE).then((rec) => { if (rec && rec.value && store.hydrateLibraryState(rec.value).ok) render(); }); });
  }
  const savedSession = _readStorage(VM.STORAGE_KEYS.ACTIVE_SESSION);
  if (savedSession) store.hydratePersistedSession(savedSession, Date.now(), _monoNow());
  const savedGate = _readStorage(VM.STORAGE_KEYS.GATE_STATE);
  if (savedGate && typeof store.hydrateGateState === "function") store.hydrateGateState(savedGate, Date.now());

  let pendingModeSwitch = null, statusTimer = null, lastGateFocus = null;
  let forceStoreDrawerOpen = false;
  const renderListeners = [];

  const el = {
    modePill: document.getElementById("v2-mode-pill"),
    routeReadout: document.getElementById("v2-route-readout"),
    statusBar: document.getElementById("v2-status-bar"),
    navList: document.getElementById("v2-nav-list"),
    sessionClock: document.getElementById("v2-session-clock"),
    sessionStatus: document.getElementById("v2-session-status"),
    sessionProgress: document.getElementById("v2-session-progress-bar"),
    sessionCards: document.getElementById("v2-session-cards-count"),
    sessionRewards: document.getElementById("v2-session-reward-count"),
    arenaSection: document.getElementById("v2-arena-section"),
    decksPanel: document.getElementById("v2-decks-panel"),
    storePanel: document.getElementById("v2-store-panel"),
    statsPanel: document.getElementById("v2-stats-panel"),
    cardBadge: document.getElementById("v2-card-index-badge"),
    cramBadge: document.getElementById("v2-cram-indicator"),
    engineReadout: document.getElementById("v2-engine-readout"),
    cardFront: document.getElementById("v2-card-front"),
    cardHint: document.getElementById("v2-card-hint"),
    kidsChoices: document.getElementById("v2-kids-choices"),
    answerBox: document.getElementById("v2-card-answer-box"),
    cardBack: document.getElementById("v2-card-back"),
    cardMeta: document.getElementById("v2-card-meta"), cardNote: document.getElementById("v2-card-note"), answerDetails: document.getElementById("v2-answer-details"), answerDetailsSummary: document.getElementById("v2-answer-details-summary"),
    fsrsMetrics: document.getElementById("v2-fsrs-metrics"),
    btnReveal: document.getElementById("v2-btn-reveal"),
    ratingRow: document.getElementById("v2-rating-row"),
    capPanel: document.getElementById("v2-capability-panel"),
    capList: document.getElementById("v2-capability-list"),
    gateModal: document.getElementById("v2-parent-gate-modal"),
    gatePrompt: document.getElementById("v2-gate-prompt"),
    gateInput: document.getElementById("v2-gate-input"),
    gateFeedback: document.getElementById("v2-gate-feedback"),
    btnGateCancel: document.getElementById("v2-gate-cancel"),
    btnGateSubmit: document.getElementById("v2-gate-submit"),
    btnParentGate: document.getElementById("v2-btn-parent-gate"),
    btnBack: document.getElementById("v2-btn-back"),
    btnPause: document.getElementById("v2-btn-session-pause"),
    btnResume: document.getElementById("v2-btn-session-resume"),
    btnThemeToggle: document.getElementById("v2-btn-theme-toggle"),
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
    if (window.BrainDeckAndroidBridge && typeof window.BrainDeckAndroidBridge.syncSystemBarsTheme === "function") {
      try { window.BrainDeckAndroidBridge.syncSystemBarsTheme(dark); } catch (_e) {}
    }
  }
  const savedTheme = _readStorage("bd_v2_theme");
  _applyTheme(savedTheme === "dark" || (savedTheme !== "light" && Boolean(window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches)) ? "dark" : "light");
  if (el.btnThemeToggle) el.btnThemeToggle.addEventListener("click", () => { const n = document.body.dataset.theme === "dark" ? "light" : "dark"; _writeStorage("bd_v2_theme", n); _applyTheme(n); });

  function _persistSessionOnly() {
    const ok = _writeStorage(VM.STORAGE_KEYS.ACTIVE_SESSION, store.serializeCurrentSession());
    if (!ok) _showStatus("저장 공간 부족으로 세션 상태가 저장되지 않았습니다.", true);
    return ok;
  }
  function _persistState() {
    const nowTs = Date.now();
    const snap = store.getSnapshot(nowTs);
    const libJson = store.serializeLibraryState();
    const ok1 = _writeStorage(VM.STORAGE_KEYS.MODE, snap.mode);
    const ok2 = _writeStorage(VM.STORAGE_KEYS.ACTIVE_SESSION, store.serializeCurrentSession());
    const ok3 = _writeStorage(VM.STORAGE_KEYS.CARDS_STATE, libJson);
    if (ok3) _writeStorage(CARDS_TS_KEY, nowTs);
    const ok4 = typeof store.serializeGateState === "function" ? _writeStorage(VM.STORAGE_KEYS.GATE_STATE, store.serializeGateState()) : true;
    const hasIdb = Boolean(BlobStore && BlobStore.isSupported() && typeof BlobStore.putState === "function");
    if (hasIdb) Promise.resolve().then(() => BlobStore.putState(VM.STORAGE_KEYS.CARDS_STATE, libJson, nowTs)).then((r) => { if (!ok3 && (!r || !r.ok)) _showStatus("저장 공간 부족(IDB/localStorage)으로 변경사항이 저장되지 않았습니다. JSON 백업을 권장합니다.", true); }).catch(() => { if (!ok3) _showStatus("저장 공간 부족으로 일부 변경사항이 저장되지 않았습니다.", true); });
    if (!ok1 || !ok2 || (!ok3 && !hasIdb) || !ok4) { _showStatus("저장 공간 부족으로 일부 변경사항이 저장되지 않았습니다. JSON 백업을 권장합니다.", true); return false; }
    return true;
  }

  function _showStatus(msg, isError) {
    if (!el.statusBar) return; if (statusTimer) { clearTimeout(statusTimer); statusTimer = null; }
    if (!msg) { el.statusBar.hidden = true; el.statusBar.textContent = ""; return; }
    el.statusBar.hidden = false; el.statusBar.dataset.tone = isError ? "error" : "info"; el.statusBar.textContent = `${msg} ✕`; el.statusBar.onclick = () => _showStatus("", false); if (!isError) statusTimer = setTimeout(() => _showStatus("", false), 4500);
  }

  function _openParentGate(targetMode) {
    lastGateFocus = document.activeElement; pendingModeSwitch = targetMode || null;
    const snap = store.getSnapshot(Date.now());
    el.gatePrompt.textContent = snap.gateChallengePrompt; el.gateInput.value = "";
    el.gateFeedback.textContent = snap.gateLocked ? `잠금 대기 중 (${Math.ceil(snap.gateLockRemainingMs / 1000)}초)` : "";
    el.gateModal.hidden = false; el.gateInput.focus();
  }
  function _closeParentGate() {
    el.gateModal.hidden = true; pendingModeSwitch = null;
    if (lastGateFocus && typeof lastGateFocus.focus === "function") lastGateFocus.focus();
    lastGateFocus = null;
  }

  function render() {
    const now = Date.now();
    const snap = store.getSnapshot(now);
    document.body.dataset.mode = snap.mode;
    el.modePill.textContent = snap.modeMeta.label;
    el.routeReadout.textContent = snap.route;

    document.querySelectorAll(".v2-mode-btn").forEach((btn) => {
      btn.setAttribute("aria-pressed", btn.dataset.targetMode === snap.mode ? "true" : "false");
    });

    el.navList.innerHTML = "";
    snap.modeMeta.navItems.forEach((item) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "v2-nav-btn";
      btn.textContent = item.label;
      btn.dataset.route = item.route;
      if (snap.route === item.route) btn.setAttribute("aria-current", "page");
      btn.addEventListener("click", () => {
        forceStoreDrawerOpen = false;
        const res = store.navigate(item.route, Date.now(), "nav");
        _showStatus(res.ok ? "" : `접근 제한: ${res.error_code}`, !res.ok);
        _persistState();
        render();
      });
      el.navList.appendChild(btn);
    });

    el.sessionClock.textContent = snap.sessionClock;
    el.sessionStatus.textContent = snap.session.status; el.sessionStatus.dataset.status = snap.session.status;
    el.sessionProgress.style.transform = `scaleX(${Math.max(0, Math.min(1, snap.sessionProgressPct / 100))})`;
    el.sessionCards.textContent = String(snap.session.completedCards); el.sessionRewards.textContent = String(snap.session.rewardCount);
    el.btnPause.hidden = snap.session.status !== "active"; el.btnResume.hidden = snap.session.status !== "paused";

    el.cramBadge.hidden = snap.allowFsrsWrite;
    const wasmReady = Boolean(Wasm && typeof Wasm.isWasmLoaded === "function" && Wasm.isWasmLoaded());
    el.engineReadout.hidden = !snap.modeMeta.showRawFsrs;
    el.engineReadout.textContent = wasmReady ? "FSRS-6 준비됨" : "엔진 로드 중";

    // Route-aware panel visibility (real screens per tab + Focus Review chrome reduction + Kids Parental Gate)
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
      const FVM = window.BrainDeckV2FsrsPreviewVM;
      const baseGoal = _readDailyGoal();
      const bonus = window.__braindeck && typeof window.__braindeck.getDailyBonus === "function" ? window.__braindeck.getDailyBonus(snap.activeDeckId) : 0;
      const activeDeckObj = snap.decks.find((d) => d.id === snap.activeDeckId);
      const qOpts = window.__braindeck && typeof window.__braindeck.getQueueOpts === "function" ? window.__braindeck.getQueueOpts(snap.activeDeckId) : null;
      const qSummary = window.BrainDeckV2SrsScheduler && activeDeckObj ? window.BrainDeckV2SrsScheduler.computeThreeColorQueue(activeDeckObj.cards, snap.reviewHistory, Date.now(), new Date().getTimezoneOffset(), qOpts || { newCardsPerDay: baseGoal }, snap.activeDeckId, { extraNewQuota: bonus, reviewAheadDays: qOpts ? qOpts.reviewAheadDays : 0 }) : (FVM && FVM.computeDeckQueueSummary && activeDeckObj ? FVM.computeDeckQueueSummary(activeDeckObj.cards, snap.reviewHistory, Date.now(), new Date().getTimezoneOffset(), baseGoal, snap.activeDeckId, bonus) : null);
      const badge = PVM ? PVM.formatDailyBadge(snap.cardIndex, snap.totalCards, baseGoal + bonus, snap.activeDeckTitle, qSummary) : { text: `${snap.cardIndex + 1} / ${snap.totalCards} · ${snap.activeDeckTitle}`, tooltip: "" };
      el.cardBadge.textContent = badge.text;
      if (badge.tooltip) el.cardBadge.title = badge.tooltip;
      const fmt = PVM ? PVM.presentCard(card) : { front: card.front, hint: card.hint, primary: card.back, meta: "", note: "" };
      const det = PVM && PVM.buildAnswerDetails ? PVM.buildAnswerDetails(fmt) : { hasDetails: Boolean(fmt.meta || fmt.note), label: "비고 보기", example: fmt.meta, note: fmt.note };
      el.cardFront.textContent = fmt.front || card.front;
      el.cardHint.textContent = fmt.hint;
      el.cardBack.textContent = fmt.primary;
      if (el.cardMeta) { el.cardMeta.textContent = det.example; el.cardMeta.hidden = !det.example; }
      if (el.cardNote) { el.cardNote.textContent = det.note; el.cardNote.hidden = !det.note; }
      if (el.answerDetailsSummary && det.label && el.answerDetailsSummary.textContent !== det.label) el.answerDetailsSummary.textContent = det.label;
      if (el.answerDetails) { el.answerDetails.hidden = !(snap.answerRevealed && det.hasDetails); if (!snap.answerRevealed) el.answerDetails.open = false; }
      el.answerBox.hidden = !snap.answerRevealed; el.btnReveal.hidden = snap.answerRevealed; el.ratingRow.hidden = !snap.answerRevealed;

      if (snap.modeMeta.showRawFsrs && snap.answerRevealed) {
        el.fsrsMetrics.hidden = false;
        el.fsrsMetrics.textContent = `state=${card.memory.state} · S=${Number(card.memory.stability || 0).toFixed(2)} · D=${Number(card.memory.difficulty || 0).toFixed(2)} · reps=${card.memory.reps}`;
      } else {
        el.fsrsMetrics.hidden = true;
      }

      el.kidsChoices.innerHTML = "";
      let prefStyle = "auto";
      try {
        const rawPrefs = window.localStorage.getItem("bd_v2_study_prefs");
        if (rawPrefs) prefStyle = JSON.parse(rawPrefs).studyStyle || "auto";
      } catch (_e) {}
      const showQuizChoices = prefStyle === "quiz" || (prefStyle === "auto" && snap.mode === "kids");
      if (showQuizChoices && Array.isArray(card.choices) && card.choices.length > 0) {
        el.kidsChoices.hidden = false;
        card.choices.forEach((choice) => {
          const cBtn = document.createElement("button");
          cBtn.type = "button";
          cBtn.className = "v2-choice-btn";
          cBtn.textContent = PVM ? PVM.presentCard({ front: "", back: choice }).primary : choice;
          if (snap.answerRevealed) {
            if (choice === card.correctChoice) cBtn.dataset.state = "correct";
            else if (choice === snap.selectedChoice) cBtn.dataset.state = "wrong";
          }
          cBtn.addEventListener("click", () => {
            if (snap.answerRevealed) return;
            store.revealAnswer(choice);
            render();
          });
          el.kidsChoices.appendChild(cBtn);
        });
      } else {
        el.kidsChoices.hidden = true;
      }
    }

    el.ratingRow.innerHTML = "";
    snap.modeMeta.ratingButtons.forEach((rb) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "v2-rate-btn";
      btn.dataset.rating = String(rb.rating);
      const lbl = document.createElement("span");
      lbl.textContent = rb.label;
      btn.appendChild(lbl);
      if (snap.mode !== "kids") {
        const kbd = document.createElement("kbd");
        kbd.className = "v2-keycap";
        kbd.textContent = rb.keyHint;
        btn.appendChild(kbd);
      }
      btn.addEventListener("click", () => {
        const effRating = window.BrainDeckV2CardPresenterVM ? window.BrainDeckV2CardPresenterVM.gradeWithHint(rb.rating, Boolean(window.__braindeck && window.__braindeck.hintUsed)) : rb.rating;
        const res = store.gradeCurrentCard(effRating, Date.now(), new Date().getTimezoneOffset(), window.__braindeck && window.__braindeck.getQueueOpts ? window.__braindeck.getQueueOpts(snap.activeDeckId) : { dailyGoal: _readDailyGoal(snap.activeDeckId) });
        if (!res.ok) _showStatus(`평가 오류: ${res.error_code}`, true);
        else _showStatus(res.allDueCompleted ? "오늘 예정된 복습을 모두 마쳤습니다!" : (effRating !== rb.rating ? "힌트를 확인해 [좋음] 간격으로 정직하게 기록했습니다." : ""), false);
        _persistState(); render();
      });
      el.ratingRow.appendChild(btn);
    });

    el.capPanel.hidden = !snap.modeMeta.showSettingsChrome;
    if (snap.modeMeta.showSettingsChrome) {
      el.capList.innerHTML = "";
      Object.entries(snap.capabilities).forEach(([k, v]) => {
        const dt = document.createElement("dt");
        dt.textContent = k;
        const dd = document.createElement("dd");
        dd.textContent = String(v);
        el.capList.appendChild(dt);
        el.capList.appendChild(dd);
      });
    }

    if (window.__braindeck) {
      const baseDiag = store.buildDiagnostics(now);
      window.__braindeck.diag = window.__braindeck.printStore
        ? { ...baseDiag, print: "ok", occlusion: "ok" }
        : baseDiag;
    }
    renderListeners.forEach((fn) => fn(snap));
  }

  document.querySelectorAll(".v2-mode-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.dataset.targetMode;
      forceStoreDrawerOpen = false;
      const res = store.requestModeSwitch(target, Date.now());
      if (!res.ok && res.error_code === "E_MODE_ISOLATION") {
        _openParentGate(target);
        return;
      }
      _showStatus(res.ok ? "" : `모드 전환 거부: ${res.error_code}`, !res.ok);
      _persistState();
      render();
    });
  });

  document.querySelectorAll(".v2-preset-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const ms = Number(btn.dataset.durationMs);
      const res = store.startMiniSession(ms, Date.now(), undefined, _monoNow());
      _showStatus(res.ok ? "" : `세션 오류: ${res.error_code}`, !res.ok);
      _persistState();
      render();
    });
  });

  el.btnPause.addEventListener("click", () => { store.pauseMiniSession(_monoNow()); _persistState(); render(); });
  el.btnResume.addEventListener("click", () => { store.resumeMiniSession(Date.now(), _monoNow()); _persistState(); render(); });
  el.btnBack.addEventListener("click", () => { forceStoreDrawerOpen = false; store.back(Date.now()); _persistState(); render(); });
  el.btnReveal.addEventListener("click", () => { store.revealAnswer(); render(); });
  el.btnParentGate.addEventListener("click", () => _openParentGate(null));
  el.btnGateCancel.addEventListener("click", _closeParentGate);
  el.gateModal.addEventListener("click", (ev) => { if (ev.target === el.gateModal) _closeParentGate(); });
  el.gateInput.addEventListener("keydown", (ev) => { if (ev.key === "Enter") { ev.preventDefault(); el.btnGateSubmit.click(); } });
  el.btnGateSubmit.addEventListener("click", () => {
    const res = store.submitParentGate(el.gateInput.value, Date.now());
    if (!res.ok) {
      el.gateFeedback.textContent = res.error_code === "E_GATE_LOCKED"
        ? `3회 오류로 잠겼습니다 (${Math.ceil(res.remainingMs / 1000)}초 대기)`
        : `확인 실패 (${res.error_code})`;
      if (typeof store.serializeGateState === "function") _writeStorage(VM.STORAGE_KEYS.GATE_STATE, store.serializeGateState());
      render();
      return;
    }
    const target = pendingModeSwitch;
    _closeParentGate();
    if (target) store.requestModeSwitch(target, Date.now());
    _showStatus("보호자 확인이 완료되었습니다", false);
    _persistState();
    render();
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
      const snap = store.getSnapshot(Date.now());
      if (!snap.answerRevealed && el.arenaSection && !el.arenaSection.hidden) { ev.preventDefault(); store.revealAnswer(); render(); }
    } else if (["1", "2", "3", "4"].includes(ev.key)) {
      const snap = store.getSnapshot(Date.now());
      if (snap.answerRevealed && el.arenaSection && !el.arenaSection.hidden && snap.modeMeta.ratingButtons.some((b) => String(b.rating) === ev.key)) {
        const eff = window.BrainDeckV2CardPresenterVM ? window.BrainDeckV2CardPresenterVM.gradeWithHint(Number(ev.key), Boolean(window.__braindeck && window.__braindeck.hintUsed)) : Number(ev.key);
        const res = store.gradeCurrentCard(eff, Date.now(), new Date().getTimezoneOffset(), window.__braindeck && window.__braindeck.getQueueOpts ? window.__braindeck.getQueueOpts(snap.activeDeckId) : { dailyGoal: _readDailyGoal(snap.activeDeckId) });
        if (res.ok && res.allDueCompleted) _showStatus("오늘 예정된 복습을 모두 마쳤습니다!", false);
        _persistState(); render();
      }
    }
  });
  window.setInterval(() => {
    const prev = store.getSnapshot(Date.now());
    if (prev.session.status !== "active") return;
    store.tickMiniSession(_monoNow()); _persistSessionOnly();
    const cur = store.getSnapshot(Date.now());
    if (cur.session.status !== "active") { render(); return; }
    el.sessionClock.textContent = cur.sessionClock; el.sessionCards.textContent = String(cur.session.completedCards); el.sessionRewards.textContent = String(cur.session.rewardCount);
    el.sessionProgress.style.transform = `scaleX(${Math.max(0, Math.min(1, cur.sessionProgressPct / 100))})`;
  }, 1000);
  window.__braindeck = {
    version: "2.7.1",
    store,
    diag: store.buildDiagnostics(Date.now()),
    refreshDiag: () => {
      const base = store.buildDiagnostics(Date.now());
      window.__braindeck.diag = window.__braindeck.printStore ? { ...base, print: "ok", occlusion: "ok" } : base;
      return window.__braindeck.diag;
    },
    persistState: _persistState,
    showStatus: _showStatus,
    openParentGate: _openParentGate,
    toggleStoreDrawer: (open) => {
      const snap = store.getSnapshot(Date.now());
      if (open && snap.mode === "kids" && !snap.parentUnlocked) {
        _openParentGate(null);
        return;
      }
      forceStoreDrawerOpen = Boolean(open);
      render();
    },
    onRender: (fn) => { if (typeof fn === "function") renderListeners.push(fn); },
    render,
  };

  render();
  const rollbackLink = document.getElementById("v2-link-rollback-v1");
  if (rollbackLink) rollbackLink.addEventListener("click", (ev) => {
    const snap = store.getSnapshot(Date.now());
    if (snap.mode === "kids" && !snap.parentUnlocked) { ev.preventDefault(); _openParentGate(null); return; }
    if (window.BrainDeckAndroidBridge && typeof window.BrainDeckAndroidBridge.launchLegacyV1 === "function") { ev.preventDefault(); window.BrainDeckAndroidBridge.launchLegacyV1(); }
  });
  if (Wasm && typeof Wasm.initBrowserWasm === "function") Wasm.initBrowserWasm("../wasm/braindeck_core.wasm").then(() => { window.__braindeck.refreshDiag(); render(); }).catch(() => { window.__braindeck.refreshDiag(); render(); });
})();

/* BrainDeck V2 Stage S2 — Declarative 3-Mode Shell View Binder (MVVM).
 * Binds BrainDeckV2ShellViewModel + BrainDeckRustWasm + `bd_v2_*` namespaced localStorage + `window.__braindeck.diag`.
 */
(function () {
  "use strict";

  const VM = window.BrainDeckV2ShellViewModel;
  const Wasm = window.BrainDeckRustWasmCore;
  if (!VM) return;

  function _readStorage(key) {
    try {
      return window.localStorage.getItem(key);
    } catch (_e) {
      return null;
    }
  }

  function _writeStorage(key, val) {
    try {
      window.localStorage.setItem(key, String(val));
    } catch (_e) {}
  }

  function _detectPlatform() {
    if (window.Capacitor && typeof window.Capacitor.isNativePlatform === "function" && window.Capacitor.isNativePlatform()) {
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

  // Restore active mini-session across reloads / browser restart (Instant Resume Q3)
  const savedSession = _readStorage(VM.STORAGE_KEYS.ACTIVE_SESSION);
  if (savedSession) {
    store.hydratePersistedSession(savedSession, Date.now(), _monoNow());
  }

  let pendingModeSwitch = null;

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
    cardBadge: document.getElementById("v2-card-index-badge"),
    cramBadge: document.getElementById("v2-cram-indicator"),
    engineReadout: document.getElementById("v2-engine-readout"),
    cardFront: document.getElementById("v2-card-front"),
    cardHint: document.getElementById("v2-card-hint"),
    kidsChoices: document.getElementById("v2-kids-choices"),
    answerBox: document.getElementById("v2-card-answer-box"),
    cardBack: document.getElementById("v2-card-back"),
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
  };

  function _persistState() {
    const snap = store.getSnapshot(Date.now());
    _writeStorage(VM.STORAGE_KEYS.MODE, snap.mode);
    _writeStorage(VM.STORAGE_KEYS.ACTIVE_SESSION, store.serializeCurrentSession());
  }

  function _showStatus(msg, isError) {
    if (!el.statusBar) return;
    if (!msg) {
      el.statusBar.hidden = true;
      el.statusBar.textContent = "";
      return;
    }
    el.statusBar.hidden = false;
    el.statusBar.dataset.tone = isError ? "error" : "info";
    el.statusBar.textContent = msg;
  }

  function _openParentGate(targetMode) {
    pendingModeSwitch = targetMode || null;
    const snap = store.getSnapshot(Date.now());
    el.gatePrompt.textContent = snap.gateChallengePrompt;
    el.gateInput.value = "";
    el.gateFeedback.textContent = snap.gateLocked
      ? `잠금 대기 중 (${Math.ceil(snap.gateLockRemainingMs / 1000)}초)`
      : "";
    el.gateModal.hidden = false;
    el.gateInput.focus();
  }

  function _closeParentGate() {
    el.gateModal.hidden = true;
    pendingModeSwitch = null;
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
        const res = store.navigate(item.route, Date.now(), "nav");
        _showStatus(res.ok ? "" : `접근 제한: ${res.error_code}`, !res.ok);
        _persistState();
        render();
      });
      el.navList.appendChild(btn);
    });

    el.sessionClock.textContent = snap.sessionClock;
    el.sessionStatus.textContent = snap.session.status;
    el.sessionProgress.style.transform = `scaleX(${Math.max(0, Math.min(1, snap.sessionProgressPct / 100))})`;
    el.sessionCards.textContent = String(snap.session.completedCards);
    el.sessionRewards.textContent = String(snap.session.rewardCount);

    el.cramBadge.hidden = snap.allowFsrsWrite;
    const wasmReady = Boolean(Wasm && typeof Wasm.isWasmLoaded === "function" && Wasm.isWasmLoaded());
    el.engineReadout.textContent = wasmReady ? "Rust/WASM FSRS-6" : "WASM 로드 중";

    const card = snap.currentCard;
    if (card) {
      el.cardBadge.textContent = card.cardGuid;
      el.cardFront.textContent = card.front;
      el.cardHint.textContent = card.hint;
      el.cardBack.textContent = card.back;
      el.answerBox.hidden = !snap.answerRevealed;
      el.btnReveal.hidden = snap.answerRevealed;
      el.ratingRow.hidden = !snap.answerRevealed;

      if (snap.modeMeta.showRawFsrs && snap.answerRevealed) {
        el.fsrsMetrics.hidden = false;
        el.fsrsMetrics.textContent = `state=${card.memory.state} · S=${Number(card.memory.stability || 0).toFixed(2)} · D=${Number(card.memory.difficulty || 0).toFixed(2)} · reps=${card.memory.reps}`;
      } else {
        el.fsrsMetrics.hidden = true;
      }

      el.kidsChoices.innerHTML = "";
      if (snap.mode === "kids" && !snap.answerRevealed && Array.isArray(card.choices)) {
        el.kidsChoices.hidden = false;
        card.choices.forEach((choice) => {
          const cBtn = document.createElement("button");
          cBtn.type = "button";
          cBtn.className = "v2-choice-btn";
          cBtn.textContent = choice;
          cBtn.addEventListener("click", () => {
            store.revealAnswer();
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
        const res = store.gradeCurrentCard(rb.rating, Date.now());
        if (!res.ok) _showStatus(`평가 오류: ${res.error_code}`, true);
        else _showStatus("", false);
        _persistState();
        render();
      });
      el.ratingRow.appendChild(btn);
    });

    el.capPanel.hidden = !snap.modeMeta.showSettingsChrome;
    const printPanel = document.getElementById("v2-print-studio");
    if (printPanel) {
      printPanel.hidden = snap.route !== "/student/print" && snap.route !== "/pro/print";
    }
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
  }

  // Event wiring
  document.querySelectorAll(".v2-mode-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.dataset.targetMode;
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
      const res = store.startMiniSession(ms, Date.now(), "starter", _monoNow());
      _showStatus(res.ok ? "" : `세션 오류: ${res.error_code}`, !res.ok);
      _persistState();
      render();
    });
  });

  el.btnPause.addEventListener("click", () => {
    store.pauseMiniSession(_monoNow());
    _persistState();
    render();
  });

  el.btnResume.addEventListener("click", () => {
    store.resumeMiniSession(Date.now(), _monoNow());
    _persistState();
    render();
  });

  el.btnBack.addEventListener("click", () => {
    store.back(Date.now());
    _persistState();
    render();
  });

  el.btnReveal.addEventListener("click", () => {
    store.revealAnswer();
    render();
  });

  el.btnParentGate.addEventListener("click", () => _openParentGate(null));
  el.btnGateCancel.addEventListener("click", _closeParentGate);
  el.btnGateSubmit.addEventListener("click", () => {
    const res = store.submitParentGate(el.gateInput.value, Date.now());
    if (!res.ok) {
      el.gateFeedback.textContent =
        res.error_code === "E_GATE_LOCKED"
          ? `3회 오류로 잠겼습니다 (${Math.ceil(res.remainingMs / 1000)}초 대기)`
          : `확인 실패 (${res.error_code})`;
      render();
      return;
    }
    const target = pendingModeSwitch;
    _closeParentGate();
    if (target) {
      store.requestModeSwitch(target, Date.now());
    }
    _showStatus("보호자 확인이 완료되었습니다", false);
    _persistState();
    render();
  });

  window.addEventListener("keydown", (ev) => {
    if (!el.gateModal.hidden) return;
    if (ev.code === "Space") {
      const snap = store.getSnapshot(Date.now());
      if (!snap.answerRevealed) {
        ev.preventDefault();
        store.revealAnswer();
        render();
      }
    } else if (["1", "2", "3", "4"].includes(ev.key)) {
      const snap = store.getSnapshot(Date.now());
      if (snap.answerRevealed && snap.modeMeta.ratingButtons.some((b) => String(b.rating) === ev.key)) {
        store.gradeCurrentCard(Number(ev.key), Date.now());
        _persistState();
        render();
      }
    }
  });

  window.setInterval(() => {
    const snap = store.getSnapshot(Date.now());
    if (snap.session.status === "active") {
      store.tickMiniSession(_monoNow());
      _persistState();
      render();
    }
  }, 1000);

  // Wiring Gate W4 live diagnostic contract (`window.__braindeck`)
  window.__braindeck = {
    version: "2.0.0",
    store,
    diag: store.buildDiagnostics(Date.now()),
    refreshDiag: () => {
      const base = store.buildDiagnostics(Date.now());
      window.__braindeck.diag = window.__braindeck.printStore ? { ...base, print: "ok", occlusion: "ok" } : base;
      return window.__braindeck.diag;
    },
    render,
  };

  render();

  // Architecture Invariant #4: Register V2 Service Worker ONLY on Web/iOS PWA (NEVER in native Android WebView!)
  if (_detectPlatform() !== "android_capacitor" && typeof navigator !== "undefined" && "serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }

  if (Wasm && typeof Wasm.initBrowserWasm === "function") {
    Wasm.initBrowserWasm("../wasm/braindeck_core.wasm")
      .then(() => {
        window.__braindeck.refreshDiag();
        render();
      })
      .catch(() => {
        window.__braindeck.refreshDiag();
        render();
      });
  }
})();

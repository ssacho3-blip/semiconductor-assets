/* BrainDeck V2.3 — Thin Auto-Update View & Platform Wiring (<= 450 LOC).
 * 1) Web / iOS PWA: Service Worker `updateViaCache: "none"` + explicit `BRAINDECK_SKIP_WAITING`
 *    handshake + redundant-worker & timeout recovery + reload ONLY on `controllerchange`.
 * 2) Android Native WebView Shell: confirms OTA boot health ONLY after full app/WASM startup
 *    (`diag.fsrs6 === "ok"` + rendered) bound to page-start `window.__braindeckBootToken`,
 *    and recovers cleanly if native activation fails or rejects.
 */
(function () {
  "use strict";

  const VM = window.BrainDeckV2AutoUpdateVM;
  if (!VM) return;

  const RELOAD_STAMP_KEY = "braindeck_v2_last_auto_reload_ms";
  const PERIODIC_CHECK_MS = 30 * 60 * 1000;
  const HANDSHAKE_TIMEOUT_MS = 5000;
  let lastCheckedMs = 0;
  let swRegistration = null;
  let reloadScheduled = false;
  let pendingUpdateInfo = null;
  let waitingWorker = null;
  let awaitingControllerReload = false;
  let handshakeTimerId = null;
  let bootConfirmedSent = false;

  function _bridge() {
    return window.BrainDeckAndroidBridge || null;
  }

  function _isAndroidNative() {
    const b = _bridge();
    if (b && typeof b.isNativePlatform === "function") {
      try { return Boolean(b.isNativePlatform()); } catch (_e) { return false; }
    }
    return Boolean(window.Capacitor && typeof window.Capacitor.isNativePlatform === "function" && window.Capacitor.isNativePlatform());
  }

  function _readLastReloadMs() {
    try {
      const raw = window.sessionStorage ? window.sessionStorage.getItem(RELOAD_STAMP_KEY) : null;
      return raw ? Number(raw) : 0;
    } catch (_e) {
      return 0;
    }
  }

  function _writeLastReloadMs(ts) {
    try {
      if (window.sessionStorage) window.sessionStorage.setItem(RELOAD_STAMP_KEY, String(ts));
    } catch (_e) {}
  }

  function _clearHandshakeTimer() {
    if (handshakeTimerId !== null) {
      window.clearTimeout(handshakeTimerId);
      handshakeTimerId = null;
    }
  }

  function _collectUiActivityState() {
    const active = document.activeElement;
    const tag = active && active.tagName ? String(active.tagName).toUpperCase() : "";
    const isTyping = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || Boolean(active && active.isContentEditable);
    const gateModal = document.getElementById("v2-parent-gate-modal");
    const modalOpen = Boolean(gateModal && !gateModal.hidden);
    const decksPanel = document.getElementById("v2-decks-panel");
    const printPanel = document.getElementById("v2-print-studio");
    const hasUnsavedDraft = Boolean((decksPanel && !decksPanel.hidden) || (printPanel && !printPanel.hidden));
    return { isTyping, modalOpen, hasUnsavedDraft };
  }

  function _showBanner(payload) {
    const bar = document.getElementById("v2-update-banner");
    const msg = document.getElementById("v2-update-banner-text");
    const btn = document.getElementById("v2-btn-apply-update");
    if (!bar || !msg) return;
    const view = VM.formatUpdateBanner(payload);
    msg.textContent = view.text;
    if (btn) {
      btn.textContent = view.buttonLabel || "지금 적용";
      btn.hidden = !view.showApplyButton;
    }
    bar.hidden = !view.visible;
  }

  function _recoverFailedApply() {
    _clearHandshakeTimer();
    reloadScheduled = false;
    awaitingControllerReload = false;
    _showBanner(pendingUpdateInfo || {});
  }

  function _bindWaitingWorker(worker) {
    waitingWorker = worker || null;
    if (!worker || typeof worker.addEventListener !== "function") return;
    worker.addEventListener("statechange", () => {
      if (worker.state === "redundant" && waitingWorker === worker) {
        waitingWorker = null;
        if (awaitingControllerReload) _recoverFailedApply();
      }
    });
  }

  function _applyReloadNow(source) {
    if (reloadScheduled) return false;
    const now = Date.now();
    if (source === "android_ota") {
      const b = _bridge();
      if (!b || typeof b.applyPendingOtaAndReload !== "function") {
        _recoverFailedApply();
        return false;
      }
      let accepted = false;
      try { accepted = Boolean(b.applyPendingOtaAndReload()); } catch (_e) { accepted = false; }
      if (!accepted) {
        _recoverFailedApply();
        return false;
      }
      reloadScheduled = true;
      _clearHandshakeTimer();
      handshakeTimerId = window.setTimeout(() => _recoverFailedApply(), HANDSHAKE_TIMEOUT_MS);
      return true;
    }
    if (waitingWorker && waitingWorker.state !== "redundant" && typeof waitingWorker.postMessage === "function") {
      awaitingControllerReload = true;
      _clearHandshakeTimer();
      handshakeTimerId = window.setTimeout(() => _recoverFailedApply(), HANDSHAKE_TIMEOUT_MS);
      waitingWorker.postMessage({ type: "BRAINDECK_SKIP_WAITING" });
      return true;
    }
    reloadScheduled = true;
    _writeLastReloadMs(now);
    window.location.reload();
    return true;
  }

  function _handleUpdateReady(source, meta) {
    pendingUpdateInfo = Object.assign({ source }, meta || {});
    const ui = _collectUiActivityState();
    const decision = VM.decideReloadPolicy({
      updateReady: true,
      isFirstInstall: false,
      lastReloadMs: _readLastReloadMs(),
      nowMs: Date.now(),
      isTyping: ui.isTyping,
      modalOpen: ui.modalOpen,
      hasUnsavedDraft: ui.hasUnsavedDraft,
    });
    if (decision.action === "auto_reload") {
      _applyReloadNow(source);
    } else if (decision.action === "banner") {
      _showBanner(pendingUpdateInfo);
    }
  }

  function _readAndroidOtaStatus() {
    const b = _bridge();
    if (!b || typeof b.getOtaStatusJson !== "function") return null;
    try {
      const raw = b.getOtaStatusJson();
      return raw ? JSON.parse(raw) : null;
    } catch (_e) {
      return null;
    }
  }

  let bootConfirmRetries = 0;
  let bootConfirmTimerId = null;
  const MAX_BOOT_CONFIRM_RETRIES = 20;
  const BOOT_CONFIRM_RETRY_MS = 150;

  const mount = window.BrainDeckV2MountView;
  let appCtx = null;
  if (typeof mount === "function") mount((ctx) => { appCtx = ctx; });

  function _tryConfirmAndroidBootHealthy() {
    if (bootConfirmedSent) return;
    const diag = appCtx && typeof appCtx.getDiag === "function" ? appCtx.getDiag() : null;
    const front = document.getElementById("v2-card-front");
    const token = typeof window.__braindeckBootToken === "string" ? window.__braindeckBootToken : "";
    if (!appCtx || !appCtx.store || !diag || diag.fsrs6 !== "ok" || !front || !token) {
      if (bootConfirmRetries < MAX_BOOT_CONFIRM_RETRIES && bootConfirmTimerId === null) {
        bootConfirmRetries += 1;
        bootConfirmTimerId = window.setTimeout(() => {
          bootConfirmTimerId = null;
          _tryConfirmAndroidBootHealthy();
        }, BOOT_CONFIRM_RETRY_MS);
      }
      return;
    }
    const b = _bridge();
    if (!b || typeof b.confirmOtaBootHealthy !== "function") return;
    try {
      if (b.confirmOtaBootHealthy(token)) {
        bootConfirmedSent = true;
        if (bootConfirmTimerId !== null) { window.clearTimeout(bootConfirmTimerId); bootConfirmTimerId = null; }
      }
    } catch (_e) {}
  }

  function _setCheckStatusText(text) {
    const el = document.getElementById("v2-update-status-readout");
    if (el && typeof text === "string") el.textContent = text;
  }

  function _initAndroidOtaLifecycle() {
    const b = _bridge();
    const status = _readAndroidOtaStatus();
    const badge = document.getElementById("v2-app-version");
    const baseName = (appCtx && appCtx.version) || "2.8.0";
    const baseCode = (b && typeof b.getVersionCode === "function") ? Number(b.getVersionCode()) : 217;
    const badgeText = VM.formatVersionBadge(baseName, baseCode, status);
    if (badge && status && status.source === "ota") {
      badge.textContent = badgeText;
    }
    if (status) {
      const srcLabel = status.source === "ota" ? "OTA 자동 적용 중" : "APK 기본 번들";
      _setCheckStatusText(badgeText + " · " + srcLabel);
      const activeCode = Number(status.activeVersionCode || 0);
      if (status.source === "ota" && activeCode > 0) {
        try {
          const prevSeen = Number(window.localStorage.getItem("bd_v2_last_seen_ota_code") || "0");
          if (prevSeen !== activeCode) {
            window.localStorage.setItem("bd_v2_last_seen_ota_code", String(activeCode));
            if (appCtx && typeof appCtx.showStatus === "function") {
              appCtx.showStatus("새 버전(" + badgeText + ")이 자동 적용되었습니다.", false);
            }
          }
        } catch (_e) {}
      }
      const pendingCode = Number(status.pendingVersionCode || 0);
      const currentCode = Math.max(Number(status.activeVersionCode || 0), baseCode);
      if (pendingCode > currentCode) {
        _handleUpdateReady("android_ota", {
          versionName: status.pendingVersionName || "",
          versionCode: pendingCode,
        });
      }
    }
    if (appCtx && typeof appCtx.onRender === "function") {
      appCtx.onRender(() => _tryConfirmAndroidBootHealthy());
    }
    window.__braindeckConfirmBoot = _tryConfirmAndroidBootHealthy;
    window.setTimeout(() => _tryConfirmAndroidBootHealthy(), 0);
  }

  function _triggerWebUpdateCheck(force, userInitiated) {
    if (!swRegistration || typeof swRegistration.update !== "function") {
      if (userInitiated) _setCheckStatusText("현재 브라우저에서 오프라인 서비스워커를 지원하지 않습니다.");
      return;
    }
    const now = Date.now();
    if (!force && VM.shouldThrottleCheck(lastCheckedMs, now, VM.DEFAULT_CHECK_INTERVAL_MS)) return;
    lastCheckedMs = now;
    if (userInitiated) _setCheckStatusText(VM.formatUpdateCheckStatus("checking"));
    swRegistration
      .update()
      .then(() => {
        if (!userInitiated) return;
        if (swRegistration && (swRegistration.installing || swRegistration.waiting)) {
          _setCheckStatusText(VM.formatUpdateCheckStatus("ready"));
        } else {
          _setCheckStatusText(VM.formatUpdateCheckStatus("up_to_date"));
        }
      })
      .catch(() => {
        if (userInitiated) _setCheckStatusText(VM.formatUpdateCheckStatus("offline_or_fetch_failed"));
      });
  }

  function _initWebPwaAutoUpdate() {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    let controllerReady = Boolean(navigator.serviceWorker.controller);

    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!controllerReady) {
        controllerReady = true;
        return;
      }
      _clearHandshakeTimer();
      waitingWorker = null;
      if (awaitingControllerReload) {
        awaitingControllerReload = false;
        _applyReloadNow("web_pwa");
        return;
      }
      _handleUpdateReady("web_pwa", {});
    });

    navigator.serviceWorker
      .register("./sw.js", { updateViaCache: "none" })
      .then((reg) => {
        swRegistration = reg;
        if (reg.waiting && controllerReady) {
          _bindWaitingWorker(reg.waiting);
          _handleUpdateReady("web_pwa", {});
        }
        reg.addEventListener("updatefound", () => {
          const installing = reg.installing;
          if (!installing) return;
          installing.addEventListener("statechange", () => {
            if (installing.state === "installed" && controllerReady) {
              _bindWaitingWorker(reg.waiting || installing);
              _handleUpdateReady("web_pwa", {});
            }
          });
        });
        _triggerWebUpdateCheck(true);
      })
      .catch(() => {});

    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") _triggerWebUpdateCheck(false);
    });
    window.addEventListener("online", () => _triggerWebUpdateCheck(false));
    window.setInterval(() => _triggerWebUpdateCheck(false), PERIODIC_CHECK_MS);
  }

  const applyBtn = document.getElementById("v2-btn-apply-update");
  if (applyBtn) {
    applyBtn.addEventListener("click", () => {
      const src = (pendingUpdateInfo && pendingUpdateInfo.source) || (_isAndroidNative() ? "android_ota" : "web_pwa");
      _applyReloadNow(src);
    });
  }

  const checkNowBtn = document.getElementById("v2-btn-check-update-now");
  if (checkNowBtn) {
    checkNowBtn.addEventListener("click", () => {
      _setCheckStatusText(VM.formatUpdateCheckStatus("checking"));
      window.BrainDeckV2AutoUpdate.checkNow();
    });
  }
  const dismissBannerBtn = document.getElementById("v2-btn-dismiss-update");
  if (dismissBannerBtn) {
    dismissBannerBtn.addEventListener("click", () => {
      const bar = document.getElementById("v2-update-banner");
      if (bar) bar.hidden = true;
    });
  }

  window.__braindeckOtaEvent = function (payload) {
    if (!payload || typeof payload !== "object") return;
    const st = String(payload.state || "");
    const statusNow = st === "up_to_date" ? _readAndroidOtaStatus() : null;
    _setCheckStatusText(
      VM.formatUpdateCheckStatus(st, {
        versionName: payload.versionName || (statusNow && statusNow.activeVersionName) || "",
        versionCode: Number(payload.versionCode || (statusNow && statusNow.activeVersionCode) || 0),
      })
    );
    if (st === "ready") {
      _handleUpdateReady("android_ota", {
        versionName: payload.versionName || "",
        versionCode: Number(payload.versionCode || 0),
      });
    } else if (st === "apply_failed") {
      _recoverFailedApply();
    }
  };

  window.BrainDeckV2AutoUpdate = {
    checkNow: function () {
      const b = _bridge();
      if (_isAndroidNative() && b && typeof b.checkOtaUpdateNow === "function") {
        try { return Boolean(b.checkOtaUpdateNow()); } catch (_e) { return false; }
      }
      _triggerWebUpdateCheck(true, true);
      return true;
    },
    getPendingUpdate: function () { return pendingUpdateInfo; },
  };

  if (_isAndroidNative()) {
    _initAndroidOtaLifecycle();
  } else {
    _initWebPwaAutoUpdate();
  }
})();

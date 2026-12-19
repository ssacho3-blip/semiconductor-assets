/**
 * BrainSpeak V4.0 Composition Root — 4-Step Straight Navigation with Monotonic Route Generation & TRUE DOM Unmount.
 */

import {
  $,
  apiJson,
  flushPendingOutbox,
  getSilentCommuteMode,
  isNativeAndroidShell,
  isOfflineFallbackActive,
  negotiateCapabilities,
  resetOfflineCircuit,
  setSilentCommuteMode,
  showToast,
  syncSilentModeInMemory,
} from "./api-client.js";
import { recoverInterruptedRecordingIfAny } from "./audio-bridge.js";
import { initSyncChannel } from "./idb-outbox.js";
import { isByokActive } from "./byok-ai-client.js";
import { getOrCreateProfileId, IS_CUSTOMER_EDITION } from "./edition-config.js";
import { loadVoiceSpriteIndex, stopActiveSpeech } from "./speech-playback.js";
import { normalizeV4Route } from "./v4-app-viewmodel.js";
import { mountAnalyticsDrawer } from "./v4-analytics-drawer.js";
import { runLosslessV3ToV4Migration } from "./v4-migration.js";
import { mountSettingsDrawer } from "./v4-settings-drawer.js";
import { pullFullProfileFromServer, syncPendingOfflineChangesToServer } from "./v4-sync-backup.js";
import { mountStep1View } from "./v4-step1-view.js";
import { mountStep2View } from "./v4-step2-view.js";
import { mountStep3View } from "./v4-step3-view.js";
import { mountStep4View } from "./v4-step4-view.js";

const PROFILE_ID = getOrCreateProfileId();
const THEME_STORAGE_KEY = "brainspeak_theme_v1";
let activeRoute = "step2";
let activeCleanup = null;
let settingsOpen = false;
let analyticsOpen = false;
let routeGen = 0;

function syncNavTabs(route) {
  document.body.dataset.route = route;
  document.querySelectorAll("[data-nav]").forEach((btn) => {
    const active = btn.dataset.nav === route;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", active ? "true" : "false");
  });
}

function applySilentUiState(enabled) {
  const btn = $("silentCommuteBtn");
  if (!btn) return;
  btn.setAttribute("aria-pressed", enabled ? "true" : "false");
  const label = $("silentCommuteLabel");
  if (label) label.textContent = enabled ? "무음 켜짐" : "무음 모드";
}

async function refreshCapabilitiesFooter() {
  const el = $("modeBadgeContainer");
  if (!el) return;
  try {
    const capRes = await negotiateCapabilities(PROFILE_ID);
    const ver = capRes?.version || "5.2.6";
    if (IS_CUSTOMER_EDITION) {
      el.textContent = isByokActive() ? `v${ver} · BYOK AI` : `v${ver} · 온디바이스`;
      return;
    }
    const isOffline = capRes?.offline_standalone === true || capRes?.capabilities?.sync?.mode === "local_idb_outbox_queued";
    el.textContent = isOffline ? `v${ver} · 오프라인` : `v${ver} · 서버 연결됨`;
  } catch {
    el.textContent = IS_CUSTOMER_EDITION ? "v5.2.6 · 온디바이스" : "v5.2.6 · 오프라인";
  }
}

async function mountRoute(route, opts = {}) {
  const mountEl = $("v4StageMount");
  if (!mountEl) return false;
  const myGen = (routeGen += 1);
  if (typeof activeCleanup === "function") {
    try { activeCleanup(); } catch { /* ignore */ }
    activeCleanup = null;
  }
  stopActiveSpeech();
  mountEl.innerHTML = "";
  settingsOpen = false;
  analyticsOpen = false;
  activeRoute = normalizeV4Route(route);
  syncNavTabs(activeRoute);

  const ctx = {
    getProfileId: () => PROFILE_ID,
    isCurrentRoute: () => myGen === routeGen,
    navigate: (nextRoute, nextOpts) => mountRoute(nextRoute, nextOpts),
    closeSettings: () => mountRoute(activeRoute),
  };

  let cleanup = null;
  if (activeRoute === "step1") cleanup = await mountStep1View(mountEl, ctx);
  else if (activeRoute === "step2") cleanup = await mountStep2View(mountEl, ctx, opts);
  else if (activeRoute === "step3") cleanup = await mountStep3View(mountEl, ctx);
  else cleanup = await mountStep4View(mountEl, ctx);

  // P1-06 & P1-12: Superseded async mount returns false and runs cleanup immediately
  if (myGen !== routeGen) {
    if (typeof cleanup === "function") {
      try { cleanup(); } catch { /* ignore */ }
    }
    return false;
  }
  activeCleanup = cleanup;
  return true;
}

function confirmLeaveActiveExam(message) {
  if (!window.__bsActiveExamRunning) return true;
  if (typeof window.confirm !== "function") return true;
  return window.confirm(message);
}

async function openSettings() {
  if (!confirmLeaveActiveExam("진행 중인 모의고사가 있습니다. 설정을 열면 현재 화면에서 나갑니다(이력에서 이어하기 가능). 이동할까요?")) return;
  const mountEl = $("v4StageMount");
  if (!mountEl) return;
  const myGen = (routeGen += 1);
  if (typeof activeCleanup === "function") {
    try { activeCleanup(); } catch { /* ignore */ }
    activeCleanup = null;
  }
  stopActiveSpeech();
  mountEl.innerHTML = "";
  settingsOpen = true;
  analyticsOpen = false;
  const cleanup = await mountSettingsDrawer(mountEl, {
    getProfileId: () => PROFILE_ID,
    isCurrentRoute: () => myGen === routeGen,
    closeSettings: () => mountRoute(activeRoute),
    refreshFooter: () => refreshCapabilitiesFooter(),
  });
  if (myGen !== routeGen) {
    if (typeof cleanup === "function") {
      try { cleanup(); } catch { /* ignore */ }
    }
    return;
  }
  activeCleanup = cleanup;
}

async function openAnalytics() {
  if (!confirmLeaveActiveExam("진행 중인 모의고사가 있습니다. 통계를 열면 현재 화면에서 나갑니다(이력에서 이어하기 가능). 이동할까요?")) return;
  const mountEl = $("v4StageMount");
  if (!mountEl) return;
  const myGen = (routeGen += 1);
  if (typeof activeCleanup === "function") {
    try { activeCleanup(); } catch { /* ignore */ }
    activeCleanup = null;
  }
  stopActiveSpeech();
  mountEl.innerHTML = "";
  settingsOpen = false;
  analyticsOpen = true;
  await mountAnalyticsDrawer(mountEl, {
    profileId: PROFILE_ID,
    isAlive: () => myGen === routeGen,
    closeAnalytics: () => mountRoute(activeRoute),
    navigate: (nextRoute, nextOpts) => mountRoute(nextRoute, nextOpts),
  });
}

async function bootstrap() {
  try { runLosslessV3ToV4Migration(); } catch { /* fail-safe */ }
  applySilentUiState(getSilentCommuteMode());
  try {
    const savedTheme = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (savedTheme === "dark" || savedTheme === "light") {
      document.documentElement.setAttribute("data-theme", savedTheme);
      const tBtn = $("themeToggle");
      if (tBtn) tBtn.textContent = savedTheme === "dark" ? "라이트" : "다크";
    }
  } catch { /* ignore */ }

  document.querySelectorAll("[data-nav]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.dataset.nav;
      if (window.__bsActiveExamRunning) {
        if (target === "step4") return;
        if (typeof window.confirm === "function" && !window.confirm("진행 중인 모의고사가 있습니다. 종료하고 이동할까요?")) return;
      }
      mountRoute(target);
    });
  });

  window.__bsHandleNativeBack = () => {
    if (settingsOpen || analyticsOpen) {
      mountRoute(activeRoute);
      return true;
    }
    if (window.__bsActiveExamRunning) {
      if (typeof window.confirm === "function" && window.confirm("진행 중인 모의고사를 종료하고 나가시겠습니까?")) {
        window.__bsActiveExamRunning = false;
        mountRoute("step2");
      }
      return true;
    }
    return false;
  };

  window.addEventListener("brainspeak:audio-becoming-noisy", () => {
    stopActiveSpeech();
    showToast("오디오 출력(이어폰) 연결이 변경되어 재생을 일시정지했습니다.", "warn");
  });
  window.addEventListener("beforeunload", (ev) => {
    if (window.__bsActiveExamRunning) {
      ev.preventDefault();
      ev.returnValue = "";
    }
  });
  window.addEventListener("pagehide", () => {
    try { window?.BrainSpeakNative?.setKeepScreenOn?.(false); } catch { /* ignore */ }
  });

  $("silentCommuteBtn")?.addEventListener("click", () => {
    const next = setSilentCommuteMode(!getSilentCommuteMode());
    applySilentUiState(next);
    if (next) stopActiveSpeech();
    showToast(
      next ? "지하철 무음 모드 활성화: 오디오/마이크 호출 0건 유지." : "음성 모드로 복귀했습니다.",
      "good"
    );
  });

  window.addEventListener("brainspeak:silent-mode-changed", (ev) => {
    applySilentUiState(Boolean(ev?.detail?.enabled));
  });

  $("themeToggle")?.addEventListener("click", () => {
    const html = document.documentElement;
    const next = html.getAttribute("data-theme") === "dark" ? "light" : "dark";
    html.setAttribute("data-theme", next);
    $("themeToggle").textContent = next === "dark" ? "라이트" : "다크";
    try { window.localStorage.setItem(THEME_STORAGE_KEY, next); } catch { /* ignore */ }
  });

  $("v5AnalyticsBtn")?.addEventListener("click", () => {
    if (analyticsOpen) mountRoute(activeRoute);
    else openAnalytics();
  });

  $("openSettingsBtn")?.addEventListener("click", () => {
    if (settingsOpen) mountRoute(activeRoute);
    else openSettings();
  });

  initSyncChannel((msg) => {
    if (msg.type === "SILENT_MODE_CHANGED") {
      const enabled = Boolean(msg.payload?.enabled);
      syncSilentModeInMemory(enabled);
      applySilentUiState(enabled);
      if (enabled) stopActiveSpeech();
    }
  });

  window.addEventListener("online", () => {
    resetOfflineCircuit();
    refreshCapabilitiesFooter()
      .then(() => pullFullProfileFromServer(PROFILE_ID, apiJson, isOfflineFallbackActive))
      .then(() => syncPendingOfflineChangesToServer(PROFILE_ID, apiJson, isOfflineFallbackActive))
      .catch((err) => {
        console.warn("[BrainSpeak] online sync failed:", err?.message || err);
        if (!isOfflineFallbackActive()) showToast("서버 동기화에 실패했습니다. 잠시 후 다시 시도해 주세요.", "warn");
      });
    flushPendingOutbox(PROFILE_ID).catch(() => {});
  });

  // P1-12: Register Service Worker immediately without waiting on network/outbox; confirm OTA boot ONLY after verified initial route mount
  if ("serviceWorker" in navigator && window.location.protocol.startsWith("http") && !isNativeAndroidShell()) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }

  const initialRoute = normalizeV4Route(window.location.hash || "step2");
  let initialMountOk = false;
  try {
    initialMountOk = (await mountRoute(initialRoute)) === true;
  } catch {
    initialMountOk = false;
  }

  if (initialMountOk && isNativeAndroidShell()) {
    try { window.BrainSpeakNative?.confirmOtaBoot?.(); } catch { /* ignore */ }
    const toastEl = $("bsToast");
    if (toastEl && !toastEl.dataset.otaListenerBound) {
      toastEl.dataset.otaListenerBound = "1";
      toastEl.addEventListener("click", () => {
        if (toastEl.dataset.otaReady !== "1") return;
        if (document.getElementById("v4CbtQBadge") || document.getElementById("v4Q7GateCard")) {
          showToast("진행 중인 Step 4 모의고사를 마친 뒤 적용해 주세요.", "warn");
          return;
        }
        toastEl.dataset.otaReady = "0";
        try { window.BrainSpeakNative?.applyPendingOta?.(); } catch { /* ignore */ }
      });
    }
    window.addEventListener("brainspeak:ota-ready", (ev) => {
      const ver = String(ev?.detail?.versionName || "최신");
      showToast(`OTA 업데이트(v${ver}) 준비됨 — 탭하여 즉시 적용`, "good", 0, { otaReady: true });
    });
  }

  // Non-blocking background startup tasks (isolated so stalled network/IDB never blocks boot or SW)
  loadVoiceSpriteIndex().catch(() => {});
  refreshCapabilitiesFooter()
    .then(() => pullFullProfileFromServer(PROFILE_ID, apiJson, isOfflineFallbackActive))
    .then(() => syncPendingOfflineChangesToServer(PROFILE_ID, apiJson, isOfflineFallbackActive))
    .catch((err) => {
      console.warn("[BrainSpeak] startup sync failed:", err?.message || err);
      if (!isOfflineFallbackActive()) showToast("초기 서버 동기화에 실패했습니다. 설정에서 서버 연결을 확인해 주세요.", "warn");
    });
  flushPendingOutbox(PROFILE_ID).catch(() => {});
  recoverInterruptedRecordingIfAny()
    .then((recovered) => {
      if (recovered) showToast("이전 중단 녹음이 IDB에서 무유실 복구되었습니다.", "good");
    })
    .catch(() => {});
}

bootstrap();

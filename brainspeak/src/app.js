/**
 * BrainSpeak V4.0 Composition Root — 4-Step Straight Navigation with Monotonic Route Generation & TRUE DOM Unmount.
 */

import {
  $,
  flushPendingOutbox,
  getSilentCommuteMode,
  isNativeAndroidShell,
  negotiateCapabilities,
  setSilentCommuteMode,
  showToast,
  syncSilentModeInMemory,
} from "./api-client.js";
import { recoverInterruptedRecordingIfAny } from "./audio-bridge.js";
import { initSyncChannel } from "./idb-outbox.js";
import { loadVoiceSpriteIndex, stopActiveSpeech } from "./speech-playback.js";
import { normalizeV4Route } from "./v4-app-viewmodel.js";
import { runLosslessV3ToV4Migration } from "./v4-migration.js";
import { mountSettingsDrawer } from "./v4-settings-drawer.js";
import { mountStep1View } from "./v4-step1-view.js";
import { mountStep2View } from "./v4-step2-view.js";
import { mountStep3View } from "./v4-step3-view.js";
import { mountStep4View } from "./v4-step4-view.js";

const PROFILE_ID = "owner_dogfooding";
let activeRoute = "step2";
let activeCleanup = null;
let settingsOpen = false;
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
  const shellLabel = isNativeAndroidShell() ? "Android Shell" : "Web/Desktop";
  try {
    const capRes = await negotiateCapabilities(PROFILE_ID);
    const c = capRes.capabilities || {};
    if ($("modeBadgeContainer")) {
      $("modeBadgeContainer").textContent =
        `v${capRes.version || "4.1.0"} · STT:${c.stt?.engine || "none"} · LLM:${c.llm?.engine || "rule"} · GOP:${c.gop?.status || "UNAVAILABLE"} · ${shellLabel}`;
    }
  } catch {
    if ($("modeBadgeContainer")) {
      $("modeBadgeContainer").textContent = `v4.1.0 · 오프라인 자립 모드 · ${shellLabel}`;
    }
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

async function openSettings() {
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
  const cleanup = await mountSettingsDrawer(mountEl, {
    getProfileId: () => PROFILE_ID,
    isCurrentRoute: () => myGen === routeGen,
    closeSettings: () => mountRoute(activeRoute),
  });
  if (myGen !== routeGen) {
    if (typeof cleanup === "function") {
      try { cleanup(); } catch { /* ignore */ }
    }
    return;
  }
  activeCleanup = cleanup;
}

async function bootstrap() {
  try { runLosslessV3ToV4Migration(); } catch { /* fail-safe */ }
  applySilentUiState(getSilentCommuteMode());

  document.querySelectorAll("[data-nav]").forEach((btn) => {
    btn.addEventListener("click", () => mountRoute(btn.dataset.nav));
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

  $("themeToggle")?.addEventListener("click", () => {
    const html = document.documentElement;
    const next = html.getAttribute("data-theme") === "dark" ? "light" : "dark";
    html.setAttribute("data-theme", next);
    $("themeToggle").textContent = next === "dark" ? "라이트" : "다크";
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
    window.addEventListener("brainspeak:ota-ready", (ev) => {
      const ver = String(ev?.detail?.versionName || "최신");
      showToast(`OTA 업데이트(v${ver}) 준비됨 — 탭하여 즉시 적용`, "good", 0);
      const toastEl = $("bsToast");
      if (toastEl) {
        const applyOnce = () => {
          if (document.getElementById("v4CbtQBadge") || document.getElementById("v4Q7GateCard")) {
            showToast("진행 중인 Step 4 모의고사를 마친 뒤 적용해 주세요.", "warn");
            return;
          }
          toastEl.removeEventListener("click", applyOnce);
          try { window.BrainSpeakNative?.applyPendingOta?.(); } catch { /* ignore */ }
        };
        toastEl.addEventListener("click", applyOnce);
      }
    });
  }

  // Non-blocking background startup tasks (isolated so stalled network/IDB never blocks boot or SW)
  loadVoiceSpriteIndex().catch(() => {});
  refreshCapabilitiesFooter().catch(() => {});
  flushPendingOutbox(PROFILE_ID).catch(() => {});
  recoverInterruptedRecordingIfAny()
    .then((recovered) => {
      if (recovered) showToast("이전 중단 녹음이 IDB에서 무유실 복구되었습니다.", "good");
    })
    .catch(() => {});
}

bootstrap();

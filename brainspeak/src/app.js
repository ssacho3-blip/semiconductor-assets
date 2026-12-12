/**
 * BrainSpeak v3.0.0 (Build 300) Focus-First Learning OS Orchestrator.
 *
 * Coordinates:
 * - 5 Clean Destinations (`home`, `cbt`, `train`, `shadow`, `review`)
 * - Zero-Chrome Full-Screen Arena Lock (`body[data-arena="cbt"|"report"|"wizard"|"fsrs"]`)
 * - 1-Tap Silent Commute Mode (`지하철 무음 모드`) + `BroadcastChannel` sync
 * - `/api/v1/capabilities` honest negotiation + Web Locks Outbox flush + IDB recording recovery
 * - Android Fail-Closed OTA confirmation & deferred Service Worker registration
 */

import {
  $,
  apiJson,
  escapeHtml,
  flushPendingOutbox,
  getSilentCommuteMode,
  isNativeAndroidShell,
  negotiateCapabilities,
  setSilentCommuteMode,
  showToast,
} from "./api-client.js";
import { recoverInterruptedRecordingIfAny } from "./audio-bridge.js";
import { initBackupAndGatewayControls } from "./backup-settings-view.js";
import { initCbtArenaView } from "./cbt-arena-view.js";
import { initFsrsArenaView } from "./fsrs-arena-view.js";
import { initHomeView } from "./home-view.js";
import { initSyncChannel } from "./idb-outbox.js";
import { initOnboardingView } from "./onboarding-view.js";
import { initReportView } from "./report-view.js";
import { initRoleplayView } from "./roleplay-view.js";
import { initScriptStudioView } from "./script-studio-view.js";
import { initShadowLabView } from "./shadow-lab-view.js";
import { initStoryView } from "./story-view.js";
import { initWizardView } from "./wizard-view.js";

const PROFILE_ID = "owner_dogfooding";

export function activateDestination(destName) {
  if (!destName) return;
  document.querySelectorAll("[data-nav]").forEach((btn) => {
    const active = btn.dataset.nav === destName;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", active ? "true" : "false");
  });
  document.querySelectorAll(".dest-panel").forEach((panel) => {
    panel.classList.toggle("active", panel.id === `view-${destName}`);
  });
}

export function activateTrainSubtab(subtab) {
  if (!subtab) return;
  document.querySelectorAll("[data-train-subtab]").forEach((btn) => {
    btn.classList.toggle("selected", btn.dataset.trainSubtab === subtab);
  });
  document.querySelectorAll("[data-train-panel]").forEach((p) => {
    p.classList.toggle("hidden", p.dataset.trainPanel !== subtab);
  });
}

export function setArenaMode(mode) {
  const safe = ["none", "cbt", "report", "wizard", "fsrs"].includes(mode) ? mode : "none";
  document.body.dataset.arena = safe;
  $("bsToast")?.classList.add("hidden");
  $("arena-cbt")?.classList.toggle("hidden", safe !== "cbt");
  $("arena-report")?.classList.toggle("hidden", safe !== "report");
  $("arena-wizard")?.classList.toggle("hidden", safe !== "wizard");
  $("arena-fsrs")?.classList.toggle("hidden", safe !== "fsrs");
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
        `v${capRes.version} · STT:${c.stt?.engine || "none"} · LLM:${c.llm?.engine || "rule"} · GOP:${c.gop?.status || "UNAVAILABLE"} · ${shellLabel}`;
    }
    if ($("modalCapabilitiesGrid")) {
      $("modalCapabilitiesGrid").innerHTML = Object.entries(c)
        .map(
          ([k, v]) => `<div class="kpi-cell">
            <div class="kpi-label">${escapeHtml(k.toUpperCase())}</div>
            <div class="kpi-val">${escapeHtml(v.status)}</div>
            <div class="text-muted-sm">${escapeHtml(v.engine || v.mode || "")}</div>
          </div>`,
        )
        .join("");
    }
  } catch {
    if ($("modeBadgeContainer")) {
      $("modeBadgeContainer").textContent = `v3.2.0 · 오프라인 자립 모드 · ${shellLabel}`;
    }
  }
}

async function bootstrap() {
  applySilentUiState(getSilentCommuteMode());

  let homeCtl;
  let cbtCtl;
  let reportCtl;
  let wizardCtl;
  let roleplayCtl;
  let scriptCtl;
  let shadowCtl;
  let fsrsCtl;
  let onboardingCtl;

  const refreshAllMetrics = async () => {
    await Promise.all([
      homeCtl?.refreshHome(),
      fsrsCtl?.refreshHubAndCards(),
      scriptCtl?.refreshPresets(),
    ]);
  };

  reportCtl = initReportView({
    getProfileId: () => PROFILE_ID,
    setArenaMode,
    onStartNewExam: () => activateDestination("cbt"),
    onDeckChanged: refreshAllMetrics,
  });

  cbtCtl = initCbtArenaView({
    getProfileId: () => PROFILE_ID,
    setArenaMode,
    onOpenReport: (sid) => reportCtl.openReport(sid),
    onLaunchFast10: () => wizardCtl?.startFast10Wizard(),
    onActivityChanged: refreshAllMetrics,
  });

  wizardCtl = initWizardView({
    getProfileId: () => PROFILE_ID,
    setArenaMode,
    onActivityChanged: refreshAllMetrics,
  });

  roleplayCtl = initRoleplayView({
    getProfileId: () => PROFILE_ID,
    onActivityChanged: refreshAllMetrics,
  });

  scriptCtl = initScriptStudioView({
    getProfileId: () => PROFILE_ID,
    onDataChanged: refreshAllMetrics,
  });

  initStoryView({
    getProfileId: () => PROFILE_ID,
    onStorySaved: refreshAllMetrics,
    onInjectStoryToExam: ({ title, topics }) => {
      activateDestination("cbt");
      const banner = $("injectedStoryBanner");
      if (banner) {
        banner.textContent = `매직 스토리 주입됨: "${title}" → 서베이 ${topics.join(", ")}`;
        banner.classList.remove("hidden");
      }
      const topicSet = new Set(topics);
      document.querySelectorAll("#surveyChips .chip").forEach((c) => {
        c.classList.toggle("selected", topicSet.has(c.dataset.topic));
      });
      cbtCtl.startExamWithOptions({ surveysOverride: topics, storyTitle: title });
    },
  });

  shadowCtl = initShadowLabView({
    getProfileId: () => PROFILE_ID,
    onActivityChanged: refreshAllMetrics,
  });

  fsrsCtl = initFsrsArenaView({
    getProfileId: () => PROFILE_ID,
    setArenaMode,
    onActivityChanged: () => homeCtl?.refreshHome(),
  });

  onboardingCtl = initOnboardingView({
    getProfileId: () => PROFILE_ID,
    onCompleted: refreshAllMetrics,
    onLaunchFast10: () => wizardCtl.startFast10Wizard(),
  });

  initBackupAndGatewayControls({
    getProfileId: () => PROFILE_ID,
    onDataRestored: refreshAllMetrics,
    onCapabilitiesUpdated: refreshCapabilitiesFooter,
  });

  homeCtl = initHomeView({
    getProfileId: () => PROFILE_ID,
    onStartStep1Fsrs: () => fsrsCtl.openFsrsArenaWithCards(),
    onStartStep2Patterns: () => wizardCtl.startFirstPatternWizard(),
    onStartStep3Cbt: () => activateDestination("cbt"),
    onLaunchWeaknessDeck: () => fsrsCtl.launchWeaknessDeck7d(),
    onLaunchFast10: () => wizardCtl.startFast10Wizard(),
    onProfileLoaded: (prof) => onboardingCtl?.syncOnboardingBanner(prof),
  });

  // Global Chrome Events
  document.querySelectorAll("[data-nav]").forEach((btn) => {
    btn.addEventListener("click", () => activateDestination(btn.dataset.nav));
  });
  document.querySelectorAll("[data-train-subtab]").forEach((btn) => {
    btn.addEventListener("click", () => activateTrainSubtab(btn.dataset.trainSubtab));
  });

  $("silentCommuteBtn")?.addEventListener("click", () => {
    const next = setSilentCommuteMode(!getSilentCommuteMode());
    applySilentUiState(next);
    cbtCtl.onSilentModeChanged();
    wizardCtl.onSilentModeChanged();
    roleplayCtl.onSilentModeChanged();
    scriptCtl?.onSilentModeChanged();
    shadowCtl.onSilentModeChanged();
    fsrsCtl.onSilentModeChanged();
    showToast(next ? "지하철 무음 모드 활성화: 청취·MP 4-Block 조립 모드로 전환되었습니다." : "음성 마이크 모드로 복귀했습니다.", "good");
  });

  $("themeToggle")?.addEventListener("click", () => {
    const html = document.documentElement;
    const next = html.getAttribute("data-theme") === "dark" ? "light" : "dark";
    html.setAttribute("data-theme", next);
    $("themeToggle").textContent = next === "dark" ? "라이트" : "다크";
  });

  $("openNoticesBtn")?.addEventListener("click", async () => {
    $("noticesModal")?.classList.add("open");
    await refreshCapabilitiesFooter();
    try {
      const n = await apiJson("/api/v1/notices", {}, PROFILE_ID);
      if ($("noticesContent")) $("noticesContent").textContent = n.content || "";
    } catch {
      if ($("noticesContent")) $("noticesContent").textContent = "BrainSpeak v3.1 Clean-Room & Open-Source Notices";
    }
  });
  $("closeNoticesBtn")?.addEventListener("click", () => $("noticesModal")?.classList.remove("open"));

  // Cross-tab BroadcastChannel & visibility/online resilience
  initSyncChannel((msg) => {
    if (msg.type === "SILENT_MODE_CHANGED") {
      applySilentUiState(Boolean(msg.payload?.enabled));
      cbtCtl.onSilentModeChanged();
      wizardCtl.onSilentModeChanged();
      roleplayCtl.onSilentModeChanged();
      shadowCtl.onSilentModeChanged();
    } else if (msg.type === "CARD_REVIEWED" || msg.type === "OUTBOX_FLUSHED") {
      refreshAllMetrics();
    }
  });

  window.addEventListener("online", () => {
    flushPendingOutbox(PROFILE_ID).then((n) => {
      if (n > 0) {
        showToast(`오프라인 Outbox 대기 녹음 ${n}건이 동기화되었습니다.`, "good");
        refreshAllMetrics();
      }
    });
  });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      flushPendingOutbox(PROFILE_ID).catch(() => {});
    }
  });

  const recovered = await recoverInterruptedRecordingIfAny();
  if (recovered) {
    showToast("이전 백그라운드 전환 중 중단된 녹음 청크가 IDB에서 무유실 복구되었습니다.", "good");
  }

  await Promise.all([refreshCapabilitiesFooter(), refreshAllMetrics(), flushPendingOutbox(PROFILE_ID)]);
  window.__bsTestHooks = { setArenaMode, injectUnknownPhase: (p) => cbtCtl.injectUnknownPhaseForTest(p) };

  if ("serviceWorker" in navigator && window.location.protocol.startsWith("http") && !isNativeAndroidShell()) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }

  if (isNativeAndroidShell()) {
    try { window.BrainSpeakNative?.confirmOtaBoot?.(); } catch { /* ignore */ }
    window.addEventListener("brainspeak:ota-ready", (ev) => {
      const ver = ev?.detail?.versionName || "3.2.0";
      showToast(`OTA 업데이트(v${ver}) 준비됨 — 활성 시험 종료 후 탭하여 즉시 반영`, "good", 0);
      const toastEl = $("bsToast");
      if (toastEl) {
        toastEl.onclick = () => {
          if (document.body.dataset.arena !== "none") {
            showToast("진행 중인 학습 아레나를 먼저 종료한 뒤 업데이트를 적용합니다.", "warn");
            return;
          }
          try { window.BrainSpeakNative?.applyPendingOta?.(); } catch { /* ignore */ }
        };
      }
    });
  }
}

bootstrap();

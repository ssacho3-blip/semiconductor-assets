/**
 * VoxPrep v2.2 App Bootstrapper — BrainDeck V2.0 HUD, Dual Nav Sync, 15-Min Routine & Subtabs.
 */

import { buildStarSlotStates, computeMasteryBarSegments, resolveResponsiveLayout } from "./voxprep-viewmodel.js";
import { $, apiJson, isNativeAndroidShell, showToast } from "./api-client.js";
import { initExamView } from "./exam-view.js";
import { initDrillView } from "./drill-view.js";
import { initShadowAndFsrsView } from "./shadow-fsrs-view.js";

const PROFILE_ID = "owner_dogfooding";
let userLayoutPref = "two-pane";
let mockShowActiveCard = false;

export function activateTab(tabName) {
  if (!tabName) return;
  document.querySelectorAll(".tab-btn, .bottom-nav-btn").forEach((b) => {
    const active = b.dataset.tab === tabName;
    b.classList.toggle("active", active);
    b.setAttribute("aria-selected", active ? "true" : "false");
  });
  document.querySelectorAll(".tab-panel").forEach((p) => {
    p.classList.toggle("active", p.id === `tab-${tabName}`);
  });
}

export function activateDrillSubtab(subtab) {
  if (!subtab) return;
  document.querySelectorAll("[data-drill-subtab]").forEach((chip) => {
    const selected = chip.dataset.drillSubtab === subtab;
    chip.classList.toggle("selected", selected);
    chip.setAttribute("aria-selected", selected ? "true" : "false");
  });
  document.querySelectorAll("[data-drill-panel]").forEach((panel) => {
    panel.classList.toggle("hidden", panel.dataset.drillPanel !== subtab);
  });
}

export function activateExamSubtab(subtab) {
  if (!subtab) return;
  document.querySelectorAll("[data-exam-subtab]").forEach((chip) => {
    const selected = chip.dataset.examSubtab === subtab;
    chip.classList.toggle("selected", selected);
    chip.setAttribute("aria-selected", selected ? "true" : "false");
  });
  const setupCard = $("examSetupCard");
  const activeCard = $("examActiveCard");
  const fast10Card = $("fast10Card");
  if (activeCard && !activeCard.classList.contains("hidden")) {
    mockShowActiveCard = true;
  } else if (setupCard && !setupCard.classList.contains("hidden")) {
    mockShowActiveCard = false;
  }
  if (subtab === "fast10") {
    setupCard?.classList.add("hidden");
    activeCard?.classList.add("hidden");
    fast10Card?.classList.remove("hidden");
  } else {
    fast10Card?.classList.add("hidden");
    setupCard?.classList.toggle("hidden", mockShowActiveCard);
    activeCard?.classList.toggle("hidden", !mockShowActiveCard);
  }
}

function drawMasteryBarCanvas(mastery) {
  const canvas = $("masteryBarCanvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  const seg = computeMasteryBarSegments(mastery);
  const slices = [
    { pct: seg.lv1Pct, color: "#94a3b8" },
    { pct: seg.lv2Pct, color: "#f59e0b" },
    { pct: seg.lv3Pct, color: "#3b82f6" },
    { pct: seg.lv4Pct, color: "#10b981" },
  ];
  let x = 0;
  for (const s of slices) {
    const sw = (s.pct / 100) * w;
    if (sw > 0) {
      ctx.fillStyle = s.color;
      ctx.fillRect(x, 0, sw, h);
      x += sw;
    }
  }
}

async function refreshBrainDeckHud() {
  try {
    const prog = await apiJson(`/api/v1/progress/${PROFILE_ID}`, {}, PROFILE_ID);
    if ($("hudTodayPct")) $("hudTodayPct").textContent = `${prog.today_progress_pct}% (${prog.today_sentences_spoken}/${prog.daily_sentence_goal}문장)`;
    if ($("hudTodayMeter")) $("hudTodayMeter").value = Math.round(prog.today_progress_pct);
    if ($("hudOverallPct")) $("hudOverallPct").textContent = `${prog.overall_progress_pct}%`;
    if ($("hudOverallMeter")) $("hudOverallMeter").value = Math.round(prog.overall_progress_pct);
    if ($("hudStreakBadge")) {
      $("hudStreakBadge").textContent = `2주 챌린지 ${prog.challenge_14d_active_days}/${prog.challenge_14d_target}일 · 연속 ${prog.streak_days}일`;
    }

    const m = prog.mastery || { total: 0, lv1_new: 0, lv2_learning: 0, lv3_review: 0, lv4_mastered: 0 };
    drawMasteryBarCanvas(m);
    if ($("hudMasteryLegend")) {
      $("hudMasteryLegend").textContent = `Lv.1 신규 ${m.lv1_new} · Lv.2 학습 ${m.lv2_learning} · Lv.3 복습 ${m.lv3_review} · Lv.4 마스터 ${m.lv4_mastered}`;
    }

    const starStrip = $("hudStarStrip");
    if (starStrip) {
      const slots = buildStarSlotStates(prog.star_stamps || 0, prog.star_slots_total || 10);
      starStrip.innerHTML = slots
        .map((filled, idx) => `<span class="star-slot ${filled ? "filled" : ""}" title="스탬프 ${idx + 1}/10">${filled ? "★" : "☆"}</span>`)
        .join("");
    }
  } catch {
    // Keep graceful state when offline
  }
}

function applyLayout() {
  const mode = resolveResponsiveLayout(window.innerWidth, userLayoutPref);
  document.querySelectorAll(".split-pane").forEach((el) => el.setAttribute("data-layout", mode));
  if ($("layoutToggle")) {
    $("layoutToggle").textContent = mode === "two-pane" ? "2-Pane (Fold/PC)" : "1-Column 집중";
  }
}

function bindGlobalChrome() {
  document.querySelectorAll(".tab-btn, .bottom-nav-btn").forEach((btn) => {
    btn.addEventListener("click", () => activateTab(btn.dataset.tab));
  });
  document.querySelectorAll("[data-drill-subtab]").forEach((chip) => {
    chip.addEventListener("click", () => activateDrillSubtab(chip.dataset.drillSubtab));
  });
  document.querySelectorAll("[data-exam-subtab]").forEach((chip) => {
    chip.addEventListener("click", () => activateExamSubtab(chip.dataset.examSubtab));
  });
  const routines = {
    fsrs: () => {
      activateTab("fsrs");
      showToast("루틴 1단계: FSRS-5 약점 표현을 3초 내 음성으로 인출하세요.", "good");
    },
    patterns: () => {
      activateTab("drill");
      activateDrillSubtab("patterns");
      showToast("루틴 2단계: 고발화 핵심 패턴 3개를 소리내어 연습하세요.", "good");
    },
    exam: () => {
      activateTab("exam");
      activateExamSubtab("mock");
      showToast("루틴 3단계: 실전 모의고사 또는 10분 쾌속 진단을 진행하세요.", "good");
    },
  };
  document.querySelectorAll("[data-routine]").forEach((btn) => {
    btn.addEventListener("click", () => routines[btn.dataset.routine]?.());
  });

  $("layoutToggle")?.addEventListener("click", () => {
    userLayoutPref = userLayoutPref === "two-pane" ? "one-pane" : "two-pane";
    applyLayout();
  });
  $("themeToggle")?.addEventListener("click", () => {
    const html = document.documentElement;
    const next = html.getAttribute("data-theme") === "dark" ? "light" : "dark";
    html.setAttribute("data-theme", next);
    $("themeToggle").textContent = next === "dark" ? "라이트 모드" : "다크 모드";
  });

  activateTab("exam");
  window.addEventListener("resize", applyLayout);
  applyLayout();
}

async function checkHealth() {
  const shellLabel = isNativeAndroidShell() ? "Android Native Shell" : "Web / Desktop";
  try {
    const h = await apiJson("/api/v1/health", {}, PROFILE_ID);
    const diag = h.pipeline_diagnostics || {};
    const llmEng = diag.llm?.engine || (h.llm_endpoint_configured ? "LLM_LOCAL" : "RULE_BASED");
    const sttEng = diag.stt?.engine || "browser_only";
    const gopSt = diag.gop?.status || "UNAVAILABLE";
    const modeTag = h.offline_standalone ? "tag-warn" : llmEng === "RULE_BASED" ? "tag-accent" : "tag-good";
    if ($("modeBadgeContainer")) {
      $("modeBadgeContainer").innerHTML = `
        <span class="tag ${modeTag}">v${h.version} · ${shellLabel}</span>
        <span class="tag ${llmEng === "RULE_BASED" ? "tag-warn" : "tag-good"}">LLM: ${llmEng}</span>
        <span class="tag ${diag.stt?.installed ? "tag-good" : "tag-warn"}">STT: ${sttEng}</span>
        <span class="tag">GOP: ${gopSt}</span>
      `;
    }
  } catch {
    if ($("modeBadgeContainer")) {
      $("modeBadgeContainer").innerHTML = `<span class="tag tag-warn">오프라인 자립 모드 (${shellLabel})</span>`;
    }
  }
}

async function bootstrap() {
  bindGlobalChrome();
  const shadowFsrs = initShadowAndFsrsView({
    getProfileId: () => PROFILE_ID,
    onActivityChanged: refreshBrainDeckHud,
  });
  initExamView({
    getProfileId: () => PROFILE_ID,
    onActivityChanged: refreshBrainDeckHud,
  });
  initDrillView({
    getProfileId: () => PROFILE_ID,
    onActivityChanged: refreshBrainDeckHud,
    onProfileChanged: () => shadowFsrs.refreshProfile(),
  });

  await Promise.all([
    checkHealth(),
    refreshBrainDeckHud(),
    shadowFsrs.refreshFsrsCards(),
    shadowFsrs.refreshProfile(),
  ]);

  if ("serviceWorker" in navigator && window.location.protocol.startsWith("http") && !isNativeAndroidShell()) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }

  // BrainDeck V2.3 OTA parity: confirm healthy boot to native Android OTA manager & listen for hot-swap updates
  if (isNativeAndroidShell()) {
    try {
      window.VoxPrepNative?.confirmOtaBoot?.();
    } catch { /* ignore */ }
    window.addEventListener("voxprep:ota-ready", (ev) => {
      const ver = ev?.detail?.versionName || "최신";
      showToast(`OTA 업데이트(v${ver}) 준비됨 — 여기를 눌러 재설치 없이 즉시 적용`, "good", 0);
      const toastEl = $("voxToast");
      if (toastEl) {
        toastEl.onclick = () => {
          try { window.VoxPrepNative?.applyPendingOta?.(); } catch { /* ignore */ }
        };
      }
    });
  }
}

bootstrap();

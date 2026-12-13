/**
 * V4.2 Settings, Manual OTA Update Check, Voice Engine & Backup Drawer (mounted via DOM Unmount).
 */

import {
  apiJson,
  escapeHtml,
  getApiBaseUrl,
  isNativeAndroidShell,
  negotiateCapabilities,
  setApiBaseUrl,
  showToast,
} from "./api-client.js";
import { getLastVoiceEngine, getVoiceSpriteMeta, loadVoiceSpriteIndex } from "./speech-playback.js";
import { clearTtsCache, getTtsCacheStats } from "./tts-cache.js";
import { evaluateOtaCheckComparison, formatVoiceEngineKo } from "./v4-app-viewmodel.js";

const APP_VERSION_NAME = "4.2.1";
const APP_BUILD_CODE = 421;
const OTA_MANIFEST_URL = "https://ssacho3-blip.github.io/semiconductor-assets/brainspeak/ota_manifest.json";

function readNativeOtaStatus() {
  if (!isNativeAndroidShell()) return null;
  try {
    const raw = window.BrainSpeakNative?.getOtaStatusJson?.();
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export async function mountSettingsDrawer(mountEl, ctx) {
  const profileId = ctx.getProfileId();
  let disposed = false;
  let otaCheckTimer = null;
  let otaResultListener = null;
  let checkingUpdate = false;
  let pendingApplyMode = "none"; // "none" | "native_ota" | "web_reload"
  let pendingVerName = "";

  const isAlive = () => !disposed && (typeof ctx.isCurrentRoute !== "function" || ctx.isCurrentRoute());
  const clearOtaCheckHooks = () => {
    if (otaCheckTimer) { clearTimeout(otaCheckTimer); otaCheckTimer = null; }
    if (otaResultListener && typeof window !== "undefined") {
      window.removeEventListener("brainspeak:ota-check-result", otaResultListener);
      otaResultListener = null;
    }
  };

  let noticeText = "BrainSpeak — ACTFL/LTI 비공식 독립 SW";
  let cacheStats = { count: 0, bytes: 0 };

  const [capRes, noticeRes, statsRes] = await Promise.all([
    negotiateCapabilities(profileId).catch(() => null),
    apiJson("/api/v1/notices", {}, profileId).catch(() => null),
    getTtsCacheStats().catch(() => ({ count: 0, bytes: 0 })),
    loadVoiceSpriteIndex().catch(() => null),
  ]);
  if (!isAlive()) return () => {};

  if (noticeRes?.content) noticeText = noticeRes.content;
  if (statsRes) cacheStats = statsRes;

  const spriteMeta = getVoiceSpriteMeta();
  const otaStatus = readNativeOtaStatus();
  const cacheKb = Math.round((cacheStats.bytes || 0) / 1024);
  const currentCode = Math.max(APP_BUILD_CODE, Number(otaStatus?.active_version_code || 0));
  const currentVer = otaStatus?.active_version_name || APP_VERSION_NAME;
  if (otaStatus?.pending_version_code > currentCode) {
    pendingApplyMode = "native_ota";
    pendingVerName = String(otaStatus.pending_version_name || `b${otaStatus.pending_version_code}`);
  }

  mountEl.innerHTML = `
    <section class="v4-card">
      <div class="row-wrap">
        <h2>설정</h2>
        <button type="button" id="v4CloseSettingsBtn" class="btn btn-primary">돌아가기</button>
      </div>

      <div class="v4-card">
        <h3>앱 업데이트</h3>
        <div class="row-wrap">
          <span class="badge badge-accent">v${escapeHtml(currentVer)} (b${Number(currentCode)})</span>
          ${
            otaStatus
              ? `<span class="badge">${otaStatus.running_ota ? "OTA 적용됨" : "내장 버전"}</span>`
              : `<span class="badge">웹 · PWA</span>`
          }
        </div>
        <p class="v4-subtle-status" id="v4UpdateStatus">${
          pendingApplyMode === "native_ota"
            ? `새 버전 v${escapeHtml(pendingVerName)}이 준비되었습니다`
            : "버튼을 눌러 최신 버전을 확인할 수 있습니다"
        }</p>
        <div class="row-wrap">
          <button type="button" id="v4CheckUpdateBtn" class="btn btn-primary">업데이트 확인</button>
          <button type="button" id="v4ApplyUpdateBtn" class="btn btn-good ${pendingApplyMode === "none" ? "hidden" : ""}">지금 업데이트 적용</button>
        </div>
      </div>

      <div class="v4-card">
        <h3>음성 · 백업</h3>
        <div class="row-wrap">
          <span class="badge badge-accent">${escapeHtml(formatVoiceEngineKo(getLastVoiceEngine()))}</span>
          <span class="badge badge-good">오프라인 음성 ${Number(spriteMeta.clipCount)}클립</span>
          <span class="badge" id="v4CacheStatsBadge">캐시 ${Number(cacheStats.count)}개 (${cacheKb} KiB)</span>
        </div>
        <div class="row-wrap">
          <button type="button" id="v4ClearTtsCacheBtn" class="btn">음성 캐시 비우기</button>
          <button type="button" id="v4ExportJsonBtn" class="btn btn-good">학습 데이터 백업</button>
        </div>
      </div>

      <div class="v4-card">
        <h3>Mac 서버 연결 (선택)</h3>
        <div class="field-row">
          <label for="v4ApiBaseInput">서버 주소</label>
          <input type="text" id="v4ApiBaseInput" placeholder="http://127.0.0.1:8765" value="${escapeHtml(getApiBaseUrl())}" />
        </div>
        <div class="row-wrap">
          <button type="button" id="v4SaveApiBaseBtn" class="btn btn-primary">저장</button>
          <button type="button" id="v4PresetLocalBtn" class="btn">로컬 Mac</button>
          <button type="button" id="v4PresetOfflineBtn" class="btn">오프라인 모드</button>
        </div>
      </div>

      <details class="v4-fold">
        <summary>고급 진단 · 고지 사항</summary>
        <p class="muted">${escapeHtml(noticeText.slice(0, 400))}</p>
        <pre>${escapeHtml(JSON.stringify(capRes?.capabilities || { mode: "standalone_offline" }, null, 2))}</pre>
      </details>
    </section>
  `;

  const setUpdateUi = (text, applyMode = "none", verName = "") => {
    if (!isAlive()) return;
    pendingApplyMode = applyMode;
    pendingVerName = verName;
    const statusEl = mountEl.querySelector("#v4UpdateStatus");
    if (statusEl) statusEl.textContent = text;
    const applyBtn = mountEl.querySelector("#v4ApplyUpdateBtn");
    if (applyBtn) {
      applyBtn.classList.toggle("hidden", applyMode === "none");
      applyBtn.textContent = applyMode === "web_reload" ? "새로고침하여 적용" : "지금 업데이트 적용";
    }
  };

  const finishCheck = () => {
    checkingUpdate = false;
    clearOtaCheckHooks();
    if (!isAlive()) return;
    const btn = mountEl.querySelector("#v4CheckUpdateBtn");
    if (btn) {
      btn.disabled = false;
      btn.textContent = "업데이트 확인";
    }
  };

  mountEl.querySelector("#v4CheckUpdateBtn")?.addEventListener("click", async () => {
    if (checkingUpdate || !isAlive()) return;
    checkingUpdate = true;
    const btn = mountEl.querySelector("#v4CheckUpdateBtn");
    if (btn) { btn.disabled = true; btn.textContent = "확인 중..."; }
    setUpdateUi("최신 버전을 확인하고 있습니다...", "none");

    // Path A: Native Android APK 420+ direct OTA check & stage bridge
    if (isNativeAndroidShell() && typeof window.BrainSpeakNative?.checkForOtaUpdateNow === "function") {
      clearOtaCheckHooks();
      otaResultListener = (ev) => {
        const d = ev?.detail || {};
        finishCheck();
        if (!isAlive()) return;
        if (d.readyToApply) {
          const ver = String(d.versionName || `b${d.versionCode || ""}`);
          setUpdateUi(`새 버전 v${ver}이 준비되었습니다`, "native_ota", ver);
          showToast(`새 버전(v${ver}) 준비됨`, "good");
        } else if (d.status === "up_to_date") {
          setUpdateUi(`최신 버전입니다 (v${currentVer})`, "none");
          showToast(`이미 최신 버전입니다 (v${currentVer})`, "good");
        } else if (d.status === "busy") {
          setUpdateUi("업데이트 확인이 이미 진행 중입니다", "none");
        } else if (d.status === "rejected:apk_upgrade_required") {
          setUpdateUi("새 APK 설치가 필요한 버전입니다", "none");
          showToast("새 APK 설치가 필요합니다.", "warn");
        } else {
          setUpdateUi("업데이트 서버에 연결할 수 없습니다", "none");
          showToast("네트워크 상태를 확인해 주세요.", "warn");
        }
      };
      window.addEventListener("brainspeak:ota-check-result", otaResultListener);
      otaCheckTimer = setTimeout(() => {
        finishCheck();
        setUpdateUi("백그라운드에서 계속 확인 중입니다. 준비되면 상단 알림으로 안내됩니다", "none");
      }, 45000);
      try {
        window.BrainSpeakNative.checkForOtaUpdateNow();
      } catch {
        finishCheck();
        setUpdateUi("업데이트 확인을 시작할 수 없습니다", "none");
      }
      return;
    }

    // Path B: Legacy APK (310~410) & Web/PWA live manifest check
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 8000) : null;
    try {
      const res = await fetch(`${OTA_MANIFEST_URL}?t=${Date.now()}`, { cache: "no-store", signal: ctrl?.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const remote = await res.json();
      if (!isAlive()) return;
      const apkCode = isNativeAndroidShell()
        ? (!otaStatus?.running_ota && Number(otaStatus?.active_version_code) > 0
            ? Number(otaStatus.active_version_code)
            : 310)
        : 0;
      const cmp = evaluateOtaCheckComparison(currentCode, remote, apkCode);
      if (cmp.status === "apk_upgrade_required") {
        setUpdateUi(`새 APK 설치가 필요한 버전입니다 (v${cmp.remoteName})`, "none");
        showToast("새 APK 설치가 필요합니다.", "warn");
      } else if (cmp.status === "update_available") {
        if (isNativeAndroidShell()) {
          setUpdateUi(`새 버전 v${cmp.remoteName}이 있습니다. 앱을 다시 열면 자동 적용됩니다`, "none", cmp.remoteName);
          showToast(`새 버전(v${cmp.remoteName}) 확인됨 — 앱 재시작 시 자동 적용`, "good");
        } else {
          navigator.serviceWorker?.getRegistration?.().then((r) => r?.update?.()).catch(() => {});
          setUpdateUi(`새 버전 v${cmp.remoteName}이 있습니다`, "web_reload", cmp.remoteName);
          showToast(`새 버전(v${cmp.remoteName})이 있습니다`, "good");
        }
      } else if (cmp.status === "up_to_date") {
        setUpdateUi(`최신 버전입니다 (v${currentVer})`, "none");
        showToast(`이미 최신 버전입니다 (v${currentVer})`, "good");
      } else {
        setUpdateUi("버전 정보를 확인할 수 없습니다", "none");
      }
    } catch {
      if (isAlive()) {
        setUpdateUi("업데이트 서버에 연결할 수 없습니다", "none");
        showToast("네트워크 상태를 확인해 주세요.", "warn");
      }
    } finally {
      if (timer) clearTimeout(timer);
      finishCheck();
    }
  });

  mountEl.querySelector("#v4ApplyUpdateBtn")?.addEventListener("click", () => {
    if (pendingApplyMode === "native_ota") {
      try { window.BrainSpeakNative?.applyPendingOta?.(); } catch { /* ignore */ }
    } else if (pendingApplyMode === "web_reload") {
      window.location.reload();
    }
  });

  mountEl.querySelector("#v4CloseSettingsBtn")?.addEventListener("click", () => ctx.closeSettings());
  mountEl.querySelector("#v4ClearTtsCacheBtn")?.addEventListener("click", async () => {
    await clearTtsCache();
    if (!isAlive()) return;
    const badge = mountEl.querySelector("#v4CacheStatsBadge");
    if (badge) badge.textContent = "캐시 0개 (0 KiB)";
    showToast("음성 캐시를 비웠습니다.", "good");
  });
  mountEl.querySelector("#v4PresetLocalBtn")?.addEventListener("click", () => {
    const inp = mountEl.querySelector("#v4ApiBaseInput");
    if (inp) inp.value = "http://127.0.0.1:8765";
    setApiBaseUrl("http://127.0.0.1:8765");
    showToast("로컬 Mac 서버로 설정되었습니다.", "good");
  });
  mountEl.querySelector("#v4PresetOfflineBtn")?.addEventListener("click", () => {
    const inp = mountEl.querySelector("#v4ApiBaseInput");
    if (inp) inp.value = "";
    setApiBaseUrl("");
    showToast("오프라인 모드로 전환되었습니다.", "good");
  });
  mountEl.querySelector("#v4SaveApiBaseBtn")?.addEventListener("click", () => {
    try {
      const val = mountEl.querySelector("#v4ApiBaseInput")?.value || "";
      setApiBaseUrl(val);
      showToast(val ? "서버 주소가 저장되었습니다." : "오프라인 모드로 전환되었습니다.", "good");
    } catch (err) {
      showToast(err.message, "crit");
    }
  });
  mountEl.querySelector("#v4ExportJsonBtn")?.addEventListener("click", async () => {
    try {
      const data = await apiJson(`/api/v1/profile/${profileId}/export`, {}, profileId);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `brainspeak-v4-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast("백업 파일이 저장되었습니다.", "good");
    } catch (err) {
      showToast(`백업 실패: ${err.message}`, "crit");
    }
  });

  return () => {
    disposed = true;
    clearOtaCheckHooks();
  };
}

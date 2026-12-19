/**
 * V4.2 Settings, Manual OTA Update Check, Voice Engine & Backup Drawer (mounted via DOM Unmount).
 */

import {
  apiJson,
  buildApiUrl,
  buildAuthHeaders,
  escapeHtml,
  flushPendingOutbox,
  getApiBaseUrl,
  getApiToken,
  isNativeAndroidShell,
  isOfflineFallbackActive,
  negotiateCapabilities,
  resetOfflineCircuit,
  setApiBaseUrl,
  setApiToken,
  showToast,
} from "./api-client.js";
import { IS_CUSTOMER_EDITION, OTA_MANIFEST_URL, STUDIO_TAILSCALE_URL } from "./edition-config.js";
import { resolveNeuralAudio } from "./neural-voice-player.js";
import { getLastVoiceEngine, getVoiceSpriteMeta, loadVoiceSpriteIndex } from "./speech-playback.js";
import { clearTtsCache, getTtsCacheStats } from "./tts-cache.js";
import { evaluateOtaCheckComparison, formatVoiceEngineKo } from "./v4-app-viewmodel.js";
import { bindByokSettingsEvents, buildByokSettingsCardHtml, buildCustomerAppInfoCardHtml } from "./v4-byok-settings-panel.js";
import {
  buildConflictBannerHtml,
  listConflictedScripts,
  precacheSurveyDrillsTts,
  pullFullProfileFromServer,
  resolveScriptConflict,
  syncPendingOfflineChangesToServer,
} from "./v4-sync-backup.js";

const APP_VERSION_NAME = "5.2.6";
const APP_BUILD_CODE = 526;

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
  let nativeBackupListener = null;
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
    if (nativeBackupListener && typeof window !== "undefined") {
      window.removeEventListener("brainspeak:native-backup-result", nativeBackupListener);
      nativeBackupListener = null;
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

      ${
        IS_CUSTOMER_EDITION
          ? buildCustomerAppInfoCardHtml(currentVer, currentCode)
          : `<div class="v4-card">
              <h3>앱 업데이트</h3>
              <div class="row-wrap">
                <span class="badge badge-accent">v${escapeHtml(currentVer)} (b${Number(currentCode)})</span>
                <span class="badge">${otaStatus ? (otaStatus.running_ota ? "OTA 적용됨" : "내장 버전") : "웹 · PWA"}</span>
              </div>
              <p class="v4-subtle-status" id="v4UpdateStatus">${pendingApplyMode === "native_ota" ? `새 버전 v${escapeHtml(pendingVerName)}이 준비되었습니다` : "버튼을 눌러 최신 버전을 확인할 수 있습니다"}</p>
              <div class="row-wrap">
                <button type="button" id="v4CheckUpdateBtn" class="btn btn-primary">업데이트 확인</button>
                <button type="button" id="v4ApplyUpdateBtn" class="btn btn-good ${pendingApplyMode === "none" ? "hidden" : ""}">지금 업데이트 적용</button>
              </div>
            </div>`
      }

      <div class="v4-card">
        <h3>음성 · 백업</h3>
        <div class="row-wrap">
          <span class="badge badge-accent">${escapeHtml(formatVoiceEngineKo(getLastVoiceEngine()))}</span>
          <span class="badge badge-good">오프라인 음성 ${Number(spriteMeta.clipCount)}클립</span>
          <span class="badge" id="v4CacheStatsBadge">캐시 ${Number(cacheStats.count)}개 (${cacheKb} KiB)</span>
        </div>
        <div class="row-wrap">
          <button type="button" id="v5PrecacheSurveyTtsBtn" class="btn btn-primary">서베이 음성 일괄 캐싱</button>
          <button type="button" id="v4ClearTtsCacheBtn" class="btn">음성 캐시 비우기</button>
          <button type="button" id="v4ExportJsonBtn" class="btn btn-good">전체 백업 (v2)</button>
          <button type="button" id="v4ImportJsonBtn" class="btn">백업 복원</button>
          <input type="file" id="v4ImportFileInput" accept="application/json,.json" class="hidden" />
        </div>
      </div>

      ${
        IS_CUSTOMER_EDITION
          ? buildByokSettingsCardHtml()
          : `<div class="v4-card">
              <h3>Mac 서버 연결 (선택)</h3>
              <div class="field-row">
                <label for="v4ApiBaseInput">서버 주소 (로컬 127.0.0.1 또는 Tailscale HTTPS)</label>
                <input type="text" id="v4ApiBaseInput" placeholder="https://your-mac.tailnet.ts.net" value="${escapeHtml(getApiBaseUrl())}" />
              </div>
              <div class="field-row">
                <label for="v4ApiTokenInput">API 인증 토큰 (BRAINSPEAK_API_TOKEN 설정 시)</label>
                <input type="password" id="v4ApiTokenInput" placeholder="선택 입력 (Bearer 토큰)" value="${escapeHtml(getApiToken())}" autocomplete="off" />
              </div>
              <div class="row-wrap">
                <button type="button" id="v4SaveApiBaseBtn" class="btn btn-primary">저장</button>
                <button type="button" id="v4TestSyncBtn" class="btn btn-good">연결 · 양방향 동기화</button>
                <button type="button" id="v5PullFromServerBtn" class="btn">서버에서 내 데이터 가져오기</button>
                ${STUDIO_TAILSCALE_URL ? `<button type="button" id="v4PresetStudioBtn" class="btn">Mac Studio (Tailscale)</button>` : ""}
                <button type="button" id="v4PresetLocalBtn" class="btn">로컬 Mac</button>
                <button type="button" id="v4PresetOfflineBtn" class="btn">오프라인 모드</button>
              </div>
              <p class="v4-subtle-status" id="v4SyncStatusText"></p>
              <div id="v5ConflictBanner"></div>
            </div>`
      }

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

  if (IS_CUSTOMER_EDITION) {
    bindByokSettingsEvents(mountEl, { isAlive, refreshFooter: () => ctx.refreshFooter?.() });
  }
  mountEl.querySelector("#v4CloseSettingsBtn")?.addEventListener("click", () => ctx.closeSettings());
  mountEl.querySelector("#v4ClearTtsCacheBtn")?.addEventListener("click", async () => {
    await clearTtsCache();
    if (!isAlive()) return;
    const badge = mountEl.querySelector("#v4CacheStatsBadge");
    if (badge) badge.textContent = "캐시 0개 (0 KiB)";
    showToast("음성 캐시를 비웠습니다.", "good");
  });
  const applyServerPreset = (url, toastMsg) => {
    const inp = mountEl.querySelector("#v4ApiBaseInput");
    if (inp) inp.value = url;
    setApiBaseUrl(url);
    ctx.refreshFooter?.();
    showToast(toastMsg, "good");
  };
  mountEl.querySelector("#v4PresetStudioBtn")?.addEventListener("click", () => applyServerPreset(STUDIO_TAILSCALE_URL, "Mac Studio (Tailscale) 서버로 설정되었습니다."));
  mountEl.querySelector("#v4PresetLocalBtn")?.addEventListener("click", () => applyServerPreset("http://127.0.0.1:8765", "로컬 Mac 서버로 설정되었습니다."));
  mountEl.querySelector("#v4PresetOfflineBtn")?.addEventListener("click", () => applyServerPreset("", "오프라인 모드로 전환되었습니다."));
  const renderConflicts = () => {
    const box = mountEl.querySelector("#v5ConflictBanner");
    if (!box) return;
    box.innerHTML = buildConflictBannerHtml(listConflictedScripts(), escapeHtml);
    box.querySelectorAll(".v5-conflict-btn").forEach((b) => {
      b.addEventListener("click", async () => {
        const res = await resolveScriptConflict(profileId, b.dataset.sid, b.dataset.strat, apiJson).catch(() => ({ ok: false }));
        if (!isAlive()) return;
        showToast(res.ok ? "동기화 충돌이 해결되었습니다." : "충돌 해결에 실패했습니다.", res.ok ? "good" : "crit");
        renderConflicts();
      });
    });
  };
  renderConflicts();

  mountEl.querySelector("#v5PrecacheSurveyTtsBtn")?.addEventListener("click", async () => {
    const btn = mountEl.querySelector("#v5PrecacheSurveyTtsBtn");
    if (btn) { btn.disabled = true; btn.textContent = "음성 캐싱 중..."; }
    try {
      const res = await precacheSurveyDrillsTts(profileId, apiJson, resolveNeuralAudio, (cur, tot) => {
        if (btn && isAlive()) btn.textContent = `캐싱 ${cur}/${tot}...`;
      });
      if (!isAlive()) return;
      const stats = await getTtsCacheStats().catch(() => ({ count: 0, bytes: 0 }));
      const badge = mountEl.querySelector("#v4CacheStatsBadge");
      if (badge) badge.textContent = `캐시 ${Number(stats.count)}개 (${Math.round(Number(stats.bytes || 0) / 1024)} KiB)`;
      showToast(`서베이 음성 ${res.ready}/${res.total}개 오프라인 준비 완료`, res.ready > 0 ? "good" : "warn");
    } catch (err) {
      showToast(`일괄 캐싱 실패: ${err.message}`, "warn");
    } finally {
      if (btn && isAlive()) { btn.disabled = false; btn.textContent = "서베이 음성 일괄 캐싱"; }
    }
  });

  mountEl.querySelector("#v4SaveApiBaseBtn")?.addEventListener("click", () => {
    try {
      const val = mountEl.querySelector("#v4ApiBaseInput")?.value || "";
      const tok = mountEl.querySelector("#v4ApiTokenInput")?.value || "";
      setApiBaseUrl(val);
      setApiToken(tok);
      ctx.refreshFooter?.();
      showToast(val ? "서버 주소 및 인증 설정이 저장되었습니다." : "오프라인 모드로 전환되었습니다.", "good");
    } catch (err) {
      showToast(err.message, "crit");
    }
  });
  const runFullSync = async (pullOnly = false) => {
    const statusEl = mountEl.querySelector("#v4SyncStatusText");
    if (statusEl) statusEl.textContent = pullOnly ? "서버에서 내 프로필·스크립트 내려받는 중..." : "서버 연결 및 양방향 동기화 중...";
    const t0 = Date.now();
    try {
      setApiBaseUrl(mountEl.querySelector("#v4ApiBaseInput")?.value || "");
      setApiToken(mountEl.querySelector("#v4ApiTokenInput")?.value || "");
      resetOfflineCircuit();
      const res = await fetch(buildApiUrl("/api/v1/health"), { cache: "no-store", headers: buildAuthHeaders(profileId) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const health = await res.json();
      const ms = Date.now() - t0;
      const pullRes = await pullFullProfileFromServer(profileId, apiJson, isOfflineFallbackActive);
      const syncRes = pullOnly ? { pushedScripts: 0, pushedCards: 0, failedCount: 0, skipped: false } : await syncPendingOfflineChangesToServer(profileId, apiJson, isOfflineFallbackActive);
      const outboxCount = pullOnly ? 0 : await flushPendingOutbox(profileId).catch(() => 0);
      await ctx.refreshFooter?.();
      if (!isAlive()) return;
      renderConflicts();
      const pullTxt = pullRes.ok ? `수신: 대본 ${pullRes.scriptsCount} · 표현 ${pullRes.cardsCount}` : "수신 실패";
      const [summary, tone] = !pullRes.ok || syncRes.failedCount > 0
        ? [`서버 연결됨 (v${health.version || "?"}, ${ms}ms) · ${pullTxt} · 전송 실패 ${syncRes.failedCount}건`, "warn"]
        : [`서버 연결 정상 (v${health.version || "?"}, ${ms}ms) · ${pullTxt}${pullOnly ? "" : ` · 전송: 대본 ${syncRes.pushedScripts} · 표현 ${syncRes.pushedCards} · 녹음 ${outboxCount}`}`, "good"];
      if (statusEl) statusEl.textContent = summary;
      showToast(summary, tone);
    } catch (err) {
      if (!isAlive()) return;
      const msg = `서버 연결 실패 (${err.message || "오프라인"}) — 오프라인 모드로 계속 학습할 수 있습니다`;
      if (statusEl) statusEl.textContent = msg;
      showToast(msg, "warn");
    }
  };
  mountEl.querySelector("#v4TestSyncBtn")?.addEventListener("click", () => runFullSync(false));
  mountEl.querySelector("#v5PullFromServerBtn")?.addEventListener("click", () => runFullSync(true));
  mountEl.querySelector("#v4ExportJsonBtn")?.addEventListener("click", async () => {
    try {
      const data = await apiJson(`/api/v1/profile/${profileId}/export`, {}, profileId);
      const filename = `brainspeak-v5-backup-${new Date().toISOString().slice(0, 10)}.json`;
      const jsonText = JSON.stringify(data, null, 2);
      if (isNativeAndroidShell() && typeof window.BrainSpeakNative?.shareJsonBackup === "function") {
        if (nativeBackupListener) window.removeEventListener("brainspeak:native-backup-result", nativeBackupListener);
        nativeBackupListener = (ev) => {
          window.removeEventListener("brainspeak:native-backup-result", nativeBackupListener);
          nativeBackupListener = null;
          if (!isAlive()) return;
          if (ev?.detail?.ok) showToast("백업 파일이 기기에 저장되었습니다.", "good");
          else if (!ev?.detail?.cancelled) showToast("백업 파일 저장에 실패했습니다.", "crit");
        };
        window.addEventListener("brainspeak:native-backup-result", nativeBackupListener);
        if (!window.BrainSpeakNative.shareJsonBackup(filename, jsonText)) showToast("백업 파일 크기가 제한을 초과했습니다.", "crit");
        return;
      }
      const url = URL.createObjectURL(new Blob([jsonText], { type: "application/json" }));
      const a = Object.assign(document.createElement("a"), { href: url, download: filename });
      a.click();
      URL.revokeObjectURL(url);
      showToast("전체 백업 파일(v2)이 저장되었습니다.", "good");
    } catch (err) {
      showToast(`백업 실패: ${err.message}`, "crit");
    }
  });
  mountEl.querySelector("#v4ImportJsonBtn")?.addEventListener("click", () => {
    mountEl.querySelector("#v4ImportFileInput")?.click();
  });
  mountEl.querySelector("#v4ImportFileInput")?.addEventListener("change", async (ev) => {
    const file = ev.target.files?.[0];
    ev.target.value = "";
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { showToast("백업 파일은 최대 5MB까지 지원합니다.", "crit"); return; }
    try {
      const parsed = JSON.parse(await file.text());
      if (!parsed || typeof parsed !== "object" || !parsed.profile) throw new Error("유효한 BrainSpeak 백업 JSON이 아닙니다.");
      const res = await apiJson(
        `/api/v1/profile/${profileId}/import`,
        { method: "POST", body: JSON.stringify(parsed) },
        profileId
      );
      showToast(
        `복원 완료: 스크립트 ${Number(res.imported_scripts || 0)}개 · 표현 ${Number(res.imported_personal_cards || res.imported_cards || 0)}개`,
        "good"
      );
    } catch (err) {
      showToast(`복원 실패: ${err.message}`, "crit");
    }
  });

  return () => {
    disposed = true;
    clearOtaCheckHooks();
  };
}

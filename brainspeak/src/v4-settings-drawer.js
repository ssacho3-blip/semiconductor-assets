/**
 * V4.1 Settings, Voice Engine Diagnostics, Server Presets & Backup Drawer (mounted via DOM Unmount).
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
  let cap = null;
  let noticeText = "BrainSpeak V4.1 — ACTFL/LTI 비공식 독립 Clean-Room SW";
  let cacheStats = { count: 0, bytes: 0 };

  const [capRes, noticeRes, statsRes] = await Promise.all([
    negotiateCapabilities(profileId).catch(() => null),
    apiJson("/api/v1/notices", {}, profileId).catch(() => null),
    getTtsCacheStats().catch(() => ({ count: 0, bytes: 0 })),
    loadVoiceSpriteIndex().catch(() => null),
  ]);
  cap = capRes;
  if (noticeRes?.content) noticeText = noticeRes.content;
  if (statsRes) cacheStats = statsRes;

  // P1-06: Do not overwrite DOM if user already navigated away before async probes settled
  if (typeof ctx.isCurrentRoute === "function" && !ctx.isCurrentRoute()) return () => {};

  const spriteMeta = getVoiceSpriteMeta();
  const otaStatus = readNativeOtaStatus();
  const cacheKb = Math.round((cacheStats.bytes || 0) / 1024);

  mountEl.innerHTML = `
    <section class="v4-card">
      <div class="row-wrap">
        <h2>설정 · 자연 음성 진단 · 백업</h2>
        <button type="button" id="v4CloseSettingsBtn" class="btn btn-primary">돌아가기</button>
      </div>

      <div class="v4-card">
        <h3>음성 엔진 &amp; OTA 상태 (v4.1.0 / b410)</h3>
        <div class="row-wrap">
          <span class="badge badge-accent">최근 음성 엔진: ${escapeHtml(getLastVoiceEngine())}</span>
          <span class="badge badge-good">오프라인 Kokoro-82M: ${Number(spriteMeta.clipCount)}클립 (${Number(spriteMeta.spriteCount)}팩)</span>
          <span class="badge">로컬 음성 캐시: ${Number(cacheStats.count)}개 (${cacheKb} KiB)</span>
          ${
            otaStatus
              ? `<span class="badge">Android OTA: ${otaStatus.running_ota ? `활성 b${Number(otaStatus.active_version_code)}` : `내장 APK b${Number(otaStatus.active_version_code)}`}</span>`
              : ""
          }
        </div>
        <div class="row-wrap">
          <button type="button" id="v4ClearTtsCacheBtn" class="btn">로컬 음성 캐시 비우기</button>
        </div>
      </div>

      <div class="field-row">
        <label for="v4ApiBaseInput">로컬/Tailscale Mac 서버 URL (연결 시 0원 Kokoro-82M · Qwen · Whisper 실시간 활용)</label>
        <input type="text" id="v4ApiBaseInput" placeholder="http://127.0.0.1:8765 또는 https://..." value="${escapeHtml(getApiBaseUrl())}" />
      </div>
      <div class="row-wrap">
        <button type="button" id="v4SaveApiBaseBtn" class="btn btn-primary">서버 주소 저장</button>
        <button type="button" id="v4PresetLocalBtn" class="btn">로컬 Mac (127.0.0.1:8765)</button>
        <button type="button" id="v4PresetOfflineBtn" class="btn">오프라인 단독 모드</button>
        <button type="button" id="v4ExportJsonBtn" class="btn btn-good">내 학습 데이터 JSON 백업</button>
      </div>

      <div class="v4-card">
        <h3>파이프라인 실측 상태 (Zero Fabricated Status)</h3>
        <pre>${escapeHtml(JSON.stringify(cap?.capabilities || { mode: "standalone_offline" }, null, 2))}</pre>
      </div>

      <div class="v4-card">
        <h3>오픈소스 · Clean-Room 고지</h3>
        <p class="muted">${escapeHtml(noticeText.slice(0, 600))}</p>
      </div>
    </section>
  `;

  mountEl.querySelector("#v4CloseSettingsBtn")?.addEventListener("click", () => ctx.closeSettings());
  mountEl.querySelector("#v4ClearTtsCacheBtn")?.addEventListener("click", async () => {
    await clearTtsCache();
    showToast("IndexedDB 로컬 음성 캐시를 비웠습니다.", "good");
    mountSettingsDrawer(mountEl, ctx);
  });
  mountEl.querySelector("#v4PresetLocalBtn")?.addEventListener("click", () => {
    const inp = mountEl.querySelector("#v4ApiBaseInput");
    if (inp) inp.value = "http://127.0.0.1:8765";
    setApiBaseUrl("http://127.0.0.1:8765");
    showToast("로컬 Mac 서버(127.0.0.1:8765)로 설정되었습니다.", "good");
  });
  mountEl.querySelector("#v4PresetOfflineBtn")?.addEventListener("click", () => {
    const inp = mountEl.querySelector("#v4ApiBaseInput");
    if (inp) inp.value = "";
    setApiBaseUrl("");
    showToast("오프라인 단독 모드로 전환되었습니다.", "good");
  });
  mountEl.querySelector("#v4SaveApiBaseBtn")?.addEventListener("click", () => {
    try {
      const val = mountEl.querySelector("#v4ApiBaseInput")?.value || "";
      setApiBaseUrl(val);
      showToast(val ? `서버 주소가 저장되었습니다: ${val}` : "오프라인 Standalone 모드로 전환되었습니다.", "good");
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
      showToast("JSON 백업 파일이 다운로드되었습니다.", "good");
    } catch (err) {
      showToast(`백업 실패: ${err.message}`, "crit");
    }
  });

  return () => {};
}

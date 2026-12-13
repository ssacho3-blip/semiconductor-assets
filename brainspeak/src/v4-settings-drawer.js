/**
 * V4 Settings, Backup (v1/v2 JSON) & Capabilities Diagnostics Drawer (mounted via DOM Unmount).
 */

import {
  apiJson,
  escapeHtml,
  getApiBaseUrl,
  negotiateCapabilities,
  setApiBaseUrl,
  showToast,
} from "./api-client.js";

export async function mountSettingsDrawer(mountEl, ctx) {
  const profileId = ctx.getProfileId();
  let cap = null;
  let noticeText = "BrainSpeak V4.0 — ACTFL/LTI 비공식 독립 Clean-Room SW";
  try {
    cap = await negotiateCapabilities(profileId);
    const n = await apiJson("/api/v1/notices", {}, profileId).catch(() => null);
    if (n?.content) noticeText = n.content;
  } catch { /* offline */ }
  // P1-06: Do not overwrite DOM if user already navigated away before async probes settled
  if (typeof ctx.isCurrentRoute === "function" && !ctx.isCurrentRoute()) return () => {};

  mountEl.innerHTML = `
    <section class="v4-card">
      <div class="row-wrap">
        <h2>설정 · 백업 · 서버 진단</h2>
        <button type="button" id="v4CloseSettingsBtn" class="btn btn-primary">돌아가기</button>
      </div>

      <div class="field-row">
        <label for="v4ApiBaseInput">로컬/원격 FastAPI 서버 URL (비워두면 오프라인 Standalone 모드)</label>
        <input type="text" id="v4ApiBaseInput" placeholder="http://127.0.0.1:8765 또는 https://..." value="${escapeHtml(getApiBaseUrl())}" />
      </div>
      <div class="row-wrap">
        <button type="button" id="v4SaveApiBaseBtn" class="btn">서버 주소 저장</button>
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

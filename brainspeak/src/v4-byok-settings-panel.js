/**
 * Customer Edition BYOK (Bring Your Own Key) Settings Card — Pure Markup + Event Binding (Zero Inline Style).
 */

import { escapeHtml, showToast } from "./api-client.js";
import {
  BYOK_PROVIDERS,
  clearByokConfig,
  getByokConfig,
  isByokActive,
  saveByokConfig,
  testByokConnection,
} from "./byok-ai-client.js";

function renderModelOptions(provider, selectedModel) {
  const spec = BYOK_PROVIDERS[provider] || BYOK_PROVIDERS.none;
  if (!spec.models.length) return `<option value="">오프라인 기본 엔진</option>`;
  return spec.models
    .map((m) => `<option value="${escapeHtml(m)}" ${selectedModel === m ? "selected" : ""}>${escapeHtml(m)}</option>`)
    .join("");
}

export function buildCustomerAppInfoCardHtml(currentVer, currentCode) {
  return `
    <div class="v4-card">
      <h3>앱 정보</h3>
      <div class="row-wrap">
        <span class="badge badge-accent">BrainSpeak v${escapeHtml(currentVer)} (b${Number(currentCode)})</span>
        <span class="badge badge-good">100% 온디바이스 학습</span>
      </div>
      <p class="v4-subtle-status">모든 스크립트·음성 녹음·학습 통계는 이 기기에만 안전하게 저장됩니다.</p>
    </div>
  `;
}

export function buildByokSettingsCardHtml() {
  const cfg = getByokConfig();
  const active = isByokActive();
  return `
    <div class="v4-card">
      <div class="analytics-head">
        <h3>AI 코칭 연결 (선택 · 내 API 키)</h3>
        <span class="badge ${active ? "badge-good" : ""}" id="v5ByokBadge">${active ? `${escapeHtml(cfg.provider.toUpperCase())} 연결 설정됨` : "오프라인 무료 모드"}</span>
      </div>
      <p class="muted">API 키 없이도 모든 53주제·668문항·오프라인 음성·모의고사를 무료로 쓸 수 있습니다. 본인 OpenAI 또는 Google Gemini 키를 입력하면 AI 맞춤 스크립트와 즉석 문법 코칭이 활성화됩니다.</p>
      <div class="field-row">
        <label for="v5ByokProvider">AI 제공사</label>
        <select id="v5ByokProvider">
          ${Object.values(BYOK_PROVIDERS)
            .map((p) => `<option value="${escapeHtml(p.id)}" ${cfg.provider === p.id ? "selected" : ""}>${escapeHtml(p.labelKo)}</option>`)
            .join("")}
        </select>
      </div>
      <div class="field-row">
        <label for="v5ByokModel">모델</label>
        <select id="v5ByokModel">${renderModelOptions(cfg.provider, cfg.model)}</select>
      </div>
      <div class="field-row">
        <label for="v5ByokKeyInput">API 키 (이 기기에만 저장 · 중계 서버 없음)</label>
        <input type="password" id="v5ByokKeyInput" placeholder="sk-... 또는 AIza..." value="${escapeHtml(cfg.apiKey)}" autocomplete="off" />
      </div>
      <div class="row-wrap">
        <button type="button" id="v5ByokSaveBtn" class="btn btn-primary">저장</button>
        <button type="button" id="v5ByokTestBtn" class="btn btn-good">연결 테스트</button>
        <button type="button" id="v5ByokClearBtn" class="btn">키 삭제</button>
      </div>
      <p class="v4-subtle-status" id="v5ByokStatus">개인정보·전송 안내: 키 미입력 시 외부 통신 0건(100% 기기 내 처리). API 키 입력 시 작성한 스크립트 요청·영어 전사 텍스트가 선택한 AI 제공사(OpenAI/Google)로 직접 전송되며 해당 제공사 정책이 적용됩니다. 키 삭제는 기기 저장분만 삭제하므로 완전 폐기는 AI 콘솔에서도 해지하세요.</p>
    </div>
  `;
}

export function bindByokSettingsEvents(mountEl, { isAlive, refreshFooter }) {
  const providerEl = mountEl.querySelector("#v5ByokProvider");
  const modelEl = mountEl.querySelector("#v5ByokModel");
  const keyEl = mountEl.querySelector("#v5ByokKeyInput");
  const statusEl = mountEl.querySelector("#v5ByokStatus");
  const badgeEl = mountEl.querySelector("#v5ByokBadge");

  const updateBadge = (cfg) => {
    if (!badgeEl) return;
    const on = cfg.provider !== "none" && cfg.apiKey.length >= 10;
    badgeEl.className = `badge ${on ? "badge-good" : ""}`;
    badgeEl.textContent = on ? `${cfg.provider.toUpperCase()} 연결 설정됨` : "오프라인 무료 모드";
  };

  let testGen = 0;

  providerEl?.addEventListener("change", () => {
    testGen += 1;
    const p = providerEl.value || "none";
    if (modelEl) modelEl.innerHTML = renderModelOptions(p, "");
    const stored = getByokConfig();
    if (keyEl) keyEl.value = p === "none" ? "" : String(stored.keysByProvider?.[p] || "");
  });

  mountEl.querySelector("#v5ByokSaveBtn")?.addEventListener("click", () => {
    testGen += 1;
    const saved = saveByokConfig({
      provider: providerEl?.value || "none",
      model: modelEl?.value || "",
      apiKey: keyEl?.value || "",
    });
    if (saved.storageOk === false) {
      if (statusEl) statusEl.textContent = "기기 저장소 쓰기에 실패했습니다. 저장 공간을 확인해 주세요.";
      showToast("API 키 저장 실패 (기기 저장소 오류)", "crit");
      return;
    }
    updateBadge(saved);
    refreshFooter?.();
    if (statusEl) {
      statusEl.textContent = saved.provider === "none"
        ? "오프라인 무료 모드로 설정되었습니다."
        : `${saved.provider.toUpperCase()} (${saved.model}) 설정이 기기에 저장되었습니다.`;
    }
    showToast(saved.provider === "none" ? "오프라인 모드로 설정되었습니다." : "AI API 키가 기기에 저장되었습니다.", "good");
  });

  mountEl.querySelector("#v5ByokClearBtn")?.addEventListener("click", () => {
    testGen += 1;
    const cleared = clearByokConfig();
    if (cleared.storageOk === false) { showToast("저장소 키 삭제 실패", "crit"); return; }
    if (providerEl) providerEl.value = "none";
    if (modelEl) modelEl.innerHTML = renderModelOptions("none", "");
    if (keyEl) keyEl.value = "";
    updateBadge(cleared);
    refreshFooter?.();
    if (statusEl) statusEl.textContent = "API 키를 이 기기에서 삭제했습니다 (완전 폐기는 OpenAI/Google 콘솔에서도 해지해 주세요).";
    showToast("API 키가 삭제되었습니다.", "good");
  });

  mountEl.querySelector("#v5ByokTestBtn")?.addEventListener("click", async () => {
    const myTestGen = (testGen += 1);
    const candidate = {
      provider: providerEl?.value || "none",
      model: modelEl?.value || "",
      apiKey: keyEl?.value || "",
    };
    if (statusEl) statusEl.textContent = "AI 제공사 연결 확인 중...";
    const res = await testByokConnection(candidate);
    if (!isAlive() || myTestGen !== testGen) return;
    if (res.ok) {
      const saved = saveByokConfig(candidate);
      updateBadge(saved);
      const msg = `연결 정상 (${String(res.provider).toUpperCase()} · ${res.model} · ${res.latencyMs}ms)`;
      if (statusEl) statusEl.textContent = msg;
      showToast(msg, "good");
    } else {
      const msg = `연결 실패: ${res.error || "API 키를 확인해 주세요"}`;
      if (statusEl) statusEl.textContent = msg;
      showToast(msg, "warn");
    }
    refreshFooter?.();
  });
}

/**
 * Cross-Device Profile/FSRS JSON Backup & Restore + Live Gateway Connection Tester (v3.1).
 */

import {
  $,
  apiJson,
  buildApiUrl,
  getApiBaseUrl,
  isOfflineFallbackActive,
  negotiateCapabilities,
  setApiBaseUrl,
  showToast,
  validateApiBaseUrl,
} from "./api-client.js";

export function initBackupAndGatewayControls({ getProfileId, onDataRestored, onCapabilitiesUpdated }) {
  $("testApiBaseBtn")?.addEventListener("click", async () => {
    const out = $("capabilitiesSummary");
    const raw = $("apiBaseInput")?.value?.trim() || "";
    try {
      const targetBase = raw ? validateApiBaseUrl(raw) : getApiBaseUrl();
      const probeUrl = targetBase ? `${targetBase}/api/v1/capabilities` : buildApiUrl("/api/v1/capabilities");
      const t0 = performance.now();
      const res = await fetch(probeUrl, { headers: { "X-BrainSpeak-Profile": getProfileId() } });
      const latencyMs = Math.round(performance.now() - t0);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const cap = await res.json();
      const c = cap.capabilities || {};
      const msg = `연결 정상 (${latencyMs}ms) · v${cap.version || "?"} · STT:${c.stt?.engine || "?"} · LLM:${c.llm?.status || "?"}(${c.llm?.model || "-"}) · TTS:${c.tts?.static_synthesized_count ?? 0}개`;
      if (out) out.textContent = msg;
      if (raw) setApiBaseUrl(targetBase);
      await negotiateCapabilities(getProfileId());
      await onCapabilitiesUpdated?.();
      showToast(`코어 서버 연결 성공 (${latencyMs}ms)`, "good");
    } catch (err) {
      const errMsg = `연결 실패: ${err.message || "서버 응답 없음"} (오프라인 자립 모드로 계속 학습 가능)`;
      if (out) out.textContent = errMsg;
      showToast(errMsg, "warn");
    }
  });

  $("exportBackupBtn")?.addEventListener("click", async () => {
    try {
      const pid = getProfileId();
      const data = await apiJson(`/api/v1/profile/${encodeURIComponent(pid)}/export`, {}, pid);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const ymd = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `brainspeak-backup-${ymd}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      const modeNote = isOfflineFallbackActive() ? "오프라인 로컬 저장소" : "SQLite 정본";
      showToast(`${modeNote} 백업 완료 (카드 ${(data.cards || []).length}장)`, "good");
    } catch (err) {
      showToast(`백업 실패: ${err.message}`, "crit");
    }
  });

  $("importBackupBtn")?.addEventListener("click", () => {
    $("importBackupFile")?.click();
  });

  $("importBackupFile")?.addEventListener("change", async (ev) => {
    const file = ev.target?.files?.[0];
    if (!file) return;
    try {
      if (file.size > 2 * 1024 * 1024) throw new Error("백업 파일이 2 MiB를 초과합니다.");
      const parsed = JSON.parse(await file.text());
      if (parsed?.schema_version !== 1 || typeof parsed.profile !== "object") {
        throw new Error("유효한 BrainSpeak v1 백업 JSON 형식이 아닙니다.");
      }
      const pid = getProfileId();
      const res = await apiJson(
        `/api/v1/profile/${encodeURIComponent(pid)}/import`,
        {
          method: "POST",
          body: JSON.stringify({
            schema_version: 1,
            profile: parsed.profile || {},
            cards: Array.isArray(parsed.cards) ? parsed.cards.slice(0, 500) : [],
          }),
        },
        pid,
      );
      showToast(`복원 완료: 카드 ${res.imported_cards}장 · 스토리 ${res.story_count}개 반영`, "good");
      await onDataRestored?.();
    } catch (err) {
      showToast(`복원 실패: ${err.message}`, "crit");
    } finally {
      if (ev.target) ev.target.value = "";
    }
  });
}

/**
 * V4 Step 4 Report Sub-Renderer — Top-2 Deduction Action Box & Recorded Answer Audio Replay.
 * Extracted cleanly to keep v4-step4-view.js well below the 450-LOC static gate.
 */

import { escapeHtml } from "./api-client.js";
import { formatTopicLabelKo } from "./v4-app-viewmodel.js";

export function renderStep4ReportView(mountEl, { report, recordedAudioByQNo, onFixTopic, onNewMock, onGoStep2 }) {
  const deductions = Array.isArray(report?.top_deductions) ? report.top_deductions : [];
  const summary = report?.session_summary || {};
  const recordedList = Array.from(recordedAudioByQNo.entries()).sort((a, b) => a[0] - b[0]);
  const firstRec = recordedList[0]?.[1] || null;

  mountEl.innerHTML = `
    <section class="v4-card">
      <h2>모의고사 결과</h2>
      <div class="deduction-box" id="v4TopDeductionsBox">
        <h3>우선 보강 포인트</h3>
        ${
          deductions.length > 0
            ? deductions
                .map(
                  (d) => `<div class="row-wrap">
                    <span>${escapeHtml(d.summary_ko)}</span>
                    <button type="button" class="btn btn-warn" data-fix-topic="${escapeHtml(d.topic_id || "home")}">스크립트 보강</button>
                  </div>`
                )
                .join("")
            : `<p class="muted">보강할 주제를 선택해 스크립트를 다듬어 보세요</p>`
        }
      </div>
      <p class="muted">${escapeHtml(summary.grade_notice || report?.grade_notice || "채점 미실행")}</p>
      ${
        recordedList.length > 0
          ? `<div class="v4-card">
              <h3>내 답변 녹음 다시 듣기 (${recordedList.length}문항)</h3>
              <div class="field-row">
                <label for="v4ReportAudioSelect">문항 선택</label>
                <select id="v4ReportAudioSelect">
                  ${recordedList
                    .map(
                      ([qNo, info]) =>
                        `<option value="${qNo}">Q${qNo} · ${escapeHtml(formatTopicLabelKo(info.topicId))} (녹음 ${Math.round(info.durationSec)}초 / 발화 ${Math.round(info.activeSpeechMs / 1000)}초)</option>`
                    )
                    .join("")}
                </select>
              </div>
              <audio id="v4ReportAudioPlayer" controls src="${escapeHtml(firstRec?.url || "")}"></audio>
            </div>`
          : ""
      }
      <div class="row-wrap">
        <button type="button" id="v4NewMockBtn" class="btn btn-primary">새 모의고사</button>
        <button type="button" id="v4GoStep2Btn" class="btn">내 스크립트로 이동</button>
      </div>
    </section>
  `;

  mountEl.querySelector("#v4ReportAudioSelect")?.addEventListener("change", (ev) => {
    const picked = recordedAudioByQNo.get(Number(ev.target.value));
    const audioEl = mountEl.querySelector("#v4ReportAudioPlayer");
    if (picked && audioEl) {
      audioEl.src = picked.url;
      audioEl.play().catch(() => {});
    }
  });
  mountEl.querySelectorAll("[data-fix-topic]").forEach((btn) => {
    btn.addEventListener("click", () => onFixTopic(btn.dataset.fixTopic));
  });
  mountEl.querySelector("#v4NewMockBtn")?.addEventListener("click", onNewMock);
  mountEl.querySelector("#v4GoStep2Btn")?.addEventListener("click", onGoStep2);
}

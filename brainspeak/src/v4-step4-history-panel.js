/**
 * V5.2 Step 4 Launch & Past Mock Exam History Panel.
 * Keeps v4-step4-view.js well below the 450-LOC gate while exposing past session reports
 * (`GET /api/v1/sessions/{profile_id}`) and resume/history review.
 */

import { escapeHtml } from "./api-client.js";
import { formatTopicLabelKo } from "./v4-app-viewmodel.js";

function formatSessionDate(ms) {
  const n = Number(ms || 0);
  if (!n) return "";
  try {
    const d = new Date(n);
    return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  } catch {
    return "";
  }
}

export function renderStep4LaunchPanel(
  mountEl,
  {
    difficulty,
    selectedSurveys,
    silentOn,
    historySessions = [],
    historyLoading = false,
    onEditSurvey,
    onDisableSilent,
    onDifficultyChange,
    onStartMock,
    onOpenHistoryReport,
  }
) {
  const safeHist = Array.isArray(historySessions) ? historySessions.slice(0, 8) : [];
  mountEl.innerHTML = `
    <section class="v4-card">
      <h2>실전 모의고사</h2>
      <p class="muted">실전 블라인드 청취 기본 · 질문 후 자동 녹음 (최대 2분) · 5초 내 1회 재청취</p>
      <div class="row-wrap">
        <span class="badge badge-accent">적용 서베이 ${selectedSurveys.length}개</span>
        <span class="muted">${escapeHtml(selectedSurveys.slice(0, 5).map(formatTopicLabelKo).join(" · "))}${selectedSurveys.length > 5 ? ` 외 ${selectedSurveys.length - 5}개` : ""}</span>
        <button type="button" id="v4MockEditSurveyBtn" class="btn">서베이 변경</button>
      </div>
      ${
        silentOn
          ? `<div class="deduction-box mt-8">
              <p>무음 모드가 켜져 있어 모의고사 마이크 녹음이 차단됩니다.</p>
              <button type="button" id="v4DisableSilentBtn" class="btn btn-warn">음성 모드로 전환</button>
            </div>`
          : ""
      }
      <div class="field-row mt-8">
        <label for="v4DiffSelect">난이도</label>
        <select id="v4DiffSelect">
          <option value="2" ${difficulty === 2 ? "selected" : ""}>Level 2 (12문항 · IL~IM1)</option>
          <option value="3" ${difficulty === 3 ? "selected" : ""}>Level 3 (15문항 · IM1~IM2)</option>
          <option value="4" ${difficulty === 4 ? "selected" : ""}>Level 4 (15문항 · IM2)</option>
          <option value="5" ${difficulty === 5 ? "selected" : ""}>Level 5 (15문항 · IM3~IH)</option>
          <option value="6" ${difficulty === 6 ? "selected" : ""}>Level 6 (15문항 · AL)</option>
        </select>
      </div>
      <button type="button" id="v4StartMockBtn" class="btn btn-primary mt-8">모의고사 시작</button>
    </section>

    <section class="v4-card mt-8" id="v5MockHistorySection">
      <div class="analytics-head">
        <h3>최근 모의고사 성적표 이력 (${safeHist.length})</h3>
        ${historyLoading ? `<span class="muted small">불러오는 중...</span>` : ""}
      </div>
      ${
        safeHist.length === 0
          ? `<p class="muted mt-6">완료된 모의고사 이력이 아직 없습니다. 첫 모의고사를 마친 뒤 여기서 언제든 다시 복기할 수 있습니다.</p>`
          : `<div class="v5-history-list mt-6">
              ${safeHist
                .map((s) => {
                  const sid = String(s.session_id || "");
                  const isDone = String(s.phase || "") === "COMPLETED";
                  const diff = Number(s.adjusted_difficulty || s.initial_difficulty || 5);
                  const dt = formatSessionDate(s.updated_at_ms || s.created_at_ms);
                  return `<div class="v5-history-row">
                    <div>
                      <strong>${escapeHtml(dt || sid)}</strong>
                      <span class="badge">Lv.${diff}</span>
                      <span class="badge ${isDone ? "badge-good" : "badge-warn"}">${isDone ? "완료" : escapeHtml(s.phase || "진행중")}</span>
                    </div>
                    <button type="button" class="btn small-btn" data-open-history="${escapeHtml(sid)}">성적표 보기</button>
                  </div>`;
                })
                .join("")}
            </div>`
      }
    </section>
  `;

  mountEl.querySelector("#v4MockEditSurveyBtn")?.addEventListener("click", onEditSurvey);
  mountEl.querySelector("#v4DisableSilentBtn")?.addEventListener("click", onDisableSilent);
  mountEl.querySelector("#v4DiffSelect")?.addEventListener("change", (ev) => onDifficultyChange(Number(ev.target.value || 5)));
  mountEl.querySelector("#v4StartMockBtn")?.addEventListener("click", onStartMock);
  mountEl.querySelectorAll("[data-open-history]").forEach((btn) => {
    btn.addEventListener("click", () => onOpenHistoryReport(btn.dataset.openHistory));
  });
}

export function renderStep4Q7GatePanel(mountEl, { curDiff, totalQ, onSelectDiff }) {
  mountEl.innerHTML = `
    <section class="v4-card" id="v4Q7GateCard">
      <h2>중간 난이도 재조정 (Q7 완료)</h2>
      <p class="muted">현재 난이도 Level ${curDiff}. 남은 문항(Q8~Q${totalQ})의 난이도를 선택하세요.</p>
      <div class="row-wrap">
        <button type="button" class="btn" data-q7-diff="${Math.max(2, curDiff - 1)}">한 단계 쉽게</button>
        <button type="button" class="btn btn-primary" data-q7-diff="${curDiff}">현재 난이도 유지</button>
        <button type="button" class="btn btn-warn" data-q7-diff="${Math.min(6, curDiff + 1)}">한 단계 어렵게</button>
      </div>
    </section>
  `;
  mountEl.querySelectorAll("[data-q7-diff]").forEach((btn) => {
    btn.addEventListener("click", () => onSelectDiff(Number(btn.dataset.q7Diff)));
  });
}

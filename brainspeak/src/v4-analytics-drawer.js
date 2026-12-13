/**
 * V5.0.2 30-Day Longitudinal Analytics & Survey-First Mastery Heatmap Drawer (Pure CSP, Zero Inline Style).
 */

import { apiJson } from "./api-client.js";
import { formatTopicLabelKo, normalizeSurveyTopicId } from "./v4-app-viewmodel.js";

function esc(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function buildDailyPracticeSparklineSvg(dailyPractice = []) {
  const items = Array.isArray(dailyPractice) ? dailyPractice.slice(-30) : [];
  if (items.length === 0) {
    return `<div class="muted">최근 30일 연습 기록이 아직 없습니다. Step 2 또는 Step 3에서 첫 연습을 완료해 보세요.</div>`;
  }
  const w = 340;
  const h = 76;
  const maxVal = Math.max(1, ...items.map((d) => Number(d.count || 0)));
  const barW = Math.max(4, Math.floor((w - 16) / Math.max(7, items.length)) - 2);
  const gap = 2;
  const bars = items
    .map((d, i) => {
      const cnt = Number(d.count || 0);
      const bh = Math.max(4, Math.round((cnt / maxVal) * (h - 22)));
      const x = 8 + i * (barW + gap);
      const y = h - 14 - bh;
      return `<rect x="${x}" y="${y}" width="${barW}" height="${bh}" rx="2" fill="#38bdf8"><title>${esc(d.ymd)}: ${cnt}회</title></rect>`;
    })
    .join("");
  return `<svg class="analytics-sparkline" viewBox="0 0 ${w} ${h}" width="100%" height="${h}" role="img" aria-label="최근 30일 일별 연습 추이">
    ${bars}
    <text x="8" y="${h - 2}" fill="#94a3b8" font-size="9">${esc(items[0].ymd)}</text>
    <text x="${w - 8}" y="${h - 2}" text-anchor="end" fill="#94a3b8" font-size="9">${esc(items[items.length - 1].ymd)} (최대 ${maxVal}회)</text>
  </svg>`;
}

export function renderHeatmapButtons(items) {
  return items
    .map((h) => {
      const cls = h.status === "mastered" ? "btn-good" : h.status === "in_progress" ? "btn-warn" : "";
      const ko = h.label_ko && h.label_ko !== h.topic_id ? h.label_ko : formatTopicLabelKo(h.topic_id);
      const title = `${ko} — 스크립트 ${h.script_count}개 · 마스터 ${h.mastered_count}개 · 평균 안정도 ${h.avg_stability_days || 0}일`;
      return `<button type="button" class="btn analytics-cell v5-heatmap-cell ${cls}" data-topic-id="${esc(h.topic_id)}" title="${esc(title)}">${esc(ko)}${h.script_count > 0 ? ` (${h.script_count})` : ""}</button>`;
    })
    .join("");
}

export async function mountAnalyticsDrawer(mountEl, ctx) {
  const { profileId, isAlive, closeAnalytics, navigate } = ctx;
  mountEl.innerHTML = `
    <section class="v4-card">
      <div class="analytics-head">
        <h2>30일 학습 통계 · 마스터리</h2>
        <button type="button" id="v5CloseAnalyticsBtn" class="btn">닫기</button>
      </div>
      <div class="muted">데이터를 집계하는 중...</div>
    </section>
  `;
  mountEl.querySelector("#v5CloseAnalyticsBtn")?.addEventListener("click", () => closeAnalytics());

  const [data, prof] = await Promise.all([
    apiJson(`/api/v1/profile/${encodeURIComponent(profileId)}/analytics?days=30`, {}, profileId).catch(() => null),
    apiJson(`/api/v1/profile/${encodeURIComponent(profileId)}`, {}, profileId).catch(() => null),
  ]);
  if (!isAlive()) return;
  if (!data || !data.summary) {
    mountEl.innerHTML = `
      <section class="v4-card">
        <div class="analytics-head">
          <h2>30일 학습 통계 · 마스터리</h2>
          <button type="button" id="v5CloseAnalyticsBtn" class="btn">닫기</button>
        </div>
        <p class="muted">통계 데이터를 불러오지 못했습니다.</p>
      </section>
    `;
    mountEl.querySelector("#v5CloseAnalyticsBtn")?.addEventListener("click", () => closeAnalytics());
    return;
  }

  const s = data.summary;
  const pc = data.personal_cards || { total: 0, new: 0, learning: 0, review: 0, due_now: 0 };
  const heatmap = Array.isArray(data.topic_heatmap) ? data.topic_heatmap : [];
  const selectedSet = new Set((prof?.selected_surveys || []).map(normalizeSurveyTopicId).filter(Boolean));
  const mySurveyCells = heatmap.filter((h) => selectedSet.has(normalizeSurveyTopicId(h.topic_id)));
  const nonSurveyCells = heatmap.filter((h) => h.category !== "survey");
  const myMastered = mySurveyCells.filter((h) => h.status === "mastered").length;
  const myCovered = mySurveyCells.filter((h) => h.script_count > 0).length;
  const sparkSvg = buildDailyPracticeSparklineSvg(data.daily_practice);

  mountEl.innerHTML = `
    <section class="v4-card">
      <div class="analytics-head">
        <h2>30일 학습 통계 · 마스터리</h2>
        <button type="button" id="v5CloseAnalyticsBtn" class="btn">닫기</button>
      </div>

      <div class="row-wrap mt-8">
        <span class="badge">총 스크립트 ${s.total_scripts ?? 0}개</span>
        <span class="badge badge-good">마스터 ${s.mastered_scripts ?? 0}개</span>
        <span class="badge badge-accent">내 서베이 커버 ${myCovered} / ${mySurveyCells.length}</span>
        <span class="badge">30일 연습 ${s.practice_events_status === "UNAVAILABLE" || s.practice_events_in_window == null ? "집계 없음 (UNAVAILABLE)" : `${s.practice_events_in_window}회`}</span>
      </div>

      <div class="analytics-section">
        <h3>최근 30일 연습 빈도 (Step 2 + Step 3)</h3>
        ${sparkSvg}
      </div>

      <div class="analytics-section">
        <h3>개인 표현장 FSRS-5 현황</h3>
        <div class="row-wrap">
          <span class="badge">전체 ${pc.total}개</span>
          <span class="badge">신규 ${pc.new}</span>
          <span class="badge">학습 중 ${pc.learning}</span>
          <span class="badge badge-good">장기 복습 ${pc.review}</span>
          <span class="badge ${pc.due_now > 0 ? "badge-warn" : ""}">지금 복습 필요 ${pc.due_now}</span>
        </div>
      </div>

      <div class="analytics-section">
        <div class="analytics-head">
          <h3>내 서베이 주제 마스터리 (${myMastered}/${mySurveyCells.length} 마스터)</h3>
          <span class="muted">초록: 마스터 · 노랑: 진행 중 · 회색: 미시작</span>
        </div>
        <div class="analytics-heatmap-grid">
          ${mySurveyCells.length > 0 ? renderHeatmapButtons(mySurveyCells) : `<p class="muted">Step 1에서 서베이 주제를 선택하면 여기에 표시됩니다.</p>`}
        </div>
      </div>

      <details class="v4-fold mt-8">
        <summary>돌발 · 롤플레이 · 이슈 주제 보기 (${nonSurveyCells.length}개)</summary>
        <div class="analytics-heatmap-grid">${renderHeatmapButtons(nonSurveyCells)}</div>
      </details>
    </section>
  `;

  mountEl.querySelector("#v5CloseAnalyticsBtn")?.addEventListener("click", () => closeAnalytics());
  mountEl.querySelectorAll(".v5-heatmap-cell").forEach((btn) => {
    btn.addEventListener("click", () => {
      const tid = btn.getAttribute("data-topic-id") || "home";
      closeAnalytics();
      navigate("step2", { prefillTopic: tid });
    });
  });
}

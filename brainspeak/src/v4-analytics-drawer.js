/**
 * V5.0 30-Day Longitudinal Analytics & 53-Topic Mastery Heatmap Drawer (MVVM, Zero Fabricated Status).
 */

import { apiJson } from "./api-client.js";
import { formatTopicLabelKo } from "./v4-app-viewmodel.js";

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
    return `<div class="muted small">최근 30일 연습 기록이 아직 없습니다. Step 2 또는 Step 3에서 첫 연습을 완료해 보세요.</div>`;
  }
  const w = 340;
  const h = 76;
  const maxVal = Math.max(1, ...items.map((d) => Number(d.count || 0)));
  const barW = Math.max(4, Math.floor((w - 16) / Math.max(7, items.length)) - 2);
  const gap = 2;
  const bars = items.map((d, i) => {
    const cnt = Number(d.count || 0);
    const bh = Math.max(4, Math.round((cnt / maxVal) * (h - 22)));
    const x = 8 + i * (barW + gap);
    const y = h - 14 - bh;
    return `<rect x="${x}" y="${y}" width="${barW}" height="${bh}" rx="2" fill="#38bdf8"><title>${esc(d.ymd)}: ${cnt}회</title></rect>`;
  }).join("");
  return `<svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}" role="img" aria-label="최근 30일 일별 연습 추이" style="display:block;background:rgba(15,23,42,0.4);border:1px solid var(--border);border-radius:8px;">
    ${bars}
    <text x="8" y="${h - 2}" fill="#94a3b8" font-size="9">${esc(items[0].ymd)}</text>
    <text x="${w - 8}" y="${h - 2}" text-anchor="end" fill="#94a3b8" font-size="9">${esc(items[items.length - 1].ymd)} (최대 ${maxVal}회)</text>
  </svg>`;
}

export async function mountAnalyticsDrawer(mountEl, ctx) {
  const { profileId, isAlive, closeAnalytics, navigate } = ctx;
  mountEl.innerHTML = `
    <section class="card v4-settings-panel">
      <div class="row-between">
        <h2>30일 학습 통계 · 53주제 마스터리</h2>
        <button type="button" id="v5CloseAnalyticsBtn" class="btn">닫기</button>
      </div>
      <div class="muted small">데이터를 집계하는 중...</div>
    </section>
  `;
  mountEl.querySelector("#v5CloseAnalyticsBtn")?.addEventListener("click", () => closeAnalytics());

  const data = await apiJson(`/api/v1/profile/${encodeURIComponent(profileId)}/analytics?days=30`, {}, profileId).catch(() => null);
  if (!isAlive()) return;
  if (!data || !data.summary) {
    mountEl.innerHTML = `
      <section class="card v4-settings-panel">
        <div class="row-between">
          <h2>30일 학습 통계 · 53주제 마스터리</h2>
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
  const sparkSvg = buildDailyPracticeSparklineSvg(data.daily_practice);

  const cellHtml = heatmap.map((h) => {
    const cls = h.status === "mastered" ? "btn-good" : h.status === "in_progress" ? "btn-warn" : "";
    const ko = h.label_ko || formatTopicLabelKo(h.topic_id);
    const title = `${ko} — 스크립트 ${h.script_count}개 · 마스터 ${h.mastered_count}개 · 평균 안정도 ${h.avg_stability_days || 0}일`;
    return `<button type="button" class="btn small-btn v5-heatmap-cell ${cls}" data-topic-id="${esc(h.topic_id)}" title="${esc(title)}" style="font-size:11.5px;padding:4px 8px;">${esc(ko)} ${h.script_count > 0 ? `(${h.script_count})` : ""}</button>`;
  }).join("");

  mountEl.innerHTML = `
    <section class="card v4-settings-panel">
      <div class="row-between">
        <h2>30일 학습 통계 · 53주제 마스터리</h2>
        <button type="button" id="v5CloseAnalyticsBtn" class="btn">닫기</button>
      </div>

      <div class="chip-row" style="margin-top:8px;">
        <span class="chip">총 스크립트 ${s.total_scripts ?? 0}개</span>
        <span class="chip chip-good">마스터 ${s.mastered_scripts ?? 0}개</span>
        <span class="chip">커버 주제 ${s.covered_topics ?? 0} / ${s.total_topics ?? 0}</span>
        <span class="chip">30일 연습 ${s.practice_events_status === "UNAVAILABLE" || s.practice_events_in_window == null ? "집계 없음 (UNAVAILABLE)" : `${s.practice_events_in_window}회`}</span>
      </div>

      <div class="v4-setting-block" style="margin-top:12px;">
        <div class="muted small" style="margin-bottom:6px;">최근 30일 연습 빈도</div>
        ${sparkSvg}
      </div>

      <div class="v4-setting-block" style="margin-top:12px;">
        <div class="muted small" style="margin-bottom:6px;">개인 표현장 FSRS-5 현황</div>
        <div class="chip-row">
          <span class="chip">전체 ${pc.total}개</span>
          <span class="chip">신규 ${pc.new}</span>
          <span class="chip">학습 중 ${pc.learning}</span>
          <span class="chip chip-good">장기 복습 ${pc.review}</span>
          <span class="chip ${pc.due_now > 0 ? "chip-warn" : ""}">지금 복습 필요 ${pc.due_now}</span>
        </div>
      </div>

      <div class="v4-setting-block" style="margin-top:12px;">
        <div class="row-between" style="margin-bottom:6px;">
          <span class="muted small">53개 전 주제 마스터리 히트맵 (주제 클릭 시 Step 2 이동)</span>
          <span class="muted small">초록: 마스터 · 노랑: 진행 중 · 회색: 미시작</span>
        </div>
        <div class="row-wrap" style="gap:6px;max-height:220px;overflow-y:auto;">${cellHtml}</div>
      </div>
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

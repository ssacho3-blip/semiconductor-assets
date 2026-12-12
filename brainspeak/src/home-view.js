/**
 * Destination 1: Focus Mission Home (`홈`) — D-Day Header, 15-Min 3-Step Routine (Single Primary CTA),
 * 1-Tap Weakness Drill Launcher, 4-Color Mastery Bar & 7-Day Real Measured Trend.
 */

import { computeMasteryBarSegments, formatDdayHeader } from "./brainspeak-viewmodel.js";
import { $, apiJson, escapeHtml } from "./api-client.js";
import { listPendingOutboxEntries } from "./idb-outbox.js";

function drawMasteryCanvas(mastery) {
  const canvas = $("masteryBarCanvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  const seg = computeMasteryBarSegments(mastery);
  const slices = [
    { pct: seg.lv1Pct, color: "#94a3b8" },
    { pct: seg.lv2Pct, color: "#d97706" },
    { pct: seg.lv3Pct, color: "#2563eb" },
    { pct: seg.lv4Pct, color: "#0f766e" },
  ];
  let x = 0;
  for (const s of slices) {
    const sw = (s.pct / 100) * w;
    if (sw > 0) {
      ctx.fillStyle = s.color;
      ctx.fillRect(x, 0, sw, h);
      x += sw;
    }
  }
}

export function initHomeView({
  getProfileId,
  onStartStep1Fsrs,
  onStartStep2Patterns,
  onStartStep3Cbt,
  onLaunchWeaknessDeck,
  onLaunchFast10,
  onProfileLoaded,
}) {
  let nextRoutineAction = "fsrs";

  async function refreshHome() {
    const pid = getProfileId();
    try {
      const [prof, prog, cards, pendingOutbox] = await Promise.all([
        apiJson(`/api/v1/profile/${pid}`, {}, pid),
        apiJson(`/api/v1/progress/${pid}`, {}, pid),
        apiJson(`/api/v1/cards/${pid}`, {}, pid),
        listPendingOutboxEntries(),
      ]);

      const ddayText = formatDdayHeader(prof.exam_dday_ymd, prog.today_ymd, prof.target_grade);
      onProfileLoaded?.(prof);
      if ($("headerDdayBadge")) $("headerDdayBadge").textContent = ddayText;
      if ($("homeDdayEyebrow")) $("homeDdayEyebrow").textContent = `${ddayText} · 오늘의 15분 집중 루틴`;
      if ($("homeStreakTag")) $("homeStreakTag").textContent = `${prog.streak_days || 0}일 연속 · 14일 중 ${prog.challenge_14d_active_days || 0}일`;
      if ($("homeOutboxTag")) {
        $("homeOutboxTag").textContent = pendingOutbox.length > 0 ? `Outbox 대기 ${pendingOutbox.length}건` : "무유실 동기화 정상";
      }

      const dueCount = cards.filter((c) => Number(c.due_at_ms) <= Date.now()).length;
      const step1Done = (prog.today_reviews_done || 0) >= 3 || dueCount === 0;
      const step2Done = (prog.today_patterns_done || 0) >= 1;
      const step3Done = (prog.today_mocks_done || 0) >= 1;

      if ($("homeStep1Meta")) $("homeStep1Meta").textContent = `오늘 대기 ${dueCount}장 · 완료 ${prog.today_reviews_done || 0}회`;
      if ($("homeStep2Meta")) $("homeStep2Meta").textContent = `목표 ${prof.target_grade} 핵심 청크 · 완료 ${prog.today_patterns_done || 0}세트`;
      if ($("homeStep3Meta")) $("homeStep3Meta").textContent = `실전 CBT 완주 ${prog.today_mocks_done || 0}회`;

      const setStatus = (id, done) => {
        const el = $(id);
        if (!el) return;
        el.textContent = done ? "완료" : "진행 예정";
        el.className = `tag ${done ? "tag-good" : ""}`;
      };
      setStatus("homeStep1Status", step1Done);
      setStatus("homeStep2Status", step2Done);
      setStatus("homeStep3Status", step3Done);

      const cta = $("homePrimaryCtaBtn");
      if (!step1Done) {
        nextRoutineAction = "fsrs";
        if (cta) cta.textContent = `오늘의 15분 루틴 시작하기 (1단계 약점 카드 ${dueCount}장)`;
      } else if (!step2Done) {
        nextRoutineAction = "patterns";
        if (cta) cta.textContent = "루틴 이어서 진행하기 (2단계 3-Step 핵심 패턴)";
      } else if (!step3Done) {
        nextRoutineAction = "cbt";
        if (cta) cta.textContent = "루틴 마지막 단계 (3단계 풀스크린 실전 CBT)";
      } else {
        nextRoutineAction = "cbt";
        if (cta) cta.textContent = "오늘 루틴 완주 완료 · 추가 실전 CBT 시작";
      }

      if ($("homeTodayGoalText")) {
        $("homeTodayGoalText").textContent = `오늘 ${prog.today_sentences_spoken || 0} / ${prog.daily_sentence_goal || 30}문장`;
      }
      if ($("homeMasteryPct")) $("homeMasteryPct").textContent = `${prog.overall_progress_pct || 0}%`;
      drawMasteryCanvas(prog.mastery);

      const history = prog.history_7d || (prog.history_14d || []).slice(0, 7);
      const trendBox = $("homeTrendList");
      if (trendBox) {
        if (!history.length) {
          trendBox.innerHTML = `<div class="text-muted-sm">집계 없음 (첫 음성 학습 후 실측 기록이 표시됩니다)</div>`;
        } else {
          trendBox.innerHTML = history
            .map(
              (r) => `<div class="trend-row">
                <span class="mono">${escapeHtml(r.date_ymd)}</span>
                <span>발화 <strong>${Number(r.sentences_spoken || 0)}</strong>문장 · 복습 ${Number(r.reviews_done || 0)} · 실전 ${Number(r.mocks_done || 0)}</span>
              </div>`,
            )
            .join("");
        }
      }
    } catch {
      // Keep calm state on transient load issue
    }
  }

  $("homePrimaryCtaBtn")?.addEventListener("click", () => {
    if (nextRoutineAction === "fsrs") onStartStep1Fsrs?.();
    else if (nextRoutineAction === "patterns") onStartStep2Patterns?.();
    else onStartStep3Cbt?.();
  });

  $("homeWeaknessDrillBtn")?.addEventListener("click", () => onLaunchWeaknessDeck?.());
  $("homeFastDiagnosticBtn")?.addEventListener("click", () => onLaunchFast10?.());

  return { refreshHome };
}

/**
 * CBT Setup Hub & Silent Commute Quiz Helpers (`<= 450` LOC Modularity).
 *
 * Manages:
 * - Survey topic chip selection & Gukrul 12-topic preset
 * - Difficulty -> Planned Question count badge
 * - Recent CBT session history list
 * - Silent Commute Mode MP 4-Block sequence assembly fallback inside CBT arena
 */

import {
  GUKRUL_SURVEY_TOPICS,
  buildSilentCommuteQuiz,
  plannedQuestionCountForDifficulty,
  verifySilentCommuteQuiz,
} from "./brainspeak-viewmodel.js";
import { $, apiJson, escapeHtml, getSilentCommuteMode } from "./api-client.js";
import { createAttemptId } from "./idb-outbox.js";

export function renderSilentCbtQuiz({ q, questionNo, onCompleted }) {
  const silentOn = getSilentCommuteMode();
  const quizArea = $("cbtSilentQuizArea");
  const voiceDock = $("cbtVoiceDock");
  if (!quizArea || !voiceDock) return;
  if (!silentOn || !q) {
    quizArea.classList.add("hidden");
    voiceDock.classList.remove("hidden");
    return;
  }
  voiceDock.classList.add("hidden");
  quizArea.classList.remove("hidden");
  const blocks = [
    `1. MP 결론: Answer focusing directly on ${q.topic || "the topic"}.`,
    `2. 현재/상황 디테일: Add concrete details matching ${q.expected_tense} tense.`,
    `3. 실제 에피소드: Connect one personal experience naturally.`,
    `4. 감정 마무리: That is why it remains memorable to me.`,
  ];
  const quiz = buildSilentCommuteQuiz(blocks, questionNo || 1);
  const picked = [];
  quizArea.innerHTML = `
    <div class="field-label">지하철 무음 모드 — MP 4-Block 발화 순서 조립 후 다음 문항으로 이동</div>
    <div class="quiz-options-grid">
      ${quiz.options
        .map((o) => `<button type="button" class="quiz-opt-btn" data-cbt-blk="${o.id}">${escapeHtml(o.text)}</button>`)
        .join("")}
    </div>
  `;
  quizArea.querySelectorAll("[data-cbt-blk]").forEach((b) => {
    b.addEventListener("click", async () => {
      const id = b.dataset.cbtBlk;
      if (picked.includes(id)) return;
      picked.push(id);
      b.classList.add("picked");
      if (picked.length === quiz.expectedOrder.length) {
        const ok = verifySilentCommuteQuiz(picked, quiz.expectedOrder);
        const transcript = ok
          ? "Honestly, my favorite spot feels like a personal sanctuary where I unwind with my family every weekend."
          : "Well, I usually spend quiet time there on weekends and it helps me relax.";
        await onCompleted({
          transcript,
          attempt: { attemptId: createAttemptId("silent"), wavBlob: null, durationSec: 25 },
        });
      }
    });
  });
}

export function bindCbtSetupHubControls({ getProfileId, onOpenReport, onStartExam, onLaunchFast10 }) {
  const updateChipCount = () => {
    const n = document.querySelectorAll("#surveyChips .chip.selected").length;
    if ($("surveyCountTag")) $("surveyCountTag").textContent = `서베이 ${n}/12`;
  };

  $("examDifficulty")?.addEventListener("change", (ev) => {
    if ($("plannedQBadge")) {
      $("plannedQBadge").textContent = `${plannedQuestionCountForDifficulty(Number(ev.target.value))}문항`;
    }
  });

  document.querySelectorAll("#surveyChips .chip").forEach((c) => {
    c.addEventListener("click", () => {
      c.classList.toggle("selected");
      updateChipCount();
    });
  });

  $("gukrulPresetBtn")?.addEventListener("click", () => {
    const all = new Set(GUKRUL_SURVEY_TOPICS);
    document.querySelectorAll("#surveyChips .chip").forEach((c) => {
      c.classList.toggle("selected", all.has(c.dataset.topic));
    });
    updateChipCount();
  });

  $("startExamBtn")?.addEventListener("click", () => onStartExam?.());
  $("launchFast10FromCbtBtn")?.addEventListener("click", () => onLaunchFast10?.());

  async function refreshRecentSessions() {
    const box = $("recentSessionsList");
    if (!box) return;
    try {
      const list = await apiJson(`/api/v1/sessions/${getProfileId()}`, {}, getProfileId());
      if (!list.length) {
        box.innerHTML = `<div class="text-muted-sm">아직 응시한 세션이 없습니다.</div>`;
        return;
      }
      box.innerHTML = list
        .slice(0, 5)
        .map(
          (s) => `<div class="trend-row">
            <span class="mono">${escapeHtml(s.session_id)} · ${escapeHtml(s.phase)} (${s.total_questions}문항)</span>
            <button type="button" class="btn btn-quiet" data-open-sess-report="${escapeHtml(s.session_id)}">리포트 보기</button>
          </div>`,
        )
        .join("");
      box.querySelectorAll("[data-open-sess-report]").forEach((b) => {
        b.addEventListener("click", () => onOpenReport?.(b.dataset.openSessReport));
      });
    } catch {
      // Offline mode keeps empty list gracefully
    }
  }

  updateChipCount();
  refreshRecentSessions();

  return { refreshRecentSessions, updateChipCount };
}

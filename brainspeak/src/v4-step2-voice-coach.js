/**
 * V5.2 Step 2 Voice AI Coach (Whisper STT + LCS Script Match + Wav2Vec2 GOP + Prosody)
 * & Daily 15-Minute Routine Summary Helper.
 * Pure CSP (zero inline style=), keeps v4-step2-view.js <= 450 LOC.
 */

import {
  apiForm,
  escapeHtml,
  getApiBaseUrl,
  isOfflineFallbackActive,
  isStaticHostedOrigin,
} from "./api-client.js";
import { computeNormalizedLcsPct } from "./practice-tokenizer.js";
import { formatTopicLabelKo } from "./v4-app-viewmodel.js";

export function computeRequiredActiveSpeechMs(script) {
  const words = String(script?.naturalScriptEn || script?.beats?.join(" ") || "")
    .split(/\s+/)
    .filter(Boolean).length;
  const estMs = Math.round((words / 2.2) * 500);
  return Math.max(6000, Math.min(12000, estMs || 8000));
}

export async function runStep2VoiceAiCheck({ wavBlob, script, profileId }) {
  const canCallServer = !(isStaticHostedOrigin() && !getApiBaseUrl()) && !isOfflineFallbackActive();
  if (!canCallServer || !wavBlob || !script) return null;
  try {
    const fd = new FormData();
    fd.append("audio", wavBlob, `step2_${Date.now()}.wav`);
    fd.append("question_id", String(script.id || "step2"));
    fd.append("topic_id", String(script.topicId || "home"));
    fd.append("prompt_en", String(script.naturalScriptEn || ""));
    fd.append("target_keywords", JSON.stringify(Array.isArray(script.keywords) ? script.keywords : []));
    fd.append("profile_id", String(profileId || "owner_dogfooding"));
    const res = await apiForm("/api/v1/drills/instant-coach", fd, profileId);
    const tr = String(res?.transcript || "").trim();
    if (!tr) return null;
    const matchPct = computeNormalizedLcsPct(script.naturalScriptEn || "", tr);
    return {
      transcript: tr,
      matchPct: Math.round(matchPct),
      keywordHits: Array.isArray(res?.keyword_hits) ? res.keyword_hits : [],
      keywordMissed: Array.isArray(res?.keyword_missed) ? res.keyword_missed : [],
      gop: res?.gop || null,
      tailFadeWarning: Boolean(res?.acoustic?.tail_fade_warning),
    };
  } catch {
    return null;
  }
}

export function buildStep2VoiceCheckHtml(check) {
  if (!check || !check.transcript) return "";
  const gopTxt =
    check.gop && check.gop.status === "READY" && typeof check.gop.gop_score === "number"
      ? `<span class="badge badge-good">발음 GOP ${check.gop.gop_score.toFixed(1)}점</span>`
      : "";
  const tailTxt = check.tailFadeWarning ? `<span class="badge badge-warn">말끝 힘 빠짐</span>` : "";
  return `
    <div class="v4-card mt-8" id="v5Step2VoiceAiBox">
      <div class="row-wrap">
        <span class="badge ${check.matchPct >= 75 ? "badge-good" : "badge-warn"}">대본 일치율 ${Number(check.matchPct)}%</span>
        ${gopTxt}
        ${tailTxt}
      </div>
      <p class="muted small mt-6"><strong>Whisper 전사:</strong> ${escapeHtml(check.transcript)}</p>
      ${
        check.keywordMissed.length > 0
          ? `<p class="muted small mt-6"><strong>누락 키워드:</strong> ${escapeHtml(check.keywordMissed.join(", "))}</p>`
          : `<p class="muted small mt-6">핵심 키워드 모두 포함 완료!</p>`
      }
    </div>
  `;
}

export function buildDailyRoutineBannerHtml({ scripts = [], personalCards = [], selectedSurveys = [] }) {
  const now = Date.now();
  const dueCards = personalCards.filter((c) => !c.deleted_at_ms && Number(c.due_at_ms || 0) <= now).length;
  const dueScripts = scripts.filter((s) => {
    const comp = Number(s?.schedule?.relearning_sessions_completed || 0);
    const nextAt = Number(s?.schedule?.next_review_at_ms || 0);
    return comp < 3 || (nextAt > 0 && nextAt <= now);
  });
  const countByTopic = new Map();
  for (const s of scripts) {
    const tid = String(s?.topic_id || "").toLowerCase();
    if (tid) countByTopic.set(tid, (countByTopic.get(tid) || 0) + 1);
  }
  const activeSurveys = (Array.isArray(selectedSurveys) ? selectedSurveys : []).filter(
    (tid) => String(tid || "").toLowerCase() !== "no_sports"
  );
  const uncoveredCount = activeSurveys.filter((tid) => !countByTopic.has(String(tid || "").toLowerCase())).length;
  const coverageChips = activeSurveys
    .map((tid) => {
      const k = String(tid || "").toLowerCase();
      const cnt = countByTopic.get(k) || 0;
      const cls = cnt > 0 ? "chip-token selected" : "chip-token";
      const prefix = cnt > 0 ? `✓ ${formatTopicLabelKo(k)} (${cnt})` : `○ ${formatTopicLabelKo(k)}`;
      return `<span tabindex="0" class="${cls}" data-pick-survey-topic="${escapeHtml(k)}">${escapeHtml(prefix)}</span>`;
    })
    .join("");
  return `
    <section class="v4-card v5-routine-banner" id="v5DailyRoutineBanner">
      <div class="analytics-head">
        <strong>오늘의 15분 OPIc 루틴</strong>
        <div class="row-wrap">
          <span class="badge ${dueCards > 0 ? "badge-warn" : "badge-good"}">복습 표현 ${dueCards}개</span>
          <span class="badge ${dueScripts.length > 0 ? "badge-accent" : "badge-good"}">복습 스크립트 ${dueScripts.length}개</span>
          ${uncoveredCount > 0 ? `<span class="badge">미작성 서베이 ${uncoveredCount}주제</span>` : `<span class="badge badge-good">서베이 100% 커버</span>`}
        </div>
      </div>
      <div class="row-wrap mt-6">
        ${dueCards > 0 ? `<button type="button" id="v5RoutineFsrsBtn" class="btn small-btn btn-warn">1. 표현 복습 (${dueCards})</button>` : ""}
        ${dueScripts.length > 0 ? `<button type="button" id="v5RoutineScriptBtn" class="btn small-btn btn-primary" data-routine-sid="${escapeHtml(dueScripts[0].script_id)}">2. 바로 인출 연습</button>` : ""}
        <button type="button" id="v5RoutineDrillBtn" class="btn small-btn">3. 즉석 발화 2문제</button>
      </div>
      ${
        coverageChips
          ? `<details class="v4-fold mt-8" ${uncoveredCount > 0 ? "open" : ""}>
              <summary>내 서베이 대본 작성 현황 (${activeSurveys.length - uncoveredCount}/${activeSurveys.length} 완료 · 탭하여 바로 작성)</summary>
              <div class="chip-list mt-6" id="v5SurveyCoverageStrip">${coverageChips}</div>
            </details>`
          : ""
      }
    </section>
  `;
}

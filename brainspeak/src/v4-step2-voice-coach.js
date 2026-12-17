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
import { computeDailyRoutineModel } from "./script-schedule-viewmodel.js";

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

export function partitionScriptsBySurveyScope(scripts = [], selectedSurveys = [], libScope = "survey", libTopicFilter = "") {
  const surveySet = new Set(
    (Array.isArray(selectedSurveys) ? selectedSurveys : [])
      .map((t) => String(t || "").trim().toLowerCase())
      .filter((t) => t && t !== "no_sports")
  );
  const all = (Array.isArray(scripts) ? scripts : []).filter((s) => s && !s.deleted_at_ms);
  const surveyScripts = surveySet.size > 0 ? all.filter((s) => surveySet.has(String(s.topic_id || "").toLowerCase())) : all;
  const extraScripts = surveySet.size > 0 ? all.filter((s) => !surveySet.has(String(s.topic_id || "").toLowerCase())) : [];
  const effectiveScope = libScope === "survey" || libScope === "extra" || libScope === "all" ? libScope : "survey";
  const scopedList = effectiveScope === "survey" ? surveyScripts : effectiveScope === "extra" ? extraScripts : all;
  const filteredList = libTopicFilter ? scopedList.filter((s) => s.topic_id === libTopicFilter) : scopedList;
  return { surveyScripts, extraScripts, scopedList, filteredList, effectiveScope };
}

export function buildDailyRoutineBannerHtml({ scripts = [], personalCards = [], selectedSurveys = [], targetGrade = "" }) {
  const vm = computeDailyRoutineModel({ scripts, personalCards, selectedSurveys, targetGrade, nowMs: Date.now() });
  const { dueCards, dueScripts, activeSurveys, uncoveredCount, coverageItems } = vm;
  const coverageChips = coverageItems
    .map(({ topicId: k, directCount: directCnt, totalCount: totalCnt }) => {
      const cls = totalCnt > 0 ? "chip-token selected" : "chip-token";
      const prefix = directCnt > 0 ? `✓ ${formatTopicLabelKo(k)} (${directCnt})`
        : totalCnt > 0 ? `↻ ${formatTopicLabelKo(k)} (재사용)` : `○ ${formatTopicLabelKo(k)}`;
      return `<span tabindex="0" class="${cls}" data-pick-survey-topic="${escapeHtml(k)}">${escapeHtml(prefix)}</span>`;
    })
    .join("");
  const covBadge = activeSurveys.length === 0
    ? `<span class="badge">서베이 미선택</span>`
    : uncoveredCount > 0
      ? `<span class="badge">미작성 서베이 ${uncoveredCount}주제</span>`
      : `<span class="badge badge-good">서베이 100% 커버</span>`;
  return `
    <section class="v4-card v5-routine-banner" id="v5DailyRoutineBanner">
      <div class="analytics-head">
        <strong>오늘의 15분 OPIc 루틴</strong>
        <div class="row-wrap">
          <span class="badge ${dueCards > 0 ? "badge-warn" : "badge-good"}">복습 표현 ${dueCards}개</span>
          <span class="badge ${dueScripts.length > 0 ? "badge-accent" : "badge-good"}">복습 스크립트 ${dueScripts.length}개</span>
          ${covBadge}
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

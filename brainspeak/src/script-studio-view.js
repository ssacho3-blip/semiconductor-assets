/**
 * BrainSpeak v3.2 AI Spoken Script Studio (`AI 맞춤 스크립트`)
 *
 * - Syncs with user's Survey Topics & Target Grade (IL..AL)
 * - Generates natural, breath-group spoken scripts anchored on 3-5 user keywords via Live AI API
 *   (Mac Studio oMLX local by default, or optional user-supplied OpenAI-compatible AI API with consent)
 * - Anti-memorization Keyword-Blind toggle, Native TTS speed playback, Voice Match Diff, & 1-Tap FSRS Card Add
 */

import { $, apiForm, apiJson, escapeHtml, getSilentCommuteMode, showToast } from "./api-client.js";
import { MicrophoneRecorder, playAudioUrlOrSpeak, startSpeechDictation } from "./audio-bridge.js";
import { tryStandaloneDirectAiScript } from "./offline-script-fallback.js";
import { renderInlineDiffHtml } from "./report-view.js";
import { tokenizeSpokenBeat } from "./v3-arena-viewmodel.js";

const AI_CFG_URL_KEY = "brainspeak_custom_ai_url";
const AI_CFG_MODEL_KEY = "brainspeak_custom_ai_model";
const AI_CFG_CONSENT_ORIGIN_KEY = "brainspeak_custom_ai_consent_origin";

function parseOriginSafe(rawUrl) {
  try {
    const u = new URL(String(rawUrl || "").trim());
    return u.protocol === "https:" || u.protocol === "http:" ? u.origin : "";
  } catch {
    return "";
  }
}

function highlightKeywordsHtml(text, keywords) {
  return tokenizeSpokenBeat(text, keywords)
    .map((t) => (t.kind === "slash" ? ' <span class="breath-slash">/</span> ' : t.kind === "kw" ? `<mark class="kw-highlight">${escapeHtml(t.value)}</mark>` : escapeHtml(t.value)))
    .join("");
}

function readCustomAiConfig() {
  const ai_base_url = $("scriptAiBaseUrl")?.value.trim() || "";
  const origin = parseOriginSafe(ai_base_url);
  const checked = Boolean($("scriptAiCloudConsent")?.checked);
  return {
    ai_base_url,
    ai_origin: origin,
    ai_model: $("scriptAiModel")?.value.trim() || "",
    ai_api_key: $("scriptAiApiKey")?.value.trim() || "",
    ai_cloud_consent: Boolean(checked && origin),
  };
}

function persistCustomAiConfig() {
  const cfg = readCustomAiConfig();
  try {
    window.localStorage.setItem(AI_CFG_URL_KEY, cfg.ai_base_url);
    window.localStorage.setItem(AI_CFG_MODEL_KEY, cfg.ai_model);
    window.localStorage.setItem(AI_CFG_CONSENT_ORIGIN_KEY, cfg.ai_cloud_consent ? cfg.ai_origin : "");
    // API key is strictly kept in DOM/JS memory only — NEVER localStorage or sessionStorage
  } catch { /* ignore */ }
}

function hydrateCustomAiConfig() {
  try {
    const savedUrl = window.localStorage.getItem(AI_CFG_URL_KEY) || "";
    const savedOrigin = parseOriginSafe(savedUrl);
    const consentOrigin = window.localStorage.getItem(AI_CFG_CONSENT_ORIGIN_KEY) || "";
    if ($("scriptAiBaseUrl")) $("scriptAiBaseUrl").value = savedUrl;
    if ($("scriptAiModel")) $("scriptAiModel").value = window.localStorage.getItem(AI_CFG_MODEL_KEY) || "";
    if ($("scriptAiCloudConsent")) $("scriptAiCloudConsent").checked = Boolean(savedOrigin && savedOrigin === consentOrigin);
  } catch { /* ignore */ }
}

export function initScriptStudioView({ getProfileId, onDataChanged }) {
  let presets = null;
  let selectedTopic = "cafe";
  let lastResult = null;
  let blindMode = false;
  let liveSpeechText = "";
  const kwRecorder = new MicrophoneRecorder();
  const practiceRecorder = new MicrophoneRecorder();
  let kwSpeechRec = null;
  let practiceSpeechRec = null;

  function speedFactor() {
    const raw = $("scriptSpeedSelect")?.value || "+0%";
    if (raw === "-15%") return 0.85;
    if (raw === "+15%") return 1.15;
    return 1.0;
  }

  function updateGradeSpecHint() {
    const grade = $("scriptGradeSelect")?.value || "IH";
    const spec = presets?.grade_specs?.[grade];
    if ($("scriptGradeHint") && spec) {
      $("scriptGradeHint").textContent = `${spec.label_ko} · 권장 ${spec.word_range[0]}~${spec.word_range[1]}단어`;
    }
  }

  function fillPresetKeywords(topicId, silent = false) {
    const item = (presets?.topics || []).find((t) => t.id === topicId);
    if (item && $("scriptKeywordsInput")) {
      $("scriptKeywordsInput").value = item.keywords.slice(0, 4).join(", ");
      if (!silent) showToast(`'${item.label_ko}' 추천 핵심 키워드가 채워졌습니다.`, "good");
    }
  }

  function renderTopicChips() {
    const box = $("scriptTopicChips");
    if (!box || !presets?.topics) return;
    box.innerHTML = presets.topics
      .map((t) => {
        const sel = t.id === selectedTopic ? "selected" : "";
        const badge = t.in_survey ? " ★" : "";
        return `<button type="button" class="chip ${sel}" data-script-topic="${escapeHtml(t.id)}">${escapeHtml(t.label_ko)}${badge}</button>`;
      })
      .join("");
    box.querySelectorAll("[data-script-topic]").forEach((btn) => {
      btn.addEventListener("click", () => {
        selectedTopic = btn.dataset.scriptTopic;
        renderTopicChips();
        fillPresetKeywords(selectedTopic, true);
      });
    });
  }

  async function loadPresets() {
    try {
      presets = await apiJson(`/api/v1/scripts/presets?profile_id=${encodeURIComponent(getProfileId())}`, {}, getProfileId());
      const surveyMatch = (presets.topics || []).find((t) => t.in_survey);
      if (surveyMatch) selectedTopic = surveyMatch.id;
      if ($("scriptGradeSelect") && presets.target_grade) {
        $("scriptGradeSelect").value = presets.target_grade;
      }
      renderTopicChips();
      updateGradeSpecHint();
      if ($("scriptKeywordsInput") && !$("scriptKeywordsInput").value.trim()) {
        fillPresetKeywords(selectedTopic, true);
      }
    } catch {
      // Handled gracefully by offline fallback
    }
  }

  function renderScriptResult(res) {
    const box = $("scriptOutputBox");
    if (!box || !res) return;
    const isLlm = res.source === "llm";
    const sourceBadge = isLlm
      ? `<span class="tag tag-good">AI API 생성 · ${escapeHtml(res.model || "LLM")}</span>`
      : `<span class="tag tag-warn">오프라인 규칙 초안 [source: rule]</span>`;
    const beatsHtml = (res.spoken_beats || [])
      .map((b, idx) => `<div class="script-beat-item"><span class="mono text-muted-sm">${idx + 1}.</span> <span>${highlightKeywordsHtml(b, res.keywords)}</span></div>`)
      .join("");
    const anchorsHtml = (res.keyword_anchors || [])
      .map((a) => `<div class="pattern-card"><div class="inline-meta"><span class="tag tag-accent">${escapeHtml(a.keyword)}</span></div><div class="mt-8"><strong>${escapeHtml(a.chunk_en)}</strong></div><div class="text-muted-sm">${escapeHtml(a.cue_ko)}</div></div>`)
      .join("");
    const exprsHtml = (res.key_expressions || [])
      .map((e, i) => `<div class="pattern-card"><div class="inline-meta justify-between"><strong>${escapeHtml(e.expression)}</strong><button type="button" class="btn btn-quiet" data-script-add-card="${i}">FSRS 복습 덱 추가</button></div><div class="text-muted-sm">${escapeHtml(e.meaning_ko)}</div><div class="text-muted-sm mt-8">"${escapeHtml(e.example_en)}"</div></div>`)
      .join("");

    box.innerHTML = `
      <div class="notice-banner mb-12">
        <div class="inline-meta mb-8">
          ${sourceBadge}
          <span class="tag tag-accent">목표 ${escapeHtml(res.target_grade)}</span>
          <span class="tag">${res.word_count || 0}단어</span>
          <span class="tag">${escapeHtml(res.topic_label_ko || res.topic)}</span>
        </div>
        <div><strong>핵심 MP (Main Point):</strong> ${escapeHtml(res.main_point_en)}</div>
        <div class="text-muted-sm mt-8">${escapeHtml(res.delivery_tip_ko)}</div>
      </div>

      <div class="action-bar mb-12">
        <button type="button" class="btn" id="scriptBlindToggleBtn">${blindMode ? "전체 스크립트 다시 보기" : "키워드 블라인드 연습 모드"}</button>
        <button type="button" class="btn" id="scriptPlayAudioBtn">원어민 발화로 듣기</button>
        <button type="button" class="btn btn-primary" id="scriptPracticeRecordBtn">${getSilentCommuteMode() ? "무음 속으로 발화 체크" : "내 발화 녹음 · 일치율 체크"}</button>
        <button type="button" class="btn" id="scriptSaveStoryBtn">${res.saved_to_profile ? "스토리 뱅크 저장됨" : "스토리 뱅크에 저장"}</button>
      </div>

      <div id="scriptFullPanel" class="${blindMode ? "hidden" : ""}">
        <div class="field-label mb-8">자연 발화 호흡 청크 ('/' 에서 0.4초 쉬고 강조 키워드에 억양을 실어 말하세요)</div>
        <div class="script-beat-list mb-12">${beatsHtml}</div>
      </div>

      <div id="scriptBlindPanel" class="script-blind-card mb-12 ${blindMode ? "" : "hidden"}">
        <div class="field-label mb-8">탈통암기 키워드 블라인드 모드 — 문장을 보지 말고 아래 MP + 키워드 앵커만 보고 자연스럽게 말해보세요</div>
        <div class="upgrade-box mb-8"><strong>MP:</strong> ${escapeHtml(res.main_point_en)}</div>
        <div class="pattern-grid">${anchorsHtml}</div>
      </div>

      <div id="scriptPracticeDiffBox" class="mb-12"></div>

      <div class="field-label mb-8">이 스크립트의 핵심 구어 표현 3선 (1탭으로 FSRS 복습 덱 등록)</div>
      <div class="pattern-grid">${exprsHtml}</div>
    `;

    $("scriptBlindToggleBtn")?.addEventListener("click", () => {
      blindMode = !blindMode;
      $("scriptFullPanel")?.classList.toggle("hidden", blindMode);
      $("scriptBlindPanel")?.classList.toggle("hidden", !blindMode);
      $("scriptBlindToggleBtn").textContent = blindMode ? "전체 스크립트 다시 보기" : "키워드 블라인드 연습 모드";
    });

    $("scriptPlayAudioBtn")?.addEventListener("click", () => {
      playAudioUrlOrSpeak(res.audio_url, res.natural_script_en, speedFactor());
    });

    $("scriptSaveStoryBtn")?.addEventListener("click", async () => {
      if (!lastResult) return;
      const saveBtn = $("scriptSaveStoryBtn");
      try {
        const savedRes = await apiJson(
          "/api/v1/scripts/save",
          {
            method: "POST",
            body: JSON.stringify({
              profile_id: getProfileId(),
              topic: lastResult.topic,
              question_role: lastResult.question_role,
              target_grade: lastResult.target_grade,
              keywords: lastResult.keywords || [],
              main_point_en: lastResult.main_point_en,
              natural_script_en: lastResult.natural_script_en,
            }),
          },
          getProfileId(),
        );
        if (savedRes?.saved_to_profile) {
          lastResult.saved_to_profile = true;
          if (saveBtn) {
            saveBtn.textContent = "스토리 뱅크 저장됨";
            saveBtn.disabled = true;
          }
          onDataChanged?.();
          showToast("현재 보고 있는 스크립트가 스토리 뱅크에 정확히 저장되었습니다.", "good");
        }
      } catch (err) {
        showToast(`스토리 뱅크 저장 실패: ${err.message}`, "crit");
      }
    });

    $("scriptPracticeRecordBtn")?.addEventListener("click", handlePracticeRecord);

    box.querySelectorAll("[data-script-add-card]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const expr = (res.key_expressions || [])[Number(btn.dataset.scriptAddCard)];
        if (!expr) return;
        try {
          await apiJson(
            "/api/v1/cards",
            {
              method: "POST",
              body: JSON.stringify({
                profile_id: getProfileId(),
                expression: expr.expression,
                meaning_ko: expr.meaning_ko,
                example_en: expr.example_en || res.main_point_en,
                source_tag: "AI_SCRIPT_STUDIO",
              }),
            },
            getProfileId(),
          );
          btn.textContent = "복습 덱 등록됨";
          btn.disabled = true;
          onDataChanged?.();
          showToast(`'${expr.expression}' 표현이 FSRS 복습 덱에 추가되었습니다.`, "good");
        } catch (err) {
          showToast(`표현 등록 실패: ${err.message}`, "crit");
        }
      });
    });
  }

  async function handlePracticeRecord() {
    if (!lastResult) return;
    if (getSilentCommuteMode()) {
      await apiJson(
        "/api/v1/progress/record",
        { method: "POST", body: JSON.stringify({ profile_id: getProfileId(), sentences_delta: 4 }) },
        getProfileId(),
      );
      if ($("scriptPracticeDiffBox")) {
        $("scriptPracticeDiffBox").innerHTML = `<div class="notice-banner">지하철 무음 모드: 키워드 앵커를 보며 속으로 발화 연습 1회가 기록되었습니다.</div>`;
      }
      onDataChanged?.();
      return;
    }

    const btn = $("scriptPracticeRecordBtn");
    if (practiceRecorder.isRecording) {
      const stopped = await practiceRecorder.stop();
      try { practiceSpeechRec?.stop(); } catch { /* ignore */ }
      if (btn) btn.textContent = "내 발화 녹음 · 일치율 체크";
      if (!stopped.wavBlob) return;
      const fd = new FormData();
      fd.append("text", lastResult.natural_script_en);
      fd.append("transcript", stopped.syntheticTranscript || liveSpeechText);
      fd.append("audio", stopped.wavBlob, "script_practice.wav");
      try {
        const cmp = await apiForm("/api/v1/drills/shadowing/compare", fd, getProfileId());
        const fm = cmp.fluency_metrics || {};
        const matchVal = fm.word_match_ratio?.status === "MEASURED" ? `${fm.word_match_ratio.value}%` : "UNAVAILABLE";
        const wpmVal = fm.wpm?.status === "MEASURED" ? `${fm.wpm.value} WPM` : "UNAVAILABLE";
        if ($("scriptPracticeDiffBox")) {
          $("scriptPracticeDiffBox").innerHTML = `
            <div class="kpi-row mb-8">
              <div class="kpi-cell"><div class="kpi-label">키워드 발화 일치율</div><div class="kpi-val">${escapeHtml(matchVal)}</div></div>
              <div class="kpi-cell"><div class="kpi-label">실측 속도</div><div class="kpi-val">${escapeHtml(wpmVal)}</div></div>
            </div>
            <div class="diff-box">${renderInlineDiffHtml(cmp.inline_diff)}</div>
          `;
        }
        onDataChanged?.();
      } catch (err) {
        showToast(`발화 분석 오류: ${err.message}`, "crit");
      }
      return;
    }

    try {
      liveSpeechText = "";
      await practiceRecorder.start({ sessionId: "script_studio", questionNo: 1 });
      if (btn) btn.textContent = "녹음 중지 · 일치율 분석";
      practiceSpeechRec = startSpeechDictation((txt) => { liveSpeechText = txt; });
    } catch (err) {
      showToast(`마이크 시작 실패: ${err.message}`, "crit");
    }
  }

  async function generateScript({ saveToProfile = false, quietSuccess = false } = {}) {
    const btn = $("generateScriptBtn");
    const rawKw = $("scriptKeywordsInput")?.value || "";
    const keywords = rawKw.split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean);
    const cfg = readCustomAiConfig();
    persistCustomAiConfig();

    const payload = {
      profile_id: getProfileId(),
      topic: selectedTopic,
      question_role: $("scriptRoleSelect")?.value || "description",
      target_grade: $("scriptGradeSelect")?.value || "IH",
      keywords,
      custom_note: $("scriptNoteInput")?.value.trim() || "",
      save_to_profile: saveToProfile,
      synthesize_audio: true,
      speed_rate: $("scriptSpeedSelect")?.value || "+0%",
      ...cfg,
    };

    if (btn) {
      btn.disabled = true;
      btn.textContent = "AI 자연 발화 스크립트 생성 중...";
    }
    try {
      let res = await apiJson(
        "/api/v1/scripts/generate",
        { method: "POST", body: JSON.stringify(payload) },
        getProfileId(),
      );
      if (res.source !== "llm" && res.model === "offline-js-script-v3.2" && cfg.ai_base_url && cfg.ai_cloud_consent) {
        res = await tryStandaloneDirectAiScript(payload, cfg, res);
      }
      lastResult = res;
      renderScriptResult(res);
      if (saveToProfile) onDataChanged?.();
      if (!quietSuccess) {
        showToast(
          res.source === "llm"
            ? `AI API(${res.model})로 ${res.target_grade} 맞춤 자연 발화 스크립트가 생성되었습니다.`
            : `${res.target_grade} 규칙 기반 맞춤 초안이 생성되었습니다 (AI API 연결 시 라이브 고도화).`,
          "good",
        );
      }
    } catch (err) {
      showToast(`스크립트 생성 오류: ${err.message}`, "crit");
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = "AI 자연 발화 스크립트 생성";
      }
    }
  }

  $("scriptGradeSelect")?.addEventListener("change", updateGradeSpecHint);
  $("scriptFillPresetKwBtn")?.addEventListener("click", () => fillPresetKeywords(selectedTopic, false));
  $("generateScriptBtn")?.addEventListener("click", () => generateScript({ saveToProfile: false }));

  // Origin-bound consent invalidation: changing endpoint origin clears consent & API key
  let lastKnownOrigin = parseOriginSafe($("scriptAiBaseUrl")?.value || "");
  $("scriptAiBaseUrl")?.addEventListener("change", () => {
    const nextOrigin = parseOriginSafe($("scriptAiBaseUrl")?.value || "");
    if (nextOrigin !== lastKnownOrigin) {
      if ($("scriptAiCloudConsent")) $("scriptAiCloudConsent").checked = false;
      if ($("scriptAiApiKey")) $("scriptAiApiKey").value = "";
      lastKnownOrigin = nextOrigin;
      persistCustomAiConfig();
    }
  });

  $("scriptVoiceKwBtn")?.addEventListener("click", async () => {
    const btn = $("scriptVoiceKwBtn");
    const input = $("scriptKeywordsInput");
    if (kwRecorder.isRecording) {
      const stopped = await kwRecorder.stop();
      try { kwSpeechRec?.stop(); } catch { /* ignore */ }
      if (btn) btn.textContent = "음성으로 키워드 구술";
      if (stopped.syntheticTranscript && input) input.value = stopped.syntheticTranscript;
      else if (stopped.wavBlob && input) {
        try {
          const fd = new FormData();
          fd.append("audio", stopped.wavBlob, "script_kw.wav");
          fd.append("duration_s", String(stopped.durationSec || 0));
          const stt = await apiForm("/api/v1/stt/transcribe", fd, getProfileId());
          if (stt.transcript) input.value = stt.transcript;
        } catch { /* keep dictation */ }
      }
      showToast("음성 구술 키워드가 입력되었습니다.", "good");
      return;
    }
    try {
      await kwRecorder.start({ sessionId: "script_kw", questionNo: 1 });
      if (btn) btn.textContent = "구술 완료 (누르면 반영)";
      kwSpeechRec = startSpeechDictation((txt) => { if (input && txt) input.value = txt; });
    } catch (err) {
      showToast(`마이크 구술 오류: ${err.message}`, "crit");
    }
  });

  hydrateCustomAiConfig();
  loadPresets();

  return {
    refreshPresets: loadPresets,
    onSilentModeChanged: () => { if (lastResult) renderScriptResult(lastResult); },
  };
}

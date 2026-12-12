/**
 * Phase 3: Magic Story Bank Studio — Voice Dictation / Keyword Note -> Multi-Topic Reusable 3-Combos,
 * Reuse Rate Tracker, and 1-Tap Exam Injection (Zero `<textarea>` forms).
 */

import { $, apiForm, apiJson, escapeHtml, showToast } from "./api-client.js";
import { MicrophoneRecorder, startSpeechDictation } from "./audio-bridge.js";

export function initStoryView({ getProfileId, onInjectStoryToExam, onStorySaved }) {
  const dictRecorder = new MicrophoneRecorder();
  let speechRec = null;
  let lastStoryResult = null;

  $("storyVoiceDictateBtn")?.addEventListener("click", async () => {
    const btn = $("storyVoiceDictateBtn");
    const input = $("storyKeywordsInput");
    if (dictRecorder.isRecording) {
      const stopped = await dictRecorder.stop();
      try { speechRec?.stop(); } catch { /* ignore */ }
      if (btn) btn.textContent = "음성 전사 중...";
      if (stopped.syntheticTranscript && input) {
        input.value = stopped.syntheticTranscript;
      } else if (stopped.wavBlob && input) {
        try {
          const fd = new FormData();
          fd.append("audio", stopped.wavBlob, "story.wav");
          fd.append("duration_s", String(stopped.durationSec || 0));
          const stt = await apiForm("/api/v1/stt/transcribe", fd, getProfileId());
          if (stt.transcript) input.value = stt.transcript;
        } catch {
          // Keep live browser dictation fallback if offline
        }
      }
      if (btn) btn.textContent = "음성으로 경험 구술하기";
      showToast("음성 구술이 키워드 메모에 반영되었습니다.", "good");
      return;
    }

    try {
      await dictRecorder.start({ sessionId: "story_studio", questionNo: 1 });
      if (btn) btn.textContent = "구술 완료 (누르면 전사)";
      speechRec = startSpeechDictation((txt) => {
        if (input && txt) input.value = txt;
      });
    } catch (err) {
      showToast(`음성 구술 마이크 오류: ${err.message}`, "crit");
    }
  });

  $("buildMagicStoryBtn")?.addEventListener("click", async () => {
    const title = $("storyTitleInput")?.value.trim() || "나만의 만능 경험 스토리";
    const rawText = $("storyKeywordsInput")?.value.trim() || "";
    if (rawText.length < 5) {
      showToast("음성으로 구술하거나 최소 5자 이상의 경험 키워드를 입력해 주세요.", "warn");
      return;
    }
    try {
      const res = await apiJson(
        "/api/v1/drills/story-from-text",
        {
          method: "POST",
          body: JSON.stringify({
            profile_id: getProfileId(),
            title,
            raw_text: rawText,
            save_to_profile: true,
          }),
        },
        getProfileId(),
      );
      lastStoryResult = res;
      const topics = res.reusable_topics || [res.detected_topic || "cafe"];
      if ($("storyReuseRateBadge")) {
        $("storyReuseRateBadge").textContent = `서베이 ${res.total_survey_topics || 12}개 중 ${topics.length}개 재사용 (${res.reuse_rate_pct || 25}%)`;
      }

      const multi = res.multi_topic_combos || { [topics[0]]: res.custom_3combo || [] };
      const topicCardsHtml = Object.entries(multi)
        .slice(0, 4)
        .map(([top, combos]) => {
          const rows = (combos || [])
            .map(
              (c) => `<div class="mb-8">
                <span class="tag">${escapeHtml(c.combo_role.toUpperCase())} · ${escapeHtml(c.expected_tense)}</span>
                <div class="mt-8"><strong>${escapeHtml(c.prompt_en)}</strong></div>
                ${c.sample_answer_en ? `<div class="upgrade-box mt-8">${escapeHtml(c.sample_answer_en)}</div>` : ""}
                <div class="text-muted-sm">${escapeHtml(c.prompt_hint_ko)}</div>
              </div>`,
            )
            .join("");
          return `<div class="pattern-card">
            <div class="inline-meta"><span class="tag tag-good">재사용 주제: ${escapeHtml(top)}</span></div>
            ${rows}
          </div>`;
        })
        .join("");

      const srcBadge = res.source === "llm" ? `<span class="tag tag-good">LLM 스토리 변주 (${escapeHtml(res.model || "local")})</span>` : `<span class="tag tag-warn">규칙 뼈대 [source: rule]</span>`;
      if ($("magicStoryOutput")) {
        $("magicStoryOutput").innerHTML = `
          <div class="notice-banner mb-12">
            <div class="inline-meta mb-8">${srcBadge}<strong>다주제 매칭 완료:</strong> ${escapeHtml(topics.join(" · "))} (재사용 커버리지 <strong>${res.reuse_rate_pct || 25}%</strong>)</div>
            ${res.story_pitch_en ? `<div class="mb-8"><strong>핵심 영문 피치:</strong> ${escapeHtml(res.story_pitch_en)}</div>` : ""}
            추출 키워드: <span class="mono">${escapeHtml((res.extracted_keywords || []).join(", "))}</span>
          </div>
          <div class="action-bar mb-12">
            <button type="button" class="btn btn-primary" id="injectStoryCbtBtn">이 스토리 주제로 실전 CBT 바로 시작</button>
          </div>
          <div class="pattern-grid">${topicCardsHtml}</div>
        `;
      }

      $("injectStoryCbtBtn")?.addEventListener("click", () => {
        if (!lastStoryResult) return;
        const injectTopics =
          (lastStoryResult.reusable_topics || []).length >= 2
            ? lastStoryResult.reusable_topics
            : ["cafe", "home", "staycation"];
        onInjectStoryToExam?.({
          title: lastStoryResult.story_entry?.title || title,
          topics: injectTopics,
        });
      });

      onStorySaved?.();
      showToast(`스토리 1건으로 ${topics.length}개 서베이 주제 3단 콤보가 생성되었습니다.`, "good");
    } catch (err) {
      showToast(`스토리 생성 실패: ${err.message}`, "crit");
    }
  });
}

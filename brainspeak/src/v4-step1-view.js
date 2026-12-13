/**
 * V4 Step 1 View — Samsung 3/2/1 Grade Presets, Survey 3-Principles 12-Item Guide & 3-Grade Anchor Audio.
 * Active buttons <= 10 (topic chips use span delegation to stay well below B-STA-09 <= 35).
 */

import { apiJson, escapeHtml, getSilentCommuteMode, showToast } from "./api-client.js";
import { speakEnglishText, stopActiveSpeech } from "./speech-playback.js";
import {
  evaluateSurveySelectionCount,
  normalizeSurveyTopicId,
  SAMSUNG_PRESETS,
  SURVEY_SAFETY_RULES_KO,
} from "./v4-app-viewmodel.js";

export async function mountStep1View(mountEl, ctx) {
  const profileId = ctx.getProfileId();
  const isCurrent = () => (typeof ctx.isCurrentRoute === "function" ? ctx.isCurrentRoute() : true);
  let profileLoaded = false;
  let profile = {
    goal_preset_id: "SAMSUNG_2",
    target_grade: "IH",
    default_difficulty: 5,
    exam_dday_ymd: "",
    selected_surveys: ["home", "cafe", "parks", "travel_domestic"],
  };
  let topics = [];
  let anchors = [];
  let selectedAnchorTopic = "home";
  let activeAnchorGrade = "IH";

  try {
    const [profRes, topicsRes, anchorsRes] = await Promise.all([
      apiJson(`/api/v1/profile/${profileId}`, {}, profileId).catch(() => null),
      apiJson("/api/v1/corpus/topics?category=survey", {}, profileId).catch(() => ({ topics: [] })),
      apiJson("/api/v1/corpus/anchors?topic_id=home", {}, profileId).catch(() => ({ anchors: [] })),
    ]);
    if (!isCurrent()) return () => {};
    if (
      profRes &&
      profRes.profile_id === profileId &&
      Array.isArray(profRes.story_bank) &&
      Array.isArray(profRes.mistake_patterns)
    ) {
      profile = { ...profile, ...profRes };
      profileLoaded = true;
    }
    topics = Array.isArray(topicsRes?.topics) ? topicsRes.topics : [];
    anchors = Array.isArray(anchorsRes?.anchors) ? anchorsRes.anchors : [];
  } catch { /* fallback defaults */ }

  const selectedSet = new Set((profile.selected_surveys || ["home", "cafe"]).map(normalizeSurveyTopicId).filter(Boolean));

  const render = () => {
    const surveyEval = evaluateSurveySelectionCount(Array.from(selectedSet));
    const currentAnchor = anchors.find((a) => a.grade_band === activeAnchorGrade) || anchors[0] || null;
    mountEl.innerHTML = `
      <div class="v4-grid">
        <section class="v4-card">
          <h2>목표 등급 · D-Day</h2>
          <div class="field-row">
            <label for="v4PresetSelect">목표 프리셋</label>
            <select id="v4PresetSelect">
              ${Object.values(SAMSUNG_PRESETS)
                .map(
                  (p) =>
                    `<option value="${p.id}" ${profile.goal_preset_id === p.id ? "selected" : ""}>${escapeHtml(p.labelKo)}</option>`
                )
                .join("")}
            </select>
          </div>
          ${
            profile.goal_preset_id === "CUSTOM"
              ? `<div class="field-row">
                  <label for="v4CustomGradeSelect">목표 등급 직접 선택</label>
                  <select id="v4CustomGradeSelect">
                    ${[
                      ["IL", 2, "IL (Level 2 · 12문항)"],
                      ["IM1", 3, "IM1 (Level 3 · 15문항)"],
                      ["IM2", 4, "IM2 (Level 4 · 15문항)"],
                      ["IM3", 5, "IM3 (Level 5 · 15문항)"],
                      ["IH", 5, "IH (Level 5 · 15문항)"],
                      ["AL", 6, "AL (Level 6 · 15문항)"],
                    ]
                      .map(
                        ([g, diff, label]) =>
                          `<option value="${g}" data-diff="${diff}" ${profile.target_grade === g ? "selected" : ""}>${escapeHtml(label)}</option>`
                      )
                      .join("")}
                  </select>
                </div>`
              : ""
          }
          <div class="field-row">
            <label for="v4DdayInput">시험 목표일</label>
            <input type="date" id="v4DdayInput" value="${escapeHtml(profile.exam_dday_ymd || "")}" />
          </div>
          <div class="row-wrap">
            <button type="button" id="v4SaveStep1Btn" class="btn btn-primary">저장하고 스크립트로 이동</button>
          </div>
        </section>

        <section class="v4-card">
          <h2>등급별 답변 비교</h2>
          <div class="field-row">
            <label for="v4AnchorTopicSelect">주제</label>
            <select id="v4AnchorTopicSelect">
              ${[
                ["home", "집 · 거주지"],
                ["cafe", "카페"],
                ["work_office", "직장 · 사무실"],
                ["business_trip", "출장"],
                ["travel_domestic", "국내 여행"],
                ["parks", "공원 산책"],
                ["movies", "영화 감상"],
                ["korea_industry", "돌발 · 한국 산업"],
                ["recycling", "돌발 · 재활용"],
                ["issue_ai_work", "이슈 · AI와 직장"],
              ]
                .map(([tid, label]) => `<option value="${tid}" ${selectedAnchorTopic === tid ? "selected" : ""}>${escapeHtml(label)}</option>`)
                .join("")}
            </select>
          </div>
          <div class="row-wrap">
            <button type="button" id="v4AnchorCycleBtn" class="btn">등급: ${escapeHtml(activeAnchorGrade)}</button>
            <button type="button" id="v4AnchorListenBtn" class="btn btn-good">예시 듣기</button>
          </div>
          ${
            currentAnchor
              ? `<div class="beat-stage">
                  <div class="badge badge-accent">${escapeHtml(currentAnchor.grade_band)}</div>
                  <p>${escapeHtml(currentAnchor.answer_en)}</p>
                  <p class="muted">${escapeHtml(currentAnchor.diff_note_ko)}</p>
                </div>`
              : `<p class="muted">불러오는 중...</p>`
          }
        </section>
      </div>

      <section class="v4-card">
        <h2>서베이 주제 선택</h2>
        <p class="muted" id="v4SurveyStatus">${escapeHtml(surveyEval.messageKo)}</p>
        <details class="v4-fold">
          <summary>서베이 선택 팁 보기</summary>
          ${SURVEY_SAFETY_RULES_KO.map((r) => `<div class="muted">${escapeHtml(r)}</div>`).join("")}
        </details>
        <div id="v4SurveyChipPool" class="chip-list">
          ${topics
            .map(
              (t) => `<span class="chip-token ${selectedSet.has(t.topic_id) ? "selected" : ""}" data-topic-chip="${escapeHtml(t.topic_id)}">${escapeHtml(t.name_ko)}</span>`
            )
            .join("")}
        </div>
      </section>
    `;

    mountEl.querySelector("#v4PresetSelect")?.addEventListener("change", (ev) => {
      const pid = ev.target.value;
      const preset = SAMSUNG_PRESETS[pid] || SAMSUNG_PRESETS.CUSTOM;
      profile.goal_preset_id = pid;
      if (pid !== "CUSTOM") {
        profile.target_grade = preset.targetGrade;
        profile.default_difficulty = preset.difficulty;
      }
      render();
    });

    mountEl.querySelector("#v4CustomGradeSelect")?.addEventListener("change", (ev) => {
      const sel = ev.target;
      const grade = sel.value || "IH";
      const diffMap = { IL: 2, IM1: 3, IM2: 4, IM3: 5, IH: 5, AL: 6 };
      profile.target_grade = grade;
      profile.default_difficulty = diffMap[grade] || 5;
    });

    mountEl.querySelector("#v4DdayInput")?.addEventListener("change", (ev) => {
      profile.exam_dday_ymd = ev.target.value;
    });

    mountEl.querySelector("#v4SurveyChipPool")?.addEventListener("click", (ev) => {
      const chip = ev.target.closest("[data-topic-chip]");
      if (!chip) return;
      const tid = chip.dataset.topicChip;
      if (selectedSet.has(tid)) selectedSet.delete(tid);
      else selectedSet.add(tid);
      chip.classList.toggle("selected", selectedSet.has(tid));
      const statusEl = mountEl.querySelector("#v4SurveyStatus");
      if (statusEl) statusEl.textContent = evaluateSurveySelectionCount(Array.from(selectedSet)).messageKo;
    });

    mountEl.querySelector("#v4AnchorTopicSelect")?.addEventListener("change", async (ev) => {
      selectedAnchorTopic = ev.target.value;
      stopActiveSpeech();
      const res = await apiJson(`/api/v1/corpus/anchors?topic_id=${encodeURIComponent(selectedAnchorTopic)}`, {}, profileId).catch(() => ({ anchors: [] }));
      if (!isCurrent()) return;
      anchors = Array.isArray(res?.anchors) ? res.anchors : [];
      render();
    });

    mountEl.querySelector("#v4AnchorCycleBtn")?.addEventListener("click", () => {
      const order = ["IM2", "IH", "AL"];
      activeAnchorGrade = order[(order.indexOf(activeAnchorGrade) + 1) % order.length];
      stopActiveSpeech();
      render();
    });

    mountEl.querySelector("#v4AnchorListenBtn")?.addEventListener("click", () => {
      if (getSilentCommuteMode()) {
        showToast("무음 모드가 켜져 있어 텍스트로 비교합니다 (오디오 호출 0건).", "warn");
        return;
      }
      if (currentAnchor?.answer_en) speakEnglishText(currentAnchor.answer_en, 1.0);
    });

    mountEl.querySelector("#v4SaveStep1Btn")?.addEventListener("click", async () => {
      const selected = Array.from(selectedSet);
      if (selected.length === 0) {
        showToast("관심 주제를 1개 이상 선택해 주세요.", "warn");
        return;
      }
      if (!profileLoaded) {
        showToast("기존 프로필 로딩에 실패하여 안전을 위해 덮어쓰기를 차단했습니다. 새로고침 후 다시 시도하세요.", "crit");
        return;
      }
      try {
        await apiJson(
          "/api/v1/profile",
          {
            method: "PUT",
            body: JSON.stringify({
              profile_id: profileId,
              display_name: profile.display_name || "BrainSpeak Learner",
              current_grade: profile.current_grade || "IM2",
              target_grade: profile.target_grade || "IH",
              default_difficulty: profile.default_difficulty || 5,
              exam_dday_ymd: profile.exam_dday_ymd || "",
              goal_preset_id: profile.goal_preset_id || "SAMSUNG_2",
              selected_surveys: selected,
              story_bank: profile.story_bank || [],
              mistake_patterns: profile.mistake_patterns || [],
            }),
          },
          profileId
        );
        showToast("목표·서베이 설정이 저장되었습니다. Step 2로 이동합니다.", "good");
        ctx.navigate("step2");
      } catch (err) {
        showToast(`저장 실패: ${err.message}`, "crit");
      }
    });
  };

  render();
  return () => stopActiveSpeech();
}

/**
 * V4 Step 1 View — Samsung 3/2/1 Grade Presets, Survey 3-Principles 12-Item Guide & 3-Grade Anchor Audio.
 * Active buttons <= 10 (topic chips use span delegation to stay well below B-STA-09 <= 35).
 */

import { apiJson, escapeHtml, getSilentCommuteMode, showToast } from "./api-client.js";
import { getGoalPresets } from "./edition-config.js";
import { speakEnglishText, stopActiveSpeech } from "./speech-playback.js";
import {
  normalizeSurveyTopicId,
  SAMSUNG_PRESETS,
  SURVEY_SAFETY_RULES_KO,
} from "./v4-app-viewmodel.js";
import {
  evaluateOfficialSurveySelection,
  groupSurveyTopicsByOfficialSection,
  OFFICE_GUKRUL_12_TOPICS,
  stripNonQuestionSurveyIds,
  toggleOfficialSurveyTopic,
} from "./v4-survey-viewmodel.js";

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
  let dirty = false;
  let autoSaveTimer = null;
  let saveInFlight = false;
  let saveQueued = false;

  const buildProfilePayload = () => ({
    profile_id: profileId,
    display_name: profile.display_name || "BrainSpeak Learner",
    current_grade: profile.current_grade || "IM2",
    target_grade: profile.target_grade || "IH",
    default_difficulty: profile.default_difficulty || 5,
    exam_dday_ymd: profile.exam_dday_ymd || "",
    goal_preset_id: profile.goal_preset_id || "SAMSUNG_2",
    selected_surveys: Array.from(selectedSet),
    story_bank: profile.story_bank || [],
    mistake_patterns: profile.mistake_patterns || [],
  });

  let anchorReqGen = 0;
  const persistProfileSilent = () => {
    if (!profileLoaded || !dirty || stripNonQuestionSurveyIds(Array.from(selectedSet)).length === 0) return;
    if (saveInFlight) { saveQueued = true; return; }
    saveInFlight = true;
    dirty = false;
    apiJson("/api/v1/profile", { method: "PUT", body: JSON.stringify(buildProfilePayload()) }, profileId)
      .catch(() => { dirty = true; })
      .finally(() => {
        saveInFlight = false;
        if (saveQueued) { saveQueued = false; persistProfileSilent(); }
      });
  };

  const scheduleAutoSave = () => {
    dirty = true;
    if (autoSaveTimer) clearTimeout(autoSaveTimer);
    autoSaveTimer = setTimeout(() => {
      autoSaveTimer = null;
      persistProfileSilent();
    }, 600);
  };

  const ANCHOR_TOPICS = [
    ["home", "집 · 거주지"], ["cafe", "카페"], ["work_office", "직장 · 사무실"], ["business_trip", "출장"],
    ["travel_domestic", "국내 여행"], ["parks", "공원 산책"], ["movies", "영화 감상"],
    ["korea_industry", "돌발 · 한국 산업"], ["recycling", "돌발 · 재활용"], ["issue_ai_work", "이슈 · AI와 직장"],
  ];

  const renderSurveySummaryHtml = (ev) => {
    const q47Cls = ev.meetsOfficial12 ? "badge-good" : "badge-warn";
    const secBadges = ev.sections
      .map((s) => {
        const cls = s.met ? "badge-good" : s.countsTowardMin12 ? "badge-warn" : "";
        const target = s.countsTowardMin12 ? `${s.count}/${s.minRequired}+` : `${s.count}개`;
        return `<span class="badge ${cls}" data-sec-summary="${escapeHtml(s.id)}">${escapeHtml(s.shortLabelKo)} ${escapeHtml(target)}</span>`;
      })
      .join("");
    return `<span class="badge ${q47Cls}">Q4~Q7 합계 ${ev.q4to7Count}/12</span>${secBadges}`;
  };

  const syncBgPresetChips = () => {
    const map = {
      no_work: !selectedSet.has("work_office"),
      office_worker: selectedSet.has("work_office"),
      no_student: !selectedSet.has("work_training"),
      live_alone: selectedSet.has("home") && !selectedSet.has("family"),
      live_family: selectedSet.has("home") && selectedSet.has("family"),
    };
    mountEl.querySelectorAll("#v5OfficialBgPresets [data-bg-action]").forEach((el) => {
      el.classList.toggle("selected", Boolean(map[el.dataset.bgAction]));
    });
  };

  const syncSurveyLiveIndicators = () => {
    const ev = evaluateOfficialSurveySelection(Array.from(selectedSet));
    const statusEl = mountEl.querySelector("#v4SurveyStatus");
    if (statusEl) statusEl.textContent = ev.messageKo;
    const barEl = mountEl.querySelector("#v4SurveySummaryBar");
    if (barEl) barEl.innerHTML = renderSurveySummaryHtml(ev);
    for (const sec of ev.sections) {
      const badge = mountEl.querySelector(`[data-sec-badge="${sec.id}"]`);
      if (badge) {
        badge.className = `badge ${sec.met ? "badge-good" : sec.countsTowardMin12 ? "badge-warn" : ""}`;
        badge.textContent = sec.countsTowardMin12 ? `${sec.count} / 최소 ${sec.minRequired}개` : `${sec.count}개 선택`;
      }
    }
    syncBgPresetChips();
  };

  const render = () => {
    const surveyEval = evaluateOfficialSurveySelection(Array.from(selectedSet));
    const groupedSections = groupSurveyTopicsByOfficialSection(topics);
    const secMap = new Map(surveyEval.sections.map((s) => [s.id, s]));
    const currentAnchor = anchors.find((a) => a.grade_band === activeAnchorGrade) || anchors[0] || null;
    const ddayBadge = (() => {
      if (!profile.exam_dday_ymd) return "";
      const diffDays = Math.ceil((new Date(`${profile.exam_dday_ymd}T00:00:00`).getTime() - Date.now()) / 86400000);
      if (!Number.isFinite(diffDays)) return "";
      if (diffDays <= 0) return `<span class="badge badge-crit">D-Day · 최종 리허설</span>`;
      const dailyTarget = diffDays <= 10 ? 3 : diffDays <= 21 ? 2 : 1;
      return `<span class="badge badge-accent">D-${diffDays} · 하루 ${dailyTarget}스크립트 권장</span>`;
    })();
    mountEl.innerHTML = `
      <div class="v4-grid">
        <section class="v4-card">
          <div class="analytics-head"><h2>목표 등급 · D-Day</h2>${ddayBadge}</div>
          <div class="field-row">
            <label for="v4PresetSelect">목표 프리셋</label>
            <select id="v4PresetSelect">
              ${Object.values(getGoalPresets(SAMSUNG_PRESETS))
                .map(
                  (p) =>
                    `<option value="${p.id}" ${profile.goal_preset_id === p.id ? "selected" : ""}>${escapeHtml(p.labelKo)}</option>`
                )
                .join("")}
            </select>
          </div>
          ${
            profile.goal_preset_id === "CUSTOM" || profile.goal_preset_id === "SAMSUNG_3"
              ? `<div class="field-row">
                  <label for="v4CustomGradeSelect">${profile.goal_preset_id === "SAMSUNG_3" ? "삼성 3등급 세부 목표 (IM1 · IM2)" : "목표 등급 직접 선택"}</label>
                  <select id="v4CustomGradeSelect">
                    ${(profile.goal_preset_id === "SAMSUNG_3"
                      ? [
                          ["IM1", 3, "IM1 (난이도 3-3 · 15문항 · 추천)"],
                          ["IM2", 4, "IM2 (난이도 4-4 · 15문항)"],
                        ]
                      : [
                          ["IL", 1, "Level 1 · 입문 (12문항 · NL~NH)"],
                          ["IL", 2, "IL (Level 2 · 12문항)"],
                          ["IM1", 3, "IM1 (Level 3 · 15문항)"],
                          ["IM2", 4, "IM2 (Level 4 · 15문항)"],
                          ["IM3", 5, "IM3 (Level 5 · 15문항)"],
                          ["IH", 5, "IH (Level 5 · 15문항)"],
                          ["AL", 6, "AL (Level 6 · 15문항)"],
                        ]
                    )
                      .map(
                        ([g, diff, label]) =>
                          `<option value="${g}:${diff}" data-grade="${g}" data-diff="${diff}" ${profile.target_grade === g && Number(profile.default_difficulty || 5) === diff ? "selected" : ""}>${escapeHtml(label)}</option>`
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
              ${[...ANCHOR_TOPICS]
                .sort((a, b) => Number(selectedSet.has(b[0])) - Number(selectedSet.has(a[0])))
                .map(([tid, label]) => {
                  const tag = selectedSet.has(tid) ? `★ ${label} [내 서베이]` : label;
                  return `<option value="${tid}" ${selectedAnchorTopic === tid ? "selected" : ""}>${escapeHtml(tag)}</option>`;
                })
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
        <div class="row-wrap">
          <h2>서베이 주제 선택 (공식 OPIc 구분)</h2>
          <button type="button" id="v4SurveyPresetGukrulBtn" class="btn btn-primary">직장인 국룰 12개 추천</button>
          <button type="button" id="v4SurveyClearBtn" class="btn">선택 초기화</button>
        </div>
        <p class="muted" id="v4SurveyStatus">${escapeHtml(surveyEval.messageKo)}</p>
        <div class="survey-summary-bar" id="v4SurveySummaryBar">${renderSurveySummaryHtml(surveyEval)}</div>
        <details class="v4-fold">
          <summary>서베이 선택 팁 보기 (최소·묶음·과다 선택 주의)</summary>
          ${SURVEY_SAFETY_RULES_KO.map((r) => `<div class="muted">${escapeHtml(r)}</div>`).join("")}
        </details>
        <div class="v5-bg-presets mt-8" id="v5OfficialBgPresets">
          <span class="muted small"><strong>공식 Q1~Q3 빠른 설정:</strong></span>
          <span tabindex="0" class="chip-token ${!selectedSet.has("work_office") ? "selected" : ""}" data-bg-action="no_work">Q1 일 경험 없음 (직장 회피)</span>
          <span tabindex="0" class="chip-token ${selectedSet.has("work_office") ? "selected" : ""}" data-bg-action="office_worker">Q1 회사원 · 직장인</span>
          <span tabindex="0" class="chip-token ${!selectedSet.has("work_training") ? "selected" : ""}" data-bg-action="no_student">Q2 학생 아님 (수강 5년+)</span>
          <span tabindex="0" class="chip-token ${selectedSet.has("home") && !selectedSet.has("family") ? "selected" : ""}" data-bg-action="live_alone">Q3 혼자 거주</span>
          <span tabindex="0" class="chip-token ${selectedSet.has("home") && selectedSet.has("family") ? "selected" : ""}" data-bg-action="live_family">Q3 가족과 거주</span>
        </div>
        <div id="v4SurveyChipPool" class="survey-sections">
          ${groupedSections
            .map(({ spec, topics: secTopics }) => {
              const st = secMap.get(spec.id) || { count: 0, minRequired: spec.minRequired, countsTowardMin12: spec.countsTowardMin12, met: false };
              const bCls = st.met ? "badge-good" : spec.countsTowardMin12 ? "badge-warn" : "";
              const bTxt = spec.countsTowardMin12 ? `${st.count} / 최소 ${spec.minRequired}개` : `${st.count}개 선택`;
              return `
                <div class="survey-section" data-survey-section="${escapeHtml(spec.id)}">
                  <div class="survey-section-head">
                    <div>
                      <span class="survey-section-title">${escapeHtml(spec.titleKo)}</span>
                      <span class="survey-section-hint"> · ${escapeHtml(spec.hintKo)}</span>
                    </div>
                    <span class="badge ${bCls}" data-sec-badge="${escapeHtml(spec.id)}">${escapeHtml(bTxt)}</span>
                  </div>
                  <div class="chip-list">
                    ${secTopics
                      .map(
                        (t) =>
                          `<span class="chip-token ${selectedSet.has(t.topic_id) ? "selected" : ""}" data-topic-chip="${escapeHtml(t.topic_id)}">${escapeHtml(t.name_ko)}</span>`
                      )
                      .join("")}
                  </div>
                </div>`;
            })
            .join("")}
        </div>
        <div class="row-wrap mt-8">
          <button type="button" id="v4SaveStep1BottomBtn" class="btn btn-primary">저장하고 스크립트로 이동</button>
          <span class="v4-subtle-status">변경 사항은 자동 저장됩니다</span>
        </div>
      </section>
    `;

    mountEl.querySelector("#v4PresetSelect")?.addEventListener("change", (ev) => {
      const pid = ev.target.value;
      const presets = getGoalPresets(SAMSUNG_PRESETS);
      const preset = presets[pid] || presets.CUSTOM;
      profile.goal_preset_id = pid;
      if (pid !== "CUSTOM") {
        profile.target_grade = preset.targetGrade;
        profile.default_difficulty = preset.difficulty;
      }
      scheduleAutoSave();
      render();
    });

    mountEl.querySelector("#v4CustomGradeSelect")?.addEventListener("change", (ev) => {
      const sel = ev.target;
      const opt = sel.selectedOptions?.[0];
      const [rawG, rawD] = String(sel.value || "IH:5").split(":");
      const grade = opt?.dataset?.grade || rawG || "IH";
      const diffMap = { IL: 2, IM1: 3, IM2: 4, IM3: 5, IH: 5, AL: 6 };
      profile.target_grade = grade;
      profile.default_difficulty = Number(opt?.dataset?.diff || rawD || diffMap[grade] || 5);
      scheduleAutoSave();
    });

    mountEl.querySelector("#v4DdayInput")?.addEventListener("change", (ev) => {
      profile.exam_dday_ymd = ev.target.value;
      scheduleAutoSave();
    });

    mountEl.querySelectorAll("#v5OfficialBgPresets [data-bg-action]").forEach((el) => {
      const applyBg = () => {
        const act = el.dataset.bgAction;
        if (act === "no_work") {
          for (const k of ["work_office", "work_training", "commute_daily", "business_trip"]) selectedSet.delete(k);
          showToast("Q1 '일 경험 없음' 적용: 직장·출근·출장 주제를 해제했습니다.", "good");
        } else if (act === "office_worker") {
          selectedSet.add("work_office");
          showToast("Q1 '회사원' 적용: 직장 주제를 포함했습니다.", "good");
        } else if (act === "no_student") {
          selectedSet.delete("work_training");
          showToast("Q2 '학생 아님(5년+)' 적용: 교육·수강 주제를 제외했습니다.", "good");
        } else if (act === "live_alone") {
          selectedSet.add("home"); selectedSet.delete("family"); selectedSet.delete("parenting_family_outing");
          showToast("Q3 '혼자 거주' 적용: 집 주제만 유지하고 가족 주제를 해제했습니다.", "good");
        } else if (act === "live_family") {
          selectedSet.add("home"); selectedSet.add("family");
          showToast("Q3 '가족과 거주' 적용: 집·가족 주제를 포함했습니다.", "good");
        }
        scheduleAutoSave();
        render();
      };
      el.addEventListener("click", applyBg);
      el.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); applyBg(); } });
    });

    mountEl.querySelector("#v4SurveyPresetGukrulBtn")?.addEventListener("click", () => {
      selectedSet.clear();
      const validIds = new Set(topics.map((t) => normalizeSurveyTopicId(t.topic_id)));
      for (const id of OFFICE_GUKRUL_12_TOPICS) {
        if (validIds.size === 0 || validIds.has(id)) selectedSet.add(id);
      }
      mountEl.querySelectorAll("#v4SurveyChipPool [data-topic-chip]").forEach((el) => {
        el.classList.toggle("selected", selectedSet.has(el.dataset.topicChip));
      });
      syncSurveyLiveIndicators();
      scheduleAutoSave();
      showToast("직장인 국룰 12개(+배경 3개) 조합이 선택되었습니다.", "good");
    });

    mountEl.querySelector("#v4SurveyClearBtn")?.addEventListener("click", () => {
      selectedSet.clear();
      mountEl.querySelectorAll("#v4SurveyChipPool [data-topic-chip]").forEach((el) => el.classList.remove("selected"));
      syncSurveyLiveIndicators();
      showToast("서베이 선택을 초기화했습니다.", "good");
    });

    mountEl.querySelector("#v4SurveyChipPool")?.addEventListener("click", (ev) => {
      const chip = ev.target.closest("[data-topic-chip]");
      if (!chip) return;
      const tid = chip.dataset.topicChip;
      const nextIds = toggleOfficialSurveyTopic(Array.from(selectedSet), tid);
      selectedSet.clear();
      for (const id of nextIds) selectedSet.add(id);
      mountEl.querySelectorAll("#v4SurveyChipPool [data-topic-chip]").forEach((el) => {
        el.classList.toggle("selected", selectedSet.has(el.dataset.topicChip));
      });
      syncSurveyLiveIndicators();
      scheduleAutoSave();
    });

    mountEl.querySelector("#v4AnchorTopicSelect")?.addEventListener("change", async (ev) => {
      selectedAnchorTopic = ev.target.value;
      const myAnchorGen = (anchorReqGen += 1);
      stopActiveSpeech();
      const res = await apiJson(`/api/v1/corpus/anchors?topic_id=${encodeURIComponent(selectedAnchorTopic)}`, {}, profileId).catch(() => ({ anchors: [] }));
      if (!isCurrent() || myAnchorGen !== anchorReqGen) return;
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

    const handleSaveAndGoStep2 = async () => {
      if (autoSaveTimer) { clearTimeout(autoSaveTimer); autoSaveTimer = null; }
      const selected = Array.from(selectedSet);
      const questionTopics = stripNonQuestionSurveyIds(selected);
      if (questionTopics.length === 0) {
        showToast("실제 출제 가능한 관심 주제를 1개 이상 선택해 주세요('운동 안 함' 단독 저장 불가).", "warn");
        return;
      }
      if (!profileLoaded) {
        showToast("기존 프로필 로딩에 실패하여 안전을 위해 덮어쓰기를 차단했습니다. 새로고침 후 다시 시도하세요.", "crit");
        return;
      }
      try {
        dirty = false;
        await apiJson("/api/v1/profile", { method: "PUT", body: JSON.stringify(buildProfilePayload()) }, profileId);
        showToast("목표·서베이 설정이 저장되었습니다. Step 2로 이동합니다.", "good");
        ctx.navigate("step2");
      } catch (err) {
        dirty = true;
        showToast(`저장 실패: ${err.message}`, "crit");
      }
    };
    mountEl.querySelector("#v4SaveStep1Btn")?.addEventListener("click", handleSaveAndGoStep2);
    mountEl.querySelector("#v4SaveStep1BottomBtn")?.addEventListener("click", handleSaveAndGoStep2);
  };

  render();
  return () => {
    if (autoSaveTimer) { clearTimeout(autoSaveTimer); autoSaveTimer = null; }
    persistProfileSilent();
    stopActiveSpeech();
  };
}

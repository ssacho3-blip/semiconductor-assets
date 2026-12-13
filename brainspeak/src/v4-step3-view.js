/**
 * V4 Step 3 View — 668 Interleaved Topic Drills, Q2~15 Combo Badges, Story Hints & Q11/Q12 Phone UI (Q13 Separated).
 */

import { apiJson, escapeHtml, getSilentCommuteMode, showToast } from "./api-client.js";
import { speakEnglishText, stopActiveSpeech } from "./speech-playback.js";
import { isPhoneRoleplayQuestion } from "./v4-app-viewmodel.js";

export async function mountStep3View(mountEl, ctx) {
  const profileId = ctx.getProfileId();
  const isCurrent = () => (typeof ctx.isCurrentRoute === "function" ? ctx.isCurrentRoute() : true);
  let comboFilter = "";
  let drills = [];
  let idx = 0;
  let hintOpen = false;
  let activePhoneQid = null;
  let callSeconds = 0;
  let callTimer = null;

  const stopCallTimer = () => {
    if (callTimer) {
      clearInterval(callTimer);
      callTimer = null;
    }
    callSeconds = 0;
  };

  const loadDrills = async () => {
    const q = comboFilter ? `?combo_type=${encodeURIComponent(comboFilter)}&limit=40` : "?limit=40";
    const res = await apiJson(`/api/v1/profile/${profileId}/drills${q}`, {}, profileId).catch(() => ({ drills: [] }));
    if (!isCurrent()) return;
    drills = Array.isArray(res?.drills) ? res.drills : [];
    idx = 0;
    hintOpen = false;
    activePhoneQid = null;
    stopCallTimer();
    render();
  };

  const render = () => {
    if (!isCurrent()) return;
    const d = drills[idx] || null;
    const isPhone = d ? isPhoneRoleplayQuestion(d.combo_type, d.combo_role) : false;
    if (isPhone) {
      if (activePhoneQid !== d.question_id) {
        stopCallTimer();
        activePhoneQid = d.question_id;
        callTimer = setInterval(() => {
          if (!isCurrent()) { stopCallTimer(); return; }
          callSeconds += 1;
          const el = mountEl.querySelector("#v4CallTimer");
          if (el) el.textContent = `${String(Math.floor(callSeconds / 60)).padStart(2, "0")}:${String(callSeconds % 60).padStart(2, "0")}`;
        }, 1000);
      }
    } else {
      activePhoneQid = null;
      stopCallTimer();
    }

    mountEl.innerHTML = `
      <section class="v4-card">
        <div class="row-wrap">
          <h2>3. 주제별 Interleaved 연습문제</h2>
          <select id="v4ComboFilter">
            <option value="" ${comboFilter === "" ? "selected" : ""}>전체 교차 출제 (Interleaved)</option>
            <option value="survey" ${comboFilter === "survey" ? "selected" : ""}>서베이 선택 주제</option>
            <option value="unexpected" ${comboFilter === "unexpected" ? "selected" : ""}>돌발 주제 (산업·환경·시설·개인)</option>
            <option value="roleplay" ${comboFilter === "roleplay" ? "selected" : ""}>롤플레이 16세트 (Q11~13)</option>
            <option value="advanced" ${comboFilter === "advanced" ? "selected" : ""}>AL 고급 비교·이슈 (Q14~15)</option>
          </select>
        </div>
        <p class="muted">서베이·돌발·롤플레이를 혼합 출제해 내 스토리 중 무엇을 꺼낼지 변별 인출을 훈련합니다.</p>

        ${
          d
            ? `
          ${
            isPhone
              ? `<div class="phone-banner">전화 롤플레이 연결 중 (${escapeHtml(d.combo_role === "rp_ask" ? "Q11 질문 3~4개" : "Q12 문제 해결·대안 2~3개")}) · 경과 <span id="v4CallTimer">00:00</span></div>`
              : d.combo_role === "rp_past"
                ? `<div class="badge badge-warn">Q13 전화 종료 — 일반 과거 경험 서술 모드 (전화 UI 분리)</div>`
                : ""
          }
          <div class="row-wrap">
            <span class="badge badge-accent">${escapeHtml(d.combo_slot_badge || d.combo_role)}</span>
            <span class="badge">${escapeHtml(d.topic_id)}</span>
            <span class="badge">${Number(idx) + 1} / ${Number(drills.length)}</span>
          </div>
          <div class="beat-stage">
            <div>${escapeHtml(d.prompt_en)}</div>
            <div class="muted">${escapeHtml(d.prompt_hint_ko || "")}</div>
          </div>

          <div class="row-wrap">
            <button type="button" id="v4DrillListenBtn" class="btn btn-primary">질문 듣기</button>
            <button type="button" id="v4DrillHintBtn" class="btn">${hintOpen ? "내 스토리 힌트 닫기" : "내 스토리 힌트 보기"}</button>
            <button type="button" id="v4DrillToStep2Btn" class="btn btn-warn">이 주제 Step 2 대본 만들기</button>
            <button type="button" id="v4DrillNextBtn" class="btn btn-good">다음 문제</button>
          </div>

          ${
            hintOpen
              ? `<div class="v4-card">
                  ${
                    d.story_hint
                      ? `<h3>내 스토리 힌트 (${escapeHtml(d.story_hint.match_type === "direct" ? "직접 주제 일치" : "재사용 주제 연결")})</h3>
                         <p><strong>${escapeHtml(d.story_hint.title)}</strong> — ${escapeHtml(d.story_hint.personal_anchor_cue)}</p>
                         <div class="chip-list">${(d.story_hint.keywords || []).map((k) => `<span class="chip-token selected">${escapeHtml(k)}</span>`).join("")}</div>`
                      : `<h3>연결된 내 스토리 없음 (코퍼스 핵심 키워드 가이드)</h3>
                         <p class="muted">이 주제의 내 스토리가 아직 없습니다. 위 버튼으로 1분 만에 내 대본을 만들 수 있어요.</p>
                         <div class="chip-list">${(d.keywords || []).map((k) => `<span class="chip-token">${escapeHtml(k)}</span>`).join("")}</div>`
                  }
                </div>`
              : ""
          }
        `
            : `<p class="muted">연습문제를 불러오는 중이거나 조건에 맞는 문항이 없습니다.</p>`
        }
      </section>
    `;

    mountEl.querySelector("#v4ComboFilter")?.addEventListener("change", (ev) => {
      comboFilter = ev.target.value;
      loadDrills();
    });
    mountEl.querySelector("#v4DrillListenBtn")?.addEventListener("click", () => {
      if (getSilentCommuteMode()) {
        showToast("무음 모드 활성화 상태입니다 (오디오 호출 0건).", "warn");
        return;
      }
      if (d?.prompt_en) speakEnglishText(d.prompt_en, 1.0);
    });
    mountEl.querySelector("#v4DrillHintBtn")?.addEventListener("click", () => {
      hintOpen = !hintOpen;
      render();
    });
    mountEl.querySelector("#v4DrillToStep2Btn")?.addEventListener("click", () => {
      stopCallTimer();
      stopActiveSpeech();
      ctx.navigate("step2", { prefillTopic: d?.topic_id || "home" });
    });
    mountEl.querySelector("#v4DrillNextBtn")?.addEventListener("click", () => {
      stopActiveSpeech();
      if (drills.length > 0) idx = (idx + 1) % drills.length;
      hintOpen = false;
      render();
    });
  };

  await loadDrills();
  return () => {
    stopCallTimer();
    stopActiveSpeech();
  };
}

/**
 * V4 Step 2 Practice Loop & FSRS/Grade Drawer Sub-Renderer.
 * Strict MVVM + Zero Fabricated Evidence (P0-02, P0-07):
 * Self-review certification requires genuine MicrophoneRecorder capture + playback + keyword confirmation.
 */

import { apiJson, escapeHtml, showToast } from "./api-client.js";
import { stopActiveSpeech } from "./speech-playback.js";
import { tokenizeBeat } from "./practice-tokenizer.js";

/** Measure genuine active speech duration strictly from actual PCM16 WAV frames (20ms RMS >= 0.012) — zero inflation (P0-02). */
export async function measureWavActiveSpeechMs(wavBlob) {
  if (!wavBlob || typeof wavBlob.arrayBuffer !== "function") return 0;
  try {
    const buf = await wavBlob.arrayBuffer();
    if (buf.byteLength <= 44) return 0;
    const view = new DataView(buf);
    const sr = view.getUint32(24, true) || 16000;
    const sampleCount = Math.floor((buf.byteLength - 44) / 2);
    const frameLen = Math.max(1, Math.floor(sr * 0.02));
    let activeFrames = 0;
    for (let off = 0; off + frameLen <= sampleCount; off += frameLen) {
      let sumSq = 0;
      for (let i = 0; i < frameLen; i += 1) {
        const s = view.getInt16(44 + (off + i) * 2, true) / 32768;
        sumSq += s * s;
      }
      if (Math.sqrt(sumSq / frameLen) >= 0.012) activeFrames += 1;
    }
    return Math.round(((activeFrames * frameLen) / sr) * 1000);
  } catch {
    return 0;
  }
}

export const STUDIO_TOPICS = [
  ["home", "집 / 거주지 (home)"],
  ["cafe", "카페 / 커피숍 (cafe)"],
  ["work_office", "직장 / 사무실 (work_office)"],
  ["business_trip", "출장 (business_trip)"],
  ["parks", "공원 산책 (parks)"],
  ["travel_domestic", "국내 여행 (travel_domestic)"],
  ["movies", "영화 감상 (movies)"],
  ["korea_industry", "돌발: 한국 산업·기술 (korea_industry)"],
  ["recycling", "돌발: 재활용·환경 (recycling)"],
  ["issue_ai_work", "AL 이슈: AI와 직장 변화 (issue_ai_work)"],
];

export function buildStep2DraftLibraryHtml({ state, profileTargetGrade, scripts, visibleScripts, bedtimeOnly, personalCards }) {
  return `
    <div class="v4-grid">
      <section class="v4-card">
        <h2>2. 내 경험으로 스크립트 만들기 (목표 ${escapeHtml(profileTargetGrade)})</h2>
        <p class="muted">내 실제 기억 장면 1줄과 핵심 키워드 3~5개로 자연 구어 대본을 만듭니다.</p>
        <div class="field-row">
          <label for="v4TopicSelect">주제</label>
          <select id="v4TopicSelect">
            ${STUDIO_TOPICS.map(
              ([tid, label]) => `<option value="${tid}" ${state.draft.topicId === tid ? "selected" : ""}>${escapeHtml(label)}</option>`
            ).join("")}
          </select>
        </div>
        <div class="field-row">
          <label for="v4RoleSelect">질문 유형</label>
          <select id="v4RoleSelect">
            <option value="description">묘사 (Q2/5/8)</option>
            <option value="routine">루틴 (Q2/5/8)</option>
            <option value="past">기억 경험 (Q3/4/6/7/9/10)</option>
            <option value="compare">비교 (Q14)</option>
            <option value="roleplay">롤플레이 (Q11~13)</option>
            <option value="issue">사회 이슈 (Q15)</option>
          </select>
        </div>
        <div class="field-row">
          <label for="v4AnchorInput">내 기억 장면 1줄 (필수 · L3 순수 회상 큐)</label>
          <input type="text" id="v4AnchorInput" maxlength="120" placeholder="예: 작년 가을 퇴근 후 동료와 한강 산책하다 소나기 피한 날" value="${escapeHtml(state.draft.personalAnchorCue)}" />
        </div>
        <div class="field-row">
          <label for="v4KeywordsInput">핵심 키워드 3~5개 (쉼표 구분)</label>
          <input type="text" id="v4KeywordsInput" placeholder="Han River, sudden rain, cozy cafe, coworker" value="${escapeHtml(state.draft.keywords.join(", "))}" />
        </div>
        <div class="field-row">
          <label for="v4NoteInput">보조 메모 (선택 · 장소·감정·결과)</label>
          <input type="text" id="v4NoteInput" maxlength="400" placeholder="예상 밖이라 오히려 힐링됐다" value="${escapeHtml(state.draft.customNote)}" />
        </div>
        <div class="row-wrap">
          <button type="button" id="v4GenerateScriptBtn" class="btn btn-primary">내 영어 스크립트 만들기</button>
          <button type="button" id="v4QuickQ1Btn" class="btn">Q1 45초 자기소개 불러오기</button>
        </div>
      </section>

      <section class="v4-card">
        <div class="row-wrap">
          <h2>내 스크립트 보관함 (${Number(scripts.length)}편)</h2>
          <button type="button" id="v4BedtimeFilterBtn" class="btn ${bedtimeOnly ? "btn-warn" : ""}">취침 전 3분</button>
          <button type="button" id="v4OpenFsrsLibBtn" class="btn">개인 FSRS (${Number(personalCards.length)})</button>
        </div>
        <p class="muted">복습 골든타임(R ≤ 90%) → 재학습 진행 중(1/3~2/3) 순 자동 정렬</p>
        <div id="v4ScriptList">
          ${
            visibleScripts.length === 0
              ? `<p class="muted">저장된 대본이 없습니다. 왼쪽에서 첫 스토리를 만들거나 [Q1 45초 자기소개]로 60초 안에 시작해보세요.</p>`
              : visibleScripts
                  .slice(0, 8)
                  .map(
                    (s) => `<div class="v4-card" data-open-script="${escapeHtml(s.script_id)}">
                      <div class="row-wrap">
                        <strong>${escapeHtml(s.title)}</strong>
                        <span class="badge badge-accent">${escapeHtml(s.target_grade || profileTargetGrade)}</span>
                        <span class="badge badge-good">${Number(s.schedule?.relearning_sessions_completed || 0)}/3</span>
                      </div>
                      <div class="muted">${escapeHtml(s.personal_anchor_cue || "")}</div>
                    </div>`
                  )
                  .join("")
          }
        </div>
      </section>
    </div>
  `;
}

const FADE_LABELS = ["L0 전문+강세", "L1 Cloze", "L2 키워드", "L3 기억장면만"];

function renderBeatHtml(state) {
  if (!state.script) return "";
  if (state.fadeLevel === 3) {
    return `<div class="badge badge-accent">L3 Pure Anchor (영어 0단어)</div>
      <p><strong>내 기억 장면:</strong> ${escapeHtml(state.script.personalAnchorCue)}</p>
      <p class="muted">기억 장면만 보고 60초 동안 자기 말로 구술 인출해보세요.</p>`;
  }
  const beat = state.script.beats[state.beatIndex] || "";
  const tokens = tokenizeBeat(
    state.script.id,
    state.script.revision,
    state.beatIndex,
    beat,
    state.script.keywords,
    state.fadeLevel
  );
  return tokens
    .map((t, idx) => {
      const prev = idx > 0 ? tokens[idx - 1] : null;
      if (t.kind === "SLASH") return ` <span class="breath-slash">/</span> `;
      if (t.kind === "PUNCTUATION") return escapeHtml(t.text);
      const cls = [
        "word-tok",
        t.isStress ? "stress" : "",
        t.isKeyword ? "kw" : "",
        t.hiddenAtFade ? "cloze" : "",
        state.selectedTokenId === t.id ? "selected" : "",
      ]
        .filter(Boolean)
        .join(" ");
      const safeText = t.hiddenAtFade ? "____" : escapeHtml(t.text);
      const wordAttr = t.hiddenAtFade ? "" : `data-word-text="${escapeHtml(t.text)}"`;
      const leadSpace = prev && prev.kind !== "SLASH" ? " " : "";
      return `${leadSpace}<span class="${cls}" data-word-token="${escapeHtml(t.id)}" ${wordAttr}>${safeText}</span>`;
    })
    .join("");
}

export function renderStep2Drawer(mountEl, { drawerMode, personalCards, gradeVariants, onClose }) {
  const safeCards = Array.isArray(personalCards) ? personalCards : [];
  if (drawerMode === "fsrs") {
    mountEl.innerHTML = `<section class="v4-card">
      <div class="row-wrap">
        <h2>내 개인 표현 복습 (외부 시드 0장 · ${Number(safeCards.length)}개)</h2>
        <button type="button" id="v4CloseDrawerBtn" class="btn">닫기</button>
      </div>
      ${
        safeCards.length === 0
          ? `<p class="muted">아직 저장한 개인 표현이 없습니다. Step 2 연습 중 [1탭 표현 저장]을 누르면 여기에 쌓입니다.</p>`
          : safeCards
              .slice(0, 12)
              .map(
                (c) => `<div class="v4-card">
                  <strong>${escapeHtml(c.expression)}</strong>
                  <div class="muted">${escapeHtml(c.meaning_ko)} · ${escapeHtml(c.example_en)}</div>
                </div>`
              )
              .join("")
      }
    </section>`;
  } else if (drawerMode === "grades") {
    mountEl.innerHTML = `<section class="v4-card">
      <div class="row-wrap">
        <h2>3등급 비교 (IM2 ↔ IH ↔ AL · On-Demand)</h2>
        <button type="button" id="v4CloseDrawerBtn" class="btn">닫기</button>
      </div>
      ${
        gradeVariants
          ? ["IM2", "IH", "AL"]
              .filter((g) => gradeVariants[g])
              .map(
                (g) => `<div class="v4-card">
                  <span class="badge badge-accent">${g}</span>
                  <p>${escapeHtml(gradeVariants[g].script_en || "")}</p>
                </div>`
              )
              .join("")
          : `<p class="muted">3등급 비교 버전을 불러오는 중...</p>`
      }
    </section>`;
  }
  mountEl.querySelector("#v4CloseDrawerBtn")?.addEventListener("click", onClose);
}

function findSelectedWordText(state) {
  if (!state.script || !state.selectedTokenId || state.fadeLevel === 3) return "";
  const beat = state.script.beats[state.beatIndex] || "";
  const tokens = tokenizeBeat(
    state.script.id,
    state.script.revision,
    state.beatIndex,
    beat,
    state.script.keywords,
    state.fadeLevel
  );
  const hit = tokens.find((t) => t.id === state.selectedTokenId && !t.hiddenAtFade);
  return hit ? hit.text : "";
}

export function renderStep2PracticePanel(
  mountEl,
  {
    profileId,
    state,
    personalCards,
    voiceEvidence,
    dispatch,
    onBackToDraft,
    onOpenFsrs,
    onOpenGrades,
    onToggleRecord,
    onPlayRecordedVoice,
    onCompareNativeAndMine,
    onConfirmKeywords,
    onRefreshLists,
  }
) {
  const s = state.script;
  const selectedWordText = findSelectedWordText(state);
  const safeCards = Array.isArray(personalCards) ? personalCards : [];
  const isSilent = state.mode === "SILENT";
  const ev = voiceEvidence || {
    recording: false,
    durationMs: 0,
    activeSpeechMs: 0,
    playbackDone: false,
    keywordsChecked: false,
    hasBlob: false,
  };
  const canCertifyVoice =
    !isSilent &&
    state.fadeLevel >= 2 &&
    ev.hasBlob &&
    ev.durationMs >= 15000 &&
    ev.activeSpeechMs >= 15000 &&
    ev.playbackDone &&
    ev.keywordsChecked;
  const canSubmitLog = isSilent || canCertifyVoice;

  mountEl.innerHTML = `
    <section class="v4-card">
      <div class="row-wrap">
        <button type="button" id="v4BackDraftBtn" class="btn">목록/작성</button>
        ${state.fadeLevel === 3 ? "" : `<span class="badge badge-accent">${escapeHtml(s.title)}</span>`}
        <span class="badge">문장 ${Number(state.beatIndex) + 1} / ${Number(s.beats.length)}</span>
        <span class="badge badge-good">${FADE_LABELS[state.fadeLevel]}</span>
        <button type="button" id="v4OpenFsrsBtn" class="btn">개인 FSRS (${Number(safeCards.length)})</button>
      </div>

      ${
        state.handsfreeActive
          ? `<div class="handsfree-dim">핸즈프리 통근 루프 실행 중 (청크 재생 → 발화 대기 · 화면 절전 모드)</div>`
          : ""
      }

      ${
        state.phase === "MICRO_REST_10S"
          ? `<div class="rest-box">
              <h3>10초 뇌 각인 휴식 (<span id="v4RestSec">${Number(state.microRestRemainingSec)}</span>초)</h3>
              <p class="muted">화면 보지 말고 방금 말한 내 기억 장면만 떠올려 보세요.</p>
              <button type="button" id="v4SkipRestBtn" class="btn btn-primary">바로 진행 (스킵)</button>
            </div>`
          : `<div id="v4BeatStage" class="beat-stage">${renderBeatHtml(state)}</div>
             ${
               selectedWordText
                 ? `<div class="row-wrap" id="v4WordFocusBar">
                      <span class="badge badge-accent">선택 단어: ${escapeHtml(selectedWordText)}</span>
                      <button type="button" id="v4SaveTappedWordBtn" class="btn btn-good">이 단어 FSRS 저장</button>
                    </div>`
                 : ""
             }`
      }

      <div class="row-wrap">
        <button type="button" id="v4PrevBeatBtn" class="btn">이전</button>
        <button type="button" id="v4PlayBeatBtn" class="btn btn-primary">${state.playbackStatus === "PLAYING" ? "정지" : "재생"}</button>
        <button type="button" id="v4NextBeatBtn" class="btn">다음</button>
        <button type="button" id="v4LoopSingleBtn" class="btn ${state.loopSingleBeat ? "btn-warn" : ""}">A-B 반복</button>
        <button type="button" id="v4SpeedBtn" class="btn">${Number(state.playbackRate)}x</button>
        <button type="button" id="v4FadeBtn" class="btn">${FADE_LABELS[state.fadeLevel]}</button>
        <button type="button" id="v4HandsfreeBtn" class="btn ${state.handsfreeActive ? "btn-good" : ""}">핸즈프리</button>
        <button type="button" id="v4RestStartBtn" class="btn">10초 각인</button>
        <button type="button" id="v4GradeCompareBtn" class="btn">3등급 비교</button>
        <button type="button" id="v4SaveCardBtn" class="btn">1탭 표현 저장</button>
      </div>

      <div class="row-wrap">
        ${
          isSilent
            ? `<button type="button" id="v4SelfVerifyBtn" class="btn btn-good">무음 입모양 준비 기록</button>`
            : `
              <button type="button" id="v4RecordVoiceBtn" class="btn ${ev.recording ? "btn-crit" : "btn-warn"}">${ev.recording ? "녹음 종료" : "구술 녹음 시작"}</button>
              <button type="button" id="v4PlayMyVoiceBtn" class="btn" ${ev.hasBlob ? "" : "disabled"}>내 녹음 듣기${ev.playbackDone ? " ✓" : ""}</button>
              <button type="button" id="v4CompareVoiceBtn" class="btn" ${ev.hasBlob ? "" : "disabled"}>원어민↔내 목소리 비교</button>
              <button type="button" id="v4CheckKwBtn" class="btn" ${ev.hasBlob ? "" : "disabled"}>키워드 발화 확인${ev.keywordsChecked ? " ✓" : ""}</button>
              <button type="button" id="v4SelfVerifyBtn" class="btn btn-good" ${canSubmitLog ? "" : "disabled"}>구술 인증 제출</button>
            `
        }
      </div>
      ${
        !isSilent
          ? `<p class="muted">구술 승격 조건: L2/L3 단계 + 15초 이상 실제 녹음(${Math.round(ev.durationMs / 1000)}s) + 내 녹음 청취 + 키워드 확인 (허위 인증 차단)</p>`
          : ""
      }
    </section>
  `;

  mountEl.querySelector("#v4BackDraftBtn")?.addEventListener("click", onBackToDraft);
  mountEl.querySelector("#v4OpenFsrsBtn")?.addEventListener("click", onOpenFsrs);
  mountEl.querySelector("#v4BeatStage")?.addEventListener("click", (evClick) => {
    const tok = evClick.target.closest("[data-word-token]");
    if (!tok || !tok.dataset.wordText) return;
    dispatch({ type: "SELECT_WORD", tokenId: tok.dataset.wordToken, wordText: tok.dataset.wordText });
  });
  mountEl.querySelector("#v4PrevBeatBtn")?.addEventListener("click", () => dispatch({ type: "STEP_BEAT", delta: -1 }));
  mountEl.querySelector("#v4NextBeatBtn")?.addEventListener("click", () => dispatch({ type: "STEP_BEAT", delta: 1 }));
  mountEl.querySelector("#v4PlayBeatBtn")?.addEventListener("click", () => {
    if (state.mode === "SILENT") {
      showToast("무음 모드에서는 오디오를 재생하지 않고 입모양 연습을 진행합니다.", "warn");
      return;
    }
    if (state.playbackStatus === "PLAYING") dispatch({ type: "TAB_CHANGED" });
    else dispatch({ type: "PLAY_CURRENT" });
  });
  mountEl.querySelector("#v4LoopSingleBtn")?.addEventListener("click", () => dispatch({ type: "TOGGLE_LOOP_SINGLE" }));
  mountEl.querySelector("#v4SpeedBtn")?.addEventListener("click", () => dispatch({ type: "CYCLE_SPEED" }));
  mountEl.querySelector("#v4FadeBtn")?.addEventListener("click", () => dispatch({ type: "SET_FADE_LEVEL" }));
  mountEl.querySelector("#v4HandsfreeBtn")?.addEventListener("click", () => dispatch({ type: "TOGGLE_HANDSFREE" }));
  mountEl.querySelector("#v4RestStartBtn")?.addEventListener("click", () => dispatch({ type: "START_MICRO_REST" }));
  mountEl.querySelector("#v4SkipRestBtn")?.addEventListener("click", () => dispatch({ type: "SKIP_MICRO_REST" }));
  mountEl.querySelector("#v4SaveCardBtn")?.addEventListener("click", () => {
    const phrase = s.keywords[0] || s.beats[state.beatIndex]?.slice(0, 40) || s.title;
    dispatch({ type: "SAVE_PERSONAL_CARD", cardKey: phrase });
  });
  mountEl.querySelector("#v4GradeCompareBtn")?.addEventListener("click", () => {
    stopActiveSpeech();
    onOpenGrades(s);
  });
  mountEl.querySelector("#v4SaveTappedWordBtn")?.addEventListener("click", () => {
    if (selectedWordText) dispatch({ type: "SAVE_PERSONAL_CARD", cardKey: selectedWordText });
  });
  mountEl.querySelector("#v4RecordVoiceBtn")?.addEventListener("click", onToggleRecord);
  mountEl.querySelector("#v4PlayMyVoiceBtn")?.addEventListener("click", onPlayRecordedVoice);
  mountEl.querySelector("#v4CompareVoiceBtn")?.addEventListener("click", onCompareNativeAndMine);
  mountEl.querySelector("#v4CheckKwBtn")?.addEventListener("click", onConfirmKeywords);
  mountEl.querySelector("#v4SelfVerifyBtn")?.addEventListener("click", async () => {
    if (!canSubmitLog) {
      showToast("L2/L3 단계에서 15초 이상 실제 녹음·청취·키워드 확인을 마친 뒤 제출하세요.", "warn");
      return;
    }
    try {
      const res = await apiJson(
        `/api/v1/profile/${profileId}/scripts/${s.id}/practices`,
        {
          method: "POST",
          body: JSON.stringify(
            isSilent
              ? {
                  practice_id: `pr_sil_${Date.now()}`,
                  script_revision: s.revision,
                  stage: "blind",
                  fade_level: state.fadeLevel,
                  silent_mode: true,
                  pretest_attempted: state.pretestAttempted,
                  micro_rest_completed: Boolean(state.microRestCompleted),
                  metric_source: "silent_recall",
                  active_speech_ms: 0,
                  self_review_playback_done: false,
                  self_review_keywords_checked: false,
                }
              : {
                  practice_id: `pr_vc_${Date.now()}`,
                  script_revision: s.revision,
                  stage: "voice_check",
                  fade_level: state.fadeLevel,
                  silent_mode: false,
                  pretest_attempted: state.pretestAttempted,
                  micro_rest_completed: Boolean(state.microRestCompleted),
                  duration_ms: Math.round(ev.durationMs),
                  metric_source: "recorded_self_review",
                  active_speech_ms: Math.round(ev.activeSpeechMs),
                  self_review_playback_done: Boolean(ev.playbackDone),
                  self_review_keywords_checked: Boolean(ev.keywordsChecked),
                }
          ),
        },
        profileId
      );
      showToast(res.badge_ko || (isSilent ? "무음 입모양 준비 완료!" : "구술 인증 완료!"), "good");
      await onRefreshLists();
    } catch (err) {
      showToast(`기록 오류: ${err.message}`, "crit");
    }
  });
}

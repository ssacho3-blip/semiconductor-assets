/**
 * V4 Step 2 Practice Loop & FSRS/Grade Drawer Sub-Renderer.
 * Strict MVVM + Zero Fabricated Evidence (P0-02, P0-07):
 * Self-review certification requires genuine MicrophoneRecorder capture + playback + keyword confirmation.
 */

import { apiJson, escapeHtml, showToast } from "./api-client.js";
import { stopActiveSpeech } from "./speech-playback.js";
import { tokenizeBeat } from "./practice-tokenizer.js";
import { buildStep2VoiceCheckHtml, computeRequiredActiveSpeechMs } from "./v4-step2-voice-coach.js";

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

const FADE_LABELS = ["전체 보기", "빈칸 연습", "키워드만", "기억 장면"];

function getAlignedMeaningsKo(script) {
  const ko = Array.isArray(script?.beatMeaningsKo) ? script.beatMeaningsKo : [];
  const beats = Array.isArray(script?.beats) ? script.beats : [];
  return ko.length === beats.length && ko.every((x) => typeof x === "string" && x.trim().length > 0) ? ko : [];
}

function renderBeatHtml(state) {
  if (!state.script) return "";
  const meaningsKo = getAlignedMeaningsKo(state.script);
  if (state.fadeLevel === 3) {
    const koList = meaningsKo.length > 0
      ? `<div class="mt-6">${meaningsKo.map((ko, i) => `<div class="small"><strong>${i + 1}.</strong> ${escapeHtml(ko)}</div>`).join("")}</div>`
      : "";
    return `<div class="badge badge-accent">기억 장면 · 한→영 암기</div>
      <p><strong>${escapeHtml(state.script.personalAnchorCue)}</strong></p>
      ${koList}
      <p class="muted">${meaningsKo.length > 0 ? "장면과 한국어 뜻만 보고 영어로 말해보세요" : "장면 힌트만 보고 영어로 말해보세요"}</p>`;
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
  const enHtml = tokens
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
  const koLine = meaningsKo[state.beatIndex]
    ? `<div class="muted small mt-6"><strong>뜻:</strong> ${escapeHtml(meaningsKo[state.beatIndex])}</div>`
    : "";
  return `<div>${enHtml}</div>${koLine}`;
}

function renderParagraphHtml(state) {
  if (!state.script) return "";
  if (state.fadeLevel === 3) return renderBeatHtml(state);
  const meaningsKo = getAlignedMeaningsKo(state.script);
  return state.script.beats
    .map((b, i) => {
      const tokens = tokenizeBeat(state.script.id, state.script.revision, i, b, state.script.keywords, state.fadeLevel);
      const html = tokens
        .map((t, idx) => {
          const prev = idx > 0 ? tokens[idx - 1] : null;
          if (t.kind === "SLASH") return ` <span class="breath-slash">/</span> `;
          if (t.kind === "PUNCTUATION") return escapeHtml(t.text);
          const safeText = t.hiddenAtFade ? "____" : escapeHtml(t.text);
          const leadSpace = prev && prev.kind !== "SLASH" ? " " : "";
          return `${leadSpace}<span class="word-tok ${t.isKeyword ? "kw" : ""} ${t.hiddenAtFade ? "cloze" : ""}">${safeText}</span>`;
        })
        .join("");
      const koSub = meaningsKo[i] ? `<div class="muted small">${escapeHtml(meaningsKo[i])}</div>` : "";
      return `<div class="beat-para ${i === state.beatIndex ? "active-beat-line" : "muted"}"><div>${html}</div>${koSub}</div>`;
    })
    .join("");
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
    onOpenEdit,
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
    aiCheck: null,
  };
  const reqActiveMs = computeRequiredActiveSpeechMs(s);
  const sttAutoPass = Boolean(ev.aiCheck && Number(ev.aiCheck.matchPct || 0) >= 80);
  const recordedFade = ev.recordedFadeLevel !== undefined ? Number(ev.recordedFadeLevel) : state.fadeLevel;
  const canCertifyVoice =
    !isSilent &&
    state.fadeLevel >= 2 &&
    recordedFade >= 2 &&
    ev.hasBlob &&
    (sttAutoPass || (ev.durationMs >= reqActiveMs && ev.activeSpeechMs >= reqActiveMs && ev.playbackDone && ev.keywordsChecked));
  const canSubmitLog = isSilent || canCertifyVoice;
  const keyExprs = Array.isArray(s.keyExpressions) ? s.keyExpressions.slice(0, 4) : [];

  mountEl.innerHTML = `
    <section class="v4-card">
      <div class="row-wrap">
        <button type="button" id="v4BackDraftBtn" class="btn">목록</button>
        ${state.fadeLevel === 3 ? "" : `<span class="badge badge-accent">${escapeHtml(s.title)}</span>`}
        <span class="badge">${Number(state.beatIndex) + 1} / ${Number(s.beats.length)}</span>
        <span class="badge badge-good">${FADE_LABELS[state.fadeLevel]}</span>
        <button type="button" id="v4EditScriptBtn" class="btn">편집</button>
        <button type="button" id="v4OpenFsrsBtn" class="btn">표현장 (${Number(safeCards.length)})</button>
      </div>
      ${s.sourcePromptEn ? `<p class="muted"><strong>Q.</strong> ${escapeHtml(s.sourcePromptEn)}</p>` : ""}

      ${
        state.handsfreeActive
          ? `<div class="handsfree-dim">핸즈프리 재생 중${state.shadowingGapEnabled ? " (문장 뒤 2.5초 쉐도잉 간격)" : ""}</div>`
          : ""
      }

      ${
        state.phase === "MICRO_REST_10S"
          ? `<div class="rest-box">
              <h3>잠깐 복기 (<span id="v4RestSec">${Number(state.microRestRemainingSec)}</span>초)</h3>
              <p class="muted">방금 말한 장면을 머릿속으로 떠올려 보세요</p>
              <button type="button" id="v4SkipRestBtn" class="btn btn-primary">바로 진행</button>
            </div>`
          : `<div id="v4BeatStage" class="beat-stage">${state.paragraphMode ? renderParagraphHtml(state) : renderBeatHtml(state)}</div>
             ${
               selectedWordText && !state.paragraphMode
                 ? `<div class="row-wrap" id="v4WordFocusBar">
                      <span class="badge badge-accent">${escapeHtml(selectedWordText)}</span>
                      <button type="button" id="v4SaveTappedWordBtn" class="btn btn-good">표현장에 저장</button>
                    </div>`
                 : ""
             }`
      }

      <div class="row-wrap">
        <button type="button" id="v4PrevBeatBtn" class="btn">이전</button>
        <button type="button" id="v4PlayBeatBtn" class="btn btn-primary">${state.playbackStatus === "PLAYING" ? "정지" : "재생"}</button>
        <button type="button" id="v4NextBeatBtn" class="btn">다음</button>
        <button type="button" id="v4LoopSingleBtn" class="btn ${state.loopSingleBeat ? "btn-warn" : ""}">반복</button>
        <button type="button" id="v4SpeedBtn" class="btn">${Number(state.playbackRate)}x</button>
        <button type="button" id="v4FadeBtn" class="btn">${FADE_LABELS[state.fadeLevel]}</button>
        <button type="button" id="v4ParagraphModeBtn" class="btn ${state.paragraphMode ? "btn-accent" : ""}">${state.paragraphMode ? "문장 보기" : "문단 보기"}</button>
        <button type="button" id="v4HandsfreeBtn" class="btn ${state.handsfreeActive ? "btn-good" : ""}">핸즈프리</button>
        <button type="button" id="v4ShadowGapBtn" class="btn ${state.shadowingGapEnabled ? "btn-good" : ""}">간격 2.5s</button>
        <button type="button" id="v4RestStartBtn" class="btn">10초 복기</button>
        <button type="button" id="v4GradeCompareBtn" class="btn">등급 비교</button>
        <button type="button" id="v4SaveCardBtn" class="btn">표현 저장</button>
      </div>

      <div class="row-wrap">
        ${
          isSilent
            ? `<button type="button" id="v4SelfVerifyBtn" class="btn btn-good">무음 연습 기록</button>`
            : `
              <button type="button" id="v4RecordVoiceBtn" class="btn ${ev.recording ? "btn-crit" : "btn-warn"}">${ev.recording ? "녹음 종료" : "녹음 시작"}</button>
              ${ev.recording ? `<span class="badge badge-crit" id="v4LiveRecTimer">녹음 00:00</span>` : ""}
              <button type="button" id="v4PlayMyVoiceBtn" class="btn" ${ev.hasBlob ? "" : "disabled"}>내 녹음 듣기${ev.playbackDone ? " ✓" : ""}</button>
              <button type="button" id="v4CompareVoiceBtn" class="btn" ${ev.hasBlob ? "" : "disabled"}>원어민 비교</button>
              <button type="button" id="v4CheckKwBtn" class="btn" ${ev.hasBlob ? "" : "disabled"}>키워드 확인${ev.keywordsChecked ? " ✓" : ""}</button>
              <button type="button" id="v4SelfVerifyBtn" class="btn btn-good" ${canSubmitLog ? "" : "disabled"}>연습 완료</button>
            `
        }
      </div>
      ${s.deliveryTipKo ? `<p class="muted small"><strong>전달 팁:</strong> ${escapeHtml(s.deliveryTipKo)}</p>` : ""}
      ${
        keyExprs.length > 0
          ? `<details class="v4-fold mt-6">
              <summary>핵심 표현 (${keyExprs.length}개 · 탭하여 FSRS 표현장 저장)</summary>
              <div class="chip-list mt-6">
                ${keyExprs
                  .map(
                    (ex, i) => `<span tabindex="0" class="chip-token v5-save-key-expr" data-kexpr-idx="${i}">${escapeHtml(ex.expression || ex.en || "")} — ${escapeHtml(ex.meaning_ko || ex.ko || "")}</span>`
                  )
                  .join("")}
              </div>
            </details>`
          : ""
      }
      ${buildStep2VoiceCheckHtml(ev.aiCheck)}
      ${
        !isSilent && !canSubmitLog
          ? `<p class="v4-subtle-status">키워드·기억 장면 단계에서 실발화 15초 이상(녹음 ${Math.round(ev.durationMs / 1000)}s · 실발화 ${Math.round(ev.activeSpeechMs / 1000)}s) · 듣기 · 키워드 확인(또는 AI 대본 일치율 80%+) 후 완료할 수 있습니다</p>`
          : ""
      }
    </section>
  `;

  mountEl.querySelector("#v4BackDraftBtn")?.addEventListener("click", onBackToDraft);
  mountEl.querySelector("#v4EditScriptBtn")?.addEventListener("click", onOpenEdit);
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
  mountEl.querySelector("#v4ParagraphModeBtn")?.addEventListener("click", () => dispatch({ type: "TOGGLE_PARAGRAPH_MODE" }));
  mountEl.querySelector("#v4HandsfreeBtn")?.addEventListener("click", () => dispatch({ type: "TOGGLE_HANDSFREE" }));
  mountEl.querySelector("#v4ShadowGapBtn")?.addEventListener("click", () => dispatch({ type: "TOGGLE_SHADOWING_GAP" }));
  mountEl.querySelector("#v4RestStartBtn")?.addEventListener("click", () => dispatch({ type: "START_MICRO_REST" }));
  mountEl.querySelector("#v4SkipRestBtn")?.addEventListener("click", () => dispatch({ type: "SKIP_MICRO_REST" }));
  mountEl.querySelector("#v4SaveCardBtn")?.addEventListener("click", () => {
    const phrase = selectedWordText || s.beats[state.beatIndex]?.slice(0, 64) || s.keywords[0] || s.title;
    dispatch({ type: "SAVE_PERSONAL_CARD", cardKey: phrase });
  });
  mountEl.querySelectorAll(".v5-save-key-expr").forEach((el) => {
    const saveKeyExpr = () => {
      const ex = keyExprs[Number(el.dataset.kexprIdx || 0)];
      const exprText = String(ex?.expression || ex?.en || "").trim();
      if (!exprText) return;
      dispatch({ type: "SAVE_PERSONAL_CARD", cardKey: exprText });
    };
    el.addEventListener("click", saveKeyExpr);
    el.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); saveKeyExpr(); }
    });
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
                  metric_source: sttAutoPass ? "whisper_stt" : "recorded_self_review",
                  word_match_pct: sttAutoPass ? Number(ev.aiCheck.matchPct) : undefined,
                  active_speech_ms: Math.round(ev.activeSpeechMs),
                  self_review_playback_done: Boolean(ev.playbackDone),
                  self_review_keywords_checked: Boolean(ev.keywordsChecked),
                }
          ),
        },
        profileId
      );
      const fallbackMsg = isSilent
        ? "무음 입모양 준비 완료!"
        : res.promoted === false
          ? "연습 기록 저장됨 (승격 기준 15초 미달 또는 오늘 이미 승격됨)"
          : "구술 인증 완료!";
      showToast(res.badge_ko || fallbackMsg, res.promoted === false && !isSilent ? "warn" : "good");
      await onRefreshLists();
    } catch (err) {
      showToast(`기록 오류: ${err.message}`, "crit");
    }
  });
}

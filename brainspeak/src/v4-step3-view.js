/**
 * V4 Step 3 View — 668 Interleaved Topic Drills, Q2~15 Combo Badges, Story Hints & Q11/Q12 Phone UI (Q13 Separated).
 */

import { apiJson, escapeHtml, getSilentCommuteMode, isNativeAndroidShell, showToast } from "./api-client.js";
import { MicrophoneRecorder } from "./audio-bridge.js";
import { speakEnglishText, stopActiveSpeech } from "./speech-playback.js";
import { formatTopicLabelKo, isPhoneRoleplayQuestion, mapDrillRoleToStudioRole } from "./v4-app-viewmodel.js";
import { IS_CUSTOMER_EDITION } from "./edition-config.js";
import { buildStep3TopicFilterOptions } from "./v4-survey-viewmodel.js";
import {
  buildLocalKeywordCoachResult,
  buildStep3CoachResultHtml,
  createStreamingRoleplaySession,
  evaluateStep3Recording,
} from "./v4-step3-coach.js";
import { bindStep3MemorizeEvents, buildStep3MemorizeCardHtml, matchScriptForDrill } from "./v4-step3-memorize.js";

export async function mountStep3View(mountEl, ctx) {
  const profileId = ctx.getProfileId();
  const isCurrent = () => (typeof ctx.isCurrentRoute === "function" ? ctx.isCurrentRoute() : true);
  let comboFilter = "survey";
  let topicFilter = "";
  let selectedSurveys = [];
  let profileDifficulty = 5, profileTargetGrade = "IH";
  let corpusTopics = [], userScripts = [], scriptsLoadError = "";
  let drills = [], drillsLoaded = false, idx = 0;
  let memorizeStage = "study", overrideScriptId = "", recordingActiveScript = null;
  let activePhoneQid = null;
  let callSeconds = 0;
  let callTimer = null;
  let drillRecording = false;
  let drillAudioUrl = null;
  let drillAudioEl = null;
  let drillRecGen = 0;
  let wsCallGen = 0;
  let loadReqGen = 0;
  let activeSpeechRec = null;
  let coachResult = null;
  let coachBusy = false;
  let liveCallLog = [];
  let wsSession = null;
  let wsTurnNo = 0;
  let ttsQueue = [];
  let ttsPlaying = false;
  let speechListener = null;
  const recorder = new MicrophoneRecorder();

  const cancelActiveTts = () => { ttsPlaying = false; stopActiveSpeech(); };
  const drainTtsQueue = (myCallGen) => {
    if (ttsPlaying || ttsQueue.length === 0 || getSilentCommuteMode() || !isCurrent() || myCallGen !== wsCallGen) return;
    ttsPlaying = true;
    const nextText = ttsQueue.shift();
    speakEnglishText(nextText, 1.0, () => { ttsPlaying = false; drainTtsQueue(myCallGen); });
  };

  const clearDrillAudio = (keepWs = false) => {
    drillRecGen += 1;
    if (activeSpeechRec) { try { activeSpeechRec.abort(); } catch { /* ignore */ } activeSpeechRec = null; }
    if (speechListener) { window.removeEventListener("brainspeak:native-speech-result", speechListener); speechListener = null; }
    if (!keepWs) {
      wsCallGen += 1;
      ttsQueue = [];
      ttsPlaying = false;
      if (wsSession) { wsSession.close(); wsSession = null; wsTurnNo = 0; liveCallLog = []; }
    }
    if (drillAudioEl) {
      try { drillAudioEl.pause(); drillAudioEl.onended = null; drillAudioEl.onerror = null; } catch { /* ignore */ }
      drillAudioEl = null;
    }
    if (drillAudioUrl && typeof URL !== "undefined" && URL.revokeObjectURL) {
      try { URL.revokeObjectURL(drillAudioUrl); } catch { /* ignore */ }
    }
    drillAudioUrl = null;
    coachResult = null;
    coachBusy = false;
    if (recorder.isRecording) recorder.stop().catch(() => {});
    drillRecording = false;
  };

  const stopCallTimer = () => {
    if (callTimer) { clearInterval(callTimer); callTimer = null; }
    callSeconds = 0;
  };

  const loadDrills = async () => {
    const reqGen = (loadReqGen += 1);
    const params = new URLSearchParams({ limit: "100", difficulty: String(profileDifficulty), target_grade: profileTargetGrade });
    if (comboFilter) params.set("combo_type", comboFilter);
    if (topicFilter) params.set("topic_id", topicFilter);
    const res = await apiJson(`/api/v1/profile/${profileId}/drills?${params.toString()}`, {}, profileId).catch(() => ({ drills: [] }));
    if (!isCurrent() || reqGen !== loadReqGen) return;
    drills = Array.isArray(res?.drills) ? res.drills : [];
    drillsLoaded = true;
    idx = 0;
    overrideScriptId = ""; memorizeStage = "study";
    activePhoneQid = null;
    stopCallTimer();
    clearDrillAudio();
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

    const topicFilterSpec = buildStep3TopicFilterOptions(corpusTopics, selectedSurveys, comboFilter, drills);
    const scriptMatch = d ? matchScriptForDrill(d, userScripts, overrideScriptId) : { script: null, matchType: "none" };
    mountEl.innerHTML = `
      <section class="v4-card">
        <div class="row-wrap">
          <h2>연습문제</h2>
          <select id="v4ComboFilter" aria-label="문항 유형 필터">
            <option value="survey" ${comboFilter === "survey" ? "selected" : ""}>내 서베이 주제</option>
            <option value="" ${comboFilter === "" ? "selected" : ""}>실전 혼합 (내 서베이 + 돌발·RP)</option>
            <option value="unexpected" ${comboFilter === "unexpected" ? "selected" : ""}>돌발 주제</option>
            <option value="roleplay" ${comboFilter === "roleplay" ? "selected" : ""}>롤플레이 (Q11~13)</option>
            ${profileDifficulty >= 4 ? `<option value="advanced" ${comboFilter === "advanced" ? "selected" : ""}>비교 · 이슈 (Q14~15)</option>` : ""}
          </select>
          <select id="v4DrillTopicFilter" aria-label="주제 선택 필터">
            <option value="" ${topicFilter === "" ? "selected" : ""}>${escapeHtml(topicFilterSpec.allLabelKo)}</option>
            ${topicFilterSpec.topics.map((t) => `<option value="${escapeHtml(t.topic_id)}" ${topicFilter === t.topic_id ? "selected" : ""}>${escapeHtml(formatTopicLabelKo(t.topic_id))}</option>`).join("")}
          </select>
        </div>

        ${
          d
            ? `
          ${
            isPhone
              ? `<div class="phone-banner">전화 롤플레이 · ${escapeHtml(d.combo_role === "rp_ask" ? "Q11 질문하기" : "Q12 문제 해결")} · <span id="v4CallTimer">00:00</span></div>`
              : d.combo_role === "rp_past"
                ? `<div class="badge badge-warn">Q13 · 과거 경험 답변</div>`
                : ""
          }
          <div class="row-wrap">
            <span class="badge badge-accent">${escapeHtml(d.combo_slot_badge || d.combo_role)}</span>
            <span class="badge">${escapeHtml(formatTopicLabelKo(d.topic_id))}</span>
            <span class="badge">${Number(idx) + 1} / ${Number(drills.length)}</span>
          </div>
          <div class="beat-stage">
            <div>${escapeHtml(d.prompt_en)}</div>
            <div class="muted">${escapeHtml(d.prompt_hint_ko || "")}</div>
          </div>

          <div class="row-wrap">
            <button type="button" id="v4DrillListenBtn" class="btn btn-primary">질문 듣기</button>
            <button type="button" id="v4DrillRecordBtn" class="btn ${drillRecording ? "btn-crit" : "btn-warn"}">${drillRecording ? "녹음 종료 · 코칭" : "즉석 녹음"}</button>
            <button type="button" id="v4DrillDictateBtn" class="btn">음성 키워드 점검</button>
            <button type="button" id="v4DrillPlayMineBtn" class="btn" ${drillAudioUrl ? "" : "disabled"}>내 답변 듣기</button>
            <button type="button" id="v4DrillHintBtn" class="btn" ${scriptMatch.script && !drillRecording ? "" : "disabled"}>${memorizeStage === "blind" ? "암기 카드 보기" : "암기 가리기"}</button>
            ${isPhone && !IS_CUSTOMER_EDITION ? `<button type="button" id="v4DrillLiveCallBtn" class="btn btn-primary">${wsSession ? "통화 종료" : "실시간 통화 응답"}</button>` : ""}
            ${!scriptMatch.script ? `<button type="button" id="v4DrillToStep2Btn" class="btn">스크립트 만들기</button>` : ""}
            <button type="button" id="v4DrillPrevBtn" class="btn" ${drills.length <= 1 ? "disabled" : ""}>이전 문제</button>
            <button type="button" id="v4DrillNextBtn" class="btn btn-good">다음 문제</button>
          </div>

          ${buildStep3MemorizeCardHtml({ drill: d, match: scriptMatch, userScripts, memorizeStage, scriptsLoadError, recordingBusy: drillRecording })}
          ${coachBusy ? `<div class="muted mt-8">발화 분석 및 AI 코칭 생성 중...</div>` : ""}
          ${memorizeStage === "blind"
            ? (coachResult ? `<div class="v4-card mt-8"><p class="muted small">블라인드 녹음 코칭이 완료되었습니다. 위 <strong>'1. 원문+뜻'</strong>으로 전환하면 키워드 분석 결과를 확인할 수 있습니다.</p></div>` : "")
            : buildStep3CoachResultHtml(coachResult)}
          ${memorizeStage !== "blind" && liveCallLog.length > 0 ? `<div class="v4-card mt-8"><strong>실시간 롤플레이 응답</strong>${liveCallLog.map((t) => `<p class="muted">${escapeHtml(t)}</p>`).join("")}</div>` : ""}
        `
            : drillsLoaded
              ? `<div class="v4-card"><p class="muted">선택하신 서베이 조건에 맞는 연습문제가 없습니다. Step 1에서 서베이 주제를 먼저 선택해 주세요.</p><button type="button" id="v4DrillGoStep1Btn" class="btn btn-primary">Step 1 서베이 선택으로 이동</button></div>`
              : `<p class="muted">문항을 불러오는 중입니다</p>`
        }
      </section>
    `;

    mountEl.querySelector("#v4DrillGoStep1Btn")?.addEventListener("click", () => {
      stopCallTimer();
      clearDrillAudio();
      stopActiveSpeech();
      ctx.navigate("step1");
    });
    mountEl.querySelector("#v4ComboFilter")?.addEventListener("change", (ev) => {
      comboFilter = ev.target.value;
      topicFilter = "";
      loadDrills();
    });
    mountEl.querySelector("#v4DrillTopicFilter")?.addEventListener("change", (ev) => {
      topicFilter = ev.target.value;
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
      if (!scriptMatch.script || drillRecording) return;
      cancelActiveTts(); memorizeStage = memorizeStage === "blind" ? "study" : "blind"; render();
    });
    mountEl.querySelector("#v4DrillRecordBtn")?.addEventListener("click", async () => {
      if (getSilentCommuteMode()) { showToast("무음 모드에서는 녹음하지 않습니다.", "warn"); return; }
      const myGen = (drillRecGen += 1);
      if (!drillRecording) {
        cancelActiveTts(); clearDrillAudio(Boolean(wsSession)); recordingActiveScript = scriptMatch.script;
        const startGen = (drillRecGen += 1);
        try {
          await recorder.start({ sessionId: `drill_${d?.question_id || idx}`, questionNo: 1, persist: false });
          if (!isCurrent() || startGen !== drillRecGen || getSilentCommuteMode()) {
            if (recorder.isRecording) recorder.stop().catch(() => {});
            return;
          }
          drillRecording = true;
          render();
        } catch (err) {
          showToast(`마이크 시작 실패: ${err.message}`, "crit");
        }
      } else {
        try {
          const out = await recorder.stop();
          drillRecording = false;
          if (!isCurrent() || myGen !== drillRecGen) return;
          if (drillAudioUrl && typeof URL !== "undefined" && URL.revokeObjectURL) try { URL.revokeObjectURL(drillAudioUrl); } catch { /* ignore */ }
          drillAudioUrl = out?.wavBlob && typeof URL !== "undefined" ? URL.createObjectURL(out.wavBlob) : null;
          if (drillAudioUrl) showToast(`녹음 완료 (${Math.round(Number(out?.durationSec || 0))}초) — 코칭 분석 중`, "good");
          coachBusy = Boolean(out?.wavBlob);
          render();
          if (out?.wavBlob) {
            const evalScript = recordingActiveScript || scriptMatch.script;
            const res = await evaluateStep3Recording({ wavBlob: out.wavBlob, drill: d, profileId, targetGrade: profileTargetGrade, difficulty: profileDifficulty, activeScript: evalScript });
            if (!isCurrent() || myGen !== drillRecGen) return;
            coachBusy = false;
            coachResult = res;
            if (wsSession && res?.transcript) {
              wsTurnNo += 1;
              liveCallLog.push(`나: ${res.transcript}`);
              wsSession.sendTurn({
                transcript: res.transcript,
                topic_id: d?.topic_id || "home",
                role: d?.combo_role || "rp_ask",
                turn_no: wsTurnNo,
              });
            }
            render();
          }
        } catch (err) {
          drillRecording = false;
          coachBusy = false;
          render();
          showToast(`녹음 종료 실패: ${err.message}`, "crit");
        }
      }
    });
    mountEl.querySelector("#v4DrillDictateBtn")?.addEventListener("click", () => {
      if (getSilentCommuteMode()) { showToast("무음 모드에서는 음성 입력을 실행하지 않습니다.", "warn"); return; }
      const myGen = (drillRecGen += 1);
      const evalScript = scriptMatch.script;
      const runDictatedCoach = async (tr) => {
        coachBusy = true; render();
        const res = await evaluateStep3Recording({ wavBlob: null, transcript: tr, drill: d, profileId, targetGrade: profileTargetGrade, difficulty: profileDifficulty, activeScript: evalScript });
        if (!isCurrent() || myGen !== drillRecGen) return;
        coachBusy = false; coachResult = res || buildLocalKeywordCoachResult(tr, d, profileTargetGrade, evalScript); render();
      };
      if (isNativeAndroidShell() && typeof window.BrainSpeakNative?.startNativeSpeechInput === "function") {
        if (speechListener) window.removeEventListener("brainspeak:native-speech-result", speechListener);
        speechListener = (ev) => {
          window.removeEventListener("brainspeak:native-speech-result", speechListener);
          speechListener = null;
          if (!isCurrent() || myGen !== drillRecGen) return;
          const tr = String(ev?.detail?.transcript || "").trim();
          if (tr) runDictatedCoach(tr);
        };
        window.addEventListener("brainspeak:native-speech-result", speechListener);
        const started = window.BrainSpeakNative.startNativeSpeechInput("en-US");
        if (started === false) {
          if (speechListener) { window.removeEventListener("brainspeak:native-speech-result", speechListener); speechListener = null; }
          showToast("기기 음성 인식을 시작할 수 없습니다. 즉석 녹음을 사용해 주세요.", "warn");
        }
        return;
      }
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SR) { showToast("이 브라우저에서는 음성 받아쓰기를 지원하지 않습니다.", "warn"); return; }
      if (activeSpeechRec) { try { activeSpeechRec.abort(); } catch { /* ignore */ } }
      const rec = new SR(); activeSpeechRec = rec; rec.lang = "en-US";
      rec.onresult = (ev) => { activeSpeechRec = null; const tr = String(ev?.results?.[0]?.[0]?.transcript || "").trim(); if (isCurrent() && myGen === drillRecGen && tr) runDictatedCoach(tr); };
      rec.onerror = () => { activeSpeechRec = null; };
      rec.onend = () => { if (activeSpeechRec === rec) activeSpeechRec = null; };
      rec.start();
    });
    mountEl.querySelector("#v4DrillSaveExprBtn")?.addEventListener("click", async () => {
      const expr = coachResult?.suggested_expression;
      if (!expr?.expression) return;
      try {
        await apiJson(`/api/v1/profile/${profileId}/personal-cards`, {
          method: "POST",
          body: JSON.stringify({
            expression: expr.expression,
            meaning_ko: expr.meaning_ko || "내 표현",
            example_en: expr.example_en || expr.expression,
            source_tag: "STEP3_COACH",
          }),
        }, profileId);
        showToast("Step 2 개인 표현장(FSRS-5)에 저장했습니다.", "good");
      } catch (err) {
        showToast(`저장 실패: ${err.message}`, "crit");
      }
    });
    mountEl.querySelector("#v4DrillLiveCallBtn")?.addEventListener("click", async () => {
      if (wsSession) {
        wsSession.bargeIn();
        wsSession.close();
        wsSession = null;
        render();
        return;
      }
      const myCallGen = (wsCallGen += 1);
      wsTurnNo = 1;
      ttsQueue = [];
      ttsPlaying = false;
      liveCallLog = ["상대방 응답 연결 중..."];
      render();
      const firstLine = coachResult?.transcript || (d?.combo_role === "rp_problem"
        ? "Hi, I'm calling because an unexpected problem came up and I need to discuss alternatives."
        : "Hello, I'm calling to ask a few questions about this.");
      const session = await createStreamingRoleplaySession({
        profileId,
        initialTurn: {
          transcript: firstLine,
          topic_id: d?.topic_id || "home",
          role: d?.combo_role || "rp_ask",
          turn_no: wsTurnNo,
        },
        onChunk: (msg) => {
          if (!isCurrent() || myCallGen !== wsCallGen) return;
          if (liveCallLog[0] === "상대방 응답 연결 중...") liveCallLog = [];
          if (msg.text) {
            liveCallLog.push(`상대방: ${msg.text}`);
            ttsQueue.push(msg.text);
            drainTtsQueue(myCallGen);
          }
          render();
        },
        onDone: () => { if (isCurrent() && myCallGen === wsCallGen) showToast("상대방 응답 완료 — '즉석 녹음'으로 다음 턴을 이어 말하세요!", "good"); },
        onClose: () => {
          if (!isCurrent() || myCallGen !== wsCallGen) return;
          wsSession = null;
          render();
        },
        onError: () => {
          if (!isCurrent() || myCallGen !== wsCallGen) return;
          wsSession = null;
          liveCallLog = ["서버 WebSocket 미연결 — 오프라인 모드에서는 즉석 녹음으로 연습하세요."];
          render();
        },
      });
      if (!isCurrent() || myCallGen !== wsCallGen) { session?.close(); return; }
      wsSession = session; render();
    });
    mountEl.querySelector("#v4DrillPlayMineBtn")?.addEventListener("click", () => {
      if (!drillAudioUrl || getSilentCommuteMode()) return;
      stopActiveSpeech();
      if (drillAudioEl) { try { drillAudioEl.pause(); } catch { /* ignore */ } }
      drillAudioEl = new Audio(drillAudioUrl);
      drillAudioEl.play().catch(() => showToast("녹음 재생에 실패했습니다.", "warn"));
    });
    const openScriptInStep2 = (sc) => {
      stopCallTimer(); clearDrillAudio(); stopActiveSpeech();
      ctx.navigate("step2", sc ? { openScriptId: sc.script_id } : {
        prefillTopic: d?.topic_id || "home", prefillRole: mapDrillRoleToStudioRole(d?.combo_role),
        prefillPromptEn: d?.prompt_en || "", prefillPromptHintKo: d?.prompt_hint_ko || "",
        prefillKeywords: Array.isArray(d?.keywords) ? d.keywords.slice(0, 4) : [],
      });
    };
    bindStep3MemorizeEvents(mountEl, {
      matchedScript: scriptMatch.script,
      onStageChange: (st) => { if (drillRecording) return; cancelActiveTts(); memorizeStage = st; render(); },
      onPickScript: (sid) => {
        if (drillRecording) return;
        cancelActiveTts(); drillRecGen += 1; coachResult = null; coachBusy = false;
        overrideScriptId = sid; if (memorizeStage === "blind") memorizeStage = "study"; render();
      },
      onPlayScript: (sc) => {
        if (getSilentCommuteMode()) { showToast("무음 모드 활성화 상태입니다 (오디오 호출 0건).", "warn"); return; }
        cancelActiveTts(); if (sc?.natural_script_en) speakEnglishText(sc.natural_script_en, 0.95);
      },
      onPlayBeat: (beatText) => {
        if (getSilentCommuteMode()) { showToast("무음 모드 활성화 상태입니다 (오디오 호출 0건).", "warn"); return; }
        cancelActiveTts(); if (beatText) speakEnglishText(beatText, 0.95);
      },
      onOpenInStep2: openScriptInStep2,
      onStartBlindRecord: () => mountEl.querySelector("#v4DrillRecordBtn")?.click(),
    });
    mountEl.querySelector("#v4DrillToStep2Btn")?.addEventListener("click", () => openScriptInStep2(scriptMatch.script));
    mountEl.querySelector("#v4DrillPrevBtn")?.addEventListener("click", () => {
      cancelActiveTts(); clearDrillAudio();
      if (drills.length > 0) idx = (idx - 1 + drills.length) % drills.length;
      overrideScriptId = ""; memorizeStage = "study"; render();
    });
    mountEl.querySelector("#v4DrillNextBtn")?.addEventListener("click", () => {
      cancelActiveTts(); clearDrillAudio();
      if (drills.length > 0) idx = (idx + 1) % drills.length;
      overrideScriptId = ""; memorizeStage = "study"; render();
    });
  };

  const onSilentChanged = (ev) => { if (ev?.detail?.enabled) { cancelActiveTts(); clearDrillAudio(); if (isCurrent()) render(); } };
  window.addEventListener("brainspeak:silent-mode-changed", onSilentChanged);

  const [topicsRes, profRes, scriptsRes] = await Promise.all([
    apiJson("/api/v1/corpus/topics", {}, profileId).catch(() => ({ topics: [] })),
    apiJson(`/api/v1/profile/${profileId}`, {}, profileId).catch(() => null),
    apiJson(`/api/v1/profile/${profileId}/scripts`, {}, profileId).catch((err) => { scriptsLoadError = String(err?.message || "LOAD_FAILED"); return null; }),
  ]);
  if (!isCurrent()) {
    window.removeEventListener("brainspeak:silent-mode-changed", onSilentChanged);
    return () => { stopCallTimer(); clearDrillAudio(); cancelActiveTts(); };
  }
  corpusTopics = Array.isArray(topicsRes?.topics) ? topicsRes.topics : [];
  if (scriptsRes && Array.isArray(scriptsRes.scripts)) { userScripts = scriptsRes.scripts; }
  else { scriptsLoadError = scriptsLoadError || "INVALID_SCRIPTS_PAYLOAD"; userScripts = []; }
  selectedSurveys = Array.isArray(profRes?.selected_surveys) ? profRes.selected_surveys : [];
  profileDifficulty = Math.max(1, Math.min(6, Number(profRes?.default_difficulty || 5)));
  profileTargetGrade = String(profRes?.target_grade || "IH").trim().toUpperCase();
  if (profileDifficulty <= 3 && comboFilter === "advanced") comboFilter = "survey";
  await loadDrills();
  return () => { window.removeEventListener("brainspeak:silent-mode-changed", onSilentChanged); stopCallTimer(); clearDrillAudio(); cancelActiveTts(); };
}

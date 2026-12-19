/**
 * V4.5 Step 2 View — Personal Script Studio + 7-State Infinite Practice Loop + Shadowing Gap + Active Personal FSRS.
 * Strict MVVM + Real MicrophoneRecorder Self-Review Evidence + Live Stopwatch & Silent Mode Sync.
 */

import { apiJson, getSilentCommuteMode, showToast } from "./api-client.js";
import { MicrophoneRecorder } from "./audio-bridge.js";
import { prewarmNeuralTexts, speakEnglishText, stopActiveSpeech } from "./speech-playback.js";
import { createInitialPracticeState, reducePracticeState, resolvePracticeBeats, sortScriptsByRetrievability } from "./script-practice-viewmodel.js";
import {
  buildStep2TopicOptions,
  mapDrillRoleToStudioRole,
  mergeRecommendedKeywords,
  normalizeSurveyTopicId,
  Q1_SELF_INTRO_TEMPLATE,
  selectStep2QuestionsForRole,
} from "./v4-app-viewmodel.js";
import { cacheStep2AudioInMemory, clearStep2MemoryAudio } from "./v4-migration.js";
import { bindStep2DraftEvents, buildStep2DraftLibraryHtml, createQuickQ1Script, previewAndSaveScript, stopDraftSpeechRecognition, toggleDraftVoiceRecording } from "./v4-step2-draft-panel.js";
import { renderStep2Drawer } from "./v4-step2-drawers.js";
import { measureWavActiveSpeechMs, renderStep2PracticePanel } from "./v4-step2-practice-panel.js";
import { buildDailyRoutineBannerHtml, partitionScriptsBySurveyScope, runStep2VoiceAiCheck } from "./v4-step2-voice-coach.js";
import { resolveBeatMeaningsKo } from "./v4-step3-memorize.js";

const EMPTY_EVIDENCE = () => ({ recording: false, durationMs: 0, activeSpeechMs: 0, playbackDone: false, keywordsChecked: false, hasBlob: false, aiCheck: null });

export async function mountStep2View(mountEl, ctx, opts = {}) {
  const profileId = ctx.getProfileId();
  const isCurrent = () => (typeof ctx.isCurrentRoute === "function" ? ctx.isCurrentRoute() : true);
  let profileTargetGrade = "IH", profileDifficulty = 5, scripts = [], personalCards = [], drawerMode = "none", bedtimeOnly = false;
  let selectedSurveys = [], corpusTopics = [], topicDrills = [], visibleQuestionCount = 2, selectedQuestionId = "";
  let libraryLimit = 10, libScope = "survey", libTopicFilter = "", scriptsLoadError = "", drillFetchGen = 0, draftRecording = false, drillsLoadState = "loading", loadedDrillsTopicId = "";
  let gradeVariants = null, restTimer = null, restGen = 0, shadowGapTimer = null, recTickTimer = null, recStartMs = 0, q1InFlight = false;
  let lastRecordedUrl = null, activeSelfAudio = null, recordingGen = 0, compareTimer = null, compareGen = 0, recordInitInFlight = false;
  const fsrsState = { mode: "", reviewIdx: 0, revealed: false, editingCardId: null };
  const editState = { confirmDelete: false };
  const recorder = new MicrophoneRecorder();
  let voiceEvidence = EMPTY_EVIDENCE();
  let state = createInitialPracticeState(getSilentCommuteMode() ? "SILENT" : "VOICE");
  let prefillContext = opts.prefillTopic
    ? { topicId: normalizeSurveyTopicId(opts.prefillTopic), role: opts.prefillRole || "", promptEn: String(opts.prefillPromptEn || "").trim(), promptHintKo: String(opts.prefillPromptHintKo || "").trim(), keywords: Array.isArray(opts.prefillKeywords) ? opts.prefillKeywords.slice(0, 4) : [], initialKwKey: Array.isArray(opts.prefillKeywords) ? opts.prefillKeywords.slice(0, 4).join(",") : "" }
    : null;
  if (prefillContext) {
    state.draft.topicId = prefillContext.topicId;
    if (prefillContext.role) state.draft.questionRole = prefillContext.role;
    if (prefillContext.keywords.length > 0) state.draft.keywords = [...prefillContext.keywords];
  }

  const clearShadowGapTimer = () => { if (shadowGapTimer) { clearTimeout(shadowGapTimer); shadowGapTimer = null; } };
  const clearRecTickTimer = () => { if (recTickTimer) { clearInterval(recTickTimer); recTickTimer = null; } };
  const clearRestTimer = () => { restGen += 1; if (restTimer) { clearInterval(restTimer); restTimer = null; } };

  const loadTopicDrills = async (topicId, shouldRender = false) => {
    const tid = normalizeSurveyTopicId(topicId);
    if (!tid) { drillsLoadState = "ready"; topicDrills = []; return; }
    const myFetchGen = (drillFetchGen += 1);
    loadedDrillsTopicId = tid; topicDrills = []; drillsLoadState = "loading";
    try {
      const q = new URLSearchParams({ topic_id: tid, limit: "40", difficulty: String(profileDifficulty), target_grade: profileTargetGrade });
      const res = await apiJson(`/api/v1/profile/${profileId}/drills?${q.toString()}`, {}, profileId);
      if (!isCurrent() || myFetchGen !== drillFetchGen) return;
      topicDrills = Array.isArray(res?.drills) ? res.drills : [];
      drillsLoadState = "ready";
    } catch {
      if (!isCurrent() || myFetchGen !== drillFetchGen) return;
      topicDrills = []; drillsLoadState = "error";
    }
    if (shouldRender && (!state.script || state.phase === "DRAFT_INPUT")) { syncDraftInputs(); render(); }
  };

  const syncDraftInputs = () => {
    const topicEl = mountEl.querySelector("#v4TopicSelect");
    if (!topicEl) return;
    const kws = (mountEl.querySelector("#v4KeywordsInput")?.value || "").split(",").map((s) => s.trim()).filter(Boolean);
    state = { ...state, draft: { ...state.draft, topicId: topicEl.value || state.draft.topicId, questionRole: mountEl.querySelector("#v4RoleSelect")?.value || state.draft.questionRole || "description", personalAnchorCue: mountEl.querySelector("#v4AnchorInput")?.value || "", keywords: kws, customNote: mountEl.querySelector("#v4NoteInput")?.value || "" } };
  };

  const stopSelfPlayback = () => {
    compareGen += 1;
    if (compareTimer) { clearTimeout(compareTimer); compareTimer = null; }
    if (activeSelfAudio) { try { activeSelfAudio.pause(); activeSelfAudio.onended = null; activeSelfAudio.onerror = null; } catch { /* ignore */ } activeSelfAudio = null; }
  };

  const resetVoiceEvidence = () => {
    recordingGen += 1; clearRecTickTimer(); stopSelfPlayback();
    if (state.script) clearStep2MemoryAudio(state.script.id);
    lastRecordedUrl = null; voiceEvidence = EMPTY_EVIDENCE();
  };

  const refreshLists = async () => {
    let scErr = "";
    const [pRes, sRes, cRes, tRes] = await Promise.all([
      apiJson(`/api/v1/profile/${profileId}`, {}, profileId).catch(() => null),
      apiJson(`/api/v1/profile/${profileId}/scripts`, {}, profileId).catch((err) => { scErr = String(err?.message || "SYNC_FAILED"); return null; }),
      apiJson(`/api/v1/profile/${profileId}/personal-cards`, {}, profileId).catch(() => null),
      apiJson("/api/v1/corpus/topics", {}, profileId).catch(() => null),
    ]);
    if (!isCurrent()) return;
    if (pRes?.target_grade) profileTargetGrade = String(pRes.target_grade);
    if (Number(pRes?.default_difficulty) >= 1) profileDifficulty = Number(pRes.default_difficulty);
    if (Array.isArray(pRes?.selected_surveys)) selectedSurveys = pRes.selected_surveys;
    if (Array.isArray(tRes?.topics)) corpusTopics = tRes.topics;
    const topicOpts = buildStep2TopicOptions(selectedSurveys, corpusTopics, prefillContext?.topicId);
    if (!topicOpts.some((t) => t.id === state.draft.topicId) && topicOpts.length > 0) {
      state = { ...state, draft: { ...state.draft, topicId: topicOpts[0].id } };
    }
    scriptsLoadError = scErr;
    if (Array.isArray(sRes?.scripts)) scripts = sortScriptsByRetrievability(sRes.scripts, Date.now());
    else if (scErr) showToast("스크립트 목록을 불러오지 못했습니다. 서버 연결을 확인해 주세요.", "warn");
    if (Array.isArray(cRes?.cards)) personalCards = cRes.cards;
    // Lazy-load draft topic drills when jumping directly into a saved script via openScriptId
    if (!opts.openScriptId) await loadTopicDrills(state.draft.topicId, false);
  };

  const runEffects = (effects) => {
    for (const ef of effects) {
      if (ef.type === "CANCEL_PLAYBACK") {
        clearShadowGapTimer(); stopActiveSpeech({ skipNativeFlush: state.mode === "SILENT" && !ef.forceFlush });
      } else if (ef.type === "STOP_RECORDING" && recorder.isRecording) {
        clearRecTickTimer(); recorder.stop().catch(() => {}); voiceEvidence = { ...voiceEvidence, recording: false };
      } else if (ef.type === "PLAY_BEAT" || ef.type === "PLAY_WORD") {
        if (state.mode === "SILENT") continue;
        const epoch = ef.epoch, pid = ef.playbackId, isBeat = ef.type === "PLAY_BEAT";
        speakEnglishText(ef.text || "", ef.rate || 1.0, (res) => {
          if (!isCurrent() || epoch !== state.playbackEpoch || pid !== state.activePlaybackId) return;
          if (res && (res.status === "ENDED" || res.status === "ESTIMATED")) {
            if (isBeat && state.handsfreeActive && state.shadowingGapEnabled && !window.__bsFastPromptTts) {
              clearShadowGapTimer();
              shadowGapTimer = setTimeout(() => { shadowGapTimer = null; if (isCurrent() && epoch === state.playbackEpoch && pid === state.activePlaybackId) dispatch({ type: "PLAY_ENDED", epoch, playbackId: pid }); }, 2500);
            } else dispatch({ type: "PLAY_ENDED", epoch, playbackId: pid });
          } else dispatch({ type: "TAB_CHANGED" });
        });
      } else if (ef.type === "START_MICRO_REST_TIMER") {
        clearRestTimer();
        const myRestGen = restGen;
        restTimer = setInterval(() => {
          if (!isCurrent() || myRestGen !== restGen || state.phase !== "MICRO_REST_10S") { clearRestTimer(); return; }
          if (state.microRestRemainingSec <= 1) {
            clearRestTimer();
            dispatch({ type: "COMPLETE_MICRO_REST" });
            return;
          }
          state = { ...state, microRestRemainingSec: state.microRestRemainingSec - 1 };
          const secEl = mountEl.querySelector("#v4RestSec");
          if (secEl) secEl.textContent = String(state.microRestRemainingSec);
        }, 1000);
      } else if (ef.type === "CANCEL_MICRO_REST_TIMER") {
        clearRestTimer();
      } else if (ef.type === "SAVE_CARD" && state.script) {
        const keyToSave = ef.cardKey;
        const matchedExpr = (state.script.keyExpressions || []).find(
          (x) => String(x?.expression || x?.en || "").trim().toLowerCase() === String(keyToSave).trim().toLowerCase()
        );
        const meaningKo = String(matchedExpr?.meaning_ko || matchedExpr?.ko || "").trim() || "뜻 직접 입력 (표현장에서 수정)";
        const exampleEn = String(matchedExpr?.example_en || state.script.beats[state.beatIndex] || state.script.naturalScriptEn.slice(0, 140));
        apiJson(
          `/api/v1/profile/${profileId}/personal-cards`,
          { method: "POST", body: JSON.stringify({ source_script_id: state.script.id, expression: keyToSave, meaning_ko: meaningKo, example_en: exampleEn }) },
          profileId
        )
          .then(() => {
            if (!isCurrent()) return;
            showToast(`개인 FSRS 카드 저장됨: "${keyToSave}"`, "good");
            return refreshLists().then(render);
          })
          .catch((e) => {
            state = { ...state, savedCardKeys: state.savedCardKeys.filter((k) => k !== keyToSave) };
            showToast(`카드 저장 실패: ${e.message}`, "crit");
          });
      }
    }
  };

  const dispatch = (event) => {
    if (!state.script || state.phase === "DRAFT_INPUT") syncDraftInputs();
    const res = reducePracticeState(state, event);
    state = res.state;
    try { window?.BrainSpeakNative?.setKeepScreenOn?.(Boolean(state.handsfreeActive)); } catch { /* ignore */ }
    runEffects(res.effects);
    if (isCurrent()) render();
  };

  const openSavedScript = (s) => {
    recordingGen += 1; stopDraftSpeechRecognition(); draftRecording = false; resetVoiceEvidence();
    const beats = resolvePracticeBeats(s);
    if (state.mode !== "SILENT") prewarmNeuralTexts(beats, () => state.mode !== "SILENT" && isCurrent()).catch(() => {});
    gradeVariants = s.delivery?.grade_variants || null;
    drawerMode = "none";
    dispatch({
      type: "OPEN_SCRIPT",
      script: {
        id: s.script_id, revision: Number(s.revision || 1), topicId: s.topic_id || "home", title: s.title,
        personalAnchorCue: s.personal_anchor_cue || s.title, targetGrade: s.target_grade || profileTargetGrade,
        keywords: Array.isArray(s.keywords) ? s.keywords : [], beats, naturalScriptEn: s.natural_script_en || "",
        beatMeaningsKo: resolveBeatMeaningsKo(s, beats),
        sourcePromptEn: String(s.delivery?.source_prompt_en || "").trim(),
        keyExpressions: Array.isArray(s.delivery?.key_expressions) ? s.delivery.key_expressions : [],
        deliveryTipKo: String(s.delivery?.delivery_tip_ko || "").trim(),
      },
    });
  };

  const playRecordedVoice = () => {
    if (!lastRecordedUrl || state.mode === "SILENT") return;
    stopSelfPlayback();
    const myRecGen = recordingGen;
    try {
      const a = new Audio(lastRecordedUrl);
      if (typeof window !== "undefined" && window.__bsFastPromptTts === true) a.playbackRate = 16.0;
      activeSelfAudio = a;
      a.onended = () => {
        if (activeSelfAudio === a) activeSelfAudio = null;
        if (myRecGen !== recordingGen || !isCurrent()) return;
        voiceEvidence = { ...voiceEvidence, playbackDone: true };
        render();
      };
      a.onerror = () => { if (activeSelfAudio === a) activeSelfAudio = null; showToast("녹음 파일 재생에 실패했습니다. 다시 녹음해 주세요.", "crit"); };
      a.play().catch(() => { if (activeSelfAudio === a) activeSelfAudio = null; showToast("오디오 재생이 차단되었습니다. 음소거 상태를 확인해 주세요.", "warn"); });
    } catch { showToast("오디오 재생기를 초기화할 수 없습니다.", "crit"); }
  };

  const render = () => {
    if (!isCurrent()) return;
    if (drawerMode !== "none") {
      renderStep2Drawer(mountEl, {
        profileId, drawerMode, personalCards, gradeVariants, script: state.script, fsrsState, editState,
        onClose: () => { drawerMode = "none"; render(); },
        onRefreshLists: refreshLists,
        onReRender: render,
        onScriptUpdated: async (updated) => { await refreshLists(); if (isCurrent()) openSavedScript(updated); },
        onScriptDeleted: async () => {
          resetVoiceEvidence();
          drawerMode = "none";
          state = { ...state, phase: "DRAFT_INPUT", script: null, handsfreeActive: false };
          await refreshLists();
          if (isCurrent()) render();
        },
      });
      return;
    }

    if (state.script && state.phase !== "DRAFT_INPUT") {
      renderStep2PracticePanel(mountEl, {
        profileId, state, personalCards, voiceEvidence, dispatch,
          onBackToDraft: () => {
            recordingGen += 1; clearRestTimer(); clearShadowGapTimer(); clearRecTickTimer();
            stopActiveSpeech(); stopDraftSpeechRecognition();
            if (recorder.isRecording) recorder.stop().catch(() => {});
            try { window?.BrainSpeakNative?.setKeepScreenOn?.(false); } catch { /* ignore */ }
            draftRecording = false; resetVoiceEvidence();
            state = { ...state, phase: "DRAFT_INPUT", script: null, handsfreeActive: false };
            render();
          },
        onOpenEdit: () => { clearShadowGapTimer(); clearRecTickTimer(); stopActiveSpeech(); stopSelfPlayback(); if (recorder.isRecording) recorder.stop().catch(() => {}); voiceEvidence = { ...voiceEvidence, recording: false }; editState.confirmDelete = false; drawerMode = "edit"; render(); },
        onOpenFsrs: () => { clearShadowGapTimer(); clearRecTickTimer(); stopActiveSpeech(); stopSelfPlayback(); if (recorder.isRecording) recorder.stop().catch(() => {}); voiceEvidence = { ...voiceEvidence, recording: false }; fsrsState.revealed = false; drawerMode = "fsrs"; render(); },
        onOpenGrades: async (s) => { const reqSid = s.id; clearShadowGapTimer(); stopSelfPlayback(); drawerMode = "grades"; render(); const res = await apiJson(`/api/v1/profile/${profileId}/scripts/${s.id}/grade-variants`, { method: "POST" }, profileId).catch(() => null); if (isCurrent() && state.script?.id === reqSid && res?.grade_variants) { gradeVariants = res.grade_variants; render(); } },
        onToggleRecord: async () => {
          if (state.mode === "SILENT") { showToast("무음 모드에서는 마이크 녹음을 시작하지 않습니다.", "warn"); return; }
          if (!voiceEvidence.recording) {
            if (recordInitInFlight) return;
            recordInitInFlight = true; clearShadowGapTimer(); stopActiveSpeech(); resetVoiceEvidence(); render();
            const myGen = (recordingGen += 1);
            try {
              await recorder.start({ sessionId: state.script.id, questionNo: state.beatIndex + 1, persist: false });
              if (state.mode === "SILENT" || !isCurrent() || myGen !== recordingGen) {
                if (recorder.isRecording) recorder.stop().catch(() => {});
                return;
              }
              voiceEvidence = { ...voiceEvidence, recording: true, recordedFadeLevel: state.fadeLevel };
              recStartMs = Date.now();
              render();
              clearRecTickTimer();
              recTickTimer = setInterval(() => {
                if (!voiceEvidence.recording || !isCurrent()) { clearRecTickTimer(); return; }
                const sec = Math.floor((Date.now() - recStartMs) / 1000);
                const el = mountEl.querySelector("#v4LiveRecTimer");
                if (el) el.textContent = `녹음 ${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`;
              }, 500);
            } catch (err) {
              if (!isCurrent() || myGen !== recordingGen) return;
              showToast(`마이크 시작 실패: ${err.message}`, "crit");
            } finally { recordInitInFlight = false; }
          } else {
            clearRecTickTimer();
            const myGen = (recordingGen += 1);
            try {
              const out = await recorder.stop();
              if (!isCurrent() || myGen !== recordingGen) return;
              const measuredActiveMs = await measureWavActiveSpeechMs(out?.wavBlob);
              if (!isCurrent() || myGen !== recordingGen) return;
              const durMs = Math.max(measuredActiveMs, Math.round(Number(out?.durationSec || 0) * 1000));
              const blobUrl = out?.wavBlob && typeof URL !== "undefined" ? URL.createObjectURL(out.wavBlob) : null;
              if (blobUrl && state.script) cacheStep2AudioInMemory(state.script.id, blobUrl);
              lastRecordedUrl = blobUrl;
              voiceEvidence = { recording: false, recordedFadeLevel: voiceEvidence.recordedFadeLevel ?? state.fadeLevel, durationMs: durMs, activeSpeechMs: Math.min(durMs, measuredActiveMs), playbackDone: false, keywordsChecked: false, hasBlob: Boolean(out?.wavBlob), aiCheck: null };
              render();
              if (out?.wavBlob && state.script) {
                runStep2VoiceAiCheck({ wavBlob: out.wavBlob, script: state.script, profileId }).then((aiRes) => {
                  if (!isCurrent() || myGen !== recordingGen || !aiRes) return;
                  voiceEvidence = { ...voiceEvidence, aiCheck: aiRes };
                  render();
                });
              }
            } catch (err) {
              if (!isCurrent() || myGen !== recordingGen) return;
              voiceEvidence = { ...voiceEvidence, recording: false }; render();
              showToast(`녹음 종료 오류: ${err.message}`, "crit");
            }
          }
        },
        onPlayRecordedVoice: playRecordedVoice,
        onCompareNativeAndMine: () => {
          if (!lastRecordedUrl || !state.script || state.mode === "SILENT") return;
          stopSelfPlayback();
          const myRecGen = recordingGen, myCmpGen = (compareGen += 1);
          const beat = state.script.beats[state.beatIndex] || state.script.naturalScriptEn || "";
          speakEnglishText(beat, state.playbackRate || 1.0, (res) => {
            const ok = res?.status === "ENDED" || res?.status === "ESTIMATED";
            if (!ok || myCmpGen !== compareGen || myRecGen !== recordingGen || !isCurrent() || state.mode === "SILENT") return;
            compareTimer = setTimeout(() => {
              compareTimer = null;
              if (myCmpGen === compareGen && myRecGen === recordingGen && isCurrent() && state.mode !== "SILENT") playRecordedVoice();
            }, 350);
          });
        },
        onConfirmKeywords: () => { voiceEvidence = { ...voiceEvidence, keywordsChecked: true }; render(); },
        onRefreshLists: refreshLists,
      });
      return;
    }

    const part = partitionScriptsBySurveyScope(scripts, selectedSurveys, libScope, libTopicFilter);
    const todayYmd = new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10);
    const visibleScripts = bedtimeOnly
      ? part.filteredList
          .filter((s) => Number(s.schedule?.relearning_sessions_completed || 0) < 3 && String(s.schedule?.last_criterion_ymd || "") !== todayYmd)
          .sort((a, b) => Number(a.schedule?.next_review_at_ms || 0) - Number(b.schedule?.next_review_at_ms || 0))
          .slice(0, 3)
      : part.filteredList;

    const topicOptions = buildStep2TopicOptions(selectedSurveys, corpusTopics, prefillContext?.topicId);
    if (!topicOptions.some((t) => t.id === state.draft.topicId) && topicOptions.length > 0) {
      state = { ...state, draft: { ...state.draft, topicId: topicOptions[0].id } };
    }
    if (loadedDrillsTopicId !== state.draft.topicId) loadTopicDrills(state.draft.topicId, true).catch(() => {});
    const questionPicker = selectStep2QuestionsForRole(topicDrills, state.draft.questionRole || "description", visibleQuestionCount, prefillContext);
    if (!questionPicker.visible.some((q) => q.question_id === selectedQuestionId)) {
      selectedQuestionId = questionPicker.visible.find((q) => !q.isOtherRole)?.question_id || "";
    }
    const activeQuestion = questionPicker.visible.find((q) => q.question_id === selectedQuestionId) || questionPicker.visible[0] || null;
    const topicMeta = corpusTopics.find((t) => t.topic_id === state.draft.topicId);
    const recommendedKeywords = mergeRecommendedKeywords(activeQuestion?.keywords, topicMeta?.keywords, 6);

    const routineHtml = buildDailyRoutineBannerHtml({ scripts, personalCards, selectedSurveys, targetGrade: profileTargetGrade });
    mountEl.innerHTML = routineHtml + buildStep2DraftLibraryHtml({
      state, profileTargetGrade, scripts, scopedScripts: part.scopedList, surveyScriptsCount: part.surveyScripts.length, extraScriptsCount: part.extraScripts.length, libScope: part.effectiveScope,
      visibleScripts, bedtimeOnly, personalCards, topicOptions, prefillContext, questionPicker, drillsLoadState, selectedQuestionId, recommendedKeywords, draftRecording, libraryLimit, libTopicFilter, scriptsLoadError,
    });
    mountEl.querySelector("#v5RoutineFsrsBtn")?.addEventListener("click", () => { syncDraftInputs(); fsrsState.mode = "review"; fsrsState.revealed = false; drawerMode = "fsrs"; render(); });
    mountEl.querySelector("#v5RoutineScriptBtn")?.addEventListener("click", (ev) => { const found = scripts.find((s) => s.script_id === ev.currentTarget.dataset.routineSid); if (found) openSavedScript(found); });
    mountEl.querySelector("#v5RoutineDrillBtn")?.addEventListener("click", () => ctx.navigate("step3"));
    mountEl.querySelectorAll("#v5SurveyCoverageStrip [data-pick-survey-topic]").forEach((el) => {
      const pickTopic = () => { const nextId = el.dataset.pickSurveyTopic; if (!nextId) return; syncDraftInputs(); const selEl = mountEl.querySelector("#v4TopicSelect"); if (selEl) selEl.value = nextId; state = { ...state, draft: { ...state.draft, topicId: nextId } }; libScope = "survey"; libTopicFilter = part.surveyScripts.some((s) => s.topic_id === nextId) ? nextId : ""; prefillContext = null; visibleQuestionCount = 2; selectedQuestionId = ""; loadTopicDrills(nextId, true).catch(() => {}); };
      el.addEventListener("click", pickTopic);
      el.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); pickTopic(); } });
    });

    bindStep2DraftEvents(mountEl, {
      questionPicker, selectedQuestionId, getMode: () => state.mode,
      onGoStep1: () => ctx.navigate("step1"),
      onTopicChange: (nextId) => {
        syncDraftInputs();
        const switchingFromPrefill = Boolean(prefillContext && prefillContext.topicId !== nextId);
        const nextRole = switchingFromPrefill && (state.draft.questionRole === "roleplay" || state.draft.questionRole === "issue") ? "description" : state.draft.questionRole;
        const nextKws = switchingFromPrefill && prefillContext.initialKwKey && state.draft.keywords.join(",") === prefillContext.initialKwKey ? [] : state.draft.keywords;
        state = { ...state, draft: { ...state.draft, topicId: nextId, questionRole: nextRole, keywords: nextKws } };
        visibleQuestionCount = 2; selectedQuestionId = "";
        if (switchingFromPrefill) prefillContext = null;
        loadTopicDrills(nextId, true).catch(() => {}); render();
      },
      onRoleChange: (nextRole) => { syncDraftInputs(); state = { ...state, draft: { ...state.draft, questionRole: nextRole } }; visibleQuestionCount = 2; selectedQuestionId = ""; render(); },
      onMoreQuestions: () => { syncDraftInputs(); visibleQuestionCount += 2; render(); },
      onSelectQuestion: (qid) => {
        syncDraftInputs(); selectedQuestionId = qid;
        const picked = questionPicker.visible.find((q) => q.question_id === qid);
        if (picked?.isOtherRole) state = { ...state, draft: { ...state.draft, questionRole: mapDrillRoleToStudioRole(picked.combo_role) } };
        render();
      },
      onKeywordsChange: (nextKws) => { syncDraftInputs(); state = { ...state, draft: { ...state.draft, keywords: nextKws } }; render(); },
      onToggleVoiceDraft: () => {
        syncDraftInputs();
        return toggleDraftVoiceRecording({
          getMode: () => state.mode, isCurrent,
          getDraftRecording: () => draftRecording, setDraftRecording: (v) => { draftRecording = v; },
          nextGen: () => (recordingGen += 1), getGen: () => recordingGen,
          onSpoken: (spoken) => {
            syncDraftInputs();
            const mergedNote = [state.draft.customNote, spoken].filter(Boolean).join(" ").slice(0, 400);
            state = { ...state, draft: { ...state.draft, personalAnchorCue: state.draft.personalAnchorCue || spoken.slice(0, 120), customNote: mergedNote } };
          },
          render,
        });
      },
      onToggleBedtime: () => { syncDraftInputs(); bedtimeOnly = !bedtimeOnly; render(); },
      onLibScopeChange: (sc) => { syncDraftInputs(); libScope = sc || "survey"; libTopicFilter = ""; libraryLimit = 10; render(); },
      onLibTopicFilterChange: (tid) => { syncDraftInputs(); libTopicFilter = tid; libraryLimit = 10; render(); },
      onMoreScripts: () => { syncDraftInputs(); libraryLimit += 10; render(); },
      onOpenFsrs: () => { syncDraftInputs(); fsrsState.revealed = false; drawerMode = "fsrs"; render(); },
      onOpenScriptById: (sid) => { const found = scripts.find((s) => s.script_id === sid); if (found) openSavedScript(found); },
      onQuickQ1: async () => {
        if (q1InFlight) return;
        const existingQ1 = scripts.find((s) => s.title === Q1_SELF_INTRO_TEMPLATE.title || /자기소개|\bQ1\b/i.test(String(s.title || "")));
        if (existingQ1) { showToast("기존 Q1 자기소개 스크립트를 열었습니다.", "good"); openSavedScript(existingQ1); return; }
        q1InFlight = true;
        try { const saved = await createQuickQ1Script(profileId, profileTargetGrade); await refreshLists(); if (isCurrent()) openSavedScript(saved); }
        catch (err) { showToast(`불러오기 실패: ${err.message}`, "crit"); }
        finally { q1InFlight = false; }
      },
      onGenerateScript: async (payload) => {
        try { const saved = await previewAndSaveScript(profileId, profileTargetGrade, payload); if (!saved) return; await refreshLists(); if (isCurrent()) { openSavedScript(saved); showToast("스크립트가 저장되었습니다.", "good"); } }
        catch (err) { showToast(`생성 실패: ${err.message}`, "crit"); }
      },
    });
  };

  const onVis = () => { if (document.visibilityState === "hidden") dispatch({ type: "VISIBILITY_HIDDEN" }); };
  const onSilentChanged = (ev) => {
    const enabled = Boolean(ev.detail?.enabled);
    if (enabled) {
      recordingGen += 1; clearShadowGapTimer(); clearRecTickTimer(); stopSelfPlayback(); stopDraftSpeechRecognition(); draftRecording = false;
      if (recorder.isRecording) { recorder.stop().catch(() => {}); voiceEvidence = { ...voiceEvidence, recording: false }; }
    }
    dispatch({ type: "SET_MODE", mode: enabled ? "SILENT" : "VOICE" });
  };
  document.addEventListener("visibilitychange", onVis);
  window.addEventListener("brainspeak:silent-mode-changed", onSilentChanged);
  await refreshLists();
  const initialOpen = opts.openScriptId ? scripts.find((s) => s.script_id === opts.openScriptId) : null;
  if (initialOpen && isCurrent()) openSavedScript(initialOpen);
  else { if (opts.openScriptId && isCurrent()) showToast("해당 스크립트를 찾지 못해 목록으로 이동했습니다.", "warn"); render(); }
  return () => {
    document.removeEventListener("visibilitychange", onVis);
    window.removeEventListener("brainspeak:silent-mode-changed", onSilentChanged);
    clearRestTimer(); clearShadowGapTimer(); clearRecTickTimer(); stopDraftSpeechRecognition(); draftRecording = false;
    try { window?.BrainSpeakNative?.setKeepScreenOn?.(false); } catch { /* ignore */ }
    if (isCurrent()) stopActiveSpeech();
    if (recorder.isRecording) recorder.stop().catch(() => {});
    resetVoiceEvidence();
  };
}

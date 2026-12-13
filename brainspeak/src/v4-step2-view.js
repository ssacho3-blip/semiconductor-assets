/**
 * V4 Step 2 View — Heart of App: Personal Script Studio + 7-State Infinite Practice Loop + 1-Tap Personal FSRS.
 * Strict MVVM + Real MicrophoneRecorder Self-Review Evidence + Live Silent Mode & Profile Grade Sync.
 */

import { apiJson, escapeHtml, getSilentCommuteMode, showToast } from "./api-client.js";
import { MicrophoneRecorder } from "./audio-bridge.js";
import { prewarmNeuralTexts, speakEnglishText, stopActiveSpeech } from "./speech-playback.js";
import {
  createInitialPracticeState,
  reducePracticeState,
  sortScriptsByRetrievability,
} from "./script-practice-viewmodel.js";
import {
  buildStep2TopicOptions,
  mapDrillRoleToStudioRole,
  mergeRecommendedKeywords,
  normalizeSurveyTopicId,
  selectStep2QuestionsForRole,
} from "./v4-app-viewmodel.js";
import { cacheStep2AudioInMemory, clearStep2MemoryAudio } from "./v4-migration.js";
import { bindStep2DraftEvents, buildStep2DraftLibraryHtml, createQuickQ1Script, previewAndSaveScript, stopDraftSpeechRecognition, toggleDraftVoiceRecording } from "./v4-step2-draft-panel.js";
import { measureWavActiveSpeechMs, renderStep2Drawer, renderStep2PracticePanel } from "./v4-step2-practice-panel.js";

const EMPTY_EVIDENCE = () => ({
  recording: false, durationMs: 0, activeSpeechMs: 0, playbackDone: false, keywordsChecked: false, hasBlob: false,
});

export async function mountStep2View(mountEl, ctx, opts = {}) {
  const profileId = ctx.getProfileId();
  const isCurrent = () => (typeof ctx.isCurrentRoute === "function" ? ctx.isCurrentRoute() : true);
  let profileTargetGrade = "IH", scripts = [], personalCards = [], drawerMode = "none", bedtimeOnly = false;
  let selectedSurveys = [], corpusTopics = [], topicDrills = [], visibleQuestionCount = 2, selectedQuestionId = "";
  let drillFetchGen = 0, draftRecording = false, drillsLoadState = "loading", loadedDrillsTopicId = "";
  let gradeVariants = null, restTimer = null, lastRecordedUrl = null, activeSelfAudio = null, recordingGen = 0;
  let compareTimer = null, compareGen = 0, recordInitInFlight = false;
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

  const loadTopicDrills = async (topicId, shouldRender = false) => {
    const tid = normalizeSurveyTopicId(topicId);
    if (!tid) { drillsLoadState = "ready"; topicDrills = []; return; }
    const myFetchGen = (drillFetchGen += 1);
    loadedDrillsTopicId = tid;
    topicDrills = [];
    drillsLoadState = "loading";
    try {
      const res = await apiJson(`/api/v1/profile/${profileId}/drills?topic_id=${encodeURIComponent(tid)}&limit=40`, {}, profileId);
      if (!isCurrent() || myFetchGen !== drillFetchGen) return;
      topicDrills = Array.isArray(res?.drills) ? res.drills : [];
      drillsLoadState = "ready";
    } catch {
      if (!isCurrent() || myFetchGen !== drillFetchGen) return;
      topicDrills = [];
      drillsLoadState = "error";
    }
    if (shouldRender && (!state.script || state.phase === "DRAFT_INPUT")) {
      syncDraftInputs();
      render();
    }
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
    if (activeSelfAudio) {
      try { activeSelfAudio.pause(); activeSelfAudio.onended = null; activeSelfAudio.onerror = null; } catch { /* ignore */ }
      activeSelfAudio = null;
    }
  };

  const resetVoiceEvidence = () => {
    recordingGen += 1;
    stopSelfPlayback();
    if (state.script) clearStep2MemoryAudio(state.script.id);
    lastRecordedUrl = null;
    voiceEvidence = EMPTY_EVIDENCE();
  };

  const clearRestTimer = () => { if (restTimer) { clearInterval(restTimer); restTimer = null; } };

  const refreshLists = async () => {
    const [pRes, sRes, cRes, tRes] = await Promise.all([
      apiJson(`/api/v1/profile/${profileId}`, {}, profileId).catch(() => null),
      apiJson(`/api/v1/profile/${profileId}/scripts`, {}, profileId).catch(() => ({ scripts: [] })),
      apiJson(`/api/v1/profile/${profileId}/personal-cards`, {}, profileId).catch(() => ({ cards: [] })),
      apiJson("/api/v1/corpus/topics", {}, profileId).catch(() => ({ topics: [] })),
    ]);
    if (!isCurrent()) return;
    if (pRes?.target_grade) profileTargetGrade = String(pRes.target_grade);
    selectedSurveys = Array.isArray(pRes?.selected_surveys) ? pRes.selected_surveys : [];
    corpusTopics = Array.isArray(tRes?.topics) ? tRes.topics : [];
    const topicOpts = buildStep2TopicOptions(selectedSurveys, corpusTopics, prefillContext?.topicId);
    if (!topicOpts.some((t) => t.id === state.draft.topicId) && topicOpts.length > 0) {
      state = { ...state, draft: { ...state.draft, topicId: topicOpts[0].id } };
    }
    scripts = sortScriptsByRetrievability(Array.isArray(sRes?.scripts) ? sRes.scripts : [], Date.now());
    personalCards = Array.isArray(cRes?.cards) ? cRes.cards : [];
    await loadTopicDrills(state.draft.topicId, false);
  };

  const runEffects = (effects) => {
    for (const ef of effects) {
      if (ef.type === "CANCEL_PLAYBACK") {
        stopActiveSpeech({ skipNativeFlush: state.mode === "SILENT" && !ef.forceFlush });
      } else if (ef.type === "STOP_RECORDING" && recorder.isRecording) {
        recorder.stop().catch(() => {});
        voiceEvidence = { ...voiceEvidence, recording: false };
      } else if (ef.type === "PLAY_BEAT" || ef.type === "PLAY_WORD") {
        if (state.mode === "SILENT") continue;
        const epoch = ef.epoch;
        const pid = ef.playbackId;
        speakEnglishText(ef.text || "", ef.rate || 1.0, (res) => {
          if (!isCurrent()) return;
          if (res && (res.status === "ENDED" || res.status === "ESTIMATED")) {
            dispatch({ type: "PLAY_ENDED", epoch, playbackId: pid });
          } else {
            dispatch({ type: "TAB_CHANGED" });
          }
        });
      } else if (ef.type === "START_MICRO_REST_TIMER") {
        clearRestTimer();
        restTimer = setInterval(() => {
          if (!isCurrent()) { clearRestTimer(); return; }
          if (state.microRestRemainingSec <= 1) {
            clearRestTimer();
            dispatch({ type: "SKIP_MICRO_REST" });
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
        apiJson(
          `/api/v1/profile/${profileId}/personal-cards`,
          {
            method: "POST",
            body: JSON.stringify({
              source_script_id: state.script.id,
              expression: keyToSave,
              meaning_ko: `${state.script.title} 개인 표현`,
              example_en: state.script.beats[state.beatIndex] || state.script.naturalScriptEn.slice(0, 140),
            }),
          },
          profileId
        )
          .then(() => {
            if (!isCurrent()) return;
            showToast(`개인 FSRS 카드 저장됨: "${keyToSave}"`, "good");
            return refreshLists().then(render);
          })
          .catch((e) => {
            // Allow retry if persistence failed (P1-10)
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
    runEffects(res.effects);
    if (isCurrent()) render();
  };

  const openSavedScript = (s) => {
    recordingGen += 1;
    stopDraftSpeechRecognition();
    draftRecording = false;
    resetVoiceEvidence();
    const beats = Array.isArray(s.delivery?.spoken_beats) && s.delivery.spoken_beats.length
      ? s.delivery.spoken_beats
      : String(s.natural_script_en || "").split(/(?<=[.!?])\s+/).filter(Boolean);
    if (state.mode !== "SILENT") {
      prewarmNeuralTexts(beats, () => state.mode !== "SILENT" && isCurrent()).catch(() => {});
    }
    gradeVariants = s.delivery?.grade_variants || null;
    drawerMode = "none";
    dispatch({
      type: "OPEN_SCRIPT",
      script: {
        id: s.script_id, revision: Number(s.revision || 1), topicId: s.topic_id || "home", title: s.title,
        personalAnchorCue: s.personal_anchor_cue || s.title, targetGrade: s.target_grade || profileTargetGrade,
        keywords: Array.isArray(s.keywords) ? s.keywords : [], beats, naturalScriptEn: s.natural_script_en || "",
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
      a.onerror = () => {
        if (activeSelfAudio === a) activeSelfAudio = null;
        showToast("녹음 파일 재생에 실패했습니다. 다시 녹음해 주세요.", "crit");
      };
      a.play().catch(() => {
        if (activeSelfAudio === a) activeSelfAudio = null;
        showToast("오디오 재생이 차단되었습니다. 음소거 상태를 확인해 주세요.", "warn");
      });
    } catch {
      showToast("오디오 재생기를 초기화할 수 없습니다.", "crit");
    }
  };

  const render = () => {
    if (!isCurrent()) return;
    if (drawerMode !== "none") {
      renderStep2Drawer(mountEl, { drawerMode, personalCards, gradeVariants, onClose: () => { drawerMode = "none"; render(); } });
      return;
    }

    if (state.script && state.phase !== "DRAFT_INPUT") {
      renderStep2PracticePanel(mountEl, {
        profileId, state, personalCards, voiceEvidence, dispatch,
        onBackToDraft: () => {
          recordingGen += 1; clearRestTimer(); stopActiveSpeech(); stopDraftSpeechRecognition();
          if (recorder.isRecording) recorder.stop().catch(() => {});
          draftRecording = false; resetVoiceEvidence();
          state = { ...state, phase: "DRAFT_INPUT", script: null, handsfreeActive: false };
          render();
        },
        onOpenFsrs: () => { stopActiveSpeech(); stopSelfPlayback(); drawerMode = "fsrs"; render(); },
        onOpenGrades: async (s) => {
          stopSelfPlayback(); drawerMode = "grades"; render();
          const res = await apiJson(`/api/v1/profile/${profileId}/scripts/${s.id}/grade-variants`, { method: "POST" }, profileId).catch(() => null);
          if (isCurrent() && res?.grade_variants) { gradeVariants = res.grade_variants; render(); }
        },
        onToggleRecord: async () => {
          if (state.mode === "SILENT") {
            showToast("무음 모드에서는 마이크 녹음을 시작하지 않습니다.", "warn");
            return;
          }
          if (!voiceEvidence.recording) {
            if (recordInitInFlight) return;
            recordInitInFlight = true;
            stopActiveSpeech();
            resetVoiceEvidence();
            render(); // P1-05: Immediately disable stale submit button before async mic init
            const myGen = (recordingGen += 1);
            try {
              await recorder.start({ sessionId: state.script.id, questionNo: state.beatIndex + 1, persist: false });
              if (state.mode === "SILENT" || !isCurrent() || myGen !== recordingGen) {
                if (recorder.isRecording) recorder.stop().catch(() => {});
                return;
              }
              voiceEvidence = { ...voiceEvidence, recording: true };
              render();
            } catch (err) {
              if (!isCurrent() || myGen !== recordingGen) return;
              showToast(`마이크 시작 실패: ${err.message}`, "crit");
            } finally {
              recordInitInFlight = false;
            }
          } else {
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
              voiceEvidence = { recording: false, durationMs: durMs, activeSpeechMs: Math.min(durMs, measuredActiveMs), playbackDone: false, keywordsChecked: false, hasBlob: Boolean(out?.wavBlob) };
              render();
            } catch (err) {
              if (!isCurrent() || myGen !== recordingGen) return;
              voiceEvidence = { ...voiceEvidence, recording: false };
              render();
              showToast(`녹음 종료 오류: ${err.message}`, "crit");
            }
          }
        },
        onPlayRecordedVoice: playRecordedVoice,
        onCompareNativeAndMine: () => {
          if (!lastRecordedUrl || !state.script || state.mode === "SILENT") return;
          stopSelfPlayback();
          const myRecGen = recordingGen;
          const myCmpGen = (compareGen += 1);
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
        onConfirmKeywords: () => {
          voiceEvidence = { ...voiceEvidence, keywordsChecked: true };
          render();
        },
        onRefreshLists: refreshLists,
      });
      return;
    }

    const visibleScripts = bedtimeOnly
      ? scripts.filter((s) => Number(s.schedule?.relearning_sessions_completed || 0) < 3).slice(0, 2)
      : scripts;

    const topicOptions = buildStep2TopicOptions(selectedSurveys, corpusTopics, prefillContext?.topicId);
    if (!topicOptions.some((t) => t.id === state.draft.topicId) && topicOptions.length > 0) {
      state = { ...state, draft: { ...state.draft, topicId: topicOptions[0].id } };
    }
    if (loadedDrillsTopicId !== state.draft.topicId) {
      loadTopicDrills(state.draft.topicId, true).catch(() => {});
    }
    const questionPicker = selectStep2QuestionsForRole(
      topicDrills,
      state.draft.questionRole || "description",
      visibleQuestionCount,
      prefillContext
    );
    if (!questionPicker.visible.some((q) => q.question_id === selectedQuestionId)) {
      const sameRoleFirst = questionPicker.visible.find((q) => !q.isOtherRole);
      selectedQuestionId = sameRoleFirst?.question_id || "";
    }
    const activeQuestion = questionPicker.visible.find((q) => q.question_id === selectedQuestionId) || questionPicker.visible[0] || null;
    const topicMeta = corpusTopics.find((t) => t.topic_id === state.draft.topicId);
    const recommendedKeywords = mergeRecommendedKeywords(activeQuestion?.keywords, topicMeta?.keywords, 6);

    mountEl.innerHTML = buildStep2DraftLibraryHtml({
      state, profileTargetGrade, scripts, visibleScripts, bedtimeOnly, personalCards,
      topicOptions, prefillContext, questionPicker, drillsLoadState, selectedQuestionId, recommendedKeywords, draftRecording,
    });

    bindStep2DraftEvents(mountEl, {
      state,
      questionPicker,
      selectedQuestionId,
      getMode: () => state.mode,
      onGoStep1: () => ctx.navigate("step1"),
      onTopicChange: (nextId) => {
        syncDraftInputs();
        const switchingFromPrefill = Boolean(prefillContext && prefillContext.topicId !== nextId);
        const nextRole = switchingFromPrefill && (state.draft.questionRole === "roleplay" || state.draft.questionRole === "issue") ? "description" : state.draft.questionRole;
        const nextKws = switchingFromPrefill && prefillContext.initialKwKey && state.draft.keywords.join(",") === prefillContext.initialKwKey ? [] : state.draft.keywords;
        state = { ...state, draft: { ...state.draft, topicId: nextId, questionRole: nextRole, keywords: nextKws } };
        visibleQuestionCount = 2; selectedQuestionId = "";
        if (switchingFromPrefill) prefillContext = null;
        loadTopicDrills(nextId, true).catch(() => {});
      },
      onRoleChange: (nextRole) => {
        syncDraftInputs();
        state = { ...state, draft: { ...state.draft, questionRole: nextRole } };
        visibleQuestionCount = 2; selectedQuestionId = "";
        render();
      },
      onMoreQuestions: () => { syncDraftInputs(); visibleQuestionCount += 2; render(); },
      onSelectQuestion: (qid) => {
        syncDraftInputs();
        selectedQuestionId = qid;
        const picked = questionPicker.visible.find((q) => q.question_id === qid);
        if (picked?.isOtherRole) {
          state = { ...state, draft: { ...state.draft, questionRole: mapDrillRoleToStudioRole(picked.combo_role) } };
        }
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
      onOpenFsrs: () => { syncDraftInputs(); drawerMode = "fsrs"; render(); },
      onOpenScriptById: (sid) => { const found = scripts.find((s) => s.script_id === sid); if (found) openSavedScript(found); },
      onQuickQ1: async () => {
        try { const saved = await createQuickQ1Script(profileId, profileTargetGrade); await refreshLists(); if (isCurrent()) openSavedScript(saved); }
        catch (err) { showToast(`불러오기 실패: ${err.message}`, "crit"); }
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
      recordingGen += 1; stopSelfPlayback(); stopDraftSpeechRecognition(); draftRecording = false;
      if (recorder.isRecording) { recorder.stop().catch(() => {}); voiceEvidence = { ...voiceEvidence, recording: false }; }
    }
    dispatch({ type: "SET_MODE", mode: enabled ? "SILENT" : "VOICE" });
  };
  document.addEventListener("visibilitychange", onVis);
  window.addEventListener("brainspeak:silent-mode-changed", onSilentChanged);

  await refreshLists();
  render();

  return () => {
    document.removeEventListener("visibilitychange", onVis);
    window.removeEventListener("brainspeak:silent-mode-changed", onSilentChanged);
    clearRestTimer(); stopDraftSpeechRecognition(); draftRecording = false;
    // P1-09: Only stop global speech if this mount still owns the active route (never interrupt a newer route)
    if (isCurrent()) stopActiveSpeech();
    if (recorder.isRecording) recorder.stop().catch(() => {});
    resetVoiceEvidence();
  };
}

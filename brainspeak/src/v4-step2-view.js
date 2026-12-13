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
import { buildStep2TopicOptions, normalizeSurveyTopicId, Q1_SELF_INTRO_TEMPLATE } from "./v4-app-viewmodel.js";
import { cacheStep2AudioInMemory, clearStep2MemoryAudio } from "./v4-migration.js";
import { buildStep2DraftLibraryHtml, measureWavActiveSpeechMs, renderStep2Drawer, renderStep2PracticePanel } from "./v4-step2-practice-panel.js";

const EMPTY_EVIDENCE = () => ({
  recording: false, durationMs: 0, activeSpeechMs: 0, playbackDone: false, keywordsChecked: false, hasBlob: false,
});

export async function mountStep2View(mountEl, ctx, opts = {}) {
  const profileId = ctx.getProfileId();
  const isCurrent = () => (typeof ctx.isCurrentRoute === "function" ? ctx.isCurrentRoute() : true);
  let profileTargetGrade = "IH", scripts = [], personalCards = [], drawerMode = "none", bedtimeOnly = false;
  let selectedSurveys = [], corpusTopics = [];
  let gradeVariants = null, restTimer = null, lastRecordedUrl = null, activeSelfAudio = null, recordingGen = 0;
  let compareTimer = null, compareGen = 0, recordInitInFlight = false;
  const recorder = new MicrophoneRecorder();
  let voiceEvidence = EMPTY_EVIDENCE();
  let state = createInitialPracticeState(getSilentCommuteMode() ? "SILENT" : "VOICE");
  let prefillContext = opts.prefillTopic
    ? { topicId: normalizeSurveyTopicId(opts.prefillTopic), role: opts.prefillRole || "", promptEn: String(opts.prefillPromptEn || "").trim(), promptHintKo: String(opts.prefillPromptHintKo || "").trim(), initialKwKey: Array.isArray(opts.prefillKeywords) ? opts.prefillKeywords.slice(0, 4).join(",") : "" }
    : null;
  if (prefillContext) {
    state.draft.topicId = prefillContext.topicId;
    if (prefillContext.role) state.draft.questionRole = prefillContext.role;
    if (Array.isArray(opts.prefillKeywords) && opts.prefillKeywords.length > 0) state.draft.keywords = opts.prefillKeywords.slice(0, 4);
  }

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
        id: s.script_id,
        revision: Number(s.revision || 1),
        topicId: s.topic_id || "home",
        title: s.title,
        personalAnchorCue: s.personal_anchor_cue || s.title,
        targetGrade: s.target_grade || profileTargetGrade,
        keywords: Array.isArray(s.keywords) ? s.keywords : [],
        beats,
        naturalScriptEn: s.natural_script_en || "",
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
        profileId,
        state,
        personalCards,
        voiceEvidence,
        dispatch,
        onBackToDraft: () => {
          clearRestTimer();
          stopActiveSpeech();
          if (recorder.isRecording) recorder.stop().catch(() => {});
          resetVoiceEvidence();
          state = { ...state, phase: "DRAFT_INPUT", script: null, handsfreeActive: false };
          render();
        },
        onOpenFsrs: () => {
          stopActiveSpeech();
          stopSelfPlayback();
          drawerMode = "fsrs";
          render();
        },
        onOpenGrades: async (s) => {
          stopSelfPlayback();
          drawerMode = "grades";
          render();
          const res = await apiJson(
            `/api/v1/profile/${profileId}/scripts/${s.id}/grade-variants`,
            { method: "POST" },
            profileId
          ).catch(() => null);
          if (!isCurrent()) return;
          if (res?.grade_variants) {
            gradeVariants = res.grade_variants;
            render();
          }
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
              voiceEvidence = {
                recording: false,
                durationMs: durMs,
                activeSpeechMs: Math.min(durMs, measuredActiveMs),
                playbackDone: false,
                keywordsChecked: false,
                hasBlob: Boolean(out?.wavBlob),
              };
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

    mountEl.innerHTML = buildStep2DraftLibraryHtml({
      state, profileTargetGrade, scripts, visibleScripts, bedtimeOnly, personalCards, topicOptions, prefillContext,
    });

    mountEl.querySelector("#v4GoStep1Btn")?.addEventListener("click", () => ctx.navigate("step1"));
    mountEl.querySelector("#v4TopicSelect")?.addEventListener("change", (ev) => {
      syncDraftInputs();
      const nextId = ev.target.value;
      const switchingFromPrefill = Boolean(prefillContext && prefillContext.topicId !== nextId);
      const nextRole = switchingFromPrefill && (state.draft.questionRole === "roleplay" || state.draft.questionRole === "issue")
        ? "description"
        : state.draft.questionRole;
      const nextKws = switchingFromPrefill && prefillContext.initialKwKey && state.draft.keywords.join(",") === prefillContext.initialKwKey
        ? []
        : state.draft.keywords;
      state = { ...state, draft: { ...state.draft, topicId: nextId, questionRole: nextRole, keywords: nextKws } };
      if (switchingFromPrefill) { prefillContext = null; render(); }
    });
    mountEl.querySelector("#v4RoleSelect")?.addEventListener("change", (ev) => {
      state = { ...state, draft: { ...state.draft, questionRole: ev.target.value } };
    });
    mountEl.querySelector("#v4BedtimeFilterBtn")?.addEventListener("click", () => { syncDraftInputs(); bedtimeOnly = !bedtimeOnly; render(); });
    mountEl.querySelector("#v4OpenFsrsLibBtn")?.addEventListener("click", () => { syncDraftInputs(); drawerMode = "fsrs"; render(); });
    mountEl.querySelector("#v4ScriptList")?.addEventListener("click", (ev) => {
      const card = ev.target.closest("[data-open-script]");
      if (!card) return;
      const found = scripts.find((s) => s.script_id === card.dataset.openScript);
      if (found) openSavedScript(found);
    });
    mountEl.querySelector("#v4QuickQ1Btn")?.addEventListener("click", async () => {
      try {
        const q1 = Q1_SELF_INTRO_TEMPLATE;
        const saved = await apiJson(`/api/v1/profile/${profileId}/scripts`, {
          method: "POST",
          body: JSON.stringify({
            title: q1.title, topic_id: q1.topicId, question_role: q1.questionRole, target_grade: profileTargetGrade,
            personal_anchor_cue: q1.personalAnchorCue, keywords: q1.keywords, natural_script_en: q1.naturalScriptEn, origin: "manual",
          }),
        }, profileId);
        await refreshLists();
        if (isCurrent()) openSavedScript(saved);
      } catch (err) { showToast(`불러오기 실패: ${err.message}`, "crit"); }
    });
    mountEl.querySelector("#v4GenerateScriptBtn")?.addEventListener("click", async () => {
      const topicId = mountEl.querySelector("#v4TopicSelect")?.value || "home";
      const role = mountEl.querySelector("#v4RoleSelect")?.value || "description";
      const anchor = (mountEl.querySelector("#v4AnchorInput")?.value || "").trim();
      const kws = (mountEl.querySelector("#v4KeywordsInput")?.value || "").split(",").map((s) => s.trim()).filter(Boolean);
      const note = (mountEl.querySelector("#v4NoteInput")?.value || "").trim();
      if (!anchor || kws.length < 3 || kws.length > 5) {
        showToast("내 기억 장면 1줄과 핵심 키워드 3~5개를 입력해 주세요.", "warn");
        return;
      }
      try {
        const preview = await apiJson(`/api/v1/profile/${profileId}/scripts/preview`, {
          method: "POST",
          body: JSON.stringify({ topic_id: topicId, question_role: role, target_grade: profileTargetGrade, personal_anchor_cue: anchor, keywords: kws, custom_note: note }),
        }, profileId);
        if (preview.blocked_korean_input) {
          const chips = (preview.suggested_chips || []).map((c) => c.en).slice(0, 4).join(", ");
          showToast(`${preview.message_ko} 추천: ${chips}`, "warn", 6000);
          return;
        }
        const saved = await apiJson(`/api/v1/profile/${profileId}/scripts`, {
          method: "POST",
          body: JSON.stringify({
            title: anchor.slice(0, 48), topic_id: topicId, question_role: role, target_grade: preview.target_grade || profileTargetGrade,
            personal_anchor_cue: anchor, keywords: kws, main_point_en: preview.main_point_en || "",
            natural_script_en: preview.natural_script_en, origin: preview.origin || "manual", rag: preview.rag || null, delivery: preview.delivery || null,
          }),
        }, profileId);
        await refreshLists();
        if (isCurrent()) { openSavedScript(saved); showToast("스크립트가 저장되었습니다.", "good"); }
      } catch (err) { showToast(`생성 실패: ${err.message}`, "crit"); }
    });
  };

  const onVis = () => { if (document.visibilityState === "hidden") dispatch({ type: "VISIBILITY_HIDDEN" }); };
  const onSilentChanged = (ev) => {
    const enabled = Boolean(ev.detail?.enabled);
    if (enabled) {
      recordingGen += 1;
      stopSelfPlayback();
      if (recorder.isRecording) {
        recorder.stop().catch(() => {});
        voiceEvidence = { ...voiceEvidence, recording: false };
      }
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
    clearRestTimer();
    // P1-09: Only stop global speech if this mount still owns the active route (never interrupt a newer route)
    if (isCurrent()) stopActiveSpeech();
    if (recorder.isRecording) recorder.stop().catch(() => {});
    resetVoiceEvidence();
  };
}

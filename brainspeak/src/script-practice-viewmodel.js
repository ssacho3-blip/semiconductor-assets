// AUTO-GENERATED FROM TypeScript SSOT via scripts/compile_ts_ssot.mjs — DO NOT EDIT MANUALLY.
/**
 * Pure-Domain Step 2 7-State Infinite Practice Reducer (B-SM-01 ~ B-SM-24).
 * ZERO DOM, ZERO I/O, ZERO Timers — compiled to .js via scripts/compile_ts_ssot.mjs.
 */

import {
  MIN_CRITERION_GAP_MS,
  SPEED_CYCLE,
  canPromoteCriterionToday,
  createInitialPracticeState,
  cycleFadeLevel,
  cycleSpeed,
  isCurrentPlayback,
  isDraftValid,
  resolvePracticeBeats,
  sortScriptsByRetrievability,
  splitSentenceBeats,
} from "./script-schedule-viewmodel.js";

export {
  MIN_CRITERION_GAP_MS,
  SPEED_CYCLE,
  canPromoteCriterionToday,
  createInitialPracticeState,
  cycleFadeLevel,
  cycleSpeed,
  isCurrentPlayback,
  isDraftValid,
  resolvePracticeBeats,
  sortScriptsByRetrievability,
  splitSentenceBeats,
};

function nextBeatInScope(state                     )         {
  const total = state.script ? state.script.beats.length : 0;
  if (total === 0) return 0;
  if (state.loopSingleBeat) return state.beatIndex;
  if (state.smartReviewOnly && state.weakBeatIndices.length > 0) {
    const pos = state.weakBeatIndices.indexOf(state.beatIndex);
    return state.weakBeatIndices[(pos + 1) % state.weakBeatIndices.length];
  }
  return (state.beatIndex + 1) % total;
}

export function reducePracticeState(
  state                     ,
  event
)                                                            {
  const effects                   = [];

  switch (event.type) {
    case "OPEN_SCRIPT": {
      const script = event.script                  ;
      if (!script || !Array.isArray(script.beats) || script.beats.length === 0) {
        return { state, effects };
      }
      const nextEpoch = state.playbackEpoch + 1;
      effects.push({ type: "CANCEL_PLAYBACK", epoch: nextEpoch });
      return {
        state: {
          ...state,
          phase: "PRACTICE_LISTEN",
          script,
          beatIndex: 0,
          selectedTokenId: null,
          playbackEpoch: nextEpoch,
          playbackStatus: "IDLE",
          activePlaybackId: null,
          activePlaybackKind: null,
          fadeLevel: 0,
          smartReviewOnly: false,
          microRestRemainingSec: 0,
          microRestCompleted: false,
          recordingStatus: "IDLE",
          lastHandledEndId: null,
        },
        effects,
      };
    }

    case "SET_MODE": {
      const nextMode = event.mode                ;
      const nextEpoch = state.playbackEpoch + 1;
      if (nextMode === "SILENT") {
        effects.push({ type: "CANCEL_PLAYBACK", epoch: nextEpoch });
        if (state.recordingStatus === "RECORDING") {
          effects.push({ type: "STOP_RECORDING" });
        }
      }
      return {
        state: {
          ...state,
          mode: nextMode,
          playbackEpoch: nextEpoch,
          playbackStatus: "IDLE",
          activePlaybackId: null,
          activePlaybackKind: null,
          handsfreeActive: nextMode === "SILENT" ? false : state.handsfreeActive,
          recordingStatus: nextMode === "SILENT" ? "IDLE" : state.recordingStatus,
        },
        effects,
      };
    }

    case "PLAY_CURRENT": {
      if (state.mode === "SILENT" || !state.script) return { state, effects };
      const nextEpoch = state.playbackEpoch + 1;
      const pid = String(event.playbackId || `pb_${nextEpoch}`);
      const beatText = state.script.beats[state.beatIndex] || "";
      effects.push({ type: "CANCEL_PLAYBACK", epoch: nextEpoch });
      effects.push({
        type: "PLAY_BEAT",
        epoch: nextEpoch,
        playbackId: pid,
        beatIndex: state.beatIndex,
        text: beatText,
        rate: state.playbackRate,
      });
      return {
        state: {
          ...state,
          playbackEpoch: nextEpoch,
          playbackStatus: "PLAYING",
          activePlaybackId: pid,
          activePlaybackKind: "BEAT",
          lastHandledEndId: null,
        },
        effects,
      };
    }

    case "SELECT_WORD": {
      const nextEpoch = state.playbackEpoch + 1;
      const pid = String(event.playbackId || `wd_${nextEpoch}`);
      effects.push({ type: "CANCEL_PLAYBACK", epoch: nextEpoch });
      if (state.mode === "VOICE" && event.wordText) {
        effects.push({
          type: "PLAY_WORD",
          epoch: nextEpoch,
          playbackId: pid,
          text: String(event.wordText),
          rate: state.playbackRate,
        });
      }
      return {
        state: {
          ...state,
          selectedTokenId: String(event.tokenId || ""),
          playbackEpoch: nextEpoch,
          playbackStatus: state.mode === "VOICE" ? "PLAYING" : "IDLE",
          activePlaybackId: state.mode === "VOICE" ? pid : null,
          activePlaybackKind: state.mode === "VOICE" ? "WORD" : null,
        },
        effects,
      };
    }

    case "PLAY_ENDED": {
      const epoch = Number(event.epoch);
      const pid = String(event.playbackId || "");
      if (!isCurrentPlayback(state, epoch, pid)) {
        return { state, effects };
      }
      if (state.lastHandledEndId === pid) {
        return { state, effects };
      }
      // P1-03: Isolated WORD playback never advances the beat sequence even in loop/handsfree mode
      if (state.activePlaybackKind === "WORD" || (!state.repeatEnabled && !state.loopSingleBeat && !state.handsfreeActive)) {
        return {
          state: {
            ...state,
            playbackStatus: "IDLE",
            activePlaybackId: null,
            activePlaybackKind: null,
            lastHandledEndId: pid,
          },
          effects,
        };
      }
      const nextIdx = nextBeatInScope(state);
      const nextEpoch = state.playbackEpoch + 1;
      const nextPid = String(event.nextPlaybackId || `pb_${nextEpoch}`);
      const beatText = state.script ? state.script.beats[nextIdx] || "" : "";
      effects.push({
        type: "PLAY_BEAT",
        epoch: nextEpoch,
        playbackId: nextPid,
        beatIndex: nextIdx,
        text: beatText,
        rate: state.playbackRate,
      });
      return {
        state: {
          ...state,
          beatIndex: nextIdx,
          playbackEpoch: nextEpoch,
          playbackStatus: "PLAYING",
          activePlaybackId: nextPid,
          activePlaybackKind: "BEAT",
          lastHandledEndId: pid,
        },
        effects,
      };
    }

    case "STEP_BEAT": {
      if (!state.script) return { state, effects };
      const delta = Number(event.delta || 0);
      const maxIdx = state.script.beats.length - 1;
      const clamped = Math.max(0, Math.min(maxIdx, state.beatIndex + delta));
      const nextEpoch = state.playbackEpoch + 1;
      effects.push({ type: "CANCEL_PLAYBACK", epoch: nextEpoch });
      return {
        state: {
          ...state,
          beatIndex: clamped,
          selectedTokenId: null,
          playbackEpoch: nextEpoch,
          playbackStatus: "IDLE",
          activePlaybackId: null,
          activePlaybackKind: null,
        },
        effects,
      };
    }

    case "TOGGLE_LOOP_SINGLE":
      return { state: { ...state, loopSingleBeat: !state.loopSingleBeat }, effects };

    case "TOGGLE_PARAGRAPH_MODE":
      return { state: { ...state, paragraphMode: !state.paragraphMode }, effects };

    case "TOGGLE_SHADOWING_GAP":
      return { state: { ...state, shadowingGapEnabled: !state.shadowingGapEnabled }, effects };

    case "TOGGLE_HANDSFREE": {
      if (state.mode === "SILENT") return { state, effects };
      const active = !state.handsfreeActive;
      if (!active) {
        const nextEpoch = state.playbackEpoch + 1;
        effects.push({ type: "CANCEL_PLAYBACK", epoch: nextEpoch });
        return {
          state: {
            ...state,
            handsfreeActive: false,
            playbackEpoch: nextEpoch,
            playbackStatus: "IDLE",
            activePlaybackId: null,
            activePlaybackKind: null,
          },
          effects,
        };
      }
      // P1-02: Preserve epoch if already playing a beat; start playback with new epoch if idle with script
      if (state.playbackStatus === "PLAYING" && state.activePlaybackKind === "BEAT") {
        return { state: { ...state, handsfreeActive: true }, effects };
      }
      if (!state.script) {
        return { state: { ...state, handsfreeActive: true }, effects };
      }
      const nextEpoch = state.playbackEpoch + 1;
      const pid = String(event.playbackId || `hf_${nextEpoch}`);
      effects.push({ type: "CANCEL_PLAYBACK", epoch: nextEpoch });
      effects.push({
        type: "PLAY_BEAT",
        epoch: nextEpoch,
        playbackId: pid,
        beatIndex: state.beatIndex,
        text: state.script.beats[state.beatIndex] || "",
        rate: state.playbackRate,
      });
      return {
        state: {
          ...state,
          handsfreeActive: true,
          playbackEpoch: nextEpoch,
          playbackStatus: "PLAYING",
          activePlaybackId: pid,
          activePlaybackKind: "BEAT",
        },
        effects,
      };
    }

    case "CYCLE_SPEED":
      return { state: { ...state, playbackRate: cycleSpeed(state.playbackRate) }, effects };

    case "SET_FADE_LEVEL": {
      const lvl = Math.max(0, Math.min(3, Number(event.fadeLevel ?? cycleFadeLevel(state.fadeLevel))))             ;
      const phase                = lvl >= 2 ? "KEYWORD_BLIND" : lvl === 1 ? "CHUNK_SHADOW" : "PRACTICE_LISTEN";
      return { state: { ...state, fadeLevel: lvl, phase, selectedTokenId: null }, effects };
    }

    case "START_MICRO_REST": {
      const nextEpoch = state.playbackEpoch + 1;
      effects.push({ type: "CANCEL_PLAYBACK", epoch: nextEpoch });
      effects.push({ type: "START_MICRO_REST_TIMER" });
      return {
        state: {
          ...state,
          phase: "MICRO_REST_10S",
          microRestRemainingSec: 10,
          playbackEpoch: nextEpoch,
          playbackStatus: "IDLE",
          activePlaybackId: null,
        },
        effects,
      };
    }

    case "COMPLETE_MICRO_REST": {
      effects.push({ type: "CANCEL_MICRO_REST_TIMER" });
      return {
        state: { ...state, phase: "VOICE_CHECK", microRestRemainingSec: 0, microRestCompleted: true },
        effects,
      };
    }

    case "SKIP_MICRO_REST": {
      effects.push({ type: "CANCEL_MICRO_REST_TIMER" });
      return {
        state: { ...state, phase: "VOICE_CHECK", microRestRemainingSec: 0 },
        effects,
      };
    }

    case "RECORD_WEAK_BEATS": {
      const weak           = Array.from(
        new Set        ((event.indices || []).map((v         ) => Number(v)).filter((n        ) => Number.isFinite(n) && n >= 0))
      ).sort((a, b) => a - b);
      return { state: { ...state, weakBeatIndices: weak, phase: "LOOP_COMPLETE" }, effects };
    }

    case "START_SMART_REVIEW": {
      if (state.weakBeatIndices.length === 0) return { state, effects };
      return {
        state: {
          ...state,
          phase: "CHUNK_SHADOW",
          smartReviewOnly: true,
          beatIndex: state.weakBeatIndices[0],
        },
        effects,
      };
    }

    case "SAVE_PERSONAL_CARD": {
      const key = String(event.cardKey || "").trim().toLowerCase();
      if (!key || state.savedCardKeys.includes(key)) return { state, effects };
      effects.push({ type: "SAVE_CARD", cardKey: key });
      return { state: { ...state, savedCardKeys: [...state.savedCardKeys, key] }, effects };
    }

    case "COMPLETE_LOOP_REQUESTED": {
      const cid = String(event.completionId || "");
      if (!cid || state.pendingCompletionId === cid) return { state, effects };
      effects.push({ type: "PERSIST_COMPLETION", completionId: cid, mode: state.mode });
      return { state: { ...state, pendingCompletionId: cid }, effects };
    }

    case "COMPLETE_LOOP_PERSISTED": {
      if (event.completionId !== state.pendingCompletionId) return { state, effects };
      return {
        state: {
          ...state,
          completedLoopCount: state.completedLoopCount + 1,
          pendingCompletionId: null,
          phase: "LOOP_COMPLETE",
        },
        effects,
      };
    }

    case "VISIBILITY_HIDDEN": {
      if (state.handsfreeActive && state.mode === "VOICE") {
        return { state, effects };
      }
      const nextEpoch = state.playbackEpoch + 1;
      effects.push({ type: "CANCEL_PLAYBACK", epoch: nextEpoch });
      return {
        state: { ...state, playbackEpoch: nextEpoch, playbackStatus: "IDLE", activePlaybackId: null },
        effects,
      };
    }

    case "TAB_CHANGED": {
      const nextEpoch = state.playbackEpoch + 1;
      effects.push({ type: "CANCEL_PLAYBACK", epoch: nextEpoch });
      if (state.recordingStatus === "RECORDING") effects.push({ type: "STOP_RECORDING" });
      if (state.microRestRemainingSec > 0) effects.push({ type: "CANCEL_MICRO_REST_TIMER" });
      return {
        state: {
          ...state,
          playbackEpoch: nextEpoch,
          playbackStatus: "IDLE",
          activePlaybackId: null,
          handsfreeActive: false,
          recordingStatus: "IDLE",
          microRestRemainingSec: 0,
        },
        effects,
      };
    }

    default:
      return { state, effects };
  }
}

//# sourceURL=web/src/script-practice-viewmodel.ts

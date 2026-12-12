/**
 * AUTO-GENERATED FILE — DO NOT EDIT MANUALLY.
 * Source of Truth: brainspeak/domain/exam_state_machine.py
 * Regenerate via: python3 scripts/generate_exam_phases.py
 */

export const EXAM_PHASES = Object.freeze({
  READY: "READY",
  PLAYING_PROMPT: "PLAYING_PROMPT",
  RECORDING: "RECORDING",
  Q7_GATE: "Q7_GATE",
  COMPLETED: "COMPLETED",
});

export const ARENA_BLOCKED_PHASE = "BLOCKED";

export const VALID_EXAM_PHASES = Object.freeze(Object.values(EXAM_PHASES));

export const ALLOWED_PHASE_TRANSITIONS = Object.freeze({
  "READY": Object.freeze(["START_EXAM"]),
  "PLAYING_PROMPT": Object.freeze(["PROMPT_FINISHED"]),
  "RECORDING": Object.freeze(["ANSWER_SUBMITTED", "REQUEST_REPLAY"]),
  "Q7_GATE": Object.freeze(["GATE_DECIDED", "GATE_TIMEOUT"]),
  "COMPLETED": Object.freeze([]),
});

export const SSOT_REPLAY_WINDOW_MS = 5000;
export const SSOT_MAX_AUDIO_RETRY = 3;

export function isKnownExamPhase(phase) {
  return typeof phase === "string" && VALID_EXAM_PHASES.includes(phase);
}

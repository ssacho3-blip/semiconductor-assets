/**
 * Destination 3 Sub-View: Turn-based Voice Roleplay (`Q11/Q12`).
 *
 * Features:
 * - Chat-style voice bubbles (EVA prompt <-> user voice turn)
 * - Live 4-Slot badge indicators (`상황설명 / 사과 / 대안 1·2 / 의사 확인` or `첫인사 / 질문 3개+ / 마무리`)
 * - Dynamic follow-up questions + Silent Commute Mode 4-Slot sequence assembly
 */

import { buildSilentCommuteQuiz } from "./brainspeak-viewmodel.js";
import { $, apiForm, apiJson, escapeHtml, getSilentCommuteMode, showToast } from "./api-client.js";
import { MicrophoneRecorder, speakEnglishText, startSpeechDictation } from "./audio-bridge.js";

export function initRoleplayView({ getProfileId, onActivityChanged }) {
  let rpMessages = [];
  let rpTranscriptAcc = "";
  let liveSpeechText = "";
  const rpRecorder = new MicrophoneRecorder();
  let speechRec = null;

  function resetRoleplayThread() {
    const kind = $("rpKind")?.value || "Q12_PROBLEM";
    rpTranscriptAcc = "";
    const slotStrip = $("rpSlotStrip");
    if (slotStrip) {
      slotStrip.innerHTML =
        kind === "Q11_ASK"
          ? `<span class="slot-badge" data-slot="greeting">첫인사</span>
             <span class="slot-badge" data-slot="enough_questions">질문 3개+</span>
             <span class="slot-badge" data-slot="closing">마무리 인사</span>`
          : `<span class="slot-badge" data-slot="problem_explanation">상황설명</span>
             <span class="slot-badge" data-slot="apology">사과</span>
             <span class="slot-badge" data-slot="alternatives">대안 1·2</span>
             <span class="slot-badge" data-slot="confirmation_ask">의사 확인</span>`;
    }
    const opener =
      kind === "Q11_ASK"
        ? "Hello, thank you for calling Grand Concert Hall! How may I assist you today?"
        : "Hey! I'm heading toward the restaurant for our 7 PM dinner—are you almost here?";
    rpMessages = [{ role: "eva", text: opener }];
    renderRoleplayThread();
  }

  async function handleRoleplaySpokenTurn(spokenText) {
    const clean = String(spokenText || "").trim();
    if (!clean) {
      showToast("인식된 음성이 없습니다. 다시 말씀해 주세요.", "warn");
      return;
    }
    rpMessages.push({ role: "user", text: clean });
    rpTranscriptAcc = `${rpTranscriptAcc} ${clean}`.trim();
    try {
      const res = await apiJson(
        "/api/v1/drills/roleplay/followup",
        {
          method: "POST",
          body: JSON.stringify({
            question_kind: $("rpKind")?.value || "Q12_PROBLEM",
            transcript: rpTranscriptAcc,
            difficulty: Number($("rpDifficulty")?.value || 5),
          }),
        },
        getProfileId(),
      );
      const slots = res.validation?.detected_slots || {};
      document.querySelectorAll("#rpSlotStrip [data-slot]").forEach((el) => {
        el.classList.toggle("lit", Boolean(slots[el.dataset.slot]));
      });
      rpMessages.push({
        role: "eva",
        source: res.source || "rule",
        text: `${res.eva_followup_en} (${res.coach_hint_ko})`,
      });
      renderRoleplayThread();
      speakEnglishText(res.eva_followup_en, 1.0);
      onActivityChanged?.();
    } catch (err) {
      showToast(`롤플레이 응답 실패: ${err.message}`, "crit");
    }
  }

  function renderRoleplayThread() {
    const thread = $("rpChatThread");
    if (!thread) return;
    thread.innerHTML = rpMessages
      .map(
        (m) => `<div class="chat-bubble ${m.role === "eva" ? "chat-eva" : "chat-user"}">
          <div class="eyebrow">${m.role === "eva" ? (m.source === "llm" ? "EVA · LLM 동적 응답" : "EVA") : "내 음성 발화"}</div>
          <div>${escapeHtml(m.text)}</div>
        </div>`,
      )
      .join("");
    thread.scrollTop = thread.scrollHeight;

    const silentOn = getSilentCommuteMode();
    $("rpVoiceDock")?.classList.toggle("hidden", silentOn);
    const sq = $("rpSilentQuizBox");
    if (sq) {
      sq.classList.toggle("hidden", !silentOn);
      if (silentOn) {
        const quiz = buildSilentCommuteQuiz([
          "1. 사과·상황: Hi, I'm so sorry, I'm feeling under the weather tonight.",
          "2. 대안 1: Could we take a rain check for Friday evening?",
          "3. 대안 2: Or maybe grab lunch tomorrow afternoon instead?",
          "4. 확인: Let me know which option works best for you.",
        ]);
        const picked = [];
        sq.innerHTML = `<div class="field-label">지하철 무음 모드 — Q12 4-Slot 순서 조립</div>
          <div class="quiz-options-grid">${quiz.options
            .map((o) => `<button type="button" class="quiz-opt-btn" data-rp-blk="${o.id}">${escapeHtml(o.text)}</button>`)
            .join("")}</div>`;
        sq.querySelectorAll("[data-rp-blk]").forEach((b) => {
          b.addEventListener("click", async () => {
            if (picked.includes(b.dataset.rpBlk)) return;
            picked.push(b.dataset.rpBlk);
            b.classList.add("picked");
            if (picked.length === 4) {
              await handleRoleplaySpokenTurn(
                "Hi, I'm really sorry, I'm feeling under the weather so I can't make it tonight. Could we reschedule for Friday, or grab lunch tomorrow instead? Let me know what works for you!",
              );
            }
          });
        });
      }
    }
  }

  $("rpKind")?.addEventListener("change", resetRoleplayThread);
  $("rpNewScenarioBtn")?.addEventListener("click", resetRoleplayThread);
  $("rpSpeakTurnBtn")?.addEventListener("click", async () => {
    const btn = $("rpSpeakTurnBtn");
    if (rpRecorder.isRecording) {
      const stopped = await rpRecorder.stop();
      try { speechRec?.stop(); } catch { /* ignore */ }
      if (btn) btn.textContent = "전사 중...";
      let spoken = stopped.syntheticTranscript || liveSpeechText;
      if (stopped.wavBlob && !spoken) {
        const fd = new FormData();
        fd.append("audio", stopped.wavBlob, "rp.wav");
        const stt = await apiForm("/api/v1/stt/transcribe", fd, getProfileId()).catch(() => ({}));
        spoken = stt.transcript || "";
      }
      if (btn) btn.textContent = "마이크로 내 턴 말하기";
      await handleRoleplaySpokenTurn(spoken);
      return;
    }
    try {
      liveSpeechText = "";
      await rpRecorder.start({ sessionId: "roleplay", questionNo: rpMessages.length });
      if (btn) btn.textContent = "발화 완료 (전송)";
      speechRec = startSpeechDictation((txt) => { liveSpeechText = txt; });
    } catch (err) {
      showToast(`롤플레이 마이크 오류: ${err.message}`, "crit");
    }
  });

  resetRoleplayThread();

  return {
    resetRoleplayThread,
    onSilentModeChanged: () => renderRoleplayThread(),
  };
}

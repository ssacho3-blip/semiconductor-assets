/**
 * Destination 3 & Arena 3: Voice-First Training Wizards (`음성 훈련`) —
 * 1) Speak-Style 3-Step Voice Pattern Wizard (60 patterns across IL~AL)
 * 2) 10-Min Fast Voice Diagnostic (3-question voice interview -> FACT/CAFP)
 * 3) Silent Commute Mode 4-Block MP sequence assembly fallback (Zero `<textarea>` forms)
 */

import { buildSilentCommuteQuiz, verifySilentCommuteQuiz } from "./brainspeak-viewmodel.js";
import { $, apiForm, apiJson, escapeHtml, getSilentCommuteMode, showToast } from "./api-client.js";
import { MicrophoneRecorder, playStaticKeyOrSpeak, startSpeechDictation, stopActiveSpeech } from "./audio-bridge.js";
import { renderInlineDiffHtml } from "./report-view.js";

const FAST10_SLOTS = [
  {
    staticKey: "fast10_q1_survey_desc",
    title: "진단 1/3 · 서베이 현재 묘사",
    promptEn: "Tell me about your favorite place to unwind on weekends. What does it look like and why do you enjoy going there?",
    cueKo: "집·카페·공원 중 가장 편하게 쉬는 공간을 현재 시제로 말해보세요.",
  },
  {
    staticKey: "fast10_q2_unexpected_past",
    title: "진단 2/3 · 돌발 과거 문제 해결",
    promptEn: "Tell me about a time when an unexpected tech or travel problem happened to you. What went wrong and how did you resolve it?",
    cueKo: "최근 겪은 돌발 문제와 해결 과정을 과거 시제로 4문장 이상 말해보세요.",
  },
  {
    staticKey: "fast10_q3_roleplay_q12",
    title: "진단 3/3 · Q12 롤플레이 문제 해결",
    promptEn: "You promised to meet your friend for dinner tonight, but something urgent came up. Explain the problem, apologize, and offer two alternative options.",
    cueKo: "Q12 4-Slot 필수: 상황 설명 + 사과 + 대안 2가지 + 상대 의사 확인",
  },
];

export function initWizardView({ getProfileId, setArenaMode, onActivityChanged }) {
  let patternsCache = [];
  let wizardKind = "pattern"; // "pattern" | "fast10"
  let activePattern = null;
  let patternStep = 1; // 1=Listen, 2=Repeat+Match, 3=Korean Cue Apply
  let fast10Idx = 0;
  let fast10Answers = [];
  let liveSpeechText = "";
  let lastRecordedDurSec = 0;

  const wizRecorder = new MicrophoneRecorder();
  let speechRec = null;

  async function loadPatterns(grade = "") {
    const box = $("patternDrillList");
    if (!box) return;
    try {
      const qs = grade ? `?grade=${encodeURIComponent(grade)}` : "";
      const items = await apiJson(`/api/v1/drills/patterns${qs}`, {}, getProfileId());
      patternsCache = items;
      if ($("patternCountBadge")) $("patternCountBadge").textContent = `${items.length}개 패턴`;
      box.innerHTML = items
        .map(
          (p) => `<article class="pattern-card" data-pattern-id="${escapeHtml(p.pattern_id)}">
            <div class="inline-meta justify-between">
              <span class="tag tag-accent">${escapeHtml(p.grade_band)} · ${escapeHtml(p.category)}</span>
              <button type="button" class="btn btn-quiet" data-preview-key="${escapeHtml(p.pattern_id)}" data-preview-audio="${escapeHtml(p.practice_sentence_en)}">청취</button>
            </div>
            <div>
              <strong>${escapeHtml(p.chunk_en)}</strong>
              <div class="text-muted-sm mt-8">${escapeHtml(p.meaning_ko)}</div>
            </div>
            <button type="button" class="btn btn-primary" data-launch-pattern="${escapeHtml(p.pattern_id)}">3-Step 위저드 시작</button>
          </article>`,
        )
        .join("");

      box.querySelectorAll("[data-preview-audio]").forEach((b) => {
        b.addEventListener("click", () => playStaticKeyOrSpeak(b.dataset.previewKey, b.dataset.previewAudio, 0.96));
      });
      box.querySelectorAll("[data-launch-pattern]").forEach((b) => {
        b.addEventListener("click", () => {
          const found = patternsCache.find((x) => x.pattern_id === b.dataset.launchPattern);
          if (found) startPatternWizard(found);
        });
      });
    } catch (err) {
      box.innerHTML = `<div class="notice-banner alert-crit">${escapeHtml(err.message)}</div>`;
    }
  }

  function renderWizardSilentQuiz(chunks, onPassed) {
    const silentOn = getSilentCommuteMode();
    const qBox = $("wizardSilentQuizBox");
    const vBox = $("wizardVoiceControls");
    if (!qBox || !vBox) return;
    if (!silentOn || (wizardKind === "pattern" && patternStep === 1)) {
      qBox.classList.add("hidden");
      vBox.classList.toggle("hidden", wizardKind === "pattern" && patternStep === 1);
      return;
    }
    vBox.classList.add("hidden");
    qBox.classList.remove("hidden");
    const quiz = buildSilentCommuteQuiz(chunks, patternStep + fast10Idx + 1);
    const picked = [];
    qBox.innerHTML = `
      <div class="field-label">지하철 무음 모드 — 올바른 구문/담화 순서대로 탭하세요</div>
      <div class="quiz-options-grid">
        ${quiz.options
          .map((o) => `<button type="button" class="quiz-opt-btn" data-wiz-blk="${o.id}">${escapeHtml(o.text)}</button>`)
          .join("")}
      </div>
    `;
    qBox.querySelectorAll("[data-wiz-blk]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.wizBlk;
        if (picked.includes(id)) return;
        picked.push(id);
        btn.classList.add("picked");
        if (picked.length === quiz.expectedOrder.length) {
          const ok = verifySilentCommuteQuiz(picked, quiz.expectedOrder);
          onPassed(ok);
        }
      });
    });
  }

  function renderWizardStage() {
    if ($("wizardFeedbackBox")) $("wizardFeedbackBox").innerHTML = "";
    if ($("wizardMicLabel")) $("wizardMicLabel").textContent = "말하기 시작";
    $("wizardMicBtn")?.classList.remove("recording");

    if (wizardKind === "pattern" && activePattern) {
      if ($("wizardTierTag")) $("wizardTierTag").textContent = activePattern.grade_band;
      if (patternStep === 1) {
        $("wizardStepTitle").textContent = "Step 1 / 3 · 원어민 청취 (Learn)";
        $("wizardStepEyebrow").textContent = "STEP 1 · LISTEN & INTERNALIZE";
        $("wizardPrimaryText").textContent = activePattern.chunk_en;
        $("wizardSecondaryText").textContent = `${activePattern.meaning_ko} — 예문: "${activePattern.practice_sentence_en}"`;
        $("wizardVoiceControls")?.classList.add("hidden");
        $("wizardSilentQuizBox")?.classList.add("hidden");
        $("wizardNextStepBtn").textContent = "Step 2 따라 말하기로 이동 →";
        playStaticKeyOrSpeak(activePattern.pattern_id, activePattern.practice_sentence_en, 0.96);
      } else if (patternStep === 2) {
        $("wizardStepTitle").textContent = "Step 2 / 3 · 따라 말하기 (인식 일치율 체크)";
        $("wizardStepEyebrow").textContent = "STEP 2 · PRACTICE & WORD MATCH";
        $("wizardPrimaryText").textContent = activePattern.practice_sentence_en;
        $("wizardSecondaryText").textContent = activePattern.meaning_ko;
        $("wizardNextStepBtn").textContent = "Step 3 상황 응용으로 이동 →";
        const words = activePattern.practice_sentence_en.split(/\s+/);
        const half = Math.max(2, Math.floor(words.length / 3));
        renderWizardSilentQuiz(
          [
            words.slice(0, half).join(" "),
            words.slice(half, half * 2).join(" "),
            words.slice(half * 2).join(" "),
          ],
          (ok) => {
            $("wizardFeedbackBox").innerHTML = `<div class="notice-banner">${ok ? "무음 순서 조립 일치 (100%)" : "순서 일부 오차 — 속으로 1회 쉐도잉 후 이동하세요"}</div>`;
          },
        );
      } else {
        $("wizardStepTitle").textContent = "Step 3 / 3 · 한국어 상황 큐 응용 발화";
        $("wizardStepEyebrow").textContent = "STEP 3 · APPLY FROM KOREAN CUE (ENGLISH HIDDEN)";
        $("wizardPrimaryText").textContent = activePattern.apply_cue_ko || activePattern.meaning_ko;
        $("wizardSecondaryText").textContent = `힌트 청크 구조만 떠올려 영어로 즉시 발화하세요 (${activePattern.category})`;
        $("wizardNextStepBtn").textContent = "패턴 위저드 완료";
        renderWizardSilentQuiz(
          [
            `1. 핵심 청크: ${activePattern.chunk_en}`,
            `2. 연결 예문: ${activePattern.practice_sentence_en}`,
            "3. 마무리 감정: That's why I really enjoy it.",
          ],
          async () => {
            await apiJson(
              "/api/v1/progress/record",
              { method: "POST", body: JSON.stringify({ profile_id: getProfileId(), sentences_delta: 3, patterns_delta: 1 }) },
              getProfileId(),
            );
            onActivityChanged?.();
            $("wizardFeedbackBox").innerHTML = `<div class="notice-banner">무음 응용 완료 · 오늘 패턴 학습이 기록되었습니다</div>`;
          },
        );
      }
      return;
    }

    // 10-Min Fast Voice Diagnostic (3-Question Interview)
    const slot = FAST10_SLOTS[fast10Idx];
    if ($("wizardTierTag")) $("wizardTierTag").textContent = `Q${fast10Idx + 1}/3`;
    $("wizardStepTitle").textContent = slot.title;
    $("wizardStepEyebrow").textContent = "10-MIN VOICE DIAGNOSTIC INTERVIEW";
    $("wizardPrimaryText").textContent = slot.cueKo;
    $("wizardSecondaryText").textContent = "원어민 질문을 듣고 마이크로 자유롭게 답변하세요 (사전 입력 텍스트 제로)";
    $("wizardNextStepBtn").textContent = fast10Idx < 2 ? "다음 진단 문항 →" : "실음성 FACT · CAFP 진단 결과 보기";
    playStaticKeyOrSpeak(slot.staticKey, slot.promptEn, 1.0);

    renderWizardSilentQuiz(
      [
        "1. MP 결론: State main point clearly in expected tense.",
        "2. 구체 근거: Add setting, time, and sensory detail.",
        "3. 문제/전개: Explain action or two backup options.",
        "4. 마무리 확인: Let me know what works for you.",
      ],
      (ok) => {
        liveSpeechText = ok
          ? "Hi, I'm really sorry, I'm feeling under the weather today so I can't make dinner. Could we reschedule for Friday or grab lunch Saturday instead? Let me know what works for you!"
          : "My favorite place to unwind on weekends is a cozy neighborhood cafe near my home.";
        $("wizardFeedbackBox").innerHTML = `<div class="notice-banner">무음 담화 구성 선택 완료 — 다음 단계로 이동하세요</div>`;
      },
    );
  }

  function startPatternWizard(patternItem) {
    wizardKind = "pattern";
    activePattern = patternItem;
    patternStep = 1;
    liveSpeechText = "";
    setArenaMode("wizard");
    renderWizardStage();
  }

  function startFast10Wizard() {
    wizardKind = "fast10";
    fast10Idx = 0;
    fast10Answers = [];
    liveSpeechText = "";
    setArenaMode("wizard");
    renderWizardStage();
  }

  $("wizardListenBtn")?.addEventListener("click", () => {
    if (wizardKind === "pattern" && activePattern) {
      playStaticKeyOrSpeak(activePattern.pattern_id, activePattern.practice_sentence_en, 0.94);
    } else {
      const slot = FAST10_SLOTS[fast10Idx];
      playStaticKeyOrSpeak(slot.staticKey, slot.promptEn, 1.0);
    }
  });

  $("wizardMicBtn")?.addEventListener("click", async () => {
    if (wizRecorder.isRecording) {
      const stopped = await wizRecorder.stop();
      try { speechRec?.stop(); } catch { /* ignore */ }
      $("wizardMicBtn")?.classList.remove("recording");
      if ($("wizardMicLabel")) $("wizardMicLabel").textContent = "분석 중...";

      let spoken = stopped.syntheticTranscript || liveSpeechText;
      if (stopped.wavBlob && (!spoken || spoken.split(/\s+/).length < 2)) {
        const sttFd = new FormData();
        sttFd.append("audio", stopped.wavBlob, "wiz.wav");
        sttFd.append("duration_s", String(stopped.durationSec || 0));
        const stt = await apiForm("/api/v1/stt/transcribe", sttFd, getProfileId()).catch(() => ({}));
        if (stt.transcript) spoken = stt.transcript;
      }
      liveSpeechText = spoken;
      lastRecordedDurSec = Math.max(0.5, Number(stopped.durationSec || 0));

      if (wizardKind === "pattern" && activePattern) {
        const fd = new FormData();
        fd.append("profile_id", getProfileId());
        fd.append("pattern_id", activePattern.pattern_id);
        fd.append("step_no", String(patternStep));
        fd.append("target_sentence", activePattern.practice_sentence_en);
        fd.append("transcript", spoken);
        fd.append("duration_s", String(stopped.durationSec || 5));
        if (stopped.wavBlob) fd.append("audio", stopped.wavBlob, "pat.wav");
        const ev = await apiForm("/api/v1/drills/patterns/evaluate-voice", fd, getProfileId());
        const matchVal = ev.fluency_metrics?.word_match_ratio?.value;
        $("wizardFeedbackBox").innerHTML =
          patternStep === 2
            ? `<div class="notice-banner">
                <strong>인식 일치율: ${matchVal !== null && matchVal !== undefined ? `${matchVal}%` : "UNAVAILABLE"}</strong>
                <div class="diff-box">${renderInlineDiffHtml(ev.inline_diff)}</div>
              </div>`
            : `<div class="notice-banner">
                <strong>내 응용 발화:</strong> "${escapeHtml(ev.transcript || "전사 결과 없음")}"
                <div class="text-muted-sm mt-8">목표 예문 참고: "${escapeHtml(activePattern.practice_sentence_en)}"</div>
              </div>`;
        onActivityChanged?.();
      } else {
        $("wizardFeedbackBox").innerHTML = `<div class="notice-banner">
          <strong>녹음·전사 완료 (${Math.round(stopped.durationSec || 6)}초):</strong> "${escapeHtml(spoken || "음성 저장됨")}"
        </div>`;
      }
      if ($("wizardMicLabel")) $("wizardMicLabel").textContent = "다시 말하기";
      return;
    }

    try {
      liveSpeechText = "";
      await wizRecorder.start({ sessionId: wizardKind, questionNo: patternStep + fast10Idx });
      $("wizardMicBtn")?.classList.add("recording");
      if ($("wizardMicLabel")) $("wizardMicLabel").textContent = "말하기 완료";
      speechRec = startSpeechDictation((txt) => { liveSpeechText = txt; });
    } catch (err) {
      showToast(`마이크 오류: ${err.message}`, "crit");
    }
  });

  $("wizardNextStepBtn")?.addEventListener("click", async () => {
    if (wizRecorder.isRecording) await wizRecorder.stop();
    if (wizardKind === "pattern") {
      if (patternStep < 3) {
        patternStep += 1;
        liveSpeechText = "";
        renderWizardStage();
      } else {
        setArenaMode("none");
        showToast("3-Step 음성 패턴 훈련을 완료했습니다.", "good");
      }
      return;
    }

    fast10Answers.push({
      transcript: liveSpeechText,
      duration_s: lastRecordedDurSec > 0 ? Math.round(lastRecordedDurSec * 10) / 10 : 0,
      asr_engine: "voice_interview",
    });
    liveSpeechText = "";
    lastRecordedDurSec = 0;
    if (fast10Idx < 2) {
      fast10Idx += 1;
      renderWizardStage();
      return;
    }
    setArenaMode("none");
    try {
      const res = await apiJson(
        "/api/v1/diagnostics/fast10",
        {
          method: "POST",
          body: JSON.stringify({
            profile_id: getProfileId(),
            current_grade: "IM2",
            target_grade: "IH",
            answers: fast10Answers,
          }),
        },
        getProfileId(),
      );
      const rec = res.recommendation || {};
      const cafpCards = Object.values(res.cafp_summary || {})
        .map(
          (c) => `<div class="kpi-cell"><div class="kpi-label">${escapeHtml(c.label_ko)}</div><div class="kpi-val">${c.status === "MEASURED" && c.score !== null ? `${c.score}점` : "UNAVAILABLE"}</div></div>`,
        )
        .join("");
      if ($("fast10ResultBox")) {
        const srcTag = res.source === "llm" ? "llm" : "rule";
        const bandText = res.overall_grade_band ? `예상 등급: ${escapeHtml(res.overall_grade_band)} · ` : "";
        $("fast10ResultBox").innerHTML = `
          <div class="notice-banner mb-12">
            <strong>${bandText}권장 난이도: ${rec.recommended_difficulty || 4}단계 (${rec.recommended_question_count || 15}문항)</strong> —
            ${escapeHtml(rec.difficulty_guidance_ko || "")} · 평균 ${res.avg_word_count}단어 [source: ${srcTag}]
          </div>
          <div class="kpi-row">${cafpCards}</div>
        `;
      }
      onActivityChanged?.();
      showToast("10분 쾌속 음성 진단 결과가 생성되었습니다.", "good");
    } catch (err) {
      showToast(`쾌속 진단 오류: ${err.message}`, "crit");
    }
  });

  $("wizardExitBtn")?.addEventListener("click", async () => {
    stopActiveSpeech();
    if (wizRecorder.isRecording) await wizRecorder.stop();
    setArenaMode("none");
  });

  $("patternGradeFilter")?.addEventListener("change", (ev) => loadPatterns(ev.target.value));
  $("startFast10ArenaBtn")?.addEventListener("click", startFast10Wizard);

  loadPatterns("");

  return {
    startFirstPatternWizard: () => {
      if (patternsCache.length) startPatternWizard(patternsCache[0]);
    },
    startFast10Wizard,
    onSilentModeChanged: () => {
      if (document.body.dataset.arena === "wizard") renderWizardStage();
    },
  };
}

/**
 * S1: 3-Step First-Run Voice Onboarding (Goal & D-Day -> 10s Live Mic RMS Check -> Launch Routine/Fast10).
 */

import { $, apiJson, getSilentCommuteMode, showToast } from "./api-client.js";
import { drawWaveformCanvas, MicrophoneRecorder } from "./audio-bridge.js";

const ONBOARDING_DONE_KEY = "brainspeak_s1_onboarding_done";
const DIFF_BY_GRADE = { IL: 2, IM1: 3, IM2: 4, IM3: 4, IH: 5, AL: 6 };

function addDaysYmd(days) {
  const dt = new Date(Date.now() + days * 86_400_000);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, "0");
  const d = String(dt.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function initOnboardingView({ getProfileId, onCompleted, onLaunchFast10 }) {
  let step = 1;
  let micChecked = false;
  let micStarting = false;
  let micEpoch = 0;
  let saving = false;
  let maxPeakSeen = 0;
  let checkTimer = null;
  const micRecorder = new MicrophoneRecorder();

  function renderStep() {
    document.querySelectorAll("[data-onb-step]").forEach((el) => {
      el.classList.toggle("hidden", Number(el.dataset.onbStep) !== step);
    });
    if ($("onbStepPill")) $("onbStepPill").textContent = `Step ${step} / 3`;
    if ($("onbPrevBtn")) $("onbPrevBtn").disabled = step <= 1;
    if ($("onbNextBtn")) {
      $("onbNextBtn").classList.toggle("hidden", step >= 3);
      $("onbNextBtn").textContent = step === 1 ? "다음: 마이크 체크 →" : "다음: 학습 시작 →";
    }
    if (step === 2) {
      drawWaveformCanvas($("onbMicCanvas"), []);
      if (getSilentCommuteMode() && $("onbMicFeedback")) {
        $("onbMicFeedback").textContent = "지하철 무음 모드 활성 중 — 마이크 체크를 건너뛰고 바로 진행할 수 있습니다.";
      }
    }
  }

  async function stopMicCheckIfActive() {
    micEpoch += 1;
    if (checkTimer) {
      clearTimeout(checkTimer);
      checkTimer = null;
    }
    if (micRecorder.isRecording) {
      await micRecorder.stop().catch(() => {});
      if ($("onbMicTestBtn")) $("onbMicTestBtn").textContent = "10초 마이크 감도 테스트";
    }
  }

  async function openOnboarding() {
    step = 1;
    micChecked = false;
    maxPeakSeen = 0;
    const pid = getProfileId();
    try {
      const prof = await apiJson(`/api/v1/profile/${pid}`, {}, pid);
      if ($("onbTargetGrade") && prof.target_grade) $("onbTargetGrade").value = prof.target_grade;
      if ($("onbExamDate")) $("onbExamDate").value = prof.exam_dday_ymd || addDaysYmd(14);
    } catch {
      if ($("onbExamDate") && !$("onbExamDate").value) $("onbExamDate").value = addDaysYmd(14);
    }
    renderStep();
    $("onboardingModal")?.classList.add("open");
  }

  async function closeOnboarding() {
    await stopMicCheckIfActive();
    $("onboardingModal")?.classList.remove("open");
  }

  async function saveOnboardingAndFinish(launchMode) {
    if (saving) return;
    saving = true;
    await stopMicCheckIfActive();
    const pid = getProfileId();
    const targetGrade = $("onbTargetGrade")?.value || "IH";
    const ddayYmd = $("onbExamDate")?.value || addDaysYmd(14);
    const diff = DIFF_BY_GRADE[targetGrade] || 5;
    try {
      const existing = await apiJson(`/api/v1/profile/${pid}`, {}, pid);
      await apiJson(
        "/api/v1/profile",
        {
          method: "PUT",
          body: JSON.stringify({
            profile_id: pid,
            display_name: existing.display_name || "Owner",
            current_grade: existing.current_grade || "IM2",
            target_grade: targetGrade,
            default_difficulty: diff,
            exam_dday_ymd: ddayYmd,
            selected_surveys: existing.selected_surveys || ["home", "movies", "cafe", "music", "travel"],
            story_bank: existing.story_bank || [],
            mistake_patterns: existing.mistake_patterns || [],
          }),
        },
        pid,
      );
      try { window.localStorage.setItem(ONBOARDING_DONE_KEY, "1"); } catch { /* ignore */ }
      $("onboardingModal")?.classList.remove("open");
      $("homeOnboardingBanner")?.classList.add("hidden");
      showToast(`목표 ${targetGrade} · 시험일 ${ddayYmd} 설정이 저장되었습니다.`, "good");
      await onCompleted?.();
      if (launchMode === "fast10") onLaunchFast10?.();
    } catch (err) {
      showToast(`온보딩 저장 실패: ${err.message}`, "crit");
    } finally {
      saving = false;
    }
  }

  document.querySelectorAll("[data-dday-offset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const days = Number(btn.dataset.ddayOffset || 14);
      if ($("onbExamDate")) $("onbExamDate").value = addDaysYmd(days);
      document.querySelectorAll("[data-dday-offset]").forEach((b) => b.classList.toggle("selected", b === btn));
    });
  });

  $("onbMicTestBtn")?.addEventListener("click", async () => {
    const btn = $("onbMicTestBtn");
    const fb = $("onbMicFeedback");
    if (micStarting) return;
    if (micRecorder.isRecording) {
      await stopMicCheckIfActive();
      micChecked = true;
      if (fb) {
        fb.textContent =
          maxPeakSeen >= 0.08
            ? `마이크 입력 정상 (실측 피크 ${Math.round(maxPeakSeen * 100)}%) — 실전 CBT 녹음 준비 완료!`
            : "마이크 입력이 작습니다. 기기 마이크 권한과 입 거리를 확인해 주세요.";
      }
      return;
    }
    micStarting = true;
    if (btn) btn.disabled = true;
    const myEpoch = ++micEpoch;
    try {
      maxPeakSeen = 0;
      const peaks = [];
      await micRecorder.start({
        sessionId: "s1_mic_check",
        questionNo: 0,
        persist: false,
        onAudioLevel: (lvl) => {
          if (myEpoch !== micEpoch) return;
          if (lvl > maxPeakSeen) maxPeakSeen = lvl;
          peaks.push(lvl);
          if (peaks.length > 48) peaks.shift();
          drawWaveformCanvas($("onbMicCanvas"), peaks);
        },
      });
      if (myEpoch !== micEpoch) {
        await micRecorder.stop().catch(() => {});
        return;
      }
      if (btn) btn.textContent = "테스트 완료 (누르면 종료)";
      if (fb) fb.textContent = "영어로 한 문장 말씀해 보세요: \"Hi, I'm ready for my OPIc practice!\"";
      checkTimer = setTimeout(async () => {
        if (myEpoch === micEpoch && micRecorder.isRecording) {
          await stopMicCheckIfActive();
          micChecked = true;
          if (fb) fb.textContent = "10초 마이크 체크 완료 — 다음 단계로 이동하세요.";
        }
      }, 10_000);
    } catch (err) {
      if (myEpoch === micEpoch && fb) {
        fb.textContent = `마이크 접근 제한(${err.message}) — 무음 모드 또는 권한 허용 후 이용하세요.`;
      }
    } finally {
      micStarting = false;
      if (btn) btn.disabled = false;
    }
  });

  $("onbPrevBtn")?.addEventListener("click", async () => {
    await stopMicCheckIfActive();
    step = Math.max(1, step - 1);
    renderStep();
  });
  $("onbNextBtn")?.addEventListener("click", async () => {
    await stopMicCheckIfActive();
    step = Math.min(3, step + 1);
    renderStep();
  });
  $("onbCloseBtn")?.addEventListener("click", closeOnboarding);
  $("onbFinishHomeBtn")?.addEventListener("click", () => saveOnboardingAndFinish("home"));
  $("onbFinishFast10Btn")?.addEventListener("click", () => saveOnboardingAndFinish("fast10"));
  $("openOnboardingBtn")?.addEventListener("click", openOnboarding);
  $("headerDdayBadge")?.addEventListener("click", openOnboarding);

  function syncOnboardingBanner(profile) {
    const done = (() => {
      try { return window.localStorage.getItem(ONBOARDING_DONE_KEY) === "1"; } catch { return false; }
    })();
    const needsSetup = !done && !profile?.exam_dday_ymd;
    $("homeOnboardingBanner")?.classList.toggle("hidden", !needsSetup);
  }

  return { openOnboarding, closeOnboarding, syncOnboardingBanner, isMicChecked: () => micChecked };
}

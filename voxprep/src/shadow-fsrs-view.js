/**
 * Tab 3 (Dual Waveform Shadowing) + Tab 4 (BrainDeck FSRS-5 3s Voice Check, Profile/Story Bank, Notices & Server URL).
 */

import {
  evaluateVoiceRecallMatch,
  formatOptionalMetric,
  summarizeDueCards,
} from "./voxprep-viewmodel.js";
import { $, apiForm, apiJson, escapeHtml, getApiBaseUrl, setApiBaseUrl, showToast } from "./api-client.js";
import {
  MicrophoneRecorder,
  drawDualShadowCanvas,
  playAudioUrlOrSpeak,
  speakEnglishText,
} from "./audio-bridge.js";

export function initShadowAndFsrsView({ getProfileId, onActivityChanged }) {
  let lastShadowData = null;
  let currentProfile = null;
  const shadowRec = new MicrophoneRecorder();

  async function refreshFsrsCards() {
    try {
      const cards = await apiJson(`/api/v1/cards/${getProfileId()}`, {}, getProfileId());
      const summary = summarizeDueCards(cards, Date.now());
      $("fsrsCountBadge").textContent = `전체 ${summary.total}장 · 오늘 복습 ${summary.dueNow}장`;
      const list = $("fsrsCardList");
      if (!cards.length) {
        list.innerHTML = `<p class="text-muted-sm">등록된 표현 카드가 없습니다.</p>`;
        return;
      }
      list.innerHTML = cards
        .map(
          (c) => `
        <div class="fsrs-item" data-card-id="${escapeHtml(c.card_id)}">
          <div class="card-head m-0">
            <div class="fsrs-expr">${escapeHtml(c.expression)}</div>
            <span class="tag">${escapeHtml(c.phase)} · reps=${c.reps} · S=${Number(c.stability).toFixed(1)}d</span>
          </div>
          <div class="fsrs-meaning">${escapeHtml(c.meaning_ko)}</div>
          <div class="fsrs-ex">"${escapeHtml(c.example_en)}"</div>
          <div class="rating-row">
            <button type="button" class="btn" data-voice-check="${escapeHtml(c.card_id)}" data-expr="${escapeHtml(c.expression)}">3초 음성 인출 체크</button>
            <button type="button" class="btn btn-danger" data-rate="1">Again (1)</button>
            <button type="button" class="btn" data-rate="2">Hard (2)</button>
            <button type="button" class="btn btn-good" data-rate="3">Good (3)</button>
            <button type="button" class="btn btn-primary" data-rate="4">Easy (4)</button>
          </div>
          <div class="text-muted-sm mt-8" data-voice-result="${escapeHtml(c.card_id)}"></div>
        </div>`,
        )
        .join("");

      list.querySelectorAll("[data-rate]").forEach((btn) => {
        btn.addEventListener("click", async () => {
          const item = btn.closest(".fsrs-item");
          const cardId = item.dataset.cardId;
          const rating = Number(btn.dataset.rate);
          try {
            const res = await apiJson(
              `/api/v1/cards/${cardId}/review`,
              { method: "POST", body: JSON.stringify({ rating }) },
              getProfileId(),
            );
            const resultBox = item.querySelector(`[data-voice-result="${cardId}"]`);
            if (resultBox) {
              resultBox.textContent = `다음 복습: ${res.scheduled_label} (${res.leech_severity !== "none" ? `Leech: ${res.leech_severity}` : "정상 정착"})`;
            }
            await refreshFsrsCards();
            onActivityChanged?.();
          } catch (err) {
            showToast(`복습 기록 실패: ${err.message}`, "crit");
          }
        });
      });

      list.querySelectorAll("[data-voice-check]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const cardId = btn.dataset.voiceCheck;
          const expected = btn.dataset.expr;
          const out = list.querySelector(`[data-voice-result="${cardId}"]`);
          const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
          if (!SpeechRec) {
            const typed = window.prompt(`3초 인출 테스트 — 표현을 입력하거나 소리내어 말해보세요:\n${expected}`, "");
            if (typed !== null && out) {
              const ev = evaluateVoiceRecallMatch(expected, typed);
              out.textContent = ev.matched
                ? `인출 성공 (${Math.round(ev.overlapRatio * 100)}%) → Good(3) 권장`
                : `인출 미달 (${Math.round(ev.overlapRatio * 100)}%) → Again(1) 권장`;
            }
            return;
          }
          const rec = new SpeechRec();
          rec.lang = "en-US";
          rec.interimResults = false;
          if (out) out.textContent = "3초 내 영어로 발화하세요...";
          const stopper = setTimeout(() => { try { rec.stop(); } catch { /* ignore */ } }, 3500);
          rec.onresult = (ev) => {
            clearTimeout(stopper);
            const spoken = ev.results[0]?.[0]?.transcript || "";
            const res = evaluateVoiceRecallMatch(expected, spoken);
            if (out) {
              out.textContent = `인식: "${spoken}" · 일치율 ${Math.round(res.overlapRatio * 100)}% → ${res.matched ? "Good(3) 권장" : "Again(1) 권장"}`;
            }
          };
          rec.start();
        });
      });
    } catch (err) {
      $("fsrsCardList").innerHTML = `<div class="rewrite-box alert-crit">${escapeHtml(err.message)}</div>`;
    }
  }

  async function refreshProfile() {
    try {
      const prof = await apiJson(`/api/v1/profile/${getProfileId()}`, {}, getProfileId());
      currentProfile = prof;
      if ($("profDisplayName")) $("profDisplayName").value = prof.display_name || "";
      if ($("profCurrentGrade")) $("profCurrentGrade").value = prof.current_grade || "IM2";
      if ($("profTargetGrade")) $("profTargetGrade").value = prof.target_grade || "IH";
      if ($("profDefaultDiff")) $("profDefaultDiff").value = String(prof.default_difficulty || 5);
      if ($("apiBaseInput")) $("apiBaseInput").value = getApiBaseUrl();

      const stories = (prof.story_bank || [])
        .map(
          (s) =>
            `<div class="skeleton-tile"><div class="tile-k">${escapeHtml(s.topic || "general")}</div><div class="tile-v"><strong>${escapeHtml(s.title)}</strong><br/><span class="text-muted-sm">${escapeHtml((s.keywords || []).join(", "))}</span></div></div>`,
        )
        .join("");

      $("profileSummaryBody").innerHTML = `
        <div class="kpi-row">
          <div class="kpi-cell"><div class="kpi-label">현재 → 목표</div><div class="kpi-val">${escapeHtml(prof.current_grade)} → ${escapeHtml(prof.target_grade)}</div></div>
          <div class="kpi-cell"><div class="kpi-label">기본 난이도</div><div class="kpi-val">${prof.default_difficulty}-${prof.default_difficulty}</div></div>
          <div class="kpi-cell"><div class="kpi-label">스토리 뱅크</div><div class="kpi-val">${(prof.story_bank || []).length}개</div></div>
        </div>
        <div class="text-xs-bold mb-8">Personal Story Bank (${(prof.story_bank || []).length}건)</div>
        <div class="skeleton-grid">${stories}</div>
      `;
    } catch (err) {
      $("profileSummaryBody").innerHTML = `<div class="rewrite-box alert-crit">${escapeHtml(err.message)}</div>`;
    }
  }

  // Tab 3: Shadowing Studio
  $("prepareShadowBtn")?.addEventListener("click", async () => {
    try {
      const text = $("shadowTextInput").value.trim();
      const speedRate = $("shadowSpeed").value;
      lastShadowData = await apiJson(
        "/api/v1/drills/shadowing",
        { method: "POST", body: JSON.stringify({ text, speed_rate: speedRate }) },
        getProfileId(),
      );
      const html = (lastShadowData.stress_tokens || [])
        .map((t) => `<span class="stress-word ${t.stressed ? "stressed" : ""}">${escapeHtml(t.word)}</span>`)
        .join("");
      $("shadowStressOutput").innerHTML = `
        <div class="stress-line">${html}</div>
        <div class="text-muted-sm mt-8">엔진: ${escapeHtml(lastShadowData.tts?.mode || "browser_speech_synthesis")}</div>
      `;
      drawDualShadowCanvas($("shadowDualCanvas"), lastShadowData.reference_peaks || [], []);
    } catch (err) {
      $("shadowStressOutput").innerHTML = `<div class="rewrite-box alert-crit">${escapeHtml(err.message)}</div>`;
    }
  });

  $("playShadowBtn")?.addEventListener("click", () => {
    const text = $("shadowTextInput").value.trim();
    const rateMap = { "-15%": 0.85, "+0%": 1.0, "+15%": 1.15 };
    playAudioUrlOrSpeak(lastShadowData?.audio_url, text, rateMap[$("shadowSpeed").value] || 1.0);
  });

  $("recordShadowBtn")?.addEventListener("click", async () => {
    if (shadowRec.isRecording) {
      const res = shadowRec.stop();
      $("recordShadowBtn").textContent = "내 음성 녹음 · 비교";
      if (!res.wavBlob) return;
      const fd = new FormData();
      fd.append("text", $("shadowTextInput").value.trim());
      fd.append("audio", res.wavBlob, "shadow.wav");
      try {
        const cmp = await apiForm("/api/v1/drills/shadowing/compare", fd, getProfileId());
        drawDualShadowCanvas($("shadowDualCanvas"), cmp.reference_peaks || [], cmp.user_peaks || []);
        $("shadowCompareResult").innerHTML = `
          <div class="kpi-row">
            <div class="kpi-cell"><div class="kpi-label">리듬 유사도 (참고 지표)</div><div class="kpi-val">${formatOptionalMetric(cmp.rhythm_similarity_pct, "%")}</div></div>
            <div class="kpi-cell"><div class="kpi-label">음량 (RMS)</div><div class="kpi-val">${formatOptionalMetric(cmp.acoustic?.rms_dbfs, " dB")}</div></div>
            <div class="kpi-cell"><div class="kpi-label">피치 변동 (F0 SD)</div><div class="kpi-val">${formatOptionalMetric(cmp.acoustic?.f0_semitone_sd, " st")}</div></div>
            <div class="kpi-cell"><div class="kpi-label">말끝 감쇠</div><div class="kpi-val">${formatOptionalMetric(cmp.acoustic?.tail_drop_db, " dB")}</div></div>
          </div>
        `;
      } catch (err) {
        $("shadowCompareResult").innerHTML = `<div class="rewrite-box alert-crit">${escapeHtml(err.message)}</div>`;
      }
      return;
    }
    try {
      await shadowRec.start();
      $("recordShadowBtn").textContent = "쉐도잉 녹음 중지 · 비교";
    } catch (err) {
      showToast(`쉐도잉 마이크 오류: ${err.message}`, "crit");
    }
  });

  // Tab 4: Add FSRS Card + Save Profile/Story + Notices + Server URL
  $("addCardBtn")?.addEventListener("click", async () => {
    const expression = $("newCardExpr").value.trim();
    const meaning_ko = $("newCardMeaning").value.trim();
    const example_en = $("newCardExample").value.trim();
    if (!expression || !meaning_ko) return;
    try {
      await apiJson(
        "/api/v1/cards",
        { method: "POST", body: JSON.stringify({ profile_id: getProfileId(), expression, meaning_ko, example_en }) },
        getProfileId(),
      );
      $("newCardExpr").value = "";
      $("newCardMeaning").value = "";
      $("newCardExample").value = "";
      showToast("새 FSRS-5 표현 카드가 저장되었습니다.", "good");
      await refreshFsrsCards();
      onActivityChanged?.();
    } catch (err) {
      showToast(`카드 등록 실패: ${err.message}`, "crit");
    }
  });

  $("saveProfileBtn")?.addEventListener("click", async () => {
    try {
      if (!currentProfile) await refreshProfile();
      const stories = [...(currentProfile?.story_bank || [])];
      const stTitle = $("newStoryTitle").value.trim();
      const stTopic = $("newStoryTopic").value.trim() || "general";
      const stKeywords = $("newStoryKeywords").value.split(",").map((s) => s.trim()).filter(Boolean);
      if (stTitle) {
        stories.push({ title: stTitle, topic: stTopic, keywords: stKeywords });
      }
      const payload = {
        profile_id: getProfileId(),
        display_name: $("profDisplayName").value.trim() || currentProfile?.display_name || "Owner",
        current_grade: $("profCurrentGrade").value,
        target_grade: $("profTargetGrade").value,
        default_difficulty: Number($("profDefaultDiff").value),
        selected_surveys: currentProfile?.selected_surveys || ["home", "movies", "cafe", "music", "travel"],
        story_bank: stories,
        mistake_patterns: currentProfile?.mistake_patterns || [],
      };
      await apiJson("/api/v1/profile", { method: "PUT", body: JSON.stringify(payload) }, getProfileId());
      $("newStoryTitle").value = "";
      $("newStoryTopic").value = "";
      $("newStoryKeywords").value = "";
      $("profileSaveStatus").classList.remove("hidden");
      $("profileSaveStatus").textContent = "프로파일과 Personal Story Bank가 SQLite에 저장되었습니다.";
      showToast("프로파일과 Personal Story Bank가 저장되었습니다.", "good");
      await refreshProfile();
    } catch (err) {
      showToast(`프로파일 저장 실패: ${err.message}`, "crit");
    }
  });

  $("saveApiBaseBtn")?.addEventListener("click", () => {
    try {
      const saved = setApiBaseUrl($("apiBaseInput").value);
      $("apiBaseStatus").textContent = saved ? `저장됨: ${saved} (새로고침 시 반영)` : "기본 로컬 origin 사용";
      showToast(saved ? `서버 주소가 저장되었습니다: ${saved}` : "기본 로컬 서버 주소를 사용합니다.", "good");
    } catch (err) {
      $("apiBaseStatus").textContent = err.message;
      showToast(err.message, "crit");
    }
  });

  $("openNoticesBtn")?.addEventListener("click", async () => {
    $("noticesModal").classList.add("open");
    try {
      const data = await apiJson("/api/v1/notices", {}, getProfileId());
      $("noticesContent").textContent = data.content || "";
    } catch {
      $("noticesContent").textContent = "VoxPrep Clean-Room & Open-Source Notices (오프라인 내장 모드)";
    }
  });
  $("closeNoticesBtn")?.addEventListener("click", () => $("noticesModal").classList.remove("open"));

  return { refreshFsrsCards, refreshProfile };
}

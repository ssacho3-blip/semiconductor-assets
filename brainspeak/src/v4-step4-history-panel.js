/**
 * V5.2 Step 4 Launch & Past Mock Exam History Panel.
 * Keeps v4-step4-view.js well below the 450-LOC gate while exposing past session reports
 * (`GET /api/v1/sessions/{profile_id}`) and resume/history review.
 */

import { escapeHtml, showToast } from "./api-client.js";
import { MicrophoneRecorder } from "./audio-bridge.js";
import { formatTopicLabelKo } from "./v4-app-viewmodel.js";

function formatSessionDate(ms) {
  const n = Number(ms || 0);
  if (!n) return "";
  try {
    const d = new Date(n);
    return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  } catch {
    return "";
  }
}

export function renderStep4LaunchPanel(
  mountEl,
  {
    difficulty,
    selectedSurveys,
    silentOn,
    historySessions = [],
    historyLoading = false,
    onEditSurvey,
    onDisableSilent,
    onDifficultyChange,
    onStartMock,
    onOpenHistoryReport,
  }
) {
  const safeHist = Array.isArray(historySessions) ? historySessions.slice(0, 8) : [];
  mountEl.innerHTML = `
    <section class="v4-card">
      <h2>실전 모의고사</h2>
      <p class="muted">실전 전체 40분 타이머 · 블라인드 청취 기본 · 5초 내 1회 재청취</p>
      <div class="row-wrap">
        <span class="badge badge-accent">적용 서베이 ${selectedSurveys.length}개</span>
        <span class="muted">${escapeHtml(selectedSurveys.slice(0, 5).map(formatTopicLabelKo).join(" · "))}${selectedSurveys.length > 5 ? ` 외 ${selectedSurveys.length - 5}개` : ""}</span>
        <button type="button" id="v4MockEditSurveyBtn" class="btn">서베이 변경</button>
      </div>
      ${
        silentOn
          ? `<div class="deduction-box mt-8">
              <p>무음 모드가 켜져 있어 모의고사 마이크 녹음이 차단됩니다.</p>
              <button type="button" id="v4DisableSilentBtn" class="btn btn-warn">음성 모드로 전환</button>
            </div>`
          : ""
      }
      <div class="field-row mt-8">
        <label for="v4DiffSelect">난이도</label>
        <select id="v4DiffSelect">
          <option value="1" ${difficulty === 1 ? "selected" : ""}>Level 1 (12문항 · NL~NH 입문)</option>
          <option value="2" ${difficulty === 2 ? "selected" : ""}>Level 2 (12문항 · IL~IM1)</option>
          <option value="3" ${difficulty === 3 ? "selected" : ""}>Level 3 (15문항 · IM1~IM2)</option>
          <option value="4" ${difficulty === 4 ? "selected" : ""}>Level 4 (15문항 · IM2)</option>
          <option value="5" ${difficulty === 5 ? "selected" : ""}>Level 5 (15문항 · IM3~IH)</option>
          <option value="6" ${difficulty === 6 ? "selected" : ""}>Level 6 (15문항 · AL)</option>
        </select>
      </div>
      <div class="row-wrap mt-8">
        <button type="button" id="v4StartMockBtn" class="btn btn-primary">모의고사 시작</button>
        <button type="button" id="v4MicSelfTestBtn" class="btn">3초 마이크 테스트</button>
      </div>
      <div id="v4MicTestBox" class="mt-6"></div>
    </section>

    <section class="v4-card mt-8" id="v5MockHistorySection">
      <div class="analytics-head">
        <h3>최근 모의고사 성적표 이력 (${safeHist.length})</h3>
        ${historyLoading ? `<span class="muted small">불러오는 중...</span>` : ""}
      </div>
      ${
        safeHist.length === 0
          ? `<p class="muted mt-6">완료된 모의고사 이력이 아직 없습니다. 첫 모의고사를 마친 뒤 여기서 언제든 다시 복기할 수 있습니다.</p>`
          : `<div class="v5-history-list mt-6">
              ${safeHist
                .map((s) => {
                  const sid = String(s.session_id || "");
                  const isDone = String(s.phase || "") === "COMPLETED";
                  const diff = Number(s.adjusted_difficulty || s.initial_difficulty || 5);
                  const dt = formatSessionDate(s.updated_at_ms || s.created_at_ms);
                  return `<div class="v5-history-row">
                    <div>
                      <strong>${escapeHtml(dt || sid)}</strong>
                      <span class="badge">Lv.${diff}</span>
                      <span class="badge ${isDone ? "badge-good" : "badge-warn"}">${isDone ? "완료" : escapeHtml(s.phase || "진행중")}</span>
                    </div>
                    <button type="button" class="btn small-btn" data-open-history="${escapeHtml(sid)}">성적표 보기</button>
                  </div>`;
                })
                .join("")}
            </div>`
      }
    </section>
  `;

  let micTestUrl = null;
  let micTestTimer = null;
  let resolveMicWait = null;
  let activeTestRec = null;
  let disposed = false;

  const stopActiveMicTest = () => {
    if (micTestTimer) {
      clearTimeout(micTestTimer);
      micTestTimer = null;
    }
    if (resolveMicWait) {
      const done = resolveMicWait;
      resolveMicWait = null;
      done();
    }
    if (activeTestRec) {
      const rec = activeTestRec;
      activeTestRec = null;
      try {
        rec.stop().catch(() => {});
      } catch {
        /* ignore */
      }
    }
    if (micTestUrl && typeof URL !== "undefined" && URL.revokeObjectURL) {
      try {
        URL.revokeObjectURL(micTestUrl);
      } catch {
        /* ignore */
      }
      micTestUrl = null;
    }
  };

  const cleanup = () => {
    disposed = true;
    stopActiveMicTest();
  };

  mountEl.querySelector("#v4MockEditSurveyBtn")?.addEventListener("click", () => { cleanup(); onEditSurvey(); });
  mountEl.querySelector("#v4DisableSilentBtn")?.addEventListener("click", () => { cleanup(); onDisableSilent(); });
  mountEl.querySelector("#v4DiffSelect")?.addEventListener("change", (ev) => onDifficultyChange(Number(ev.target.value || 5)));
  mountEl.querySelector("#v4StartMockBtn")?.addEventListener("click", () => { cleanup(); onStartMock(); });
  mountEl.querySelector("#v4MicSelfTestBtn")?.addEventListener("click", async () => {
    const btn = mountEl.querySelector("#v4MicSelfTestBtn");
    const box = mountEl.querySelector("#v4MicTestBox");
    if (!btn || !box || btn.disabled || disposed) return;
    stopActiveMicTest();
    btn.disabled = true;
    btn.textContent = "마이크 테스트 중 (3초)...";
    box.innerHTML = `<div class="v5-mic-row"><span class="muted small">지금 "Hello, testing microphone"이라고 말해 보세요</span><meter id="v4TestMicMeter" class="v5-mic-meter" min="0" max="1" low="0.06" high="0.4" optimum="0.5" value="0"></meter></div>`;
    const testRec = new MicrophoneRecorder();
    activeTestRec = testRec;
    try {
      await testRec.start({
        sessionId: "mic_test",
        questionNo: 0,
        persist: false,
        onAudioLevel: (lvl) => {
          const m = box.querySelector("#v4TestMicMeter");
          if (m) m.value = Math.max(0, Math.min(1, Number(lvl || 0)));
        },
      });
      if (disposed || !box.isConnected) {
        try { await testRec.stop(); } catch { /* ignore */ }
        return;
      }
      await new Promise((resolve) => {
        resolveMicWait = resolve;
        micTestTimer = setTimeout(() => {
          micTestTimer = null;
          resolveMicWait = null;
          resolve();
        }, 3000);
      });
      if (disposed || !box.isConnected || activeTestRec !== testRec) return;
      activeTestRec = null;
      const out = await testRec.stop();
      if (disposed || !box.isConnected) {
        try { await testRec.stop(); } catch { /* ignore */ }
        return;
      }
      if (out?.wavBlob && typeof URL !== "undefined") {
        micTestUrl = URL.createObjectURL(out.wavBlob);
        box.innerHTML = `<div class="row-wrap"><span class="badge badge-good">마이크 정상 녹음 완료</span><audio id="v4TestMicAudio" controls autoplay src="${escapeHtml(micTestUrl)}"></audio></div>`;
      } else {
        box.innerHTML = `<span class="badge badge-warn">녹음 데이터가 비어 있습니다. 기기 마이크 권한을 확인하세요.</span>`;
      }
    } catch (err) {
      if (!disposed && box.isConnected) {
        showToast(`마이크 테스트 실패: ${err.message}`, "crit");
        box.innerHTML = `<span class="badge badge-crit">마이크 접근 불가: ${escapeHtml(err.message)}</span>`;
      }
    } finally {
      if (micTestTimer) {
        clearTimeout(micTestTimer);
        micTestTimer = null;
      }
      resolveMicWait = null;
      if (activeTestRec === testRec || testRec.isRecording) {
        if (activeTestRec === testRec) activeTestRec = null;
        try {
          await testRec.stop();
        } catch {
          /* ignore */
        }
      }
      if (!disposed && btn.isConnected) {
        btn.disabled = false;
        btn.textContent = "3초 마이크 테스트";
      }
    }
  });
  mountEl.querySelectorAll("[data-open-history]").forEach((btn) => {
    btn.addEventListener("click", () => { cleanup(); onOpenHistoryReport(btn.dataset.openHistory); });
  });
  return cleanup;
}

export function renderStep4Q7GatePanel(mountEl, { curDiff, totalQ, onSelectDiff }) {
  mountEl.innerHTML = `
    <section class="v4-card" id="v4Q7GateCard">
      <h2>중간 난이도 재조정 (Q7 완료)</h2>
      <p class="muted">현재 난이도 Level ${curDiff}. 남은 문항(Q8~Q${totalQ})의 난이도를 선택하세요.</p>
      <div class="row-wrap">
        <button type="button" class="btn" data-q7-diff="${Math.max(1, curDiff - 1)}">한 단계 쉽게</button>
        <button type="button" class="btn btn-primary" data-q7-diff="${curDiff}">현재 난이도 유지</button>
        <button type="button" class="btn btn-warn" data-q7-diff="${Math.min(6, curDiff + 1)}">한 단계 어렵게</button>
      </div>
    </section>
  `;
  mountEl.querySelectorAll("[data-q7-diff]").forEach((btn) => {
    btn.addEventListener("click", () => onSelectDiff(Number(btn.dataset.q7Diff)));
  });
}

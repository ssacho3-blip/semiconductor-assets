/**
 * Arena 2: ACTFL FACT Rubric Report Screen (`#arena-report`) —
 * Lowest-Score-First Filter, Red/Green Inline Word Diff, Own Recording Playback,
 * "이 문항 다시 말하기 (Before/After)" Voice Re-Speak, and 1-Tap FSRS Weakness Add.
 */

import {
  computeInlineWordDiff,
  formatGradeBadge,
  formatOptionalMetric,
  sortAnswersLowestScoreFirst,
} from "./brainspeak-viewmodel.js";
import { $, apiForm, apiJson, buildApiUrl, escapeHtml, showToast } from "./api-client.js";
import { MicrophoneRecorder, speakEnglishText } from "./audio-bridge.js";
import { getLocalRecordingForQuestion } from "./idb-outbox.js";

export function renderInlineDiffHtml(spans) {
  if (!spans || !spans.length) return `<span class="text-muted-sm">전사 내역 없음</span>`;
  return spans
    .map((sp) => {
      const txt = escapeHtml(sp.text);
      if (sp.op === "del") return `<del class="diff-del">${txt}</del>`;
      if (sp.op === "add") return `<ins class="diff-add">${txt}</ins>`;
      return `<span>${txt}</span>`;
    })
    .join(" ");
}

function formatMetricContract(metricObj, unit = "") {
  if (!metricObj || metricObj.status !== "MEASURED" || metricObj.value === null || metricObj.value === undefined) {
    return metricObj?.status === "PENDING" ? "PENDING" : "UNAVAILABLE";
  }
  return `${metricObj.value}${unit}`;
}

export function initReportView({ getProfileId, setArenaMode, onStartNewExam, onDeckChanged }) {
  let currentReport = null;
  let activeFilter = "lowest";
  let activeRespeakQ = null;
  const respeakRecorder = new MicrophoneRecorder();

  function renderAnswersList() {
    const box = $("reportAnswersList");
    if (!box || !currentReport) return;
    const rawAnswers = currentReport.answers || [];
    let list = [...rawAnswers];
    if (activeFilter === "lowest") {
      list = sortAnswersLowestScoreFirst(list);
    } else if (activeFilter === "flagged") {
      list = sortAnswersLowestScoreFirst(list).filter((a) => {
        const r = a.report || {};
        return r.off_topic_warning || r.tail_fade_warning || (r.roleplay_check && !r.roleplay_check.passed) || (r.diagnostic_flags || []).length > 0;
      });
    } else {
      list.sort((a, b) => a.question_no - b.question_no);
    }

    if (!list.length) {
      box.innerHTML = `<div class="card text-muted-sm">해당 필터에 일치하는 문항이 없습니다.</div>`;
      return;
    }

    box.innerHTML = list
      .map((ans) => {
        const rep = ans.report || {};
        const diffSpans =
          rep.inline_diff && rep.inline_diff.length
            ? rep.inline_diff
            : computeInlineWordDiff(ans.transcript || "", rep.step1_simple_rewrite || "");
        const expr = (rep.extracted_expressions || [])[0] || {
          expression: rep.step2_target_rewrite ? rep.step2_target_rewrite.slice(0, 64) : "personal sanctuary",
          meaning_ko: `Q${ans.question_no} 목표 등급 교정 표현`,
          example_en: rep.step2_target_rewrite || "",
        };
        const fm = rep.fluency_metrics || {};
        const scoreLabel = Number(ans.question_no) === 1
          ? "워밍업 · 등급 미반영"
          : rep.composite_score !== null && rep.composite_score !== undefined
            ? `${rep.composite_score}점`
            : "비채점/규칙";
        const rpBadge = rep.roleplay_check
          ? `<span class="tag ${rep.roleplay_check.passed ? "tag-good" : "tag-crit"}">롤플레이 ${rep.roleplay_check.passed ? "PASS" : "보완 필요"}</span>`
          : "";

        return `
        <article class="card" data-report-q="${ans.question_no}">
          <div class="card-head">
            <div class="inline-meta">
              <strong class="mono">Q${ans.question_no}</strong>
              <span class="tag">${escapeHtml(String(rep.combo_type || "survey").toUpperCase())}</span>
              <span class="tag tag-accent">루브릭 ${escapeHtml(scoreLabel)}</span>
              ${rpBadge}
            </div>
            <div class="inline-meta">
              <button type="button" class="btn btn-quiet" data-play-my-audio="${ans.question_no}">내 녹음 듣기</button>
              <button type="button" class="btn btn-quiet" data-speak-upgrade="${escapeHtml(rep.step2_target_rewrite || "")}">원어민 교정 듣기</button>
            </div>
          </div>

          <div class="text-muted-sm mb-8">${escapeHtml(rep.question_prompt_en || "")}</div>

          <div class="field-label">내 발화 인라인 교정 Diff (취소선 = 직역·오류 / 초록 = 자연스러운 구어 교정)</div>
          <div class="diff-box">${renderInlineDiffHtml(diffSpans)}</div>

          <div class="upgrade-box">
            <strong>목표 등급 업그레이드 (내 스토리 유지):</strong><br/>
            ${escapeHtml(rep.step2_target_rewrite || "교정 문장 없음")}
          </div>

          <div class="kpi-row mt-8 mb-12">
            <div class="kpi-cell"><div class="kpi-label">발화 속도</div><div class="kpi-val">${escapeHtml(formatMetricContract(fm.wpm, " WPM"))}</div></div>
            <div class="kpi-cell"><div class="kpi-label">1초+ 휴지</div><div class="kpi-val">${escapeHtml(formatMetricContract(fm.pauses_over_1s, "회"))}</div></div>
            <div class="kpi-cell"><div class="kpi-label">필러 빈도</div><div class="kpi-val">${escapeHtml(formatMetricContract(fm.filler_count, "회"))}</div></div>
            <div class="kpi-cell"><div class="kpi-label">음소 GOP</div><div class="kpi-val">UNAVAILABLE</div></div>
          </div>

          <div class="action-bar m-0">
            <button type="button" class="btn" data-respeak-q="${ans.question_no}">이 문항 다시 말하기 (Before/After)</button>
            <button type="button" class="btn btn-good" data-add-weakness-q="${ans.question_no}"
              data-expr="${escapeHtml(expr.expression)}"
              data-meaning="${escapeHtml(expr.meaning_ko)}"
              data-example="${escapeHtml(expr.example_en)}">약점 복습 덱에 1탭 추가</button>
          </div>
          <div class="mt-8 hidden" id="respeakCompareBox-${ans.question_no}"></div>
        </article>`;
      })
      .join("");

    box.querySelectorAll("[data-speak-upgrade]").forEach((btn) => {
      btn.addEventListener("click", () => speakEnglishText(btn.dataset.speakUpgrade, 0.96));
    });

    box.querySelectorAll("[data-play-my-audio]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const qNo = Number(btn.dataset.playMyAudio);
        const localBlob = await getLocalRecordingForQuestion(currentReport.session_id, qNo);
        if (localBlob) {
          const url = URL.createObjectURL(localBlob);
          const audio = new Audio(url);
          audio.onended = () => URL.revokeObjectURL(url);
          audio.play().catch(() => showToast("브라우저 오디오 재생이 차단되었습니다.", "warn"));
          return;
        }
        const match = (currentReport.answers || []).find((a) => a.question_no === qNo);
        if (match?.audio_url) {
          new Audio(buildApiUrl(match.audio_url)).play().catch(() => showToast("녹음 파일을 재생할 수 없습니다.", "warn"));
        } else {
          showToast("해당 문항에 저장된 WAV 오디오가 없습니다.", "warn");
        }
      });
    });

    box.querySelectorAll("[data-add-weakness-q]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        btn.disabled = true;
        try {
          await apiJson(
            "/api/v1/cards",
            {
              method: "POST",
              body: JSON.stringify({
                profile_id: getProfileId(),
                expression: btn.dataset.expr,
                meaning_ko: btn.dataset.meaning,
                example_en: btn.dataset.example,
                source_tag: `REPORT_Q${btn.dataset.addWeaknessQ}`,
              }),
            },
            getProfileId(),
          );
          btn.textContent = "약점 덱 추가 완료";
          showToast("FSRS-5 약점 복습 덱에 추가되었습니다.", "good");
          onDeckChanged?.();
        } catch (err) {
          btn.disabled = false;
          showToast(`추가 실패: ${err.message}`, "crit");
        }
      });
    });

    box.querySelectorAll("[data-respeak-q]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const qNo = Number(btn.dataset.respeakQ);
        const outBox = $(`respeakCompareBox-${qNo}`);
        if (respeakRecorder.isRecording && activeRespeakQ === qNo) {
          const stopped = await respeakRecorder.stop();
          activeRespeakQ = null;
          btn.textContent = "재발화 분석 중...";
          btn.disabled = true;
          try {
            let transcript = stopped.syntheticTranscript || "";
            if (stopped.wavBlob && !transcript) {
              const sttFd = new FormData();
              sttFd.append("audio", stopped.wavBlob, "respeak.wav");
              sttFd.append("duration_s", String(stopped.durationSec || 0));
              const stt = await apiForm("/api/v1/stt/transcribe", sttFd, getProfileId()).catch(() => ({}));
              transcript = stt.transcript || "";
            }
            const fd = new FormData();
            fd.append("transcript", transcript);
            fd.append("duration_s", String(stopped.durationSec || 8));
            if (stopped.wavBlob) fd.append("audio", stopped.wavBlob, "respeak.wav");
            const cmp = await apiForm(`/api/v1/exams/${currentReport.session_id}/answers/${qNo}/respeak`, fd, getProfileId());
            if (cmp.retry_required) {
              if (outBox) {
                outBox.classList.remove("hidden");
                outBox.innerHTML = `<div class="notice-banner alert-crit">재녹음 필요(${escapeHtml((cmp.audio_quality_reasons || []).join(", "))}) — 기존 원본 답변과 녹음이 안전하게 보존되었습니다.</div>`;
              }
              showToast(`Q${qNo} 음질 미달로 원본 답변을 보존했습니다. 다시 녹음해 주세요.`, "warn");
            } else {
              if (outBox) {
                outBox.classList.remove("hidden");
                const c = cmp.comparison || {};
                outBox.innerHTML = `<div class="notice-banner">
                  <strong>Before → After 비교:</strong>
                  단어 수 ${c.word_count_before ?? 0} → <strong>${c.word_count_after ?? 0}</strong> ·
                  속도 ${formatOptionalMetric(c.wpm_before, " WPM")} → <strong>${formatOptionalMetric(c.wpm_after, " WPM")}</strong> ·
                  루브릭 ${formatOptionalMetric(c.composite_before, "점")} → <strong>${formatOptionalMetric(c.composite_after, "점")}</strong>
                </div>`;
              }
              showToast(`Q${qNo} 재발화 비교가 완료되었습니다.`, "good");
            }
          } catch (err) {
            showToast(`재발화 비교 실패: ${err.message}`, "crit");
          } finally {
            btn.disabled = false;
            btn.textContent = "이 문항 다시 말하기 (Before/After)";
          }
          return;
        }
        try {
          activeRespeakQ = qNo;
          await respeakRecorder.start({ sessionId: currentReport.session_id, questionNo: qNo });
          btn.textContent = "녹음 완료 · Before/After 비교";
        } catch (err) {
          activeRespeakQ = null;
          showToast(`마이크 시작 실패: ${err.message}`, "crit");
        }
      });
    });
  }

  async function openReport(sessionId) {
    setArenaMode("report");
    try {
      const rep = await apiJson(`/api/v1/exams/${sessionId}/report`, {}, getProfileId());
      currentReport = rep;
      const eng = (rep.engines_used || [])[0] || "RULE_BASED";
      const badge = formatGradeBadge(rep.overall_grade_band, eng, rep.degraded || []);
      if ($("reportBandHeadline")) $("reportBandHeadline").textContent = badge.label;
      if ($("reportSourceBadge")) {
        $("reportSourceBadge").textContent = `source: ${eng.toLowerCase()}`;
        $("reportSourceBadge").className = `tag tag-${badge.tone}`;
      }
      if ($("reportAnsweredTag")) $("reportAnsweredTag").textContent = `${rep.answered_count} / ${rep.total_questions}문항`;
      if ($("reportGradeNotice")) $("reportGradeNotice").textContent = rep.grade_notice || "";

      const fact = rep.fact_summary || {};
      if ($("reportFactGrid")) {
        $("reportFactGrid").innerHTML = Object.values(fact)
          .map(
            (f) => `<div class="fact-tile">
              <div class="kpi-label">${escapeHtml(f.label_ko)}</div>
              <div class="kpi-val">${escapeHtml(formatMetricContract(f.metric, "%"))}</div>
            </div>`,
          )
          .join("");
      }

      const fl = rep.fluency_summary || {};
      if ($("reportFluencyStrip")) {
        $("reportFluencyStrip").innerHTML = `
          <div class="kpi-cell"><div class="kpi-label">평균 WPM</div><div class="kpi-val">${escapeHtml(formatMetricContract(fl.avg_wpm, " WPM"))}</div></div>
          <div class="kpi-cell"><div class="kpi-label">1초+ 휴지</div><div class="kpi-val">${escapeHtml(formatMetricContract(fl.pauses_over_1s, "회"))}</div></div>
          <div class="kpi-cell"><div class="kpi-label">필러 합계</div><div class="kpi-val">${escapeHtml(formatMetricContract(fl.filler_count, "회"))}</div></div>
          <div class="kpi-cell"><div class="kpi-label">음소 GOP</div><div class="kpi-val">UNAVAILABLE</div></div>
        `;
      }

      renderAnswersList();
    } catch (err) {
      showToast(`리포트 로드 실패: ${err.message}`, "crit");
    }
  }

  document.querySelectorAll("[data-report-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeFilter = btn.dataset.reportFilter;
      document.querySelectorAll("[data-report-filter]").forEach((b) => b.classList.toggle("selected", b === btn));
      renderAnswersList();
    });
  });

  $("reportBackBtn")?.addEventListener("click", () => setArenaMode("none"));
  $("reportNewExamBtn")?.addEventListener("click", () => {
    setArenaMode("none");
    onStartNewExam?.();
  });

  return { openReport };
}

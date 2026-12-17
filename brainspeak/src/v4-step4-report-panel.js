/**
 * V5.2 Step 4 Full Report Panel — ACTFL Grade Band, FACT 4-Axis Scores, 2026 AI Metrics,
 * Top-2 Deduction Reinforcement, Per-Question Transcript/Rewrite/Roleplay Diff & Audio Replay.
 * Pure CSP (zero inline style=), <= 450 LOC.
 */

import { apiJson, buildApiUrl, escapeHtml, showToast } from "./api-client.js";
import { formatTopicLabelKo } from "./v4-app-viewmodel.js";

function fmtMetric(metricObj, suffix = "") {
  if (!metricObj || metricObj.status !== "MEASURED" || metricObj.value == null) return "—";
  return `${metricObj.value}${suffix}`;
}

function buildFactCardsHtml(factSummary) {
  if (!factSummary || typeof factSummary !== "object") return "";
  const keys = ["F_function", "A_accuracy", "C_content_context", "T_text_type"];
  const cards = keys
    .map((k) => {
      const item = factSummary[k];
      if (!item) return "";
      const val = fmtMetric(item.metric, "점");
      return `<div class="v5-metric-card">
        <div class="muted small">${escapeHtml(item.label_ko || k)}</div>
        <strong class="v5-metric-val">${escapeHtml(val)}</strong>
      </div>`;
    })
    .filter(Boolean);
  if (cards.length === 0) return "";
  return `<div class="v5-metric-grid mt-8">${cards.join("")}</div>`;
}

function buildFluencyBadgesHtml(report) {
  const m = report?.metrics_summary || {};
  const f = report?.fluency_summary || {};
  const items = [];
  if (m.avg_wpm != null) items.push(`<span class="badge">평균 ${escapeHtml(m.avg_wpm)} WPM</span>`);
  if (m.pauses_over_1s != null) items.push(`<span class="badge ${m.pauses_over_1s >= 6 ? "badge-warn" : ""}">1초+ 멈춤 ${escapeHtml(m.pauses_over_1s)}회</span>`);
  if (m.filler_count != null) items.push(`<span class="badge">필러 ${escapeHtml(m.filler_count)}회</span>`);
  if (f?.gop?.status === "MEASURED" && f.gop.value != null) {
    items.push(`<span class="badge badge-good">발음 GOP ${escapeHtml(f.gop.value)}점</span>`);
  }
  if (m.avg_memorization_risk != null) {
    items.push(`<span class="badge ${m.avg_memorization_risk >= 60 ? "badge-warn" : ""}">암기투 위험 ${escapeHtml(m.avg_memorization_risk)}%</span>`);
  }
  if (Number(m.tail_fade_warnings || 0) > 0) {
    items.push(`<span class="badge badge-warn">말끝 힘 빠짐 ${Number(m.tail_fade_warnings)}문항</span>`);
  }
  if (Number(m.off_topic_warnings || 0) > 0) {
    items.push(`<span class="badge badge-crit">주제 이탈 ${Number(m.off_topic_warnings)}문항</span>`);
  }
  return items.length > 0 ? `<div class="row-wrap mt-8">${items.join("")}</div>` : "";
}

function buildQuestionAccordionHtml(answers, recordedAudioByQNo) {
  if (!Array.isArray(answers) || answers.length === 0) return "";
  const items = answers.map((ans) => {
    const qNo = Number(ans?.question_no || 0);
    const rep = ans?.report || {};
    const ac = ans?.acoustic || {};
    const topicId = String(rep.topic || ans.topic_id || "home");
    const role = String(rep.combo_role || "");
    const promptEn = String(rep.question_prompt_en || "");
    const transcript = String(ans?.transcript || "").trim();
    const rp = rep.roleplay_check;
    const rpBadge = rp
      ? `<span class="badge ${rp.passed ? "badge-good" : "badge-crit"}">롤플레이 ${rp.passed ? "슬롯 충족" : `누락: ${escapeHtml((rp.reason_codes || []).join(", "))}`}</span>`
      : "";
    const wpmBadge = rep.wpm != null ? `<span class="badge">${escapeHtml(rep.wpm)} WPM</span>` : "";
    const rawTense = Number(rep.tense_consistency_score);
    const tensePct = rawTense <= 1 ? Math.round(rawTense * 100) : Math.round(rawTense);
    const tenseBadge = rep.tense_consistency_score != null ? `<span class="badge">시제 ${tensePct}%</span>` : "";
    const gopBadge = ac.gop_status === "MEASURED" && ac.gop_score != null ? `<span class="badge badge-good">GOP ${escapeHtml(ac.gop_score)}</span>` : "";
    const exprs = Array.isArray(rep.extracted_expressions) ? rep.extracted_expressions.slice(0, 3) : [];
    const localUrl = recordedAudioByQNo?.get(qNo)?.url || "";
    const audioSrc = localUrl || (ans.audio_url ? buildApiUrl(ans.audio_url) : "");
    const step1Fix = String(rep.step1_simple_rewrite || "").trim();
    const step2Fix = String(rep.step2_target_rewrite || "").trim();
    const improvements = Array.isArray(rep.improvements) ? rep.improvements.slice(0, 3) : [];

    const isWarmupQ1 = qNo === 1 || role === "intro" || topicId === "intro";
    const summaryScore = isWarmupQ1
      ? ` <span class="badge">워밍업 · 등급 미반영</span>`
      : rep.composite_score != null
        ? ` (${Math.round(Number(rep.composite_score))}점)`
        : "";

    return `
      <details class="v4-fold mt-8">
        <summary>
          <strong>Q${qNo} · ${escapeHtml(formatTopicLabelKo(topicId))}</strong>${summaryScore}
          ${transcript ? ` — ${escapeHtml(transcript.slice(0, 48))}${transcript.length > 48 ? "…" : ""}` : " — (전사 없음)"}
        </summary>
        <div class="v5-q-detail">
          ${promptEn ? `<p class="muted small"><strong>질문:</strong> ${escapeHtml(promptEn)}</p>` : ""}
          <div class="row-wrap mt-6">${wpmBadge}${tenseBadge}${gopBadge}${rpBadge}</div>
          <p class="mt-6"><strong>내 발화 전사:</strong> ${transcript ? escapeHtml(transcript) : "<span class='muted'>전사 텍스트 없음</span>"}</p>
          ${improvements.length > 0 ? `<ul class="v5-imp-list">${improvements.map((x) => `<li>${escapeHtml(x)}</li>`).join("")}</ul>` : ""}
          ${step1Fix ? `<div class="v5-rewrite-box mt-6"><strong class="small">Step 1 자연 교정:</strong><p>${escapeHtml(step1Fix)}</p></div>` : ""}
          ${step2Fix ? `<div class="v5-rewrite-box mt-6"><strong class="small">Step 2 목표 등급 업그레이드:</strong><p>${escapeHtml(step2Fix)}</p></div>` : ""}
          ${audioSrc ? `<audio class="mt-6" controls preload="none" src="${escapeHtml(audioSrc)}"></audio>` : ""}
          ${
            exprs.length > 0
              ? `<div class="chip-list mt-6">
                  ${exprs
                    .map(
                      (e, i) => `<span tabindex="0" class="chip-token v5-save-report-expr" data-expr="${escapeHtml(e.expression || "")}" data-ko="${escapeHtml(e.meaning_ko || "")}" data-ex="${escapeHtml(e.example_en || step2Fix || step1Fix || "")}" data-idx="${qNo}_${i}">+ 표현 저장: ${escapeHtml(e.expression || "")}</span>`
                    )
                    .join("")}
                </div>`
              : ""
          }
          <div class="row-wrap mt-6">
            <span tabindex="0" class="chip-token" data-fix-topic="${escapeHtml(topicId)}" data-fix-role="${escapeHtml(role)}" data-fix-prompt="${escapeHtml(promptEn)}">이 문항 Step 2 스크립트 보강</span>
          </div>
        </div>
      </details>
    `;
  });
  return `<div class="v4-card mt-8"><h3>문항별 상세 채점 · 전사 · AI 교정 (${answers.length}문항)</h3>${items.join("")}</div>`;
}

export function renderStep4ReportView(
  mountEl,
  { report, profileId = "owner_dogfooding", recordedAudioByQNo, onFixTopic, onNewMock, onGoStep2 }
) {
  const deductions = Array.isArray(report?.top_deductions) ? report.top_deductions : [];
  const answers = Array.isArray(report?.answers) ? report.answers : [];
  const answerByQNo = new Map(answers.map((a) => [Number(a?.question_no || 0), a]));
  const summary = report?.session_summary || {};
  const gradeBand = report?.overall_grade_band || summary?.overall_grade_band || "";

  const audioItems = [];
  if (recordedAudioByQNo && recordedAudioByQNo.size > 0) {
    for (const [qNo, info] of Array.from(recordedAudioByQNo.entries()).sort((a, b) => a[0] - b[0])) {
      audioItems.push({
        qNo,
        label: `Q${qNo} · ${formatTopicLabelKo(info.topicId)} (녹음 ${Math.round(info.durationSec)}초 / 실발화 ${Math.round(info.activeSpeechMs / 1000)}초)`,
        url: info.url,
      });
    }
  } else {
    for (const ans of answers) {
      if (ans?.audio_url) {
        const qNo = Number(ans.question_no || 0);
        const tid = ans?.report?.topic || ans?.topic_id || "home";
        audioItems.push({
          qNo,
          label: `Q${qNo} · ${formatTopicLabelKo(tid)} (서버 보관 녹음)`,
          url: buildApiUrl(ans.audio_url),
        });
      }
    }
  }
  const firstAudio = audioItems[0] || null;

  mountEl.innerHTML = `
    <section class="v4-card">
      <div class="analytics-head">
        <h2>모의고사 종합 성적표</h2>
        ${gradeBand ? `<span class="badge badge-good v5-grade-pill">예상 도달: ${escapeHtml(gradeBand)}</span>` : `<span class="badge">정량 진단</span>`}
      </div>
      <p class="muted mt-6">${escapeHtml(summary.grade_notice || report?.grade_notice || "채점 미실행")}</p>
      ${buildFactCardsHtml(report?.fact_summary)}
      ${buildFluencyBadgesHtml(report)}

      <div class="deduction-box mt-8" id="v4TopDeductionsBox">
        <h3>우선 보강 포인트</h3>
        ${
          deductions.length > 0
            ? deductions
                .map((d) => {
                  const ans = answerByQNo.get(Number(d.question_no || 0));
                  const role = ans?.report?.combo_role || "";
                  const promptEn = ans?.report?.question_prompt_en || "";
                  return `<div class="row-wrap">
                    <span>${escapeHtml(d.summary_ko)}</span>
                    <button type="button" class="btn btn-warn" data-fix-topic="${escapeHtml(d.topic_id || "home")}" data-fix-role="${escapeHtml(role)}" data-fix-prompt="${escapeHtml(promptEn)}">스크립트 보강</button>
                  </div>`;
                })
                .join("")
            : `<p class="muted">주요 감점 포인트가 없거나 오프라인 진단 상태입니다. 아래 문항별 상세 복기를 확인해 보세요.</p>`
        }
      </div>

      ${
        audioItems.length > 0
          ? `<div class="v4-card mt-8">
              <h3>내 답변 녹음 다시 듣기 (${audioItems.length}문항)</h3>
              <div class="field-row">
                <label for="v4ReportAudioSelect">문항 선택</label>
                <select id="v4ReportAudioSelect">
                  ${audioItems.map((it) => `<option value="${it.qNo}">${escapeHtml(it.label)}</option>`).join("")}
                </select>
              </div>
              <audio id="v4ReportAudioPlayer" controls src="${escapeHtml(firstAudio?.url || "")}"></audio>
            </div>`
          : ""
      }

      ${buildQuestionAccordionHtml(answers, recordedAudioByQNo)}

      <div class="row-wrap mt-8">
        <button type="button" id="v4NewMockBtn" class="btn btn-primary">새 모의고사</button>
        <button type="button" id="v4GoStep2Btn" class="btn">내 스크립트로 이동</button>
      </div>
    </section>
  `;

  const audioByQ = new Map(audioItems.map((it) => [it.qNo, it]));
  mountEl.querySelector("#v4ReportAudioSelect")?.addEventListener("change", (ev) => {
    const picked = audioByQ.get(Number(ev.target.value));
    const audioEl = mountEl.querySelector("#v4ReportAudioPlayer");
    if (picked && audioEl) {
      audioEl.src = picked.url;
      audioEl.play().catch(() => {});
    }
  });
  mountEl.querySelectorAll("[data-fix-topic]").forEach((btn) => {
    const runFix = () =>
      onFixTopic({
        topicId: btn.dataset.fixTopic || "home",
        role: btn.dataset.fixRole || "",
        promptEn: btn.dataset.fixPrompt || "",
      });
    btn.addEventListener("click", runFix);
    btn.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); runFix(); }
    });
  });
  mountEl.querySelectorAll(".v5-save-report-expr").forEach((btn) => {
    const runSave = async () => {
      if (btn.dataset.saved === "1") return;
      const expr = String(btn.dataset.expr || "").trim();
      if (!expr) return;
      btn.dataset.saved = "1";
      try {
        await apiJson(
          `/api/v1/profile/${encodeURIComponent(profileId)}/personal-cards`,
          {
            method: "POST",
            body: JSON.stringify({
              expression: expr,
              meaning_ko: String(btn.dataset.ko || "").trim() || "모의고사 핵심 표현",
              example_en: String(btn.dataset.ex || expr).trim().slice(0, 240),
              source_tag: "STEP4_REPORT",
            }),
          },
          profileId
        );
        btn.textContent = `✓ 저장됨: ${expr}`;
        showToast(`FSRS 표현장에 저장했습니다: "${expr}"`, "good");
      } catch (err) {
        btn.dataset.saved = "0";
        showToast(`표현 저장 실패: ${err.message}`, "crit");
      }
    };
    btn.addEventListener("click", runSave);
    btn.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); runSave(); }
    });
  });
  mountEl.querySelector("#v4NewMockBtn")?.addEventListener("click", onNewMock);
  mountEl.querySelector("#v4GoStep2Btn")?.addEventListener("click", onGoStep2);
}

/**
 * V5.2.6 Step 3 Memorize-Before-Answer ViewModel & Pure CSP Card Renderer.
 * Role-aware auto-match + grouped script picker + strict 3-stage study/keywords/blind (zero leak) + per-beat tap TTS.
 */

import { escapeHtml } from "./api-client.js";
import { mapDrillRoleToStudioRole } from "./v4-app-viewmodel.js";
import { resolvePracticeBeats } from "./script-practice-viewmodel.js";

const MATCH_LABELS_KO = {
  manual: "직접 선택",
  exact: "주제·유형 딱맞춤",
  topic: "같은 주제 매칭",
  reuse: "만능 재활용 추천",
  roleplay: "롤플레이 공식 매칭",
  universal: "만능 경험 추천",
};

function filterActiveScripts(userScripts) {
  if (!Array.isArray(userScripts)) return [];
  return userScripts.filter((s) => s && !s.deleted_at_ms && String(s.natural_script_en || "").trim().length > 0);
}

function isSelfIntroScript(s) {
  const sid = String(s?.script_id || "");
  const title = String(s?.title || "");
  return /(?:^|_)intro(?:$|_)/i.test(sid) || /자기소개|\bQ1\b/i.test(title);
}

function parseStrictFormatVersion(raw) {
  if (typeof raw === "number") return Number.isSafeInteger(raw) ? raw : 0;
  if (typeof raw === "string" && /^\d{1,6}$/.test(raw.trim())) return Number(raw.trim());
  return 0;
}

function scoreScriptForDrill(s, dTopic, dRole, isRp, isPast, isIntroDrill) {
  if (!isIntroDrill && isSelfIntroScript(s)) return [0, "none"];
  const sTopic = String(s.topic_id || "").trim().toLowerCase();
  const sRole = String(s.question_role || "").trim().toLowerCase();
  const reuse = Array.isArray(s.reusable_topics)
    ? s.reusable_topics.map((t) => String(t || "").trim().toLowerCase())
    : [];

  // P1-6: Role compatibility strictly outranks wrong-role topic matches on roleplay drills
  if (dTopic && sTopic === dTopic && sRole === dRole) return [100, "exact"];
  if (dTopic && reuse.includes(dTopic) && sRole === dRole) return [90, "reuse"];
  if (isRp) {
    const rpMatches = isPast ? sRole === "past" : sRole === "roleplay";
    if (rpMatches) return [82, "roleplay"];
    return [0, "none"];
  }
  if (dTopic && sTopic === dTopic) return [75, "topic"];
  if (dTopic && reuse.includes(dTopic)) return [60, "reuse"];
  if (isPast && sRole === "past") return [40, "universal"];
  return [0, "none"];
}

/** Pure ViewModel: find the highest-relevance saved script for a Step 3 drill question. */
export function matchScriptForDrill(drill, userScripts = [], overrideScriptId = "") {
  const active = filterActiveScripts(userScripts);
  if (!drill || active.length === 0) return { script: null, matchType: "none" };

  if (overrideScriptId) {
    const manual = active.find((s) => s.script_id === overrideScriptId);
    if (manual) return { script: manual, matchType: "manual" };
  }

  const dTopic = String(drill.topic_id || "").trim().toLowerCase();
  const dRole = mapDrillRoleToStudioRole(drill.combo_role);
  const isRp = String(drill.combo_type || "").toLowerCase() === "roleplay";
  const isPast = dRole === "past" || String(drill.combo_role || "").toLowerCase() === "rp_past";
  const isIntroDrill = dTopic === "self_intro" || String(drill.combo_role || "").toLowerCase() === "intro";

  let best = null;
  let bestScore = 0;
  let bestType = "none";
  for (const s of active) {
    const [score, mType] = scoreScriptForDrill(s, dTopic, dRole, isRp, isPast, isIntroDrill);
    if (score > bestScore) {
      bestScore = score;
      best = s;
      bestType = mType;
    }
  }
  return best ? { script: best, matchType: bestType } : { script: null, matchType: "none" };
}

/** Pure ViewModel: strictly return 1:1 Korean beat meanings ONLY when integer format_version>=3 & beats align 1:1. */
export function resolveBeatMeaningsKo(script, beats) {
  const delivery = script?.delivery && typeof script.delivery === "object" ? script.delivery : null;
  const rawKo = Array.isArray(delivery?.beat_meanings_ko) ? delivery.beat_meanings_ko : [];
  const rawBeats = Array.isArray(delivery?.spoken_beats) ? delivery.spoken_beats : [];
  const ver = parseStrictFormatVersion(delivery?.format_version);
  if (ver < 3 || !Array.isArray(beats) || beats.length === 0) return [];
  if (rawBeats.length !== beats.length || rawKo.length !== beats.length) return [];
  for (let i = 0; i < beats.length; i += 1) {
    if (typeof rawBeats[i] !== "string" || rawBeats[i].trim() !== String(beats[i] || "").trim()) return [];
  }
  const cleaned = rawKo.map((x) => (typeof x === "string" ? x.trim().slice(0, 240) : ""));
  return cleaned.every((x) => x.length > 0) ? cleaned : [];
}

/** Highlight anchor keywords inside an English sentence safely (word-boundary aware, pure HTML escaping, readonly). */
export function highlightKeywordsSafeHtml(sentence, keywords = []) {
  const raw = String(sentence || "");
  const cleanKws = Array.from(
    new Set(
      (Array.isArray(keywords) ? keywords : []).flatMap((k) => {
        const t = String(k || "").trim();
        if (!t) return [];
        return t.includes(" ") ? [t, t.replace(/\s+/g, "-")] : [t];
      })
    )
  ).sort((a, b) => b.length - a.length);
  if (cleanKws.length === 0) return escapeHtml(raw);

  const escapedRe = cleanKws.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  const re = new RegExp(`(?<![A-Za-z0-9])(${escapedRe})(?![A-Za-z0-9])`, "gi");
  return raw
    .split(re)
    .map((part, i) => (i % 2 === 1 ? `<mark class="word-tok kw readonly">${escapeHtml(part)}</mark>` : escapeHtml(part)))
    .join("");
}

function buildGroupedPickerOptions(drill, activeScripts, selectedId = "") {
  const dTopic = String(drill?.topic_id || "").trim().toLowerCase();
  const dRole = mapDrillRoleToStudioRole(drill?.combo_role);
  const isRp = String(drill?.combo_type || "").toLowerCase() === "roleplay";
  const isPast = dRole === "past" || String(drill?.combo_role || "").toLowerCase() === "rp_past";
  const isIntro = dTopic === "self_intro" || String(drill?.combo_role || "").toLowerCase() === "intro";
  const rec = [];
  const rest = [];
  for (const s of activeScripts) {
    const [score] = scoreScriptForDrill(s, dTopic, dRole, isRp, isPast, isIntro);
    if (score > 0) rec.push(s);
    else rest.push(s);
  }
  const fmt = (s) =>
    `<option value="${escapeHtml(s.script_id)}" ${s.script_id === selectedId ? "selected" : ""}>${escapeHtml(s.title)}</option>`;
  if (rec.length === 0 || rest.length === 0) return activeScripts.map(fmt).join("");
  return `<optgroup label="이 질문 추천 (${rec.length})">${rec.map(fmt).join("")}</optgroup><optgroup label="전체 내 스크립트 (${rest.length})">${rest.map(fmt).join("")}</optgroup>`;
}

function renderEmptyMemorizeCard(drill, activeScripts, scriptsLoadError, recordingBusy) {
  const kws = Array.isArray(drill?.keywords) ? drill.keywords : [];
  if (scriptsLoadError) {
    return `
      <div class="v4-card mt-8" id="v5DrillMemorizeCard">
        <div class="row-wrap"><strong>내 스크립트 암기</strong><span class="badge badge-crit">불러오기 실패</span></div>
        <p class="muted small mt-6">서버에서 내 스크립트 목록을 가져오지 못했습니다. 연결 상태를 확인한 뒤 다시 열어 주세요.</p>
      </div>
    `;
  }
  const pickerHtml = activeScripts.length > 0
    ? `<div class="field-row mt-6">
         <select id="v5DrillScriptPicker" aria-label="만능 스크립트 선택" ${recordingBusy ? "disabled" : ""}>
           <option value="">-- 내 스크립트(${activeScripts.length}개) 중 골라서 연습하기 --</option>
           ${buildGroupedPickerOptions(drill, activeScripts, "")}
         </select>
       </div>`
    : "";
  const kwHtml = kws.length > 0
    ? `<div class="chip-list mt-6">${kws.map((k) => `<span class="chip-token readonly">${escapeHtml(k)}</span>`).join("")}</div>`
    : `<p class="muted small mt-6">상단 '스크립트 만들기'로 이 질문의 나만의 답변을 먼저 저장해 보세요.</p>`;
  return `
    <div class="v4-card mt-8" id="v5DrillMemorizeCard">
      <div class="row-wrap"><strong>내 스크립트 암기</strong><span class="badge">매칭 없음</span></div>
      ${pickerHtml}
      ${kwHtml}
    </div>
  `;
}

function renderStudyStageHtml(script, beats, meaningsKo, kws, recordingBusy) {
  const lines = beats
    .map((b, i) => {
      const ko = meaningsKo[i] ? `<div class="muted small">${escapeHtml(meaningsKo[i])}</div>` : "";
      return `
        <div class="mem-beat-row">
          <div class="mem-beat-text"><div><strong>${i + 1}.</strong> ${highlightKeywordsSafeHtml(b, kws)}</div>${ko}</div>
          <button type="button" class="btn small-btn" data-play-beat-idx="${i}" aria-label="${i + 1}번 문장 듣기" ${recordingBusy ? "disabled" : ""}>듣기</button>
        </div>
      `;
    })
    .join("");
  return `
    <p class="muted small mt-6"><strong>3초 뼈대:</strong> ${escapeHtml(script.personal_anchor_cue || "")}</p>
    <div class="mt-6">${lines}</div>
    <div class="chip-list mt-6">${kws.map((k) => `<span class="chip-token selected readonly">${escapeHtml(k)}</span>`).join("")}</div>
    <div class="row-wrap mt-8">
      <button type="button" class="btn small-btn btn-primary" data-mem-stage="keywords" ${recordingBusy ? "disabled" : ""}>2단계: 키워드만 연습 →</button>
      <button type="button" id="v5DrillPlayScriptBtn" class="btn small-btn" ${recordingBusy ? "disabled" : ""}>전체 듣기</button>
      <button type="button" id="v5DrillOpenStep2Btn" class="btn small-btn" ${recordingBusy ? "disabled" : ""}>Step 2 집중 암기</button>
    </div>
  `;
}

function renderKeywordsStageHtml(script, meaningsKo, kws, recordingBusy) {
  const koLines = meaningsKo.length > 0
    ? `<div class="mt-6">${meaningsKo.map((ko, i) => `<div class="small mt-6"><strong>${i + 1}.</strong> ${escapeHtml(ko)}</div>`).join("")}</div>`
    : "";
  const guide = meaningsKo.length > 0
    ? "영문을 가렸습니다. 위 키워드와 한국어 뜻만 보고 입으로 말해 보세요!"
    : "영문을 가렸습니다. 위 3초 뼈대와 키워드만 보고 입으로 말해 보세요!";
  return `
    <p class="mt-6"><strong>3초 뼈대:</strong> ${escapeHtml(script.personal_anchor_cue || "")}</p>
    <div class="chip-list mt-6">${kws.map((k) => `<span class="chip-token selected readonly">${escapeHtml(k)}</span>`).join("")}</div>
    ${koLines}
    <p class="muted small mt-6">${guide}</p>
    <div class="row-wrap mt-8">
      <button type="button" class="btn small-btn btn-primary" data-mem-stage="blind" ${recordingBusy ? "disabled" : ""}>3단계: 가리고 실전 →</button>
      <button type="button" id="v5DrillPlayScriptBtn" class="btn small-btn" ${recordingBusy ? "disabled" : ""}>발음 확인 듣기</button>
      <button type="button" id="v5DrillOpenStep2Btn" class="btn small-btn" ${recordingBusy ? "disabled" : ""}>Step 2 집중 암기</button>
    </div>
  `;
}

/** Pure CSP renderer for Step 3 Memorize-Before-Answer 3-stage card (Zero Leak in blind mode). */
export function buildStep3MemorizeCardHtml({
  drill,
  match,
  userScripts = [],
  memorizeStage = "study",
  scriptsLoadError = "",
  recordingBusy = false,
}) {
  const stage = memorizeStage === "keywords" || memorizeStage === "blind" ? memorizeStage : "study";
  const activeScripts = filterActiveScripts(userScripts);
  const script = match?.script || null;
  if (!script) return renderEmptyMemorizeCard(drill, activeScripts, scriptsLoadError, recordingBusy);

  const beats = resolvePracticeBeats(script);
  const meaningsKo = resolveBeatMeaningsKo(script, beats);
  const kws = Array.isArray(script.keywords) ? script.keywords : [];
  const badgeText = MATCH_LABELS_KO[match.matchType] || "자동 매칭";
  const isBlind = stage === "blind";

  // P1-3: Hide picker (which exposes script title / personal anchor) in blind mode
  const pickerHtml = isBlind
    ? ""
    : `<div class="field-row mt-6">
         <select id="v5DrillScriptPicker" aria-label="연습할 내 스크립트 선택" ${recordingBusy ? "disabled" : ""}>
           ${buildGroupedPickerOptions(drill, activeScripts, script.script_id)}
         </select>
       </div>`;

  const bodyHtml = stage === "study"
    ? renderStudyStageHtml(script, beats, meaningsKo, kws, recordingBusy)
    : stage === "keywords"
      ? renderKeywordsStageHtml(script, meaningsKo, kws, recordingBusy)
      : `<p class="muted small mt-6">실전 블라인드 모드입니다. 제목·키워드·뜻·코칭 힌트를 모두 가렸습니다.</p>
         <div class="row-wrap mt-8">
           <button type="button" id="v5DrillBlindRecordBtn" class="btn small-btn btn-warn" ${recordingBusy ? "disabled" : ""}>${recordingBusy ? "녹음 진행 중..." : "지금 바로 녹음하기"}</button>
         </div>`;

  return `
    <div class="v4-card mt-8" id="v5DrillMemorizeCard">
      <div class="row-wrap">
        <strong>내 스크립트 암기</strong>
        <span class="badge badge-accent">${escapeHtml(badgeText)}</span>
        <button type="button" class="btn small-btn ${stage === "study" ? "btn-primary" : ""}" data-mem-stage="study" aria-pressed="${stage === "study"}" ${recordingBusy ? "disabled" : ""}>1. 원문+뜻</button>
        <button type="button" class="btn small-btn ${stage === "keywords" ? "btn-primary" : ""}" data-mem-stage="keywords" aria-pressed="${stage === "keywords"}" ${recordingBusy ? "disabled" : ""}>2. 키워드만</button>
        <button type="button" class="btn small-btn ${stage === "blind" ? "btn-primary" : ""}" data-mem-stage="blind" aria-pressed="${stage === "blind"}" ${recordingBusy ? "disabled" : ""}>3. 가리고 실전</button>
      </div>
      ${pickerHtml}
      ${bodyHtml}
    </div>
  `;
}

export function bindStep3MemorizeEvents(
  mountEl,
  { matchedScript, onStageChange, onPickScript, onPlayScript, onPlayBeat, onOpenInStep2, onStartBlindRecord }
) {
  mountEl.querySelectorAll("#v5DrillMemorizeCard [data-mem-stage]").forEach((btn) => {
    btn.addEventListener("click", () => onStageChange(btn.dataset.memStage || "study"));
  });
  mountEl.querySelector("#v5DrillScriptPicker")?.addEventListener("change", (ev) => {
    onPickScript(ev.target.value || "");
  });
  mountEl.querySelector("#v5DrillPlayScriptBtn")?.addEventListener("click", () => {
    if (matchedScript) onPlayScript(matchedScript);
  });
  mountEl.querySelectorAll("#v5DrillMemorizeCard [data-play-beat-idx]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (!matchedScript || typeof onPlayBeat !== "function") return;
      const bIdx = Number(btn.dataset.playBeatIdx);
      const beats = resolvePracticeBeats(matchedScript);
      if (Number.isInteger(bIdx) && beats[bIdx]) onPlayBeat(beats[bIdx]);
    });
  });
  mountEl.querySelector("#v5DrillOpenStep2Btn")?.addEventListener("click", () => {
    if (matchedScript) onOpenInStep2(matchedScript);
  });
  mountEl.querySelector("#v5DrillBlindRecordBtn")?.addEventListener("click", () => {
    if (typeof onStartBlindRecord === "function") onStartBlindRecord();
  });
}

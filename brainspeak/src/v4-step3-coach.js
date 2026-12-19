/**
 * V5.0 Step 3 Instant Coach Helper (Whisper STT + AI 1-Line Feedback + Rust Prosody Chart + WS Streaming Roleplay).
 */

import {
  apiForm,
  apiJson,
  buildWebSocketUrl,
  escapeHtml,
  getApiBaseUrl,
  getApiToken,
  isOfflineFallbackActive,
  isStaticHostedOrigin,
} from "./api-client.js";
import { generateByokDrillCoach, isByokActive } from "./byok-ai-client.js";
import { getOrCreateProfileId } from "./edition-config.js";
import { buildProsodyOverlayHtml } from "./v4-prosody-chart.js";

export function resolveEffectiveStep3Keywords(drill, activeScript = null) {
  if (activeScript && Array.isArray(activeScript.keywords)) {
    const sKws = activeScript.keywords.map((k) => String(k || "").trim()).filter(Boolean);
    if (sKws.length > 0) return sKws;
  }
  if (Array.isArray(drill?.story_hint?.keywords) && drill.story_hint.keywords.length > 0) {
    return drill.story_hint.keywords;
  }
  return Array.isArray(drill?.keywords) ? drill.keywords : [];
}

export function buildLocalKeywordCoachResult(transcript, drill, targetGrade = "IH", activeScript = null) {
  const clean = String(transcript || "").trim();
  const tg = String(targetGrade || "IH").trim().toUpperCase();
  const isBasic = tg === "IL" || tg === "IM1";
  const kws = resolveEffectiveStep3Keywords(drill, activeScript);
  const low = clean.toLowerCase();
  const matched = kws.filter((k) => String(k).trim() && low.includes(String(k).toLowerCase()));
  const missed = kws.filter((k) => String(k).trim() && !low.includes(String(k).toLowerCase()));
  const ratio = kws.length > 0 ? Math.round((matched.length / kws.length) * 1000) / 1000 : 0;
  const words = (clean.match(/[A-Za-z']+/g) || []).length;
  const minW = isBasic ? 18 : 25;
  const tip = words === 0
    ? "받아쓰기 텍스트가 비어 있습니다. 영어로 또렷하게 말씀해 주세요."
    : missed.length > 0
      ? `오프라인 키워드 점검 (${words}단어, ${matched.length}/${kws.length} 적중) — 다음엔 '${missed.slice(0, 2).join(", ")}'를 포함해 보세요.`
      : words < minW
        ? `${tg} 기준 오프라인 키워드 적중 (${words}단어) — ${isBasic ? "이유 1문장만 더해 3~4문장으로 마무리해 보세요." : "구체적 에피소드 2문장을 더 붙여 보세요."}`
        : `오프라인 키워드 100% 적중 (${words}단어, ${tg})! 서버 연결 시 문법·억양 정밀 교정도 받을 수 있습니다.`;
  return {
    ok: true,
    scoring_mode: "RULE_BASED",
    stt_used: false,
    transcript: clean,
    word_count: words,
    keyword_hits: matched,
    keyword_missed: missed,
    keyword_hit_ratio: ratio,
    tip_ko: tip,
    suggested_expression: missed[0]
      ? { expression: `especially when it comes to ${missed[0]}`, meaning_ko: `특히 ${missed[0]}에 관해서는`, example_en: `I enjoy it, especially when it comes to ${missed[0]}.` }
      : null,
    acoustic: null,
    pitch_contour: null,
    gop: null,
  };
}

export async function evaluateStep3Recording({ wavBlob, transcript = "", drill, profileId, targetGrade = "", difficulty = 0, activeScript = null }) {
  const kws = resolveEffectiveStep3Keywords(drill, activeScript);
  const canCallServer = !(isStaticHostedOrigin() && !getApiBaseUrl()) && !isOfflineFallbackActive();
  if (!canCallServer) {
    if (!String(transcript || "").trim() && wavBlob) {
      return {
        scoring_mode: "OFFLINE_AUDIO_ONLY",
        transcript: "",
        word_count: 0,
        keyword_hits: [],
        keyword_missed: kws.slice(0, 5),
        tip_ko: "오프라인 모드에서는 녹음 파일 자동 전사(STT)가 불가합니다. 녹음 재생으로 자가 점검하거나 '음성 키워드 점검'을 이용해 주세요.",
        suggested_expression: null,
      };
    }
    const localRes = buildLocalKeywordCoachResult(transcript, drill, targetGrade, activeScript);
    if (isByokActive() && localRes.transcript) {
      const byok = await generateByokDrillCoach({
        promptEn: drill?.prompt_en || "",
        transcript: localRes.transcript,
        topicId: drill?.topic_id || "home",
        missedKeywords: localRes.keyword_missed,
        targetGrade,
      });
      if (byok) {
        return {
          ...localRes,
          scoring_mode: "BYOK_AI",
          tip_ko: byok.tip_ko,
          suggested_expression: byok.suggested_expression || localRes.suggested_expression,
        };
      }
    }
    return localRes;
  }
  const fd = new FormData();
  if (wavBlob) fd.append("audio", wavBlob, `step3_${Date.now()}.wav`);
  if (transcript) fd.append("transcript", transcript);
  fd.append("question_id", String(drill?.question_id || ""));
  fd.append("topic_id", String(drill?.topic_id || "home"));
  fd.append("prompt_en", String(drill?.prompt_en || ""));
  fd.append("combo_role", String(drill?.combo_role || ""));
  fd.append("target_keywords", JSON.stringify(kws));
  if (activeScript?.script_id) fd.append("script_id", String(activeScript.script_id));
  if (activeScript?.revision) fd.append("script_revision", String(activeScript.revision));
  fd.append("profile_id", String(profileId || getOrCreateProfileId()));
  if (difficulty) fd.append("difficulty", String(difficulty));
  if (targetGrade) fd.append("target_grade", String(targetGrade));
  try {
    const res = await apiForm("/api/v1/drills/instant-coach", fd, profileId);
    if (res && typeof res.tip_ko === "string") return res;
  } catch {
    // Graceful honest RULE_BASED fallback
  }
  return buildLocalKeywordCoachResult(transcript, drill, targetGrade, activeScript);
}

export function buildStep3CoachResultHtml(res) {
  if (!res) return "";
  const isLive = res.scoring_mode === "AI_LIVE" || res.scoring_mode === "BYOK_AI";
  const modeLabel = res.scoring_mode === "BYOK_AI" ? "BYOK AI 코치" : isLive ? "AI_LIVE 코치" : "RULE_BASED 점검";
  const hits = Array.isArray(res.keyword_hits) ? res.keyword_hits : [];
  const missed = Array.isArray(res.keyword_missed) ? res.keyword_missed : [];
  const expr = res.suggested_expression;
  const prosodyHtml = res.pitch_contour?.bins
    ? buildProsodyOverlayHtml({
        userBins: res.pitch_contour.bins,
        f0MeanHz: res.acoustic?.f0_mean_hz || res.pitch_contour.mean_hz || 0,
        semitoneSd: res.acoustic?.f0_semitone_sd || res.pitch_contour.semitone_sd || 0,
        tailFadeWarning: Boolean(res.acoustic?.tail_fade_warning),
        tailDropDb: res.acoustic?.tail_drop_db || 0,
        gop: res.gop || null,
      })
    : "";

  const rp = res.roleplay_check;
  const rpSlotLabel = rp?.question_kind === "Q11_ASK" ? "롤플레이 3-Slot" : "롤플레이 4-Slot";
  const rpHtml = rp
    ? `<div class="row-wrap mt-6"><span class="badge ${rp.passed ? "badge-good" : "badge-crit"}">${rpSlotLabel} ${rp.passed ? "충족" : `누락: ${escapeHtml((rp.reason_codes || []).join(", "))}`}</span></div>`
    : "";

  return `
    <div class="v4-card mt-8" id="v5Step3CoachBox">
      <div class="analytics-head">
        <strong>즉석 발화 코칭 결과</strong>
        <span class="badge ${isLive ? "badge-good" : ""}">${modeLabel} · ${Number(res.word_count || 0)}단어</span>
      </div>
      ${rpHtml}
      ${res.transcript ? `<p class="muted mt-8"><strong>내 발화 전사:</strong> ${escapeHtml(res.transcript)}</p>` : ""}
      <p class="mt-8">${escapeHtml(res.tip_ko || "")}</p>
      ${(hits.length + missed.length) > 0 ? `
        <div class="chip-list mt-8">
          ${hits.map((k) => `<span class="chip-token selected">✓ ${escapeHtml(k)}</span>`).join("")}
          ${missed.map((k) => `<span class="chip-token">○ ${escapeHtml(k)}</span>`).join("")}
        </div>
      ` : ""}
      ${prosodyHtml}
      ${expr?.expression ? `
        <div class="analytics-head mt-8">
          <div class="muted"><strong>추천 업그레이드 표현:</strong> ${escapeHtml(expr.expression)} (${escapeHtml(expr.meaning_ko || "")})</div>
          <button type="button" id="v4DrillSaveExprBtn" class="btn btn-good">내 표현장에 1탭 저장</button>
        </div>
      ` : ""}
    </div>
  `;
}

export async function createStreamingRoleplaySession({ profileId, initialTurn = null, onChunk, onDone, onClose, onError }) {
  if (typeof WebSocket === "undefined") return null;
  let ticket = "";
  if (getApiToken()) {
    try {
      const tk = await apiJson("/api/v1/ws/ticket", { method: "POST" }, profileId);
      ticket = String(tk?.ticket || "");
      if (!ticket) throw new Error("WS_TICKET_UNAVAILABLE");
    } catch (err) {
      onError?.(err);
      return null;
    }
  }
  let ws = null;
  try {
    ws = new WebSocket(buildWebSocketUrl("/api/v1/ws/roleplay", ticket));
  } catch (err) {
    onError?.(err);
    return null;
  }
  let queuedTurn = initialTurn;
  ws.onopen = () => {
    if (queuedTurn && ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: "user_turn", ...queuedTurn }));
      queuedTurn = null;
    }
  };
  ws.onmessage = (ev) => {
    try {
      const msg = JSON.parse(ev.data);
      if (msg.type === "sentence_chunk") onChunk?.(msg);
      else if (msg.type === "turn_done") onDone?.(msg);
    } catch { /* ignore */ }
  };
  ws.onerror = (err) => onError?.(err);
  ws.onclose = () => onClose?.();
  return {
    sendTurn: (payload) => {
      if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "user_turn", ...payload }));
      else queuedTurn = payload;
    },
    bargeIn: () => {
      if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "barge_in" }));
    },
    close: () => {
      queuedTurn = null;
      try { ws?.close(); } catch { /* ignore */ }
      ws = null;
    },
  };
}

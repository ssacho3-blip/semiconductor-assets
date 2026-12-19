/**
 * Offline V4 Scripts, Practices & 30-Day Longitudinal Analytics Handler (modularized from offline-v4-router.js).
 */

import {
  loadMirroredPersonalCards,
  loadMirroredScripts,
  loadOfflinePracticeLedger,
  saveMirroredScriptsStrict,
  saveOfflinePracticeLedgerStrict,
} from "./v4-migration.js";
import { hasUntranslatedKorean, suggestEnglishChipsForTopic } from "./v4-app-viewmodel.js";
import { buildOfflineGradeVariants, buildOfflineRichScript, normalizeBeatMeaningsKo, splitDeliveryBeats } from "./offline-script-builder.js";
import { canPromoteCriterionToday } from "./script-practice-viewmodel.js";

function makeOfflinePayloadFingerprint(body) {
  return JSON.stringify({
    script_revision: Number(body?.script_revision || 1),
    stage: String(body?.stage || "listen"),
    fade_level: Number(body?.fade_level || 0),
    silent_mode: Boolean(body?.silent_mode),
    metric_source: body?.metric_source || null,
    duration_ms: body?.duration_ms ?? null,
    active_speech_ms: Number(body?.active_speech_ms || 0),
    word_match_pct: body?.word_match_pct ?? null,
    self_review_playback_done: Boolean(body?.self_review_playback_done),
    self_review_keywords_checked: Boolean(body?.self_review_keywords_checked),
  });
}

function makeConflictError(code) {
  return Object.assign(new Error(code), { status: 409 });
}

export function buildOfflineAnalytics(profileId, pack, days = 30) {
  const nowMs = Date.now();
  const cutoffMs = nowMs - Math.max(7, Math.min(90, Number(days || 30))) * 86_400_000;
  const scripts = loadMirroredScripts().filter((s) => s && !s.deleted_at_ms);
  const cards = loadMirroredPersonalCards().filter((c) => c && !c.deleted_at_ms);
  const ledger = loadOfflinePracticeLedger();
  const topics = Array.isArray(pack?.topics) ? pack.topics : [];

  const byTopic = new Map();
  for (const sc of scripts) {
    const tid = String(sc.topic_id || "home");
    if (!byTopic.has(tid)) byTopic.set(tid, []);
    byTopic.get(tid).push(sc);
  }
  const heatmap = topics.map((t) => {
    const items = byTopic.get(t.id) || [];
    const mastered = items.filter((x) => Number(x?.schedule?.relearning_sessions_completed || 0) >= 3).length;
    const stabs = items.map((x) => Number(x?.schedule?.fsrs_stability || 0));
    const avgStab = stabs.length ? Math.round((stabs.reduce((a, b) => a + b, 0) / stabs.length) * 100) / 100 : 0;
    return {
      topic_id: t.id,
      label_ko: t.ko || t.id,
      category: t.cat || "general",
      script_count: items.length,
      mastered_count: mastered,
      avg_stability_days: avgStab,
      status: mastered > 0 ? "mastered" : items.length > 0 ? "in_progress" : "untouched",
    };
  });

  const dailyMap = new Map();
  for (const entry of Object.values(ledger || {})) {
    const at = Number(entry?.at || 0);
    if (at < cutoffMs) continue;
    const ymd = new Date(at + 9 * 3600 * 1000).toISOString().slice(0, 10);
    dailyMap.set(ymd, (dailyMap.get(ymd) || 0) + 1);
  }
  const dailyPractice = Array.from(dailyMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([ymd, count]) => ({ ymd, count }));

  const pcStats = { total: cards.length, new: 0, learning: 0, review: 0, due_now: 0 };
  for (const c of cards) {
    const ph = String(c.phase || "new").toLowerCase();
    if (ph === "new" || ph === "learning" || ph === "review") pcStats[ph] += 1;
    else pcStats.learning += 1;
    if (Number(c.due_at_ms || 0) <= nowMs) pcStats.due_now += 1;
  }

  return {
    ok: true,
    profile_id: profileId,
    window_days: Number(days || 30),
    summary: {
      total_scripts: scripts.length,
      mastered_scripts: heatmap.reduce((acc, h) => acc + h.mastered_count, 0),
      covered_topics: heatmap.filter((h) => h.script_count > 0).length,
      total_topics: heatmap.length,
      practice_events_in_window: dailyPractice.reduce((acc, d) => acc + d.count, 0),
    },
    daily_practice: dailyPractice,
    topic_heatmap: heatmap,
    personal_cards: pcStats,
  };
}

export async function handleOfflineScriptRoutes({ sub, method, body, headers, qs, profileId, loadPack }) {
  if (sub === "analytics" && method === "GET") {
    return buildOfflineAnalytics(profileId, await loadPack(), Number(qs.get("days") || 30));
  }
  if (sub === "scripts/preview" && method === "POST") {
    const pack = await loadPack();
    const kws = Array.from(new Set((Array.isArray(body?.keywords) ? body.keywords : []).map((k) => String(k).trim()).filter(Boolean)));
    const topicId = String(body?.topic_id || "home").toLowerCase();
    const anchor = String(body?.personal_anchor_cue || "").trim();
    if (!anchor) throw new Error("PERSONAL_ANCHOR_REQUIRED");
    if (kws.length < 3 || kws.length > 5) throw new Error("KEYWORDS_REQUIRED");
    if (kws.some((k) => hasUntranslatedKorean(k))) {
      return {
        blocked_korean_input: true,
        message_ko: "오프라인 모드에서는 한글 키워드를 그대로 영어 문장에 섞지 않습니다. 아래 영어 추천 칩을 선택해 주세요.",
        suggested_chips: suggestEnglishChipsForTopic(topicId, pack?.ko_chips || {}),
      };
    }
    return buildOfflineRichScript({
      pack,
      topicId,
      questionRole: body?.question_role || "description",
      comboRole: body?.combo_role || "",
      targetGrade: body?.target_grade || "IH",
      anchor,
      keywords: kws,
      customNote: body?.custom_note || "",
      promptEn: body?.prompt_en || "",
    });
  }
  if (sub === "scripts" && method === "GET") {
    const tid = qs.get("topic_id");
    const sinceSeq = qs.get("since_seq") != null ? Number(qs.get("since_seq")) : null;
    if (sinceSeq !== null) {
      const delta = loadMirroredScripts().filter((s) => (!tid || s.topic_id === tid) && Number(s.change_seq || 0) > sinceSeq);
      const nextSeq = delta.reduce((m, s) => Math.max(m, Number(s.change_seq || 0)), sinceSeq);
      return { count: delta.length, scripts: delta, next_seq: nextSeq, tombstones_included: true };
    }
    const list = loadMirroredScripts().filter((s) => !s.deleted_at_ms && (!tid || s.topic_id === tid));
    return { count: list.length, scripts: list };
  }
  if (sub === "scripts" && method === "POST") {
    const list = loadMirroredScripts();
    const sid = String(body?.script_id || `loc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
    const text = String(body?.natural_script_en || "").trim();
    const kws = Array.from(new Set((Array.isArray(body?.keywords) ? body.keywords : []).map((k) => String(k).trim()).filter(Boolean))).slice(0, 5);
    const now = Date.now();
    const nextBeats = splitDeliveryBeats(text);
    const rawDeliv = body?.delivery && typeof body.delivery === "object" ? body.delivery : {};
    const safeExprs = Array.isArray(rawDeliv.key_expressions)
      ? rawDeliv.key_expressions.filter((e) => e && typeof e === "object" && !Array.isArray(e)).slice(0, 3)
      : [];
    const created = {
      script_id: sid,
      revision: 1,
      state: "ready",
      title: String(body?.title || "내 스크립트"),
      topic_id: String(body?.topic_id || "home"),
      question_role: String(body?.question_role || "description"),
      target_grade: String(body?.target_grade || "IH"),
      personal_anchor_cue: String(body?.personal_anchor_cue || body?.title || "내 경험"),
      keywords: kws,
      reusable_topics: Array.isArray(body?.reusable_topics) ? body.reusable_topics : [],
      natural_script_en: text,
      origin: String(body?.origin || "manual"),
      _syncPending: true,
      delivery: {
        format_version: 3,
        source_prompt_en: typeof rawDeliv.source_prompt_en === "string" ? rawDeliv.source_prompt_en.trim().slice(0, 400) : "",
        delivery_tip_ko: typeof rawDeliv.delivery_tip_ko === "string" ? rawDeliv.delivery_tip_ko.trim().slice(0, 200) : "",
        key_expressions: safeExprs,
        grade_variants: {},
        spoken_beats: nextBeats,
        closing_line_en: nextBeats[nextBeats.length - 1] || "",
        beat_meanings_ko: normalizeBeatMeaningsKo(rawDeliv.beat_meanings_ko, nextBeats, null, true, rawDeliv.spoken_beats),
      },
      schedule: { fade_level_max: 0, relearning_sessions_completed: 0, last_criterion_ymd: "", last_criterion_at_ms: 0, fsrs_stability: 0, fsrs_difficulty: 5.0, next_review_at_ms: 0 },
      created_at_ms: now,
      updated_at_ms: now,
    };
    list.unshift(created);
    const saved = saveMirroredScriptsStrict(list);
    if (!saved.ok) throw new Error(`STORAGE_WRITE_FAILED:${saved.reason}`);
    return created;
  }

  const singleScriptMatch = sub.match(/^scripts\/([^/]+)$/);
  if (singleScriptMatch && method === "GET") {
    const target = loadMirroredScripts().find((s) => s.script_id === singleScriptMatch[1] && !s.deleted_at_ms);
    if (!target) throw new Error("SCRIPT_NOT_FOUND");
    return target;
  }
  if (singleScriptMatch && method === "PATCH") {
    const sid = singleScriptMatch[1], list = loadMirroredScripts();
    const target = list.find((s) => s.script_id === sid && !s.deleted_at_ms);
    if (!target) throw new Error("SCRIPT_NOT_FOUND");
    const ifMatchRaw = headers?.["If-Match"] ?? headers?.["if-match"] ?? null;
    if (ifMatchRaw !== null) {
      const expectedRev = Number(String(ifMatchRaw).replace(/^"|"$/g, "").trim());
      if (!Number.isFinite(expectedRev) || expectedRev !== Number(target.revision || 1)) throw makeConflictError("REVISION_CONFLICT");
    }
    if (body?.title !== undefined) target.title = String(body.title).trim().slice(0, 120) || target.title;
    if (body?.personal_anchor_cue !== undefined) target.personal_anchor_cue = String(body.personal_anchor_cue).trim().slice(0, 120) || target.personal_anchor_cue;
    if (Array.isArray(body?.keywords) && body.keywords.length >= 3) target.keywords = body.keywords.map((k) => String(k).trim()).filter(Boolean).slice(0, 5);
    const prevBeats = Array.isArray(target.delivery?.spoken_beats) ? target.delivery.spoken_beats : null;
    if (body?.natural_script_en !== undefined) {
      const rawText = String(body.natural_script_en).trim();
      if (rawText.length > 4000) throw new Error("SCRIPT_TOO_LONG");
      if (rawText.length < 20) throw new Error("SCRIPT_TOO_SHORT");
      target.natural_script_en = rawText;
    }
    const patchDeliv = body?.delivery && typeof body.delivery === "object" && !Array.isArray(body.delivery) ? body.delivery : null;
    if (body?.natural_script_en !== undefined || patchDeliv) {
      const nextBeats = splitDeliveryBeats(target.natural_script_en);
      const merged = { ...(target.delivery || {}), format_version: 3, spoken_beats: nextBeats, grade_variants: {} };
      if (patchDeliv) {
        if (typeof patchDeliv.source_prompt_en === "string") merged.source_prompt_en = patchDeliv.source_prompt_en.trim().slice(0, 400);
        if (typeof patchDeliv.delivery_tip_ko === "string") merged.delivery_tip_ko = patchDeliv.delivery_tip_ko.trim().slice(0, 200);
        if (Array.isArray(patchDeliv.key_expressions) && patchDeliv.key_expressions.every((e) => e && typeof e === "object" && !Array.isArray(e))) {
          merged.key_expressions = patchDeliv.key_expressions.slice(0, 3);
        }
      }
      const hasOverrideKo = Boolean(patchDeliv && Object.prototype.hasOwnProperty.call(patchDeliv, "beat_meanings_ko"));
      const rawKo = hasOverrideKo ? patchDeliv.beat_meanings_ko : merged.beat_meanings_ko;
      merged.closing_line_en = nextBeats[nextBeats.length - 1] || "";
      merged.beat_meanings_ko = normalizeBeatMeaningsKo(rawKo, nextBeats, prevBeats, hasOverrideKo, patchDeliv?.spoken_beats);
      target.delivery = merged;
    }
    // Only stamp _serverRevision for server-originated IDs (never fake server confirmation for local-only loc_* IDs!)
    if (target._serverRevision === undefined && !/^(loc_|legacy_local_|imp_)/.test(String(target.script_id || ""))) {
      target._serverRevision = Number(target.revision || 1);
    }
    target.revision = Number(target.revision || 1) + 1;
    target.updated_at_ms = Date.now();
    target._syncPending = true;
    const saved = saveMirroredScriptsStrict(list);
    if (!saved.ok) throw new Error(`STORAGE_WRITE_FAILED:${saved.reason}`);
    return target;
  }
  if (singleScriptMatch && method === "DELETE") {
    const sid = singleScriptMatch[1], list = loadMirroredScripts();
    const target = list.find((s) => s.script_id === sid && !s.deleted_at_ms);
    if (!target) throw new Error("SCRIPT_NOT_FOUND");
    const now = Date.now();
    target.deleted_at_ms = now;
    target.updated_at_ms = now;
    target._syncPending = true;
    const saved = saveMirroredScriptsStrict(list);
    if (!saved.ok) throw new Error(`STORAGE_WRITE_FAILED:${saved.reason}`);
    return { deleted: true, script_id: sid };
  }

  const gradeVarMatch = sub.match(/^scripts\/([^/]+)\/grade-variants$/);
  if (gradeVarMatch && method === "POST") {
    const sid = gradeVarMatch[1], pack = await loadPack(), list = loadMirroredScripts();
    const target = list.find((s) => s.script_id === sid);
    if (!target) throw new Error("SCRIPT_NOT_FOUND");
    const variants = buildOfflineGradeVariants({
      pack, topicId: target.topic_id || "home", questionRole: target.question_role || "description",
      targetGrade: target.target_grade || "IH", keywords: target.keywords, naturalScriptEn: target.natural_script_en,
    });
    target.delivery = { ...(target.delivery || {}), grade_variants: variants };
    const saved = saveMirroredScriptsStrict(list);
    if (!saved.ok) throw new Error(`STORAGE_WRITE_FAILED:${saved.reason}`);
    return { script_id: sid, cached: false, grade_variants: variants };
  }

  const practiceMatch = sub.match(/^scripts\/([^/]+)\/practices$/);
  if (practiceMatch && method === "POST") {
    const sid = practiceMatch[1], list = loadMirroredScripts();
    const target = list.find((s) => s.script_id === sid);
    if (!target) throw new Error("SCRIPT_NOT_FOUND");
    const practiceId = String(body?.practice_id || "").trim();
    if (!practiceId) throw new Error("PRACTICE_ID_REQUIRED");
    const ledger = loadOfflinePracticeLedger();
    const ledgerKey = `${profileId}:${sid}:${practiceId}`;
    const fp = makeOfflinePayloadFingerprint(body);
    if (ledger[ledgerKey]) {
      if (ledger[ledgerKey].fp !== fp) throw makeConflictError("PRACTICE_IDEMPOTENCY_HASH_MISMATCH");
      return { idempotent_replay: true, practice_id: practiceId, promoted: false, schedule: target.schedule || {} };
    }
    if (Number(body?.script_revision || 0) !== Number(target.revision || 1)) throw makeConflictError("PRACTICE_REVISION_MISMATCH");
    const nowMs = Date.now();
    const studyDay = new Date(nowMs + 5 * 3600 * 1000).toISOString().slice(0, 10);
    const sch = target.schedule || { fade_level_max: 0, relearning_sessions_completed: 0, last_criterion_ymd: "", last_criterion_at_ms: 0, fsrs_stability: 0, fsrs_difficulty: 5.0, next_review_at_ms: 0 };
    const durMs = Number(body?.duration_ms || 0), activeMs = Number(body?.active_speech_ms || 0);
    const isSelfReview = body?.metric_source === "recorded_self_review" && body?.stage === "voice_check" && !body?.silent_mode && durMs >= 15000 && activeMs >= 15000 && activeMs <= durMs && Boolean(body?.self_review_playback_done) && Boolean(body?.self_review_keywords_checked);
    const isSttPass = (body?.metric_source === "whisper_stt" || body?.metric_source === "web_speech") && body?.stage === "voice_check" && !body?.silent_mode && durMs >= 5000 && Number(body?.word_match_pct || 0) >= 80;
    const promoted = !body?.silent_mode && Number(body?.fade_level || 0) >= 2 && (isSelfReview || isSttPass) && canPromoteCriterionToday(sch.last_criterion_ymd, sch.last_criterion_at_ms, studyDay, nowMs);
    ledger[ledgerKey] = { fp, promoted, at: nowMs };
    const savedL = saveOfflinePracticeLedgerStrict(ledger);
    if (!savedL.ok) throw new Error(`STORAGE_WRITE_FAILED:${savedL.reason}`);
    if (promoted) {
      sch.relearning_sessions_completed = Number(sch.relearning_sessions_completed || 0) + 1;
      sch.fade_level_max = Math.max(Number(sch.fade_level_max || 0), Number(body?.fade_level || 0));
      sch.last_criterion_ymd = studyDay;
      sch.last_criterion_at_ms = nowMs;
      const capDays = [1, 3, 7][Math.min(2, sch.relearning_sessions_completed - 1)];
      sch.next_review_at_ms = nowMs + capDays * 86_400_000;
      target.schedule = sch;
      target._scheduleDirty = true;
      target._syncPending = true;
      const prevPr = Array.isArray(target._pendingPractices) ? target._pendingPractices : [];
      target._pendingPractices = [...prevPr.slice(-9), { ...body, practice_id: practiceId }];
      const savedS = saveMirroredScriptsStrict(list);
      if (!savedS.ok) {
        delete ledger[ledgerKey];
        saveOfflinePracticeLedgerStrict(ledger);
        throw new Error(`STORAGE_WRITE_FAILED:${savedS.reason}`);
      }
    }
    const badgeKo = body?.silent_mode
      ? "무음 입모양 준비 완료!"
      : promoted
        ? "구술 인증 완료!"
        : "연습 기록 저장됨 (승격 기준 미달 또는 일일 승격 완료)";
    return { idempotent_replay: false, practice_id: practiceId, promoted, badge_ko: badgeKo, schedule: sch };
  }
  return null;
}

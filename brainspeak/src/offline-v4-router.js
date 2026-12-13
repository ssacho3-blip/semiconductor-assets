/**
 * V4 Standalone Offline Router — handles /api/v1/corpus/* and /api/v1/profile/{id}/scripts|drills|personal-cards
 * when running without FastAPI (GitHub Pages PWA / Android APK 310 Standalone).
 * Enforces strict storage ack, practice-ID idempotency, script_revision checks & non-destructive pending flags.
 */

import {
  loadMirroredPersonalCards,
  loadMirroredScripts,
  loadOfflinePracticeLedger,
  runLosslessV3ToV4Migration,
  saveMirroredPersonalCardsStrict,
  saveMirroredScriptsStrict,
  saveOfflinePracticeLedgerStrict,
} from "./v4-migration.js";
import {
  hasUntranslatedKorean,
  interleaveDrillsBySurveyAndTopic,
  SAMSUNG_PRESETS,
  suggestEnglishChipsForTopic,
} from "./v4-app-viewmodel.js";
import { setCachedOfflineCorpusPack } from "./offline-exam-helper.js";
import { canPromoteCriterionToday } from "./script-practice-viewmodel.js";

let cachedCorpusPack = null;

export async function loadOfflineCorpusPack() {
  if (cachedCorpusPack) {
    setCachedOfflineCorpusPack(cachedCorpusPack);
    return cachedCorpusPack;
  }
  try {
    const resp = await fetch("./data/corpus_pack_v4.json");
    if (!resp.ok) return null;
    cachedCorpusPack = await resp.json();
    setCachedOfflineCorpusPack(cachedCorpusPack);
    return cachedCorpusPack;
  } catch {
    return null;
  }
}

function loadOfflineSelectedSurveys() {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem("brainspeak_offline_store_v21") : null;
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed?.profile?.selected_surveys) ? parsed.profile.selected_surveys : [];
  } catch {
    return [];
  }
}

function splitBeatsMax12(text) {
  const sents = String(text || "").trim().split(/(?<=[.!?])\s+/).filter(Boolean);
  const out = [];
  for (const s of sents) {
    const words = s.split(/\s+/);
    if (words.length <= 12) out.push(s);
    else {
      for (let i = 0; i < words.length; i += 12) out.push(words.slice(i, i + 12).join(" "));
    }
  }
  return out;
}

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
  const err = new Error(code);
  err.status = 409;
  return err;
}

export async function tryHandleOfflineV4Route(path, method = "GET", body = null) {
  const cleanPath = String(path || "").split("?")[0];
  const qs = new URLSearchParams(String(path || "").includes("?") ? String(path).split("?")[1] : "");
  const m = String(method || "GET").toUpperCase();

  if (cleanPath === "/api/v1/corpus/presets" && m === "GET") {
    return { presets: Object.values(SAMSUNG_PRESETS) };
  }

  if (cleanPath.startsWith("/api/v1/corpus/")) {
    const pack = await loadOfflineCorpusPack();
    if (!pack) throw new Error("OFFLINE_CORPUS_UNAVAILABLE");
    if (cleanPath === "/api/v1/corpus/topics") {
      const cat = qs.get("category");
      const items = (pack.topics || [])
        .filter((t) => !cat || t.cat === cat)
        .map((t) => ({
          topic_id: t.id, category: t.cat, survey_group: t.grp,
          name_en: t.en, name_ko: t.ko, frequency_tier: t.tier, keywords: t.kw, bridges: t.br,
        }));
      return { count: items.length, topics: items };
    }
    if (cleanPath === "/api/v1/corpus/anchors") {
      const tid = qs.get("topic_id");
      const items = (pack.anchors || [])
        .filter((a) => !tid || a.tid === tid)
        .map((a) => ({
          anchor_id: a.id, topic_id: a.tid, grade_band: a.g,
          question_en: a.q, answer_en: a.a, diff_note_ko: a.note, keywords: a.kw,
        }));
      return { count: items.length, anchors: items };
    }
    if (cleanPath === "/api/v1/corpus/roleplays") {
      const rpDrills = (pack.drills || []).filter((d) => d.ct === "roleplay");
      const map = new Map();
      for (const d of rpDrills) {
        const base = d.id.replace(/_q1[123]$/, "");
        if (!map.has(base)) map.set(base, { scenario_id: base, topic_id: d.tid });
        const slot = map.get(base);
        const item = {
          question_id: d.id, topic_id: d.tid, combo_type: d.ct, combo_role: d.role,
          combo_slot_badge: d.badge, prompt_en: d.en, prompt_hint_ko: d.ko,
          keywords: d.kw, is_phone_ui: d.role === "rp_ask" || d.role === "rp_problem",
        };
        if (d.role === "rp_ask") slot.q11 = item;
        if (d.role === "rp_problem") slot.q12 = item;
        if (d.role === "rp_past") slot.q13 = item;
      }
      const sets = Array.from(map.values()).filter((s) => s.q11 && s.q12 && s.q13);
      return { count: sets.length, roleplay_sets: sets };
    }
  }

  const profMatch = cleanPath.match(/^\/api\/v1\/profile\/([^/]+)\/(.+)$/);
  if (!profMatch) return null;
  const profileId = profMatch[1];
  runLosslessV3ToV4Migration();
  const sub = profMatch[2];

  if (sub === "scripts/preview" && m === "POST") {
    const pack = await loadOfflineCorpusPack();
    const kws = Array.from(
      new Set((Array.isArray(body?.keywords) ? body.keywords : []).map((k) => String(k).trim()).filter(Boolean))
    );
    const topicId = String(body?.topic_id || "home").toLowerCase();
    const anchor = String(body?.personal_anchor_cue || "").trim();
    if (!anchor) throw new Error("PERSONAL_ANCHOR_REQUIRED");
    if (kws.length < 3 || kws.length > 5) throw new Error("KEYWORDS_REQUIRED");
    if (kws.some((k) => hasUntranslatedKorean(k))) {
      const chips = suggestEnglishChipsForTopic(topicId, pack?.ko_chips || {});
      return {
        blocked_korean_input: true,
        message_ko: "오프라인 모드에서는 한글 키워드를 그대로 영어 문장에 섞지 않습니다. 아래 영어 추천 칩을 선택해 주세요.",
        suggested_chips: chips,
      };
    }
    const grade = String(body?.target_grade || "IH").toUpperCase();
    const role = String(body?.question_role || "description").toLowerCase();
    const noteRaw = String(body?.custom_note || "").trim();
    const enNote = noteRaw && !hasUntranslatedKorean(noteRaw) && noteRaw.length >= 15
      ? (/[.!?]$/.test(noteRaw) ? noteRaw : `${noteRaw}.`)
      : "";
    const k3 = kws[3] ? ` Along with that, ${kws[3]} always adds a nice touch.` : "";
    let scriptEn = "";
    if (role === "past") {
      scriptEn = `Looking back, one memorable experience with ${kws[0]} really stands out to me. At the time, ${kws[1]} caught me completely off guard, so I ended up focusing on ${kws[2]}.${k3} ${enNote || "Even now, I still smile whenever I think back on that day."}`;
    } else if (role === "routine") {
      scriptEn = `Whenever I have some free time, I usually start with ${kws[0]}. After that, I take my time enjoying ${kws[1]} and wrap things up with ${kws[2]}.${k3} ${enNote || "Following that simple routine really helps me unwind."}`;
    } else if (role === "compare") {
      scriptEn = `Compared to a few years ago, my approach to ${kws[0]} has changed quite a bit. These days I pay much more attention to ${kws[1]} rather than just ${kws[2]}.${k3} ${enNote || "Overall, that shift has made a noticeable difference in my daily life."}`;
    } else if (role === "roleplay") {
      scriptEn = `Hi, I'm calling to ask a few quick questions about ${kws[0]}. First, could you share the details regarding ${kws[1]} and let me know if ${kws[2]} is available?${k3} ${enNote || "I'd really appreciate it so I can plan ahead."}`;
    } else if (role === "issue") {
      scriptEn = `Lately, ${kws[0]} has become a big talking point for a lot of people. On one hand, ${kws[1]} brings clear convenience, while on the other hand, ${kws[2]} raises real concerns.${k3} ${enNote || "Personally, I think finding a practical balance is the smartest way forward."}`;
    } else if (grade === "IM2" || grade === "IM1" || grade === "IL") {
      scriptEn = `I really enjoy ${kws[0]}. What I like most about it is ${kws[1]}. Usually, I spend time with ${kws[2]} when I want to relax.${k3} ${enNote || "Overall, it always puts me in a great mood."}`;
    } else {
      scriptEn = `Honestly, when it comes to ${kws[0]}, a few vivid details immediately come to mind. What draws me in most is ${kws[1]}, and on top of that, ${kws[2]} makes the whole experience memorable.${k3} ${enNote || "All things considered, it's one of my favorite ways to recharge my batteries."}`;
    }
    scriptEn = scriptEn.replace(/\s+/g, " ").trim();
    return {
      topic_id: topicId,
      question_role: role,
      target_grade: grade,
      personal_anchor_cue: anchor,
      keywords: kws,
      natural_script_en: scriptEn,
      delivery: { spoken_beats: splitBeatsMax12(scriptEn), key_expressions: [], grade_variants: {} },
      origin: "manual",
      source: "LOCAL_TEMPLATE",
    };
  }

  if (sub === "scripts" && m === "GET") {
    const tid = qs.get("topic_id");
    const list = loadMirroredScripts().filter((s) => !s.deleted_at_ms && (!tid || s.topic_id === tid));
    return { count: list.length, scripts: list };
  }

  if (sub === "scripts" && m === "POST") {
    const list = loadMirroredScripts();
    const sid = String(body?.script_id || `loc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
    const text = String(body?.natural_script_en || "").trim();
    const kws = Array.from(
      new Set((Array.isArray(body?.keywords) ? body.keywords : []).map((k) => String(k).trim()).filter(Boolean))
    ).slice(0, 5);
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
      delivery: body?.delivery || { spoken_beats: splitBeatsMax12(text), key_expressions: [], grade_variants: {} },
      schedule: {
        fade_level_max: 0, relearning_sessions_completed: 0,
        last_criterion_ymd: "", last_criterion_at_ms: 0,
        fsrs_stability: 0, fsrs_difficulty: 5.0, next_review_at_ms: 0,
      },
      created_at_ms: Date.now(),
      updated_at_ms: Date.now(),
    };
    list.unshift(created);
    const saved = saveMirroredScriptsStrict(list);
    if (!saved.ok) throw new Error(`STORAGE_WRITE_FAILED:${saved.reason}`);
    return created;
  }

  const gradeVarMatch = sub.match(/^scripts\/([^/]+)\/grade-variants$/);
  if (gradeVarMatch && m === "POST") {
    const sid = gradeVarMatch[1];
    const list = loadMirroredScripts();
    const target = list.find((s) => s.script_id === sid);
    if (!target) throw new Error("SCRIPT_NOT_FOUND");
    const kws = Array.isArray(target.keywords) && target.keywords.length >= 3 ? target.keywords : ["experience", "routine", "memory"];
    const variants = {
      IM2: { grade: "IM2", script_en: `I like ${kws[0]}. It has ${kws[1]} and I enjoy ${kws[2]} on weekends.`, note_ko: "IM2 핵심 4문장" },
      IH: { grade: "IH", script_en: target.natural_script_en, note_ko: "IH 자연 문단" },
      AL: { grade: "AL", script_en: `Honestly, when it comes to ${kws[0]}, ${kws[1]} completely shaped how I appreciate ${kws[2]} over the years.`, note_ko: "AL 심화 문단" },
    };
    target.delivery = { ...(target.delivery || {}), grade_variants: variants };
    const saved = saveMirroredScriptsStrict(list);
    if (!saved.ok) throw new Error(`STORAGE_WRITE_FAILED:${saved.reason}`);
    return { script_id: sid, cached: false, grade_variants: variants };
  }

  const practiceMatch = sub.match(/^scripts\/([^/]+)\/practices$/);
  if (practiceMatch && m === "POST") {
    const sid = practiceMatch[1];
    const list = loadMirroredScripts();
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
    if (Number(body?.script_revision || 0) !== Number(target.revision || 1)) {
      throw makeConflictError("PRACTICE_REVISION_MISMATCH");
    }
    const nowMs = Date.now();
    const studyDay = new Date(nowMs + 5 * 3600 * 1000).toISOString().slice(0, 10);
    const sch = target.schedule || {
      fade_level_max: 0, relearning_sessions_completed: 0,
      last_criterion_ymd: "", last_criterion_at_ms: 0, fsrs_stability: 0, fsrs_difficulty: 5.0, next_review_at_ms: 0,
    };
    const durMs = Number(body?.duration_ms || 0);
    const activeMs = Number(body?.active_speech_ms || 0);
    const isSelfReview =
      body?.metric_source === "recorded_self_review" &&
      body?.stage === "voice_check" &&
      !body?.silent_mode &&
      durMs >= 15000 &&
      activeMs >= 15000 &&
      activeMs <= durMs &&
      Boolean(body?.self_review_playback_done) &&
      Boolean(body?.self_review_keywords_checked);
    const isSttPass =
      (body?.metric_source === "whisper_stt" || body?.metric_source === "web_speech") &&
      body?.stage === "voice_check" &&
      !body?.silent_mode &&
      Number(body?.word_match_pct || 0) >= 80;
    const promoted =
      !body?.silent_mode &&
      Number(body?.fade_level || 0) >= 2 &&
      (isSelfReview || isSttPass) &&
      canPromoteCriterionToday(sch.last_criterion_ymd, sch.last_criterion_at_ms, studyDay, nowMs);
    // P1-08: Persist practice ledger FIRST before mutating schedule so ledger failure never leaves unrecorded promotion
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
      const savedS = saveMirroredScriptsStrict(list);
      if (!savedS.ok) {
        delete ledger[ledgerKey];
        saveOfflinePracticeLedgerStrict(ledger);
        throw new Error(`STORAGE_WRITE_FAILED:${savedS.reason}`);
      }
    }
    return { idempotent_replay: false, practice_id: practiceId, promoted, schedule: sch };
  }

  if (sub === "drills" && m === "GET") {
    const pack = await loadOfflineCorpusPack();
    if (!pack) return { count: 0, drills: [] };
    const tid = qs.get("topic_id");
    const ct = qs.get("combo_type");
    const cr = qs.get("combo_role");
    const lim = Math.max(1, Math.min(200, Number(qs.get("limit") || 40)));
    const scripts = loadMirroredScripts();
    const filtered = (pack.drills || []).filter((d) => (!tid || d.tid === tid) && (!ct || d.ct === ct) && (!cr || d.role === cr));
    const ordered = tid
      ? filtered.slice(0, lim)
      : interleaveDrillsBySurveyAndTopic(filtered, loadOfflineSelectedSurveys(), lim, ct === "roleplay" ? 3 : 1);
    const drills = ordered.map((d) => {
        const direct = scripts.find((s) => s.topic_id === d.tid);
        const reuse = !direct ? scripts.find((s) => (s.reusable_topics || []).includes(d.tid)) : null;
        const matched = direct || reuse;
        return {
          question_id: d.id, topic_id: d.tid, combo_type: d.ct, combo_role: d.role,
          combo_slot_badge: d.badge, prompt_en: d.en, prompt_hint_ko: d.ko, keywords: d.kw,
          is_phone_ui: d.role === "rp_ask" || d.role === "rp_problem",
          story_hint: matched
            ? {
                match_type: direct ? "direct" : "reusable",
                script_id: matched.script_id,
                title: matched.title,
                personal_anchor_cue: matched.personal_anchor_cue,
                keywords: matched.keywords,
              }
            : null,
        };
      });
    return { count: drills.length, drills };
  }

  if (sub === "personal-cards" && m === "GET") {
    const cards = loadMirroredPersonalCards();
    return { count: cards.length, cards };
  }

  if (sub === "personal-cards" && m === "POST") {
    const cards = loadMirroredPersonalCards();
    const expr = String(body?.expression || "").trim();
    if (!expr) throw new Error("EXPRESSION_REQUIRED");
    const existing = cards.find((c) => c.expression.toLowerCase() === expr.toLowerCase());
    if (existing) return { created: false, card: existing };
    const card = {
      card_id: `pc_loc_${Date.now()}`,
      expression: expr,
      meaning_ko: String(body?.meaning_ko || "내 스크립트 표현"),
      example_en: String(body?.example_en || expr),
      source_script_id: body?.source_script_id || null,
      personal_state: "personal",
      _syncPending: true,
      reps: 0,
      due_at_ms: Date.now(),
    };
    cards.unshift(card);
    const saved = saveMirroredPersonalCardsStrict(cards);
    if (!saved.ok) throw new Error(`STORAGE_WRITE_FAILED:${saved.reason}`);
    return { created: true, card };
  }

  return null;
}

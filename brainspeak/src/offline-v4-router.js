/**
 * V5 Thin Offline Router Dispatcher — delegates corpus, drills, scripts/analytics, and personal-cards
 * to dedicated low-CC sub-handlers so every module stays well below the 450-LOC static gate.
 */

import { loadMirroredScripts, runLosslessV3ToV4Migration } from "./v4-migration.js";
import { interleaveDrillsBySurveyAndTopic, SAMSUNG_PRESETS } from "./v4-app-viewmodel.js";
import { filterDrillsForUserSurveys } from "./v4-survey-viewmodel.js";
import { setCachedOfflineCorpusPack } from "./offline-exam-helper.js";
import { handleOfflineScriptRoutes } from "./offline-v4-scripts-handler.js";
import { handleOfflineCardRoutes } from "./offline-v4-cards-handler.js";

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

function loadOfflineProfileMeta() {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem("brainspeak_offline_store_v21") : null;
    if (!raw) return { selectedSurveys: [], targetGrade: "" };
    const parsed = JSON.parse(raw);
    return {
      selectedSurveys: Array.isArray(parsed?.profile?.selected_surveys) ? parsed.profile.selected_surveys : [],
      targetGrade: String(parsed?.profile?.target_grade || "").trim().toUpperCase(),
    };
  } catch {
    return { selectedSurveys: [], targetGrade: "" };
  }
}

async function handleCorpusRoute(cleanPath, qs) {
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
  return null;
}

async function handleDrillsRoute(qs) {
  const pack = await loadOfflineCorpusPack();
  if (!pack) return { count: 0, drills: [] };
  const tid = qs.get("topic_id");
  const ct = qs.get("combo_type");
  const cr = qs.get("combo_role");
  const diffRaw = qs.get("difficulty");
  const diffVal = diffRaw !== null && diffRaw !== "" ? Math.max(1, Math.min(6, Number(diffRaw))) : null;
  const lim = Math.max(1, Math.min(200, Number(qs.get("limit") || 40)));
  const profMeta = loadOfflineProfileMeta();
  const targetGrade = String(qs.get("target_grade") || profMeta.targetGrade || "").trim().toUpperCase();
  const readyScripts = loadMirroredScripts().filter((s) => s && !s.deleted_at_ms && s.state === "ready");
  const selectedSurveys = profMeta.selectedSurveys;
  const hasNoSports = selectedSurveys.some((s) => String(s || "").trim().toLowerCase() === "no_sports");
  const sportsSet = new Set(["gym_fitness", "jogging", "racket_golf_swim", "camping_hiking"]);
  const filtered = (pack.drills || []).filter((d) => {
    if (tid && d.tid !== tid) return false;
    if (ct && d.ct !== ct) return false;
    if (cr && d.role !== cr) return false;
    if (hasNoSports && sportsSet.has(String(d.tid || "").trim().toLowerCase())) return false;
    if (diffVal !== null && (Number(d.dmin || 2) > diffVal || diffVal > Number(d.dmax || 6))) return false;
    return true;
  });
  const scoped = tid ? filtered : filterDrillsForUserSurveys(filtered, selectedSurveys, ct);
  const ordered = tid
    ? scoped.slice(0, lim)
    : interleaveDrillsBySurveyAndTopic(scoped, selectedSurveys, lim, ct === "roleplay" ? 3 : 1);
  const pickHint = (list) => {
    if (!list.length) return null;
    if (!targetGrade) return list[0];
    return list.find((s) => String(s.target_grade || "").trim().toUpperCase() === targetGrade) || list[0];
  };
  const drills = ordered.map((d) => {
    const direct = pickHint(readyScripts.filter((s) => s.topic_id === d.tid));
    const reuse = !direct ? pickHint(readyScripts.filter((s) => (s.reusable_topics || []).includes(d.tid))) : null;
    const matched = direct || reuse;
    return {
      question_id: d.id, topic_id: d.tid, combo_type: d.ct, combo_role: d.role,
      combo_slot_badge: d.badge, prompt_en: d.en, prompt_hint_ko: d.ko, keywords: d.kw,
      difficulty_min: Number(d.dmin || 2), difficulty_max: Number(d.dmax || 6),
      is_phone_ui: d.role === "rp_ask" || d.role === "rp_problem",
      story_hint: matched
        ? {
            match_type: direct ? "direct" : "reusable",
            script_id: matched.script_id,
            title: matched.title,
            personal_anchor_cue: matched.personal_anchor_cue,
            keywords: matched.keywords,
            target_grade: matched.target_grade || "",
          }
        : null,
    };
  });
  return { count: drills.length, drills };
}

export async function tryHandleOfflineV4Route(path, method = "GET", body = null, headers = {}) {
  const cleanPath = String(path || "").split("?")[0];
  const qs = new URLSearchParams(String(path || "").includes("?") ? String(path).split("?")[1] : "");
  const m = String(method || "GET").toUpperCase();

  if (cleanPath === "/api/v1/corpus/presets" && m === "GET") {
    return { presets: Object.values(SAMSUNG_PRESETS) };
  }
  if (cleanPath.startsWith("/api/v1/corpus/")) {
    return handleCorpusRoute(cleanPath, qs);
  }

  const profMatch = cleanPath.match(/^\/api\/v1\/profile\/([^/]+)\/(.+)$/);
  if (!profMatch) return null;
  const profileId = profMatch[1];
  const sub = profMatch[2];
  runLosslessV3ToV4Migration();

  if (sub === "drills" && m === "GET") return handleDrillsRoute(qs);
  if (sub.startsWith("personal-cards")) return handleOfflineCardRoutes({ sub, method: m, body });
  if (sub.startsWith("scripts") || sub === "analytics") {
    return handleOfflineScriptRoutes({ sub, method: m, body, headers, qs, profileId, loadPack: loadOfflineCorpusPack });
  }
  return null;
}

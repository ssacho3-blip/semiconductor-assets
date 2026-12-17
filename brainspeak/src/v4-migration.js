/**
 * V4 Client-Side Lossless Migration (story_bank -> user_scripts),
 * Non-Destructive Online -> Offline Read-Through Merge & Step 2 WAV Ring-Buffer GC (P0-03, P0-04).
 */

const LS_V4_SCRIPTS_KEY = "brainspeak_v4_scripts_cache_v1";
const LS_V4_CARDS_KEY = "brainspeak_v4_personal_cards_v1";
const LS_V4_PRACTICE_LEDGER_KEY = "brainspeak_v4_practice_ledger_v1";
const LS_V4_MIGRATED_KEY = "brainspeak_v4_migrated_flag_v1";
const LS_LEGACY_STORE_KEYS = [
  "brainspeak_offline_store_v21",
  "brainspeak_offline_store_v1",
  "voxprep_offline_store_v21",
];
const MAX_STEP2_AUDIO_RING_SIZE = 3;

const step2MemoryAudioRing = new Map();

function hasLocalStorage() {
  try {
    return typeof localStorage !== "undefined" && localStorage !== null;
  } catch {
    return false;
  }
}

export function cacheStep2AudioInMemory(scriptId, blobUrl) {
  if (!scriptId || !blobUrl) return;
  const list = step2MemoryAudioRing.get(scriptId) || [];
  list.push(blobUrl);
  while (list.length > MAX_STEP2_AUDIO_RING_SIZE) {
    const oldest = list.shift();
    try {
      if (oldest && typeof URL !== "undefined" && URL.revokeObjectURL) {
        URL.revokeObjectURL(oldest);
      }
    } catch { /* ignore */ }
  }
  step2MemoryAudioRing.set(scriptId, list);
}

export function clearStep2MemoryAudio(scriptId) {
  const list = step2MemoryAudioRing.get(scriptId) || [];
  for (const url of list) {
    try {
      if (typeof URL !== "undefined" && URL.revokeObjectURL) URL.revokeObjectURL(url);
    } catch { /* ignore */ }
  }
  step2MemoryAudioRing.delete(scriptId);
}

function readJsonArraySafe(key) {
  if (!hasLocalStorage()) return { ok: true, items: [] };
  const raw = localStorage.getItem(key);
  if (!raw) return { ok: true, items: [] };
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new Error("NOT_ARRAY");
    return { ok: true, items: parsed };
  } catch {
    // P0-03/04: Quarantine corrupt data instead of silently turning it into [] and overwriting
    try { localStorage.setItem(`${key}_corrupt_backup`, raw); } catch { /* ignore */ }
    return { ok: false, items: [], corrupted: true };
  }
}

export function loadMirroredScriptsStrict() {
  return readJsonArraySafe(LS_V4_SCRIPTS_KEY);
}

export function loadMirroredScripts() {
  return readJsonArraySafe(LS_V4_SCRIPTS_KEY).items;
}

export function saveMirroredScriptsStrict(scripts) {
  if (!hasLocalStorage() || !Array.isArray(scripts)) {
    return { ok: false, reason: "STORAGE_UNAVAILABLE" };
  }
  const cur = readJsonArraySafe(LS_V4_SCRIPTS_KEY);
  if (cur.corrupted) return { ok: false, reason: "CORRUPT_STORE_QUARANTINED" };
  try {
    localStorage.setItem(LS_V4_SCRIPTS_KEY, JSON.stringify(scripts));
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: String(err?.name || "STORAGE_WRITE_FAILED") };
  }
}

/** Non-destructive merge: preserves locally-created scripts & ALL offline _scheduleDirty promotions on online refresh (P0-03, P1-08). */
export function mirrorScriptsReadThrough(serverScripts) {
  if (!Array.isArray(serverScripts)) return { ok: false, reason: "INVALID_COLLECTION" };
  const existingRead = readJsonArraySafe(LS_V4_SCRIPTS_KEY);
  if (!existingRead.ok) return { ok: false, reason: "CORRUPT_STORE_QUARANTINED" };
  const existing = existingRead.items;
  const existingById = new Map(existing.map((s) => [s?.script_id, s]));
  const mergedServer = serverScripts.map((srv) => {
    const loc = existingById.get(srv?.script_id);
    if (loc?._syncPending) return loc;
    const rev = Number(srv?.revision || 1);
    if (
      loc?._scheduleDirty &&
      Number(loc.schedule?.relearning_sessions_completed || 0) > Number(srv.schedule?.relearning_sessions_completed || 0)
    ) {
      return { ...srv, _serverRevision: rev, schedule: loc.schedule, _scheduleDirty: true };
    }
    return { ...srv, _serverRevision: rev, _syncPending: false };
  });
  const serverIds = new Set(serverScripts.map((s) => s?.script_id).filter(Boolean));
  const pendingLocal = existing.filter(
    (s) => s && !serverIds.has(s.script_id) && (s._syncPending === true || s._scheduleDirty === true)
  );
  return saveMirroredScriptsStrict([...pendingLocal, ...mergedServer]);
}

export function loadMirroredPersonalCardsStrict() {
  return readJsonArraySafe(LS_V4_CARDS_KEY);
}

export function loadMirroredPersonalCards() {
  return readJsonArraySafe(LS_V4_CARDS_KEY).items;
}

export function saveMirroredPersonalCardsStrict(cards) {
  if (!hasLocalStorage() || !Array.isArray(cards)) {
    return { ok: false, reason: "STORAGE_UNAVAILABLE" };
  }
  const cur = readJsonArraySafe(LS_V4_CARDS_KEY);
  if (cur.corrupted) return { ok: false, reason: "CORRUPT_STORE_QUARANTINED" };
  try {
    const personalOnly = cards.filter((c) => c && (!c.personal_state || c.personal_state === "personal"));
    localStorage.setItem(LS_V4_CARDS_KEY, JSON.stringify(personalOnly));
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: String(err?.name || "STORAGE_WRITE_FAILED") };
  }
}

export function mirrorPersonalCardsReadThrough(serverCards) {
  if (!Array.isArray(serverCards)) return { ok: false, reason: "INVALID_COLLECTION" };
  const existingRead = readJsonArraySafe(LS_V4_CARDS_KEY);
  if (!existingRead.ok) return { ok: false, reason: "CORRUPT_STORE_QUARANTINED" };
  const existing = existingRead.items;
  const existingById = new Map(existing.map((c) => [c?.card_id, c]));
  const mergedServer = serverCards.map((srv) => {
    const loc = existingById.get(srv?.card_id);
    if (loc?._syncPending) return loc;
    return srv;
  });
  const serverIds = new Set(serverCards.map((c) => c?.card_id).filter(Boolean));
  const serverExprs = new Set(serverCards.map((c) => String(c?.expression || "").toLowerCase()));
  const pendingLocal = existing.filter((c) => {
    if (!c || serverIds.has(c.card_id)) return false;
    if (c._syncPending === true || (Array.isArray(c._pendingReviews) && c._pendingReviews.length > 0)) return true;
    return String(c.card_id || "").startsWith("pc_loc_") && !serverExprs.has(String(c.expression || "").toLowerCase());
  });
  return saveMirroredPersonalCardsStrict([...pendingLocal, ...mergedServer]);
}

export function mirrorProfileReadThrough(profileObj, forceOverwrite = false) {
  if (typeof window === "undefined" || !profileObj || typeof profileObj !== "object") {
    return { ok: false, reason: "INVALID_PROFILE" };
  }
  try {
    const raw = window.localStorage.getItem("brainspeak_offline_store_v21");
    const parsed = raw ? JSON.parse(raw) : null;
    const store = parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed : { profile: {}, cards: [], daily: {}, sessions: {} };
    if (!forceOverwrite && store.profile?._profileSyncPending === true) {
      return { ok: true, preservedPendingLocal: true };
    }
    const nextProf = { ...(store.profile || {}), ...profileObj, _profileSyncPending: false };
    delete nextProf._profileLocalUpdatedAtMs;
    store.profile = nextProf;
    window.localStorage.setItem("brainspeak_offline_store_v21", JSON.stringify(store));
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: String(err?.message || "STORAGE_WRITE_FAILED") };
  }
}

export function loadPendingOfflineProfile() {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem("brainspeak_offline_store_v21");
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed?.profile?._profileSyncPending === true ? parsed.profile : null;
  } catch {
    return null;
  }
}

export async function pullFullProfileFromServer(profileId, apiJsonFn, isOfflineFn) {
  const isOff = () => typeof isOfflineFn === "function" && Boolean(isOfflineFn());
  if (typeof apiJsonFn !== "function" || isOff()) return { ok: false, skipped: true, scriptsCount: 0, cardsCount: 0 };
  const enc = encodeURIComponent(profileId);
  const prof = await apiJsonFn(`/api/v1/profile/${enc}`, {}, profileId);
  if (isOff() || !prof?.profile_id) return { ok: false, skipped: isOff(), scriptsCount: 0, cardsCount: 0 };
  const pRes = mirrorProfileReadThrough(prof, false);
  const scRes = await apiJsonFn(`/api/v1/profile/${enc}/scripts`, {}, profileId);
  if (isOff() || !Array.isArray(scRes?.scripts)) return { ok: false, skipped: isOff(), scriptsCount: 0, cardsCount: 0 };
  const sRes = mirrorScriptsReadThrough(scRes.scripts);
  const pcRes = await apiJsonFn(`/api/v1/profile/${enc}/personal-cards`, {}, profileId);
  if (isOff() || !Array.isArray(pcRes?.cards)) return { ok: false, skipped: isOff(), scriptsCount: 0, cardsCount: 0 };
  const cRes = mirrorPersonalCardsReadThrough(pcRes.cards);
  const mirrorOk = Boolean(pRes?.ok && sRes?.ok && cRes?.ok);
  return { ok: mirrorOk, mirrorOk, profile: prof, scriptsCount: scRes.scripts.length, cardsCount: pcRes.cards.length };
}

export function loadOfflinePracticeLedgerStrict() {
  if (!hasLocalStorage()) return { ok: true, ledger: {} };
  const raw = localStorage.getItem(LS_V4_PRACTICE_LEDGER_KEY);
  if (!raw) return { ok: true, ledger: {} };
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("NOT_OBJECT");
    return { ok: true, ledger: parsed };
  } catch {
    try { localStorage.setItem(`${LS_V4_PRACTICE_LEDGER_KEY}_corrupt_backup`, raw); } catch { /* ignore */ }
    return { ok: false, ledger: {}, corrupted: true };
  }
}

export function loadOfflinePracticeLedger() {
  return loadOfflinePracticeLedgerStrict().ledger;
}

export function saveOfflinePracticeLedgerStrict(ledger) {
  if (!hasLocalStorage() || !ledger || typeof ledger !== "object") {
    return { ok: false, reason: "STORAGE_UNAVAILABLE" };
  }
  const cur = loadOfflinePracticeLedgerStrict();
  if (cur.corrupted) return { ok: false, reason: "CORRUPT_LEDGER_QUARANTINED" };
  try {
    localStorage.setItem(LS_V4_PRACTICE_LEDGER_KEY, JSON.stringify(ledger));
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: String(err?.name || "STORAGE_WRITE_FAILED") };
  }
}

export function runLosslessV3ToV4Migration() {
  if (!hasLocalStorage()) return { migrated: 0, preservedLegacy: true };
  try {
    if (localStorage.getItem(LS_V4_MIGRATED_KEY) === "1") {
      return { migrated: 0, preservedLegacy: true, alreadyDone: true };
    }
    let legacy = null;
    for (const key of LS_LEGACY_STORE_KEYS) {
      const candidate = localStorage.getItem(key);
      if (!candidate) continue;
      try {
        const parsed = JSON.parse(candidate);
        if (parsed && typeof parsed === "object" && Array.isArray(parsed?.profile?.story_bank) && parsed.profile.story_bank.length > 0) {
          legacy = parsed;
          break;
        }
      } catch {
        // Ignore corrupt/unparseable candidate and continue checking fallback legacy keys
      }
    }
    if (!legacy) {
      localStorage.setItem(LS_V4_MIGRATED_KEY, "1");
      return { migrated: 0, preservedLegacy: true };
    }
    const storyBank = legacy?.profile?.story_bank;
    const existingV4 = loadMirroredScripts();
    const existingIds = new Set(existingV4.map((s) => s.script_id));
    let added = 0;

    if (Array.isArray(storyBank)) {
      for (let i = 0; i < storyBank.length; i += 1) {
        const item = storyBank[i];
        if (!item || typeof item !== "object") continue;
        const sid = `legacy_local_${i}_${String(item.title || "story").slice(0, 24).replace(/\W+/g, "_")}`;
        if (existingIds.has(sid)) continue;
        const text = String(item.natural_script_en || item.raw_text || "").trim();
        if (text.length < 20) continue; // Skip empty built-in placeholder story_bank items (never create unplayable drafts or push junk!)
        const kws = Array.isArray(item.keywords) ? item.keywords.slice(0, 5) : [];
        existingV4.push({
          script_id: sid,
          revision: 1,
          state: text.length >= 20 && text.length <= 4000 && kws.length >= 3 ? "ready" : "draft",
          title: String(item.title || `이전 스토리 ${i + 1}`).slice(0, 120),
          topic_id: String(item.topic || (item.reusable_topics && item.reusable_topics[0]) || "home"),
          question_role: String(item.question_role || "description"),
          target_grade: String(item.target_grade || legacy?.profile?.target_grade || "IH"),
          personal_anchor_cue: String(item.personal_anchor_cue || item.title || "내 이전 스토리").slice(0, 120),
          keywords: kws,
          reusable_topics: Array.isArray(item.reusable_topics) ? item.reusable_topics : [],
          natural_script_en: text.slice(0, 4000),
          origin: "legacy",
          _syncPending: true,
          delivery: {
            spoken_beats: text ? text.slice(0, 4000).split(/(?<=[.!?])\s+/).filter(Boolean) : [],
            key_expressions: [],
            grade_variants: {},
          },
          schedule: {
            fade_level_max: 0,
            relearning_sessions_completed: 0,
            last_criterion_ymd: "",
            last_criterion_at_ms: 0,
            fsrs_stability: 0,
            fsrs_difficulty: 5.0,
            next_review_at_ms: 0,
          },
          updated_at_ms: Date.now(),
        });
        added += 1;
      }
    }
    const writeRes = saveMirroredScriptsStrict(existingV4);
    if (!writeRes.ok) {
      // P0-04: Never mark migration complete if script write failed!
      return { migrated: 0, preservedLegacy: true, error: writeRes.reason };
    }
    localStorage.setItem(LS_V4_MIGRATED_KEY, "1");
    return { migrated: added, preservedLegacy: true };
  } catch {
    return { migrated: 0, preservedLegacy: true, error: true };
  }
}

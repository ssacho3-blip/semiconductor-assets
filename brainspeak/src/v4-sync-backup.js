/**
 * V4.6 Unified Backup/Restore (Schema v2) & Bidirectional Offline->Server Upsert Sync Engine.
 * Uses explicit server ACK verification, base _serverRevision preconditions, and compare-and-clear
 * reconciliation so concurrent local edits are never clobbered during in-flight sync.
 */

import {
  loadMirroredPersonalCards,
  loadMirroredScripts,
  loadOfflinePracticeLedger,
  loadPendingOfflineProfile,
  mirrorProfileReadThrough,
  pullFullProfileFromServer,
  saveMirroredPersonalCardsStrict,
  saveMirroredScriptsStrict,
  saveOfflinePracticeLedgerStrict,
} from "./v4-migration.js";
export { mirrorProfileReadThrough, pullFullProfileFromServer };

export function buildOfflineV4Export(profile, legacyCards = [], appVersion = "5.2.0") {
  return {
    schema_version: 2, app_version: appVersion, exported_at_ms: Date.now(),
    profile: profile || {}, cards: Array.isArray(legacyCards) ? legacyCards : [],
    user_scripts: loadMirroredScripts().filter((s) => s && !s.deleted_at_ms),
    personal_cards: loadMirroredPersonalCards().filter((c) => c && !c.deleted_at_ms),
    practice_ledger: loadOfflinePracticeLedger(),
  };
}

export function applyOfflineV4Import(body) {
  let importedScripts = 0;
  let importedPersonalCards = 0;
  const now = Date.now();

  if (Array.isArray(body?.user_scripts) && body.user_scripts.length > 0) {
    const existing = loadMirroredScripts();
    const byId = new Map(existing.map((s) => [s?.script_id, s]));
    for (const raw of body.user_scripts.slice(0, 200)) {
      if (!raw || typeof raw !== "object") continue;
      const text = String(raw.natural_script_en || "").trim();
      const title = String(raw.title || "").trim();
      if (!title || text.length < 20) continue;
      const sid = String(raw.script_id || `imp_${now}_${importedScripts}`);
      byId.set(sid, { ...raw, script_id: sid, deleted_at_ms: null, updated_at_ms: now, _syncPending: true });
      importedScripts += 1;
    }
    const saved = saveMirroredScriptsStrict(Array.from(byId.values()));
    if (!saved.ok) throw new Error(`STORAGE_WRITE_FAILED:${saved.reason}`);
  }

  if (Array.isArray(body?.personal_cards) && body.personal_cards.length > 0) {
    const existing = loadMirroredPersonalCards();
    const byId = new Map(existing.map((c) => [c?.card_id, c]));
    for (const raw of body.personal_cards.slice(0, 500)) {
      if (!raw || typeof raw !== "object") continue;
      const expr = String(raw.expression || "").trim();
      if (!expr) continue;
      const cid = String(raw.card_id || `pc_imp_${now}_${importedPersonalCards}`);
      byId.set(cid, { ...raw, card_id: cid, personal_state: "personal", deleted_at_ms: null, updated_at_ms: now, _syncPending: true });
      importedPersonalCards += 1;
    }
    const saved = saveMirroredPersonalCardsStrict(Array.from(byId.values()));
    if (!saved.ok) throw new Error(`STORAGE_WRITE_FAILED:${saved.reason}`);
  }

  if (body?.practice_ledger && typeof body.practice_ledger === "object" && !Array.isArray(body.practice_ledger)) {
    const mergedLedger = { ...loadOfflinePracticeLedger(), ...body.practice_ledger };
    saveOfflinePracticeLedgerStrict(mergedLedger);
  }

  return { imported_scripts: importedScripts, imported_personal_cards: importedPersonalCards };
}

function isRealServerScriptAck(ack) {
  return Boolean(ack && typeof ack === "object" && !ack._syncPending && typeof ack.script_id === "string" && ack.script_id.length > 0);
}

function isRealServerCardAck(ack) {
  return Boolean(ack && typeof ack === "object" && ack.card && !ack.card._syncPending && typeof ack.card.card_id === "string");
}

function reconcileScriptByCompareAndClear(oldId, snapUpdatedAt, nextRecordOrNull, serverAckMeta = null) {
  const latest = loadMirroredScripts();
  const idx = latest.findIndex((x) => x && x.script_id === oldId);
  if (idx < 0) return false;
  // Compare-and-clear + P2-new-1 write-through: preserve newer dirty edits/deletes AND stamp server rev/id!
  if (Number(latest[idx].updated_at_ms || 0) !== Number(snapUpdatedAt || 0)) {
    if (serverAckMeta && Number(serverAckMeta._serverRevision) > 0) {
      latest[idx] = {
        ...latest[idx],
        script_id: serverAckMeta.script_id || latest[idx].script_id,
        _serverRevision: Number(serverAckMeta._serverRevision),
        _syncConflict: false,
      };
      saveMirroredScriptsStrict(latest);
    }
    return false;
  }
  if (nextRecordOrNull === null) latest.splice(idx, 1);
  else latest[idx] = nextRecordOrNull;
  return saveMirroredScriptsStrict(latest).ok;
}

function reconcileCardByCompareAndClear(oldId, snapUpdatedAt, nextRecordOrNull, serverAckMeta = null) {
  const latest = loadMirroredPersonalCards();
  const idx = latest.findIndex((x) => x && x.card_id === oldId);
  if (idx < 0) return false;
  if (Number(latest[idx].updated_at_ms || 0) !== Number(snapUpdatedAt || 0)) {
    if (serverAckMeta?.card_id) {
      latest[idx] = { ...latest[idx], card_id: serverAckMeta.card_id, _serverSynced: true };
      saveMirroredPersonalCardsStrict(latest);
    }
    return false;
  }
  if (nextRecordOrNull === null) latest.splice(idx, 1);
  else latest[idx] = nextRecordOrNull;
  return saveMirroredPersonalCardsStrict(latest).ok;
}

function markScriptConflict(scriptId, flag) {
  const latest = loadMirroredScripts();
  const idx = latest.findIndex((x) => x && x.script_id === scriptId);
  if (idx < 0) return;
  latest[idx] = { ...latest[idx], _syncConflict: Boolean(flag) };
  saveMirroredScriptsStrict(latest);
}

const ALLOWED_SCRIPT_ORIGINS = new Set(["legacy", "manual", "ai", "import"]);
function normalizeScriptOrigin(raw) {
  const v = String(raw || "manual").trim().toLowerCase();
  if (ALLOWED_SCRIPT_ORIGINS.has(v)) return v;
  return v.includes("ai") ? "ai" : "manual";
}

let syncInFlight = false;

export async function syncPendingOfflineChangesToServer(profileId, apiJsonFn, isOfflineFn) {
  if (syncInFlight || typeof apiJsonFn !== "function") {
    return { pushedProfile: 0, pushedScripts: 0, pushedCards: 0, failedCount: 0, skipped: true };
  }
  if (typeof isOfflineFn === "function" && isOfflineFn()) {
    return { pushedProfile: 0, pushedScripts: 0, pushedCards: 0, failedCount: 0, skipped: true };
  }
  syncInFlight = true;
  let pushedProfile = 0;
  let pushedScripts = 0;
  let pushedCards = 0;
  let failedCount = 0;
  const conflicts = [];
  try {
    // 0. Push pending offline profile edits first so server never overwrites local IM1/survey changes on reconnect
    const pendingProf = loadPendingOfflineProfile();
    if (pendingProf) {
      try {
        const cleanProf = { ...pendingProf };
        delete cleanProf._profileSyncPending;
        delete cleanProf._profileLocalUpdatedAtMs;
        const pAck = await apiJsonFn("/api/v1/profile", { method: "PUT", body: JSON.stringify(cleanProf) }, profileId);
        if (!(typeof isOfflineFn === "function" && isOfflineFn()) && pAck?.profile_id) {
          mirrorProfileReadThrough(pAck, true);
          pushedProfile = 1;
        } else {
          failedCount += 1;
        }
      } catch { failedCount += 1; }
    }
    // 1. Push pending V4 scripts with explicit server ACK & compare-and-clear
    const scriptSnapshot = loadMirroredScripts().filter((s) => s && s._syncPending);
    for (const s of scriptSnapshot) {
      const snapTs = Number(s.updated_at_ms || 0);
      try {
        const hasServerAck = Number(s._serverRevision) > 0;
        const isLocalOnly = !hasServerAck && /^(loc_|legacy_local_|imp_)/.test(String(s.script_id || ""));
        if (s.deleted_at_ms) {
          if (!isLocalOnly) {
            let deletedOk = false;
            try {
              const delBaseRev = Number(s._serverRevision || s.revision || 0);
              const delHeaders = delBaseRev > 0 ? { "If-Match": `"${delBaseRev}"` } : {};
              const delAck = await apiJsonFn(`/api/v1/profile/${profileId}/scripts/${encodeURIComponent(s.script_id)}`, { method: "DELETE", headers: delHeaders }, profileId);
              deletedOk = Boolean(delAck?.deleted === true);
            } catch (e) {
              if (e?.status === 404) deletedOk = true;
              else throw e;
            }
            if (!deletedOk) { failedCount += 1; continue; }
          }
          reconcileScriptByCompareAndClear(s.script_id, snapTs, null);
          pushedScripts += 1;
          continue;
        }
        const payload = {
          title: s.title,
          topic_id: s.topic_id || "home",
          question_role: s.question_role || "description",
          target_grade: s.target_grade || "IH",
          personal_anchor_cue: s.personal_anchor_cue || s.title,
          keywords: Array.isArray(s.keywords) && s.keywords.length >= 3 ? s.keywords.slice(0, 5) : ["experience", "routine", "memory"],
          reusable_topics: Array.isArray(s.reusable_topics) ? s.reusable_topics : [],
          main_point_en: s.main_point_en || "",
          natural_script_en: s.natural_script_en,
          origin: normalizeScriptOrigin(s.origin),
          delivery: s.delivery || null,
        };
        let ack = null;
        if (isLocalOnly) {
          try {
            ack = await apiJsonFn(
              `/api/v1/profile/${profileId}/scripts`,
              { method: "POST", body: JSON.stringify({ ...payload, script_id: s.script_id }) },
              profileId
            );
          } catch (postErr) {
            // P0 Server Protection: NEVER auto-PATCH over an existing server script on 409/422!
            if (postErr?.status === 409 || postErr?.status === 422) {
              const confErr = new Error("SCRIPT_SYNC_CONFLICT");
              confErr.status = 409;
              throw confErr;
            }
            throw postErr;
          }
        } else {
          const baseRev = Number(s._serverRevision || s.revision || 1);
          try {
            ack = await apiJsonFn(
              `/api/v1/profile/${profileId}/scripts/${encodeURIComponent(s.script_id)}`,
              { method: "PATCH", headers: { "If-Match": `"${baseRev}"` }, body: JSON.stringify(payload) },
              profileId
            );
          } catch (patchErr) {
            if (patchErr?.status === 404) {
              ack = await apiJsonFn(
                `/api/v1/profile/${profileId}/scripts`,
                { method: "POST", body: JSON.stringify({ ...payload, script_id: s.script_id }) },
                profileId
              );
            } else {
              throw patchErr;
            }
          }
        }
        if (isRealServerScriptAck(ack)) {
          const ackRev = Number(ack.revision || 1);
          let latestSchedule = ack.schedule;
          const remainingPr = [];
          for (const pr of (Array.isArray(s._pendingPractices) ? s._pendingPractices : [])) {
            if (typeof isOfflineFn === "function" && isOfflineFn()) { remainingPr.push(pr); continue; }
            try {
              const pAck = await apiJsonFn(`/api/v1/profile/${profileId}/scripts/${encodeURIComponent(ack.script_id)}/practices`, { method: "POST", body: JSON.stringify({ ...pr, script_revision: ackRev }) }, profileId);
              if (!(typeof isOfflineFn === "function" && isOfflineFn()) && pAck && (pAck.schedule || pAck.practice_id || pAck.idempotent_replay === true)) {
                if (pAck.schedule) latestSchedule = pAck.schedule;
              } else remainingPr.push(pr);
            } catch { remainingPr.push(pr); }
          }
          const hasRemPr = remainingPr.length > 0;
          reconcileScriptByCompareAndClear(s.script_id, snapTs, { ...ack, schedule: latestSchedule || ack.schedule, _serverRevision: ackRev, _syncPending: hasRemPr, _syncConflict: false, _scheduleDirty: hasRemPr, _pendingPractices: remainingPr }, { script_id: ack.script_id, _serverRevision: ackRev });
          if (hasRemPr) failedCount += 1; else pushedScripts += 1;
        } else {
          failedCount += 1;
        }
      } catch (err) {
        if (err?.status === 409) {
          markScriptConflict(s.script_id, true);
          conflicts.push({ script_id: s.script_id, title: s.title || s.script_id });
        }
        failedCount += 1;
      }
    }

    // 2. Push pending personal cards with explicit server ACK & compare-and-clear
    const cardSnapshot = loadMirroredPersonalCards().filter((c) => c && c._syncPending);
    for (const c of cardSnapshot) {
      const snapTs = Number(c.updated_at_ms || 0);
      try {
        const isLocalOnly = !c._serverSynced && /^(pc_loc_|pc_imp_)/.test(String(c.card_id || ""));
        if (c.deleted_at_ms) {
          if (!isLocalOnly) {
            let deletedOk = false;
            try {
              const delAck = await apiJsonFn(`/api/v1/profile/${profileId}/personal-cards/${encodeURIComponent(c.card_id)}`, { method: "DELETE" }, profileId);
              deletedOk = Boolean(delAck?.deleted === true);
            } catch (e) {
              if (e?.status === 404) deletedOk = true;
              else throw e;
            }
            if (!deletedOk) { failedCount += 1; continue; }
          }
          reconcileCardByCompareAndClear(c.card_id, snapTs, null);
          pushedCards += 1;
          continue;
        }
        let ack = null;
        if (isLocalOnly) {
          ack = await apiJsonFn(
            `/api/v1/profile/${profileId}/personal-cards`,
            { method: "POST", body: JSON.stringify({ expression: c.expression, meaning_ko: c.meaning_ko || "내 표현", example_en: c.example_en || c.expression }) },
            profileId
          );
        } else {
          try {
            ack = await apiJsonFn(
              `/api/v1/profile/${profileId}/personal-cards/${encodeURIComponent(c.card_id)}`,
              { method: "PATCH", body: JSON.stringify({ meaning_ko: c.meaning_ko, example_en: c.example_en }) },
              profileId
            );
          } catch (patchErr) {
            if (patchErr?.status === 404) {
              ack = await apiJsonFn(
                `/api/v1/profile/${profileId}/personal-cards`,
                { method: "POST", body: JSON.stringify({ expression: c.expression, meaning_ko: c.meaning_ko || "내 표현", example_en: c.example_en || c.expression }) },
                profileId
              );
            } else {
              throw patchErr;
            }
          }
        }
        if (isRealServerCardAck(ack)) {
          let finalCard = ack.card;
          const remainingRevs = [];
          for (const rv of (Array.isArray(c._pendingReviews) ? c._pendingReviews : [])) {
            if (typeof isOfflineFn === "function" && isOfflineFn()) { remainingRevs.push(rv); continue; }
            try {
              const rAck = await apiJsonFn(`/api/v1/profile/${profileId}/personal-cards/${encodeURIComponent(finalCard.card_id)}/review`, { method: "POST", body: JSON.stringify({ rating: Number(rv.rating || 3), review_id: rv.review_id }) }, profileId);
              if (!(typeof isOfflineFn === "function" && isOfflineFn()) && isRealServerCardAck(rAck)) finalCard = rAck.card;
              else remainingRevs.push(rv);
            } catch { remainingRevs.push(rv); }
          }
          const hasRemRev = remainingRevs.length > 0;
          reconcileCardByCompareAndClear(c.card_id, snapTs, { ...finalCard, _serverSynced: !hasRemRev, _syncPending: hasRemRev, _pendingReviews: remainingRevs }, { card_id: finalCard.card_id });
          if (hasRemRev) failedCount += 1; else pushedCards += 1;
        } else {
          failedCount += 1;
        }
      } catch {
        failedCount += 1;
      }
    }
    return { pushedProfile, pushedScripts, pushedCards, failedCount, conflicts, skipped: false };
  } finally {
    syncInFlight = false;
  }
}

export function listConflictedScripts() {
  return loadMirroredScripts().filter((s) => s && s._syncConflict && !s.deleted_at_ms);
}

export function buildConflictBannerHtml(conflicts, escFn) {
  if (!Array.isArray(conflicts) || conflicts.length === 0) return "";
  return conflicts.map((s) => (
    `<div class="v4-card v5-conflict-card mt-8">`
    + `<div class="small"><strong>동기화 충돌 (409):</strong> ${escFn(s.title || s.script_id)}</div>`
    + `<div class="row-wrap mt-6">`
    + `<button type="button" class="btn small-btn v5-conflict-btn" data-sid="${escFn(s.script_id)}" data-strat="keep_local">내 기기 유지</button>`
    + `<button type="button" class="btn small-btn v5-conflict-btn" data-sid="${escFn(s.script_id)}" data-strat="use_server">서버 적용</button>`
    + `<button type="button" class="btn small-btn v5-conflict-btn" data-sid="${escFn(s.script_id)}" data-strat="save_copy">사본 저장</button>`
    + `</div></div>`
  )).join("");
}

export async function resolveScriptConflict(profileId, scriptId, strategy, apiJsonFn) {
  const initialList = loadMirroredScripts();
  const initialLocal = initialList.find((s) => s && s.script_id === scriptId);
  if (!initialLocal) return { ok: false, reason: "NOT_FOUND" };
  const snapUpdatedAt = Number(initialLocal.updated_at_ms || 0);
  const encProfile = encodeURIComponent(profileId);
  const encScript = encodeURIComponent(scriptId);
  const remote = await apiJsonFn(`/api/v1/profile/${encProfile}/scripts/${encScript}`, {}, profileId);
  if (!remote || !remote.script_id) return { ok: false, reason: "REMOTE_UNAVAILABLE" };

  if (strategy === "use_server") {
    const fresh = loadMirroredScripts();
    const idx = fresh.findIndex((s) => s && s.script_id === scriptId);
    if (idx < 0 || Number(fresh[idx].updated_at_ms || 0) !== snapUpdatedAt) return { ok: false, reason: "STALE_LOCAL_CHANGED" };
    fresh[idx] = { ...remote, _serverRevision: Number(remote.revision || 1), _syncPending: false, _syncConflict: false };
    saveMirroredScriptsStrict(fresh);
    return { ok: true, strategy };
  }
  if (strategy === "save_copy") {
    const fresh = loadMirroredScripts();
    const idx = fresh.findIndex((s) => s && s.script_id === scriptId);
    if (idx < 0 || Number(fresh[idx].updated_at_ms || 0) !== snapUpdatedAt) return { ok: false, reason: "STALE_LOCAL_CHANGED" };
    const copyId = `loc_copy_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const curLocal = fresh[idx];
    fresh[idx] = { ...remote, _serverRevision: Number(remote.revision || 1), _syncPending: false, _syncConflict: false };
    fresh.unshift({ ...curLocal, script_id: copyId, title: `${curLocal.title || "스크립트"} (내 기기 사본)`, _serverRevision: undefined, _syncPending: true, _syncConflict: false, updated_at_ms: Date.now() });
    saveMirroredScriptsStrict(fresh);
    return { ok: true, strategy, copy_script_id: copyId };
  }
  const cleanKws = Array.isArray(initialLocal.keywords) ? initialLocal.keywords.map((k) => String(k || "").trim()).filter(Boolean).slice(0, 5) : [];
  if (cleanKws.length < 3) return { ok: false, reason: "KEYWORDS_REQUIRED" };
  const localDeliv = initialLocal.delivery && typeof initialLocal.delivery === "object" ? initialLocal.delivery : null;
  const patchBody = {
    title: initialLocal.title, topic_id: initialLocal.topic_id || "home", question_role: initialLocal.question_role || "description",
    target_grade: initialLocal.target_grade || "IH", personal_anchor_cue: initialLocal.personal_anchor_cue || initialLocal.title,
    keywords: cleanKws, natural_script_en: initialLocal.natural_script_en,
    ...(localDeliv ? { delivery: {
      ...(typeof localDeliv.source_prompt_en === "string" ? { source_prompt_en: localDeliv.source_prompt_en } : {}),
      ...(typeof localDeliv.delivery_tip_ko === "string" ? { delivery_tip_ko: localDeliv.delivery_tip_ko } : {}),
      ...(Array.isArray(localDeliv.beat_meanings_ko) ? { beat_meanings_ko: localDeliv.beat_meanings_ko } : {}),
      ...(Array.isArray(localDeliv.key_expressions) ? { key_expressions: localDeliv.key_expressions } : {}),
      ...(Array.isArray(localDeliv.spoken_beats) ? { spoken_beats: localDeliv.spoken_beats } : {}),
    } } : {}),
  };
  const patched = await apiJsonFn(
    `/api/v1/profile/${encProfile}/scripts/${encScript}`,
    {
      method: "PATCH",
      headers: { "If-Match": `"${Number(remote.revision || 1)}"` },
      body: JSON.stringify(patchBody),
    },
    profileId
  );
  if (isRealServerScriptAck(patched)) {
    const fresh = loadMirroredScripts();
    const idx = fresh.findIndex((s) => s && s.script_id === scriptId);
    if (idx >= 0 && Number(fresh[idx].updated_at_ms || 0) === snapUpdatedAt) {
      fresh[idx] = { ...patched, _serverRevision: Number(patched.revision || 1), _syncPending: false, _syncConflict: false };
      saveMirroredScriptsStrict(fresh);
    }
    return { ok: true, strategy };
  }
  return { ok: false, reason: "PATCH_FAILED" };
}

export async function precacheSurveyDrillsTts(profileId, apiJsonFn, resolveAudioFn, onProgress) {
  const prof = await apiJsonFn(`/api/v1/profile/${encodeURIComponent(profileId)}`, {}, profileId).catch(() => null);
  const diff = Number(prof?.default_difficulty || 0);
  const grade = String(prof?.target_grade || "").trim();
  const qs = new URLSearchParams({ combo_type: "survey", limit: "36" });
  if (diff >= 1 && diff <= 6) qs.set("difficulty", String(diff));
  if (grade) qs.set("target_grade", grade);
  const drillsRes = await apiJsonFn(`/api/v1/profile/${encodeURIComponent(profileId)}/drills?${qs.toString()}`, {}, profileId);
  const prompts = Array.from(new Set((drillsRes?.drills || []).map((d) => String(d?.prompt_en || "").trim()).filter(Boolean)));
  let ready = 0;
  for (let i = 0; i < prompts.length; i += 1) {
    onProgress?.(i + 1, prompts.length);
    try {
      const res = await resolveAudioFn(prompts[i]);
      if (res) ready += 1;
    } catch { /* skip single item */ }
  }
  return { total: prompts.length, ready };
}

/**
 * V4.6 Unified Backup/Restore (Schema v2) & Bidirectional Offline->Server Upsert Sync Engine.
 * Uses explicit server ACK verification, base _serverRevision preconditions, and compare-and-clear
 * reconciliation so concurrent local edits are never clobbered during in-flight sync.
 */

import {
  loadMirroredPersonalCards,
  loadMirroredScripts,
  loadOfflinePracticeLedger,
  saveMirroredPersonalCardsStrict,
  saveMirroredScriptsStrict,
  saveOfflinePracticeLedgerStrict,
} from "./v4-migration.js";

export function buildOfflineV4Export(profile, legacyCards = [], appVersion = "4.6.0") {
  const userScripts = loadMirroredScripts().filter((s) => s && !s.deleted_at_ms);
  const personalCards = loadMirroredPersonalCards().filter((c) => c && !c.deleted_at_ms);
  const practiceLedger = loadOfflinePracticeLedger();
  return {
    schema_version: 2,
    app_version: appVersion,
    exported_at_ms: Date.now(),
    profile: profile || {},
    cards: Array.isArray(legacyCards) ? legacyCards : [],
    user_scripts: userScripts,
    personal_cards: personalCards,
    practice_ledger: practiceLedger,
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

function reconcileScriptByCompareAndClear(oldId, snapUpdatedAt, nextRecordOrNull) {
  const latest = loadMirroredScripts();
  const idx = latest.findIndex((x) => x && x.script_id === oldId);
  if (idx < 0) return false;
  // Compare-and-clear: if a newer local edit happened while sync was in-flight, keep the newer dirty record!
  if (Number(latest[idx].updated_at_ms || 0) !== Number(snapUpdatedAt || 0)) return false;
  if (nextRecordOrNull === null) latest.splice(idx, 1);
  else latest[idx] = nextRecordOrNull;
  return saveMirroredScriptsStrict(latest).ok;
}

function reconcileCardByCompareAndClear(oldId, snapUpdatedAt, nextRecordOrNull) {
  const latest = loadMirroredPersonalCards();
  const idx = latest.findIndex((x) => x && x.card_id === oldId);
  if (idx < 0) return false;
  if (Number(latest[idx].updated_at_ms || 0) !== Number(snapUpdatedAt || 0)) return false;
  if (nextRecordOrNull === null) latest.splice(idx, 1);
  else latest[idx] = nextRecordOrNull;
  return saveMirroredPersonalCardsStrict(latest).ok;
}

let syncInFlight = false;

export async function syncPendingOfflineChangesToServer(profileId, apiJsonFn, isOfflineFn) {
  if (syncInFlight || typeof apiJsonFn !== "function") {
    return { pushedScripts: 0, pushedCards: 0, failedCount: 0, skipped: true };
  }
  if (typeof isOfflineFn === "function" && isOfflineFn()) {
    return { pushedScripts: 0, pushedCards: 0, failedCount: 0, skipped: true };
  }
  syncInFlight = true;
  let pushedScripts = 0;
  let pushedCards = 0;
  let failedCount = 0;
  try {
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
              const delAck = await apiJsonFn(`/api/v1/profile/${profileId}/scripts/${encodeURIComponent(s.script_id)}`, { method: "DELETE" }, profileId);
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
          origin: s.origin || "manual",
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
            if (postErr?.status === 409 || postErr?.status === 422) {
              const existing = await apiJsonFn(`/api/v1/profile/${profileId}/scripts/${encodeURIComponent(s.script_id)}`, {}, profileId);
              if (existing && Number(existing.revision) > 0) {
                ack = await apiJsonFn(
                  `/api/v1/profile/${profileId}/scripts/${encodeURIComponent(s.script_id)}`,
                  { method: "PATCH", headers: { "If-Match": `"${Number(existing.revision)}"` }, body: JSON.stringify(payload) },
                  profileId
                );
              } else {
                throw postErr;
              }
            } else {
              throw postErr;
            }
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
          reconcileScriptByCompareAndClear(s.script_id, snapTs, { ...ack, _serverRevision: Number(ack.revision || 1), _syncPending: false });
          pushedScripts += 1;
        } else {
          failedCount += 1;
        }
      } catch {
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
          reconcileCardByCompareAndClear(c.card_id, snapTs, { ...ack.card, _serverSynced: true, _syncPending: false });
          pushedCards += 1;
        } else {
          failedCount += 1;
        }
      } catch {
        failedCount += 1;
      }
    }
    return { pushedScripts, pushedCards, failedCount, skipped: false };
  } finally {
    syncInFlight = false;
  }
}

/**
 * Offline V4 Personal FSRS-5 Cards Handler — stamps updated_at_ms on EVERY mutation (P2-new-2 fix).
 */

import { loadMirroredPersonalCards, saveMirroredPersonalCardsStrict } from "./v4-migration.js";
import { stepPersonalCardFsrs5 } from "./offline-script-builder.js";

export function handleOfflineCardRoutes({ sub, method, body }) {
  if (sub === "personal-cards" && method === "GET") {
    const cards = loadMirroredPersonalCards().filter((c) => !c.deleted_at_ms);
    return { count: cards.length, cards };
  }

  if (sub === "personal-cards" && method === "POST") {
    const cards = loadMirroredPersonalCards();
    const expr = String(body?.expression || "").trim();
    if (!expr) throw new Error("EXPRESSION_REQUIRED");
    const existing = cards.find((c) => !c.deleted_at_ms && c.expression.toLowerCase() === expr.toLowerCase());
    if (existing) return { created: false, card: existing };
    const now = Date.now();
    const card = {
      card_id: `pc_loc_${now}`,
      expression: expr,
      meaning_ko: String(body?.meaning_ko || "내 스크립트 표현"),
      example_en: String(body?.example_en || expr),
      source_script_id: body?.source_script_id || null,
      personal_state: "personal",
      _syncPending: true,
      reps: 0,
      due_at_ms: now,
      created_at_ms: now,
      updated_at_ms: now,
    };
    cards.unshift(card);
    const saved = saveMirroredPersonalCardsStrict(cards);
    if (!saved.ok) throw new Error(`STORAGE_WRITE_FAILED:${saved.reason}`);
    return { created: true, card };
  }

  const cardReviewMatch = sub.match(/^personal-cards\/([^/]+)\/review$/);
  if (cardReviewMatch && method === "POST") {
    const cid = decodeURIComponent(cardReviewMatch[1]);
    const cards = loadMirroredPersonalCards();
    const idx = cards.findIndex((c) => c.card_id === cid && !c.deleted_at_ms);
    if (idx < 0) throw new Error("CARD_NOT_FOUND");
    const revId = String(body?.review_id || "").trim();
    if (revId && cards[idx]._last_review_id === revId) {
      return { card: cards[idx], scheduled_days: 0, scheduled_label: "이미 기록됨", idempotent_replay: true };
    }
    const now = Date.now();
    const prevPending = Array.isArray(cards[idx]._pendingReviews) ? cards[idx]._pendingReviews : [];
    const res = stepPersonalCardFsrs5(cards[idx], body?.rating || 3, now);
    res.card.updated_at_ms = now;
    res.card._syncPending = true;
    res.card._pendingReviews = [...prevPending.slice(-19), { rating: Number(body?.rating || 3), review_id: revId || `rev_${cid}_${now}` }];
    if (revId) res.card._last_review_id = revId;
    cards[idx] = res.card;
    const saved = saveMirroredPersonalCardsStrict(cards);
    if (!saved.ok) throw new Error(`STORAGE_WRITE_FAILED:${saved.reason}`);
    return res;
  }

  const singleCardMatch = sub.match(/^personal-cards\/([^/]+)$/);
  if (singleCardMatch && method === "PATCH") {
    const cid = decodeURIComponent(singleCardMatch[1]);
    const cards = loadMirroredPersonalCards();
    const target = cards.find((c) => c.card_id === cid && !c.deleted_at_ms);
    if (!target) throw new Error("CARD_NOT_FOUND");
    if (body?.meaning_ko !== undefined) target.meaning_ko = String(body.meaning_ko).trim().slice(0, 160) || target.meaning_ko;
    if (body?.example_en !== undefined) target.example_en = String(body.example_en).trim().slice(0, 240);
    target.updated_at_ms = Date.now();
    target._syncPending = true;
    const saved = saveMirroredPersonalCardsStrict(cards);
    if (!saved.ok) throw new Error(`STORAGE_WRITE_FAILED:${saved.reason}`);
    return { card: target };
  }

  if (singleCardMatch && method === "DELETE") {
    const cid = decodeURIComponent(singleCardMatch[1]);
    const cards = loadMirroredPersonalCards();
    const target = cards.find((c) => c.card_id === cid && !c.deleted_at_ms);
    if (!target) throw new Error("CARD_NOT_FOUND");
    const now = Date.now();
    target.deleted_at_ms = now;
    target.updated_at_ms = now;
    target._syncPending = true;
    const saved = saveMirroredPersonalCardsStrict(cards);
    if (!saved.ok) throw new Error(`STORAGE_WRITE_FAILED:${saved.reason}`);
    return { deleted: true, card_id: cid };
  }

  return null;
}

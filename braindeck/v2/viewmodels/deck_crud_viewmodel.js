/* BrainDeck V2 — Pure Deck & Card CRUD ViewModel (Zero DOM / Zero IO).
 * Enforces Fail-Closed invariants: never deletes last deck or last card, rejects blank titles/fields,
 * and rebuilds 4-choice distractors cleanly on card edits.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.BrainDeckV2DeckCrudVM = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  function _cloneDecks(decks) {
    return Array.isArray(decks)
      ? decks.map((d) => ({
          ...d,
          cards: Array.isArray(d.cards) ? d.cards.map((c) => ({ ...c, memory: { ...(c.memory || {}) } })) : [],
        }))
      : [];
  }

  function _rebuildChoices(cards, idx) {
    const target = cards[idx];
    const pool = [];
    for (let i = 0; i < cards.length; i += 1) {
      if (i !== idx && cards[i] && cards[i].back && cards[i].back !== target.back && !pool.includes(cards[i].back)) {
        pool.push(cards[i].back);
      }
      if (pool.length >= 3) break;
    }
    const fillers = ["다른 보기 A", "다른 보기 B", "다른 보기 C"];
    while (pool.length < 3) pool.push(fillers[pool.length]);
    return [target.back, pool[0], pool[1], pool[2]];
  }

  function renameDeckInLibrary(state, deckId, rawTitle) {
    const title = String(rawTitle || "").trim().slice(0, 80);
    if (!title) return { ok: false, error_code: "E_EMPTY_DECK_TITLE" };
    const decks = _cloneDecks(state && state.decks);
    const target = decks.find((d) => d.id === deckId);
    if (!target) return { ok: false, error_code: "E_DECK_NOT_FOUND" };
    target.title = title;
    target.editRev = (Number(target.editRev) || 0) + 1;
    return { ok: true, state: { ...state, decks }, title };
  }

  function deleteDeckInLibrary(state, deckId) {
    const decks = _cloneDecks(state && state.decks);
    if (decks.length <= 1) return { ok: false, error_code: "E_LAST_DECK_PROTECTED" };
    const nextDecks = decks.filter((d) => d.id !== deckId);
    if (nextDecks.length === decks.length) return { ok: false, error_code: "E_DECK_NOT_FOUND" };
    const isDeletingActive = state && state.activeDeckId === deckId;
    const nextActive = isDeletingActive ? nextDecks[0].id : state.activeDeckId;
    const nextIndex = isDeletingActive ? 0 : (state && Number.isInteger(state.activeCardIndex) ? state.activeCardIndex : 0);
    return {
      ok: true,
      state: { ...state, decks: nextDecks, activeDeckId: nextActive, activeCardIndex: nextIndex },
      nextActiveDeckId: nextActive,
    };
  }

  function updateCardInLibrary(state, deckId, cardGuid, patch) {
    const front = String((patch && patch.front) || "").trim();
    const back = String((patch && patch.back) || "").trim();
    if (!front || !back) return { ok: false, error_code: "E_EMPTY_CARD_FIELDS" };
    const decks = _cloneDecks(state && state.decks);
    const deck = decks.find((d) => d.id === deckId);
    if (!deck) return { ok: false, error_code: "E_DECK_NOT_FOUND" };
    const idx = deck.cards.findIndex((c) => c.cardGuid === cardGuid);
    if (idx < 0) return { ok: false, error_code: "E_CARD_NOT_FOUND" };
    const hasHint = Boolean(patch && Object.prototype.hasOwnProperty.call(patch, "hint"));
    const hint = hasHint ? String(patch.hint || "").trim() : String(deck.cards[idx].hint || "");
    deck.cards[idx] = { ...deck.cards[idx], front, back, hint, correctChoice: back, editRev: (Number(deck.cards[idx].editRev) || 0) + 1 };
    deck.cards[idx].choices = _rebuildChoices(deck.cards, idx);
    return { ok: true, state: { ...state, decks }, card: deck.cards[idx] };
  }

  function deleteCardInLibrary(state, deckId, cardGuid) {
    const decks = _cloneDecks(state && state.decks);
    const deck = decks.find((d) => d.id === deckId);
    if (!deck) return { ok: false, error_code: "E_DECK_NOT_FOUND" };
    if (deck.cards.length <= 1) return { ok: false, error_code: "E_LAST_CARD_PROTECTED" };
    const nextCards = deck.cards.filter((c) => c.cardGuid !== cardGuid);
    if (nextCards.length === deck.cards.length) return { ok: false, error_code: "E_CARD_NOT_FOUND" };
    deck.cards = nextCards;
    return {
      ok: true,
      state: { ...state, decks, activeCardIndex: 0 },
      remainingCards: nextCards.length,
    };
  }

  function filterDeckCards(cards, rawQuery) {
    const list = Array.isArray(cards) ? cards : [];
    const q = String(rawQuery || "").trim().toLowerCase();
    if (!q) return list;
    return list.filter((c) => {
      const f = String((c && c.front) || "").toLowerCase();
      const b = String((c && c.back) || "").toLowerCase();
      const h = String((c && c.hint) || "").toLowerCase();
      return f.includes(q) || b.includes(q) || h.includes(q);
    });
  }

  const MAX_BULK_CARDS = 200;
  let bulkGuidCounter = 0;

  function _splitDelimitedLine(line, delim) {
    const out = [];
    let cur = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else if (inQuotes || cur.trim() === "") {
          inQuotes = !inQuotes;
        } else {
          cur += ch;
        }
      } else if (ch === delim && !inQuotes) {
        out.push(cur.trim());
        cur = "";
      } else {
        cur += ch;
      }
    }
    if (inQuotes) return null;
    out.push(cur.trim());
    return out;
  }

  function parseBulkCardLines(rawText) {
    const lines = String(rawText || "").split(/\r?\n/);
    const items = [];
    let skippedCount = 0;
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i].trim();
      if (!line) continue;
      const delim = line.includes("\t") ? "\t" : line.includes("|") ? "|" : ",";
      const parts = _splitDelimitedLine(line, delim);
      if (!parts) {
        skippedCount += 1;
        continue;
      }
      const front = (parts[0] || "").trim();
      const back = (parts[1] || "").trim();
      const hint = parts.slice(2).join(" ").trim();
      if (!front || !back) {
        skippedCount += 1;
        continue;
      }
      items.push({ front: front.slice(0, 240), back: back.slice(0, 240), hint: hint.slice(0, 240) });
    }
    return { items, skippedCount };
  }

  function appendBulkCardsToDeck(state, deckId, rawText, nowMs) {
    const parsed = parseBulkCardLines(rawText);
    if (parsed.items.length === 0) return { ok: false, error_code: "E_NO_VALID_CARDS", skippedCount: parsed.skippedCount };
    if (parsed.items.length > MAX_BULK_CARDS) {
      return { ok: false, error_code: "E_BATCH_TOO_LARGE", maxBatch: MAX_BULK_CARDS, totalCount: parsed.items.length };
    }
    const decks = _cloneDecks(state && state.decks);
    const deck = decks.find((d) => d.id === deckId);
    if (!deck) return { ok: false, error_code: "E_DECK_NOT_FOUND" };
    const baseTs = Number.isFinite(nowMs) ? Math.floor(nowMs) : 0;
    const startIdx = deck.cards.length;
    for (let i = 0; i < parsed.items.length; i += 1) {
      const it = parsed.items[i];
      bulkGuidCounter += 1;
      deck.cards.push({
        cardGuid: `bulk_${baseTs}_${bulkGuidCounter}_${i}`,
        front: it.front,
        back: it.back,
        hint: it.hint,
        correctChoice: it.back,
        choices: [],
        memory: { state: "new", stability: 0, difficulty: 0, reps: 0, lapses: 0 },
      });
    }
    for (let j = startIdx; j < deck.cards.length; j += 1) {
      deck.cards[j].choices = _rebuildChoices(deck.cards, j);
    }
    return {
      ok: true,
      state: { ...state, decks },
      addedCount: parsed.items.length,
      skippedCount: parsed.skippedCount,
    };
  }

  return Object.freeze({
    renameDeckInLibrary,
    deleteDeckInLibrary,
    updateCardInLibrary,
    deleteCardInLibrary,
    filterDeckCards,
    parseBulkCardLines,
    appendBulkCardsToDeck,
  });
});

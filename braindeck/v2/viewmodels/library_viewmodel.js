/* BrainDeck V2 — Pure MVVM Library, 25-Pack BrainPack Store & Real Stats ViewModel (ZERO DOM, ZERO I/O).
 * Parses `curriculum_corpus_v8` (18 graded packs + 7 subject master packs), builds deterministic 4-choice cards,
 * imports legacy v1.1 snapshots read-only, converts Print Studio tables into live decks, and computes real stats.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("./card_presenter_viewmodel.js"));
  } else {
    root.BrainDeckV2LibraryVM = factory(root.BrainDeckV2CardPresenterVM);
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (PresenterVM) {
  "use strict";

  const PACK_CATALOG = Object.freeze([
    { id: "eng_elem34", source: "graded_bank", title: "초등 3·4학년 필수 영단어", category: "영어", audience: "어린이", desc: "교육부 2022 개정 초등 3·4학년 필수 어휘·예문" },
    { id: "eng_elem56", source: "graded_bank", title: "초등 5·6학년 필수 영단어", category: "영어", audience: "어린이", desc: "초등 고학년 기본 어휘와 실생활 문장" },
    { id: "eng_mid1200", source: "graded_bank", title: "중학 필수 영단어 1200", category: "영어", audience: "중고등", desc: "중학교 내신 핵심 어휘 및 문맥 예문" },
    { id: "eng_high_csat", source: "graded_bank", title: "고등·수능 핵심 영단어", category: "영어", audience: "중고등", desc: "수능·모의고사 고빈출 어휘 집중 팩" },
    { id: "eng_toeic", source: "graded_bank", title: "TOEIC® 대비 비즈니스 어휘 (비공식)", category: "영어", audience: "성인·프로", desc: "토익·비즈니스 영문 독해 빈출 어휘 (자체 집필)" },
    { id: "hanja_8geup", source: "graded_bank", title: "급수한자 8급 (초등 입문)", category: "한자", audience: "어린이", desc: "기초 생활 한자 훈음과 활용 단어" },
    { id: "hanja_7geup", source: "graded_bank", title: "급수한자 7급", category: "한자", audience: "어린이", desc: "초등 저학년 공인 7급 배정 한자" },
    { id: "hanja_6geup", source: "graded_bank", title: "급수한자 6급", category: "한자", audience: "어린이", desc: "초등 중학년 공인 6급 배정 한자" },
    { id: "hanja_5geup", source: "graded_bank", title: "급수한자 5급", category: "한자", audience: "중고등", desc: "초등 고학년·중등 입문 5급 한자" },
    { id: "hanja_4geup", source: "graded_bank", title: "급수한자 4급", category: "한자", audience: "중고등", desc: "중등 핵심 공인 4급 한자 및 어휘" },
    { id: "hanja_3geup", source: "graded_bank", title: "급수한자 3급", category: "한자", audience: "성인·프로", desc: "고등·성인 심화 공인 3급 한자" },
    { id: "hanja_mid1800", source: "graded_bank", title: "교육부 중등 기초한자 1800", category: "한자", audience: "중고등", desc: "교육과정 지정 기초 한자 총정리" },
    { id: "hanja_idiom", source: "graded_bank", title: "필수 사자성어·고사성어", category: "한자", audience: "중고등", desc: "내신·수능·상식 필수 사자성어" },
    { id: "kor_dictation", source: "graded_bank", title: "초등 받아쓰기·맞춤법 기초", category: "국어", audience: "어린이", desc: "헷갈리기 쉬운 초등 맞춤법·어휘" },
    { id: "kor_orthography_lit", source: "graded_bank", title: "국어 문법·맞춤법·문학 개념", category: "국어", audience: "중고등", desc: "표준어 규정과 문학 필수 개념어" },
    { id: "ja_jlpt", source: "graded_bank", title: "일본어 JLPT 대비 핵심 어휘 (비공식)", category: "외국어", audience: "성인·프로", desc: "일본어 필수 한자어·회화 표현 (자체 집필)" },
    { id: "law_statute", source: "graded_bank", title: "헌법·민법·형법 핵심 개념", category: "법·IT", audience: "성인·프로", desc: "주요 법령 기본 원리와 핵심 조문" },
    { id: "cert_it", source: "graded_bank", title: "정보처리기사·SW 아키텍처", category: "법·IT", audience: "성인·프로", desc: "CS·알고리즘·네트워크·보안 핵심 정리" },
    { id: "english", source: "tsv_bank", title: "영어 마스터 코퍼스 (1,000)", category: "영어", audience: "중고등", desc: "전 학년 핵심 영어 마스터 1,000문항" },
    { id: "hanja", source: "tsv_bank", title: "한자 마스터 코퍼스 (1,000)", category: "한자", audience: "중고등", desc: "교육부 지정 한자·활용어 1,000문항" },
    { id: "history", source: "tsv_bank", title: "한국사능력검정 마스터 (1,000)", category: "한국사·과학", audience: "중고등", desc: "선사~현대사 핵심 사건·제도 1,000문항" },
    { id: "science", source: "tsv_bank", title: "통합과학·물화생지 마스터 (1,000)", category: "한국사·과학", audience: "중고등", desc: "물리·화학·생명·지구과학 핵심 원리" },
    { id: "math", source: "tsv_bank", title: "수학 개념·공식 마스터 (1,000)", category: "한국사·과학", audience: "중고등", desc: "대수·미적분·확률·기하 핵심 개념" },
    { id: "korean", source: "tsv_bank", title: "국어 어휘·문법 마스터 (1,000)", category: "국어", audience: "중고등", desc: "맞춤법·품사·비문학 어휘 1,000문항" },
    { id: "law_it", source: "tsv_bank", title: "법학·IT 자격증 마스터 (1,000)", category: "법·IT", audience: "성인·프로", desc: "법령·정보처리기사 통합 1,000문항" },
  ]);

  const PACK_CATEGORIES = Object.freeze(["전체", "영어", "한자", "국어", "한국사·과학", "법·IT", "외국어"]);

  const PACK_EXPANDED_VERSION = 2;

  function _cleanText(v) { return typeof v === "string" ? v.trim() : ""; }
  function _normalizeFront(v) {
    const cleaned = _cleanText(v);
    const nfc = typeof cleaned.normalize === "function" ? cleaned.normalize("NFC") : cleaned;
    return nfc.replace(/\s+/g, " ").toLowerCase();
  }
  function _clipText(text, maxLen) {
    const s = _cleanText(text).replace(/\s+/g, " ");
    if (!s || s.length <= maxLen) return s;
    const cut = s.slice(0, maxLen).replace(/[\s,·—-]+[^\s,·—-]*$/, "").trim();
    return `${cut || s.slice(0, maxLen).trim()}…`;
  }
  function formatCardBack(card, category) {
    if (PresenterVM && typeof PresenterVM.presentCard === "function") return PresenterVM.presentCard(card, category);
    return { front: _cleanText(card && card.front), hint: _cleanText(card && card.hint), primary: _cleanText(card && card.back), meta: "", note: "" };
  }

  function _deterministicChoices(cards, idx) {
    const target = cards[idx].back;
    const pool = [target];
    const len = cards.length;
    for (let step = 1; step < len && pool.length < 4; step += 1) {
      const candidate = cards[(idx + step * 7) % len].back;
      if (candidate && !pool.includes(candidate)) {
        pool.push(candidate);
      }
    }
    const shift = idx % pool.length;
    return pool.slice(shift).concat(pool.slice(0, shift));
  }

  function _resolvePackRawLines(corpusBundle, packId, meta) {
    if (!meta || !corpusBundle || !corpusBundle[meta.source]) return [];
    const primary = corpusBundle[meta.source][meta.id];
    if (!Array.isArray(primary) || primary.length === 0) return [];
    const seen = new Set();
    const merged = [];
    const pushValid = (rawLine) => {
      const line = String(rawLine || "");
      const cols = line.split("\t");
      const front = _cleanText(cols[0]);
      const back = _cleanText(cols[1]);
      if (!front || !back) return;
      const key = _normalizeFront(front);
      if (!key || seen.has(key)) return;
      seen.add(key);
      merged.push(line);
    };
    for (let i = 0; i < primary.length; i += 1) pushValid(primary[i]);
    if (packId === "eng_mid1200" && corpusBundle.tsv_bank && Array.isArray(corpusBundle.tsv_bank.english)) {
      const extraEng = corpusBundle.tsv_bank.english;
      for (let i = 0; i < extraEng.length; i += 1) {
        const line = String(extraEng[i] || "");
        if (line.includes("중학")) pushValid(line);
      }
    }
    return merged;
  }

  function listCatalogWithCounts(corpusBundle) {
    return PACK_CATALOG.map((item) => {
      const availableCount = _resolvePackRawLines(corpusBundle, item.id, item).length;
      return { ...item, availableCount };
    });
  }

  function filterCatalog(items, category, query) {
    const q = _cleanText(query).toLowerCase();
    return items.filter((item) => {
      if (category && category !== "전체" && item.category !== category) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.desc.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.audience.toLowerCase().includes(q)
      );
    });
  }

  function buildDeckFromCorpusPack(corpusBundle, packId, options) {
    const meta = PACK_CATALOG.find((p) => p.id === packId);
    if (!meta || !corpusBundle || !corpusBundle[meta.source]) {
      return { ok: false, error_code: "E_PACK_NOT_FOUND" };
    }
    const rawLines = _resolvePackRawLines(corpusBundle, packId, meta);
    if (!Array.isArray(rawLines) || rawLines.length === 0) {
      return { ok: false, error_code: "E_PACK_EMPTY" };
    }
    const opts = options && typeof options === "object" ? options : {};
    const limit = Number.isInteger(opts.limit) && opts.limit > 0 ? Math.min(opts.limit, rawLines.length) : rawLines.length;
    const parsed = [];
    for (let i = 0; i < limit; i += 1) {
      const cols = String(rawLines[i] || "").split("\t");
      const front = _cleanText(cols[0]);
      const rawBack = _cleanText(cols[1]);
      if (!front || !rawBack) continue;
      const example = _cleanText(cols[2]);
      const explain = _cleanText(cols[3]);
      let primary = rawBack;
      const isEchoBack = _normalizeFront(primary) === _normalizeFront(front);
      if (isEchoBack && explain) primary = _clipText(explain.replace(/^\[[^\]]+\]\s*/, ""), 64);
      else if (primary.includes(" — ") && primary.length > 36) primary = primary.split(" — ")[0].trim();
      const bracketTag = (example.match(/^\[([^\]]+)\]/) || [])[1] || "";
      const isSpoiler = /^(?:활용\s*예:|성어\s*뜻풀이:|일본어\s*표현:)/.test(example) || isEchoBack;
      const rawHint = isSpoiler ? "" : example;
      const structured = PresenterVM ? PresenterVM.parseStructuredExplain(explain, front, primary, rawHint) : { meta: "", note: "" };
      const hint = rawHint ? _clipText(rawHint.replace(/^\[[^\]]+\]\s*/, ""), 74) : (bracketTag || structured.meta || "");
      const note = structured.note || (/^활용\s*예:/.test(example) ? _clipText(example.replace(/^활용\s*예:\s*/, "활용: "), 84) : "");
      const refined = PresenterVM ? PresenterVM.dedupeFields({ front, hint, primary, meta: structured.meta, note, category: meta.category }) : { front, hint, primary, meta: structured.meta, note };
      parsed.push({
        cardGuid: `pack_${packId}_${i + 1}`,
        front: refined.front,
        back: refined.primary,
        meta: refined.meta,
        note: refined.note,
        shortBack: _clipText(refined.primary.split(" — ")[0], 42),
        hint: refined.hint,
        memory: { state: "new", stability: 0, difficulty: 0, reps: 0, lapses: 0 },
      });
    }
    if (parsed.length === 0) return { ok: false, error_code: "E_PACK_EMPTY" };
    const choicePool = parsed.map((x) => ({ back: x.shortBack }));
    const cards = parsed.map((c, idx) => {
      const choices = _deterministicChoices(choicePool, idx);
      return {
        cardGuid: c.cardGuid,
        front: c.front,
        back: c.back,
        meta: c.meta,
        note: c.note,
        hint: c.hint,
        choices,
        correctChoice: c.shortBack,
        memory: c.memory,
      };
    });
    const isFull = !Number.isInteger(opts.limit) || opts.limit <= 0 || opts.limit >= rawLines.length;
    return {
      ok: true,
      deck: {
        id: `pack_${packId}`,
        title: meta.title,
        category: meta.category,
        source: "brainpack",
        packExpandedVersion: isFull ? PACK_EXPANDED_VERSION : 0,
        totalAvailable: rawLines.length,
        cards,
      },
    };
  }

  function mergeExpandedDeck(existingDeck, expandedDeck) {
    if (!existingDeck || !Array.isArray(existingDeck.cards)) return expandedDeck;
    if (!expandedDeck || !Array.isArray(expandedDeck.cards) || expandedDeck.cards.length === 0) return existingDeck;
    const byGuid = new Map();
    const byFront = new Map();
    const customByFront = new Map();
    const customCards = [];
    existingDeck.cards.forEach((c) => {
      if (!c) return;
      const isCustom = !String(c.cardGuid || "").startsWith("pack_");
      const fk = _normalizeFront(c.front);
      if (isCustom) {
        if (fk && !customByFront.has(fk)) customByFront.set(fk, c);
        else customCards.push(c);
        return;
      }
      if (c.cardGuid) byGuid.set(c.cardGuid, c);
      if (fk && !byFront.has(fk)) byFront.set(fk, c);
    });
    const usedFronts = new Set();
    const mergedCards = expandedDeck.cards.map((c) => {
      const fk = _normalizeFront(c.front);
      const customMatch = fk ? customByFront.get(fk) : null;
      if (customMatch) {
        usedFronts.add(fk);
        return { ...c, ...customMatch, memory: customMatch.memory ? { ...customMatch.memory } : c.memory };
      }
      const prev = byGuid.get(c.cardGuid) || (fk ? byFront.get(fk) : null);
      if (!prev) return c;
      if (fk) usedFronts.add(fk);
      return {
        ...c,
        ...prev,
        choices: Array.isArray(prev.choices) && prev.choices.length > 0 ? prev.choices : c.choices,
        memory: prev.memory ? { ...prev.memory } : c.memory,
      };
    });
    customByFront.forEach((c, fk) => { if (!usedFronts.has(fk)) mergedCards.push(c); });
    customCards.forEach((c) => mergedCards.push(c));
    return {
      ...expandedDeck,
      title: existingDeck.title || expandedDeck.title,
      packExpandedVersion: PACK_EXPANDED_VERSION,
      cards: mergedCards,
    };
  }

  function buildDeckFromTableRows(title, rows, nowMs) {
    const cleanTitle = _cleanText(title) || "프린트 변환 덱";
    if (!Array.isArray(rows) || rows.length === 0) {
      return { ok: false, error_code: "E_EMPTY_ROWS" };
    }
    const base = [];
    for (let i = 0; i < rows.length; i += 1) {
      const r = rows[i];
      const front = _cleanText(r && r.front);
      const back = _cleanText(r && r.back);
      if (!front || !back) continue;
      base.push({
        cardGuid: `print_${nowMs || 0}_${i + 1}`,
        front,
        back,
        hint: _cleanText(r && r.extra) || "프린트 변환 카드",
        memory: { state: "new", stability: 0, difficulty: 0, reps: 0, lapses: 0 },
      });
    }
    if (base.length === 0) return { ok: false, error_code: "E_EMPTY_ROWS" };
    const cards = base.map((c, idx) => ({
      ...c,
      choices: _deterministicChoices(base, idx),
      correctChoice: c.back,
    }));
    return {
      ok: true,
      deck: {
        id: `print_${nowMs || 0}`,
        title: cleanTitle,
        category: "내 프린트",
        source: "print_table",
        cards,
      },
    };
  }

  function _normalizeLegacyState(raw) {
    if (raw === 1 || raw === "1" || raw === "learning") return "learning";
    if (raw === 2 || raw === "2" || raw === "review") return "review";
    if (raw === 3 || raw === "3" || raw === "relearning") return "relearning";
    return "new";
  }

  function importLegacyV1Snapshot(rawJson) {
    if (typeof rawJson !== "string" || !rawJson.trim()) {
      return { ok: false, error_code: "E_NO_LEGACY_DATA", decks: [] };
    }
    let parsed;
    try {
      parsed = JSON.parse(rawJson);
    } catch (_e) {
      return { ok: false, error_code: "E_CORRUPT_LEGACY_JSON", decks: [] };
    }
    const rawDecks = Array.isArray(parsed && parsed.decks) ? parsed.decks : [];
    const rawNotes = Array.isArray(parsed && parsed.notes) ? parsed.notes : [];
    const rawCards = Array.isArray(parsed && parsed.cards) ? parsed.cards : [];
    const rawRevlogs = Array.isArray(parsed && parsed.revlog) ? parsed.revlog : [];
    if (rawDecks.length === 0 || rawNotes.length === 0) {
      return { ok: false, error_code: "E_NO_LEGACY_CARDS", decks: [], revlogs: [], skippedCount: 0 };
    }
    const notesById = new Map();
    rawNotes.forEach((n) => {
      if (n && n.id !== undefined) notesById.set(String(n.id), n);
    });
    const cardsByDeck = new Map();
    const cardDeckById = new Map();
    let skippedCount = 0;
    rawCards.forEach((c) => {
      if (!c || typeof c !== "object") { skippedCount += 1; return; }
      const noteId = c.noteId !== undefined ? c.noteId : c.note_id;
      const note = notesById.get(String(noteId));
      if (!note) { skippedCount += 1; return; }
      const deckId = c.deckId !== undefined ? c.deckId : (c.deck_id !== undefined ? c.deck_id : (note.deckId !== undefined ? note.deckId : note.deck_id));
      const front = _cleanText(note.front || note.front_text);
      const back = _cleanText(note.back || note.back_text);
      if (deckId === undefined || deckId === null || !front || !back) { skippedCount += 1; return; }
      const did = String(deckId);
      const dueSec = Number(c.dueEpochSec !== undefined ? c.dueEpochSec : c.due_epoch_sec);
      const lastSec = Number(c.lastReviewEpochSec !== undefined ? c.lastReviewEpochSec : c.last_review_epoch_sec);
      const cardGuid = `v1_card_${c.id}`;
      cardDeckById.set(String(c.id), { deckId: `v1_deck_${did}`, cardGuid });
      if (!cardsByDeck.has(did)) cardsByDeck.set(did, []);
      cardsByDeck.get(did).push({
        cardGuid,
        front,
        back,
        hint: _cleanText(note.extraContext || note.extra_context || note.hint || "v1.1 이관 카드"),
        memory: {
          state: _normalizeLegacyState(c.state),
          stability: Number(c.stability) || 0,
          difficulty: Number(c.difficulty) || 0,
          reps: Number(c.reps) || 0,
          lapses: Number(c.lapses) || 0,
          dueMs: Number.isFinite(dueSec) && dueSec > 0 ? Math.round(dueSec * 1000) : 0,
          lastReviewMs: Number.isFinite(lastSec) && lastSec > 0 ? Math.round(lastSec * 1000) : 0,
        },
      });
    });

    const importedDecks = [];
    rawDecks.forEach((d) => {
      if (!d || typeof d !== "object") return;
      const list = (cardsByDeck.get(String(d.id)) || []).filter((x) => x.front && x.back);
      if (list.length === 0) return;
      const cards = list.map((c, idx) => ({
        ...c,
        choices: _deterministicChoices(list, idx),
        correctChoice: c.back,
      }));
      importedDecks.push({
        id: `v1_deck_${d.id}`,
        title: `${_cleanText(d.name) || "v1.1 덱"} (v1.1)`,
        category: "v1.1 가져오기",
        source: "legacy_v1_ro",
        cards,
      });
    });
    const revlogs = [];
    rawRevlogs.forEach((r) => {
      if (!r || typeof r !== "object") return;
      const cid = String(r.cardId !== undefined ? r.cardId : r.card_id);
      const info = cardDeckById.get(cid);
      const rating = Number(r.rating);
      const tsSec = Number(r.reviewedAtEpochSec !== undefined ? r.reviewedAtEpochSec : r.reviewed_at_epoch_sec);
      if (!info || !Number.isInteger(rating) || rating < 1 || rating > 4) return;
      revlogs.push({ deckId: info.deckId, cardGuid: info.cardGuid, rating, ts: Number.isFinite(tsSec) && tsSec > 0 ? Math.round(tsSec * 1000) : 0 });
    });
    if (importedDecks.length === 0) {
      return { ok: false, error_code: "E_NO_LEGACY_CARDS", decks: [], revlogs: [], skippedCount };
    }
    return { ok: true, decks: importedDecks, revlogs, skippedCount };
  }

  function computeStudyStats(decks, reviewHistory) {
    const primaryDecks = (Array.isArray(decks) ? decks : []).filter((d) => d && d.source !== "weak_focus");
    const history = Array.isArray(reviewHistory) ? reviewHistory : [];
    let totalCards = 0; let learnedCards = 0;
    const deckSummaries = primaryDecks.map((d) => {
      const cards = Array.isArray(d.cards) ? d.cards : [];
      const learned = cards.filter((c) => c && c.memory && Number(c.memory.reps) > 0).length;
      totalCards += cards.length; learnedCards += learned;
      return { id: d.id, title: d.title, category: d.category || "일반", total: cards.length, learned, pct: cards.length > 0 ? Math.round((learned / cards.length) * 100) : 0 };
    });
    const totalReviews = history.length;
    const goodReviews = history.filter((h) => h && Number(h.rating) >= 3).length;
    return { deckCount: primaryDecks.length, totalCards, learnedCards, totalReviews, accuracyPct: totalReviews > 0 ? Math.round((goodReviews / totalReviews) * 100) : null, deckSummaries };
  }

  function mergeLibraryStatesCrdt(localState, incomingState) {
    const loc = localState && typeof localState === "object" ? localState : { version: 2, activeDeckId: "starter", decks: [], reviewHistory: [] };
    if (!incomingState || typeof incomingState !== "object" || !Array.isArray(incomingState.decks)) return { ok: false, error_code: "E_INVALID_MERGE_INPUT" };
    const canon = (o) => JSON.stringify(Object.keys(o || {}).sort().reduce((acc, k) => { acc[k] = o[k]; return acc; }, {}));
    const pickMem = (a, b) => {
      const ma = a && typeof a === "object" ? a : {}; const mb = b && typeof b === "object" ? b : {};
      const ta = Number(ma.lastReviewMs) || 0; const tb = Number(mb.lastReviewMs) || 0;
      if (tb !== ta) return tb > ta ? { ...mb } : { ...ma };
      const ra = Number(ma.reps) || 0; const rb = Number(mb.reps) || 0;
      if (rb !== ra) return rb > ra ? { ...mb } : { ...ma };
      const sa = Number(ma.stability) || 0; const sb = Number(mb.stability) || 0;
      if (sb !== sa) return sb > sa ? { ...mb } : { ...ma };
      return canon(mb) > canon(ma) ? { ...mb } : { ...ma };
    };
    const pickCard = (a, b) => {
      const mem = pickMem(a.memory, b.memory);
      const ea = Number(a.editRev) || 0; const eb = Number(b.editRev) || 0;
      if (eb !== ea) return { ...(eb > ea ? b : a), memory: mem };
      const ua = Number(a.updatedAtMs) || 0; const ub = Number(b.updatedAtMs) || 0;
      if (ub !== ua) return { ...(ub > ua ? b : a), memory: mem };
      const { memory: _ma, ...ca } = a; const { memory: _mb, ...cb } = b;
      return { ...(canon(cb) > canon(ca) ? b : a), memory: mem };
    };
    const deckMap = new Map();
    const foldCards = (acc, cards) => { cards.forEach((c) => { if (c && c.cardGuid) acc.set(c.cardGuid, acc.has(c.cardGuid) ? pickCard(acc.get(c.cardGuid), c) : { ...c }); }); return acc; };
    const ingestDeck = (d) => {
      if (!d || !d.id || !Array.isArray(d.cards)) return;
      if (!deckMap.has(d.id)) { deckMap.set(d.id, { ...d, cards: Array.from(foldCards(new Map(), d.cards).values()) }); return; }
      const t = deckMap.get(d.id); const { cards: _tc, ...tm } = t; const { cards: _dc, ...dm } = d;
      const te = Number(tm.editRev) || 0; const de = Number(dm.editRev) || 0;
      const winMeta = de !== te ? (de > te ? dm : tm) : (canon(dm) > canon(tm) ? dm : tm);
      const cMap = foldCards(foldCards(new Map(), t.cards), d.cards);
      deckMap.set(d.id, { ...winMeta, cards: Array.from(cMap.values()) });
    };
    (Array.isArray(loc.decks) ? loc.decks : []).forEach(ingestDeck);
    incomingState.decks.forEach(ingestDeck);
    const mergedDecks = Array.from(deckMap.values()).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .map((d) => ({ ...d, cards: d.cards.slice().sort((a, b) => (a.cardGuid < b.cardGuid ? -1 : a.cardGuid > b.cardGuid ? 1 : 0)) }));
    const revMap = new Map();
    [].concat(Array.isArray(loc.reviewHistory) ? loc.reviewHistory : [], Array.isArray(incomingState.reviewHistory) ? incomingState.reviewHistory : []).forEach((r) => {
      if (!r || !r.cardGuid) return; const k = `${r.deckId || ""}|${r.cardGuid}|${r.rating}|${r.ts || 0}`;
      const prev = revMap.get(k); const cStr = canon(r);
      if (!prev || cStr > prev._c) revMap.set(k, { ...r, _k: k, _c: cStr });
    });
    const cleanRev = Array.from(revMap.values()).sort((a, b) => ((Number(a.ts) || 0) - (Number(b.ts) || 0)) || (a._k < b._k ? -1 : a._k > b._k ? 1 : 0)).slice(-5000).map(({ _k, _c, ...rest }) => rest);
    const validIds = new Set(mergedDecks.map((d) => d.id));
    const activeCandidates = [loc.activeDeckId, incomingState.activeDeckId].filter((id) => typeof id === "string" && validIds.has(id)).sort();
    const activeDeckId = activeCandidates[0] || (mergedDecks[0] && mergedDecks[0].id) || "starter";
    return { ok: true, state: { version: 2, activeDeckId, decks: mergedDecks, reviewHistory: cleanRev } };
  }

  return Object.freeze({
    PACK_CATALOG, PACK_CATEGORIES, PACK_EXPANDED_VERSION, listCatalogWithCounts, filterCatalog,
    buildDeckFromCorpusPack, formatCardBack, mergeExpandedDeck, buildDeckFromTableRows,
    importLegacyV1Snapshot, computeStudyStats, mergeLibraryStatesCrdt,
  });
});

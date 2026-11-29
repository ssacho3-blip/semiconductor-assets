/* BrainDeck V2 — Pure MVVM Library, 25-Pack BrainPack Store & Real Stats ViewModel (ZERO DOM, ZERO I/O).
 * Parses `curriculum_corpus_v8` (18 graded packs + 7 subject master packs), builds deterministic 4-choice cards,
 * imports legacy v1.1 snapshots read-only, converts Print Studio tables into live decks, and computes real stats.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.BrainDeckV2LibraryVM = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const PACK_CATALOG = Object.freeze([
    { id: "eng_elem34", source: "graded_bank", title: "초등 3·4학년 필수 영단어", category: "영어", audience: "어린이", desc: "교육부 2022 개정 초등 3·4학년 필수 어휘·예문" },
    { id: "eng_elem56", source: "graded_bank", title: "초등 5·6학년 필수 영단어", category: "영어", audience: "어린이", desc: "초등 고학년 기본 어휘와 실생활 문장" },
    { id: "eng_mid1200", source: "graded_bank", title: "중학 필수 영단어 1200", category: "영어", audience: "중고등", desc: "중학교 내신 핵심 어휘 및 문맥 예문" },
    { id: "eng_high_csat", source: "graded_bank", title: "고등·수능 핵심 영단어", category: "영어", audience: "중고등", desc: "수능·모의고사 고빈출 어휘 집중 팩" },
    { id: "eng_toeic", source: "graded_bank", title: "TOEIC 실전 비즈니스 어휘", category: "영어", audience: "성인·프로", desc: "토익·비즈니스 영문 독해 빈출 어휘" },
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
    { id: "ja_jlpt", source: "graded_bank", title: "일본어 JLPT 핵심 어휘", category: "외국어", audience: "성인·프로", desc: "일본어 필수 한자어·회화 표현" },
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

  function _cleanText(v) {
    return typeof v === "string" ? v.trim() : "";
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

  function listCatalogWithCounts(corpusBundle) {
    return PACK_CATALOG.map((item) => {
      let availableCount = 0;
      if (corpusBundle && corpusBundle[item.source] && Array.isArray(corpusBundle[item.source][item.id])) {
        availableCount = corpusBundle[item.source][item.id].length;
      }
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
    const rawLines = corpusBundle[meta.source][meta.id];
    if (!Array.isArray(rawLines) || rawLines.length === 0) {
      return { ok: false, error_code: "E_PACK_EMPTY" };
    }
    const opts = options && typeof options === "object" ? options : {};
    const limit = Number.isInteger(opts.limit) && opts.limit > 0 ? Math.min(opts.limit, rawLines.length) : Math.min(120, rawLines.length);
    const parsed = [];
    for (let i = 0; i < limit; i += 1) {
      const cols = String(rawLines[i] || "").split("\t");
      const front = _cleanText(cols[0]);
      const back = _cleanText(cols[1]);
      if (!front || !back) continue;
      const example = _cleanText(cols[2]);
      const explain = _cleanText(cols[3]);
      const hint = example || explain || meta.category;
      parsed.push({
        cardGuid: `pack_${packId}_${i + 1}`,
        front,
        back: explain && explain !== back ? `${back} — ${explain}` : back,
        shortBack: back,
        hint,
        memory: { state: "new", stability: 0, difficulty: 0, reps: 0, lapses: 0 },
      });
    }
    if (parsed.length === 0) return { ok: false, error_code: "E_PACK_EMPTY" };
    const cards = parsed.map((c, idx) => {
      const choicePool = parsed.map((x) => ({ back: x.shortBack }));
      const choices = _deterministicChoices(choicePool, idx);
      return {
        cardGuid: c.cardGuid,
        front: c.front,
        back: c.back,
        hint: c.hint,
        choices,
        correctChoice: c.shortBack,
        memory: c.memory,
      };
    });
    return {
      ok: true,
      deck: {
        id: `pack_${packId}`,
        title: meta.title,
        category: meta.category,
        source: "brainpack",
        totalAvailable: rawLines.length,
        cards,
      },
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
    if (rawDecks.length === 0 || rawNotes.length === 0) {
      return { ok: false, error_code: "E_NO_LEGACY_CARDS", decks: [] };
    }
    const notesById = new Map();
    rawNotes.forEach((n) => {
      if (n && n.id !== undefined) notesById.set(String(n.id), n);
    });
    const cardsByDeck = new Map();
    rawCards.forEach((c) => {
      if (!c || typeof c !== "object") return;
      const note = notesById.get(String(c.note_id));
      if (!note) return;
      const did = String(c.deck_id != null ? c.deck_id : note.deck_id);
      if (!cardsByDeck.has(did)) cardsByDeck.set(did, []);
      cardsByDeck.get(did).push({
        cardGuid: `v1_card_${c.id}`,
        front: _cleanText(note.front_text || note.front),
        back: _cleanText(note.back_text || note.back),
        hint: _cleanText(note.extra_context || note.hint || "v1.1 이관 카드"),
        memory: {
          state: _normalizeLegacyState(c.state),
          stability: Number(c.stability) || 0,
          difficulty: Number(c.difficulty) || 0,
          reps: Number(c.reps) || 0,
          lapses: Number(c.lapses) || 0,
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
    if (importedDecks.length === 0) {
      return { ok: false, error_code: "E_NO_LEGACY_CARDS", decks: [] };
    }
    return { ok: true, decks: importedDecks };
  }

  function computeStudyStats(decks, reviewHistory) {
    const safeDecks = Array.isArray(decks) ? decks : [];
    const history = Array.isArray(reviewHistory) ? reviewHistory : [];
    let totalCards = 0;
    let learnedCards = 0;
    const deckSummaries = safeDecks.map((d) => {
      const cards = Array.isArray(d.cards) ? d.cards : [];
      const learned = cards.filter((c) => c && c.memory && Number(c.memory.reps) > 0).length;
      totalCards += cards.length;
      learnedCards += learned;
      return {
        id: d.id,
        title: d.title,
        category: d.category || "일반",
        total: cards.length,
        learned,
        pct: cards.length > 0 ? Math.round((learned / cards.length) * 100) : 0,
      };
    });
    const totalReviews = history.length;
    const goodReviews = history.filter((h) => h && Number(h.rating) >= 3).length;
    const accuracyPct = totalReviews > 0 ? Math.round((goodReviews / totalReviews) * 100) : null;
    return {
      deckCount: safeDecks.length,
      totalCards,
      learnedCards,
      totalReviews,
      accuracyPct,
      deckSummaries,
    };
  }

  return Object.freeze({
    PACK_CATALOG,
    PACK_CATEGORIES,
    listCatalogWithCounts,
    filterCatalog,
    buildDeckFromCorpusPack,
    buildDeckFromTableRows,
    importLegacyV1Snapshot,
    computeStudyStats,
  });
});

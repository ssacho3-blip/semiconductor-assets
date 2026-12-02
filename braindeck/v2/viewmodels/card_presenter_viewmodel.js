/* BrainDeck V2 — Pure Learner-First Card Presenter ViewModel (ZERO DOM, ZERO I/O).
 * Implements Opus Learner UX Audit Top 6:
 * 1) Spoiler-free front hint gating + honest gradeWithHint(rating, hintUsed)
 * 2) Korean orthography correction (되다/돼다 -> 되다/돼, ㉠ 되- / ㉡ 돼(되어))
 * 3) Echo-back unwrapping (Math/Law/History/Korean) & 3-tier Idiom/English/Hanja/JLPT formatting
 * 4) Zero-duplicate field deduplication (meta vs hint, note vs primary/hint, bare category hints)
 * 5) Encouraging daily session progress badge (오늘 1 / 20 instead of intimidating 1 / 899)
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.BrainDeckV2CardPresenterVM = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const BARE_CATEGORIES = new Set(["전체", "영어", "한자", "국어", "한국사·과학", "법·IT", "외국어", "일반", "기본", "내 프린트"]);
  const LEGACY_META_RE = /(?:품사:|발음:|부수:|총획:|예문:|활용 한자어:|사자성어:|공인 \d+급|글자 풀이:|읽기:|\| 공식:|\| 해설:|^\[[^\]]+\])/;

  function _clean(v) { return typeof v === "string" ? v.trim() : ""; }
  function _norm(v) {
    const s = _clean(v);
    const nfc = typeof s.normalize === "function" ? s.normalize("NFC") : s;
    return nfc.replace(/\s+/g, " ").toLowerCase();
  }
  function _clip(text, maxLen) {
    const s = _clean(text).replace(/\s+/g, " ");
    if (!s || s.length <= maxLen) return s;
    const cut = s.slice(0, maxLen).replace(/[\s,·—-]+[^\s,·—-]*$/, "").trim();
    return `${cut || s.slice(0, maxLen).trim()}…`;
  }

  function sanitizeKoreanSpelling(front, back) {
    let f = _clean(front);
    let b = _clean(back);
    if (f.includes("돼다")) f = f.replace(/돼다/g, "돼");
    if (b.includes("㉠ 되다 / ㉡ 돼다")) b = b.replace(/㉠ 되다 \/ ㉡ 돼다/g, "㉠ 되- / ㉡ 돼(되어)");
    if (b.includes("돼다")) b = b.replace(/돼다/g, "돼");
    return { front: f, back: b };
  }

  function parseStructuredExplain(rawExplain, front, primary, hint) {
    const exp = _clean(rawExplain);
    if (!exp) return { meta: "", note: "" };
    const chips = [];
    let note = "";
    const push = (re, fmt) => { const m = exp.match(re); if (m) chips.push(fmt ? fmt(m[1].trim()) : m[1].trim()); };
    push(/품사:\s*([^·|]+)/);
    push(/발음:\s*(\/[^/]+\/)/);
    const readM = exp.match(/읽기:\s*([^·|]+)/);
    if (readM && !primary.includes(readM[1].trim())) chips.push(readM[1].trim());
    push(/일본어 어휘\s*\(([^·]+)/);
    push(/(JLPT\s*N[1-5])/i, (v) => v.toUpperCase());
    push(/(공인\s*\d+급|중·고교\s*1,800)/);
    push(/부수:\s*([^·|]+)/, (v) => `부수 ${v}`);
    push(/총획:\s*([^·|]+)/);
    const exM = exp.match(/예문:\s*(.+)$/);
    if (exM) {
      const exBody = exM[1].trim();
      const krM = exBody.match(/\(([^()]{4,})\)\s*$/);
      note = krM ? krM[1].trim() : exBody;
    } else if (/글자 풀이:/.test(exp)) note = exp.slice(exp.indexOf("글자 풀이:")).trim();
    else if (/활용 한자어:/.test(exp)) note = `활용: ${exp.split("활용 한자어:")[1].trim()}`;
    else if (/\|\s*공식:/.test(exp)) note = exp.split(/\|\s*공식:/)[1].split(/\|\s*해설:/)[0].trim();
    else if (chips.length === 0) {
      let cleaned = exp.replace(/^\[[^\]]+\]\s*/, "").trim();
      for (const pfx of [`${_clean(primary)}:`, `${_clean(front)}:`]) {
        if (pfx.length > 1 && cleaned.startsWith(pfx)) cleaned = cleaned.slice(pfx.length).trim();
      }
      note = cleaned;
    }
    return { meta: Array.from(new Set(chips)).slice(0, 3).join(" · "), note: _clip(note, 88) };
  }

  function dedupeFields(fields) {
    const f = fields || {};
    const san = sanitizeKoreanSpelling(f.front, f.primary);
    const front = san.front;
    let primary = san.back;
    let hint = _clean(f.hint);
    let meta = _clean(f.meta);
    let note = _clean(f.note);
    const cat = _clean(f.category);

    // Strip meaningless bare-category hint
    if (!hint || BARE_CATEGORIES.has(hint) || (cat && _norm(hint) === _norm(cat))) hint = "";

    // Unwrap backwards echo-back: "Front (Actual Answer)" -> "Actual Answer"
    const nf = _norm(front);
    if (nf && primary.length > front.length + 3) {
      const parenTail = primary.match(/^(.+?)\s*\(([^()]+)\)\s*$/);
      if (parenTail && _norm(parenTail[1]) === nf) {
        primary = _clip(parenTail[2].trim(), 84);
      } else if (parenTail && _norm(parenTail[2]) === nf) {
        primary = parenTail[1].trim();
      } else if (_norm(primary).startsWith(`${nf} (`) && primary.endsWith(")")) {
        primary = _clip(primary.slice(front.length + 2, -1).trim(), 84);
      }
    }

    // Split Idiom / compound "Word — Explanation" cleanly into primary + meta
    const dashIdx = primary.indexOf(" — ");
    if (dashIdx > 0 && primary.length > 24 && !meta) {
      meta = _clip(primary.slice(dashIdx + 3).trim(), 72);
      primary = primary.slice(0, dashIdx).trim();
    }

    // Eliminate duplicate meta/note against hint or primary
    const nh = _norm(hint);
    const np = _norm(primary);
    if (meta && (nh && _norm(meta) === nh)) meta = "";
    if (note) {
      const nn = _norm(note);
      const nnCore = nn.replace(/^[^:]{2,28}:\s*/, "");
      if (nn === np || (np && np.includes(nnCore.slice(0, 24))) || (nh && (nn === nh || nh.includes(nnCore.slice(0, 24)) || nn.includes(nh.slice(0, 24))))) {
        note = "";
      }
    }
    return { front, hint, primary, meta, note };
  }

  function presentCard(card, category) {
    if (!card || typeof card !== "object") return { front: "", hint: "", primary: "", meta: "", note: "" };
    const rawBack = _clean(card.back);
    let primary = rawBack;
    let meta = _clean(card.meta);
    let note = _clean(card.note);
    if (!meta && !note) {
      const sepIdx = rawBack.indexOf(" — ");
      if (sepIdx > 0) {
        const left = rawBack.slice(0, sepIdx).trim();
        const right = rawBack.slice(sepIdx + 3).trim();
        if (LEGACY_META_RE.test(right) || right.length > 48) {
          const parsed = parseStructuredExplain(right, card.front || "", left, card.hint || "");
          primary = left;
          meta = parsed.meta;
          note = parsed.note || _clip(right, 84);
        }
      }
    }
    return dedupeFields({ front: card.front, hint: card.hint, primary, meta, note, category });
  }

  function formatDailyBadge(cardIndex, totalCards, dailyGoal, deckTitle) {
    const idx = Math.max(0, Number(cardIndex) || 0);
    const total = Math.max(0, Number(totalCards) || 0);
    const goal = Number.isInteger(dailyGoal) && dailyGoal > 0 ? dailyGoal : 20;
    const title = _clean(deckTitle);
    if (total > goal) {
      const posInGoal = (idx % goal) + 1;
      return {
        text: `오늘 ${posInGoal} / ${goal} · ${title}`,
        tooltip: `전체 ${total}장 중 ${idx + 1}번째 카드`,
      };
    }
    return {
      text: `${idx + 1} / ${total} · ${title}`,
      tooltip: `전체 ${total}장 중 ${idx + 1}번째 카드`,
    };
  }

  function gradeWithHint(rating, hintUsed) {
    const r = Number(rating);
    if (hintUsed && r === 4) return 3;
    return r;
  }

  return Object.freeze({
    sanitizeKoreanSpelling,
    parseStructuredExplain,
    dedupeFields,
    presentCard,
    formatCardBack: presentCard,
    formatDailyBadge,
    gradeWithHint,
  });
});

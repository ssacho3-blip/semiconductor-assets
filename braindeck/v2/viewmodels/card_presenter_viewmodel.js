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

  const BARE_CATEGORIES = new Set(["전체", "영어", "한자", "국어", "한국사·과학", "법·IT", "외국어", "일반", "기본", "내 프린트", "프린트 변환 카드", "이미지 가리기 변환 카드", "v1.1 이관 카드"]);
  const LEGACY_META_RE = /(?:품사:|발음:|부수:|총획:|예문:|활용 한자어:|사자성어:|공인 \d+급|글자 풀이:|읽기:|\| 공식:|\| 해설:|^\[[^\]]+\])/;
  const GRADE_NOISE_RE = /^(?:(?:초등|중학|중등|고등|고교|수능|토익|중·고교)(?:\s*(?:\d+(?:[·,]\d+)?\s*학년|저학년|중학년|고학년|국어|영어|받아쓰기|필수|핵심|비즈니스|학술|어휘|구별|1,200|1,800))+|공인\s*\d+급|JLPT\s*N[1-5])$/i;
  const POS_NOISE_RE = /^(?:품사:\s*)?(?:명사|동사|형용사|부사|전치사|접속사|대명사|감탄사|조동사|수사|관사|동사\([123]류\)|[いイなナ]형용사)(?:\s*\([a-z./\s]+\))?$/i;
  const IPA_UNICODE_CHAR_RE = /[ˈˌːəɪʊɔæɑɛɜʌθðʃʒŋɡɹɾɫ]/;
  const IPA_ONLY_RE = /^(?:발음:\s*)?\/([a-zˈˌːəɪʊɔæɑɛɜʌθðʃʒŋɡɹɾɫ. -]{1,48})\/$/;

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

    // Unwrap inline Hanja stroke/radical tail from primary ("배울 학 · 16획 · 부수 子")
    const hanjaTail = primary.match(/^(.+?)\s*·\s*((?:\d+획|부수\s|총획:|공인\s*\d+급).+)$/);
    if (hanjaTail && hanjaTail[1].trim()) {
      primary = hanjaTail[1].trim();
      if (!meta) meta = hanjaTail[2].trim();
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

  function _isNoiseSegment(seg, allowAsciiIpa) {
    const s = _clean(seg);
    if (!s || BARE_CATEGORIES.has(s)) return true;
    if (GRADE_NOISE_RE.test(s) || POS_NOISE_RE.test(s)) return true;
    const ipaM = s.match(IPA_ONLY_RE);
    if (ipaM) return allowAsciiIpa || /^발음:/.test(s) || IPA_UNICODE_CHAR_RE.test(ipaM[1]);
    return false;
  }

  function _stripNoise(raw, allowAsciiIpa) {
    const text = _clean(raw);
    if (!text) return "";
    const parts = text
      .split(/\s+·\s+/)
      .map((seg) =>
        _clean(seg)
          .replace(/발음:\s*\/[^/\n]+\//g, "")
          .replace(/(?:^|\s)\/([^/\n]{1,48})\/(?=\s|$)/g, (m, inner) =>
            allowAsciiIpa || IPA_UNICODE_CHAR_RE.test(inner) ? " " : m
          )
          .replace(/\s+/g, " ")
          .trim()
      )
      .filter((seg) => seg && !_isNoiseSegment(seg, Boolean(allowAsciiIpa)));
    return parts.join(" · ").trim();
  }

  function _isExampleSentence(text) {
    const s = _clean(text);
    if (!s) return false;
    if (/^예문:\s*/.test(s)) return true;
    const head = s.replace(/\s*\([^()]*[가-힣][^()]*\)\s*$/, "").trim();
    if (/[가-힣]{3,}/.test(head)) return false;
    const latinWords = head.match(/\b[A-Za-z]{2,}(?:['’-][A-Za-z]+)*\b/g);
    if (!latinWords || latinWords.length < 3) return false;
    return /[.!?]$/.test(head) || (/^[A-Z]/.test(head) && latinWords.length >= 4);
  }

  function _isDupOfAnchor(anchor, candidate) {
    const nc = _norm(candidate);
    const na = _norm(anchor);
    if (!nc) return true;
    if (!na) return false;
    return na === nc || (nc.length >= 4 && na.includes(nc));
  }

  function _isDupNote(existing, candidate) {
    const nc = _norm(candidate);
    const ne = _norm(existing);
    if (!nc) return true;
    if (!ne) return false;
    return ne === nc || (nc.length >= 4 && ne.includes(nc)) || (ne.length >= 12 && nc.includes(ne));
  }

  function buildAnswerDetails(presented) {
    const p = presented && typeof presented === "object" ? presented : {};
    const primary = _clean(p.primary);
    const front = _clean(p.front);
    const rawHint = _stripNoise(p.hint, false);
    const rawMeta = _stripNoise(p.meta, true);
    const rawNote = _stripNoise(p.note, false);

    let example = "";
    const notes = [];
    let hasExtraNote = false;
    const addNote = (val, isExtra) => {
      const v = _clean(val);
      if (!v || _isDupOfAnchor(primary, v) || _isDupOfAnchor(front, v) || _isDupOfAnchor(example, v)) return;
      if (notes.some((existing) => _isDupNote(existing, v))) return;
      notes.push(v);
      if (isExtra) hasExtraNote = true;
    };
    const consumeField = (fieldText, isNoteField) => {
      if (!fieldText) return;
      fieldText.split(/\s+·\s+/).forEach((seg) => {
        const s = _clean(seg);
        if (!s) return;
        if (!example && _isExampleSentence(s)) {
          const exBody = s.replace(/^예문:\s*/, "").trim();
          const krTail = exBody.match(/^(.+?[.!?])\s*\(([^()]*[가-힣][^()]*)\)\s*$/);
          if (krTail) {
            example = krTail[1].trim();
            addNote(krTail[2].trim(), false);
          } else {
            example = exBody;
          }
          return;
        }
        const cleanedSeg = s.replace(/^예문:\s*/, "").trim();
        addNote(cleanedSeg, !(isNoteField && Boolean(example)));
      });
    };

    if (rawHint && _isExampleSentence(rawHint)) {
      consumeField(rawHint, false);
      consumeField(rawNote, true);
      consumeField(rawMeta, false);
    } else {
      consumeField(rawNote, true);
      consumeField(rawMeta, false);
      consumeField(rawHint, false);
    }

    const note = notes.join(" · ");
    const hasDetails = Boolean(example || note);
    let label = "";
    if (example && hasExtraNote) label = "예문 · 비고 보기";
    else if (example) label = "예문 보기";
    else if (note) label = "비고 보기";

    return { hasDetails, label, example, note };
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
    buildAnswerDetails,
    formatDailyBadge,
    gradeWithHint,
  });
});

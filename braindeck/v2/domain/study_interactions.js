/* BrainDeck V2 — Pure Domain Study Interactions (ZERO DOM, ZERO I/O).
 * Cloze {{c1::answer::hint}} parser, Pro Free-Recall Typing evaluator, TTS lang detector,
 * Mobile Swipe gesture math, and 7-color card flags.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.BrainDeckV2StudyInteractions = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const CARD_FLAGS = Object.freeze([
    { id: 0, name: "없음", token: "none" },
    { id: 1, name: "빨강", token: "red" },
    { id: 2, name: "주황", token: "orange" },
    { id: 3, name: "노랑", token: "yellow" },
    { id: 4, name: "초록", token: "green" },
    { id: 5, name: "파랑", token: "blue" },
    { id: 6, name: "남색", token: "indigo" },
    { id: 7, name: "보라", token: "purple" },
  ]);

  function parseClozeText(rawText) {
    const text = typeof rawText === "string" ? rawText : "";
    const tokens = [];
    const regex = /\{\{c(\d+)::((?:(?!::|\}\}).)+)(?:::([^}]+?))?\}\}/g;
    let lastIndex = 0;
    let clozeCount = 0;
    let match;
    while ((match = regex.exec(text)) !== null) {
      if (match.index > lastIndex) {
        tokens.push({ type: "text", value: text.slice(lastIndex, match.index) });
      }
      clozeCount += 1;
      tokens.push({
        type: "cloze",
        clozeIndex: Number(match[1]) || clozeCount,
        answer: String(match[2] || "").trim(),
        hint: String(match[3] || "").trim(),
      });
      lastIndex = regex.lastIndex;
    }
    if (lastIndex < text.length) {
      tokens.push({ type: "text", value: text.slice(lastIndex) });
    }
    return { hasCloze: clozeCount > 0, clozeCount, tokens };
  }

  const HANGUL_CHOSEONG = [
    "ㄱ", "ㄲ", "ㄴ", "ㄷ", "ㄸ", "ㄹ", "ㅁ", "ㅂ", "ㅃ", "ㅅ",
    "ㅆ", "ㅇ", "ㅈ", "ㅉ", "ㅊ", "ㅋ", "ㅌ", "ㅍ", "ㅎ",
  ];
  const NEGATION_RE = /(?:않는다|않음|아니다|없다|불가|금지하지|못한다|not\b|never\b|no\b|cannot\b|don't\b|doesn't\b)/i;
  const NUMERIC_TOKEN_RE = /\d+(?:\.\d+)?(?:\s*(?:ghz|mhz|khz|mm|cm|km|nm|kg|mg|ml|hz|°c|세기|년|월|일|획|조|항|호|%|배|명|개|m|g|l|v|a|w|k)(?![A-Za-z가-힣]))?/gi;

  function _normalizeAnswer(raw) {
    const s = typeof raw === "string" ? raw.normalize("NFKC") : "";
    return s.replace(/\s+/g, " ").trim().toLowerCase();
  }

  function extractPrimaryAnswer(backText) {
    const raw = typeof backText === "string" ? backText.trim() : "";
    if (!raw) return "";
    const dashSplit = raw.split(/\s+[—–-]\s+/)[0];
    const dotSplit = dashSplit.split(/\s+·\s+/)[0];
    return dotSplit.trim() || raw;
  }

  function extractCleanTargetAnswer(frontText, backText) {
    const parsed = parseClozeText(frontText);
    if (parsed.hasCloze) {
      const answers = [];
      for (let i = 0; i < parsed.tokens.length; i += 1) {
        const tok = parsed.tokens[i];
        if (tok.type === "cloze" && tok.answer && !answers.includes(tok.answer)) answers.push(tok.answer);
      }
      if (answers.length > 0) return answers.join(" · ");
    }
    return extractPrimaryAnswer(backText);
  }

  function _tokenizeCore(text) {
    const cleaned = _normalizeAnswer(text).replace(/\([^)]*\)/g, " ").replace(/[^\p{L}\p{N}\s]/gu, " ");
    return cleaned.split(/\s+/).filter((t) => t.length >= 1);
  }

  function _extractNumerics(text) {
    const matches = String(text || "").match(NUMERIC_TOKEN_RE) || [];
    return matches.map((m) => m.replace(/\s+/g, "").toLowerCase()).sort();
  }

  function _hasOrderInversion(targetToks, inputToks) {
    const positions = [];
    for (let i = 0; i < targetToks.length; i += 1) {
      const idx = inputToks.findIndex((it) => it === targetToks[i]);
      if (idx >= 0) positions.push(idx);
    }
    if (positions.length < 2) return false;
    for (let i = 1; i < positions.length; i += 1) {
      if (positions[i] < positions[i - 1]) return true;
    }
    return false;
  }

  function evaluateTypingAnswer(userInput, expectedBack, frontText) {
    const normIn = _normalizeAnswer(userInput);
    const primary = frontText ? extractCleanTargetAnswer(frontText, expectedBack) : extractPrimaryAnswer(expectedBack);
    const normPrimary = _normalizeAnswer(primary);
    const normFull = _normalizeAnswer(expectedBack);
    if (!normIn) {
      return {
        empty: true, match: false, exact: false, targetAnswer: primary,
        scorePct: 0, suggestedRating: 1, numericMatch: true, negationConflict: false,
        feedback: "답안을 입력해 주세요.",
      };
    }
    const exact = normIn === normPrimary || normIn === normFull;
    const strippedIn = normIn.replace(/\([^)]*\)/g, "").trim();
    const strippedTarget = normPrimary.replace(/\([^)]*\)/g, "").trim();
    const strippedMatch = exact || (strippedIn.length > 0 && strippedIn === strippedTarget);

    const targetNums = _extractNumerics(primary);
    const inputNums = _extractNumerics(userInput);
    const numericMatch =
      targetNums.length === inputNums.length &&
      targetNums.every((n, i) => inputNums[i] === n);
    const negationConflict = NEGATION_RE.test(normIn) !== NEGATION_RE.test(normPrimary);

    const targetToks = _tokenizeCore(primary);
    const inputToks = _tokenizeCore(userInput);
    let scorePct = strippedMatch ? 100 : 0;
    let orderReversed = false;
    if (!strippedMatch && targetToks.length > 0 && inputToks.length > 0) {
      let hits = 0;
      for (let i = 0; i < targetToks.length; i += 1) {
        const tt = targetToks[i];
        if (inputToks.some((it) => it === tt || (tt.length >= 2 && it.includes(tt)) || (it.length >= 2 && tt.includes(it)))) {
          hits += 1;
        }
      }
      const recall = hits / targetToks.length;
      const precision = Math.min(1, hits / inputToks.length);
      const f1 = recall + precision > 0 ? (2 * recall * precision) / (recall + precision) : 0;
      scorePct = Math.round(f1 * 100);
      if (targetToks.length >= 3 && _hasOrderInversion(targetToks, inputToks)) {
        orderReversed = true;
        scorePct = Math.min(scorePct, 50);
      }
    }

    if (!numericMatch || negationConflict) {
      scorePct = Math.min(scorePct, 25);
    }
    const match = !negationConflict && numericMatch && !orderReversed && (strippedMatch || scorePct >= 75);
    const suggestedRating = (!numericMatch || negationConflict)
      ? 1
      : orderReversed
        ? 2
        : strippedMatch
          ? 4
          : scorePct >= 75 ? 3 : scorePct >= 40 ? 2 : 1;
    const feedback = negationConflict
      ? `부정어 의미 충돌 (${scorePct}%) · 추천: 다시`
      : !numericMatch
        ? `핵심 수치/단위 불일치 (${scorePct}%) · 추천: 다시`
        : orderReversed
          ? `문장 순서/방향 재확인 (${scorePct}%) · 추천: 어려움`
          : match
            ? `정답입니다! (${scorePct}%) · 추천: ${suggestedRating === 4 ? "쉬움" : "좋음"}`
            : `부분 인출 (${scorePct}%) · 추천: ${suggestedRating === 2 ? "어려움" : "다시"}`;

    return {
      empty: false, match, exact, targetAnswer: primary,
      scorePct, suggestedRating, numericMatch, negationConflict, feedback,
    };
  }

  function _maskTargetForChoseong(target) {
    const clean = String(target || "").replace(/\s*\([^)]*\)\s*$/, "").trim();
    if (!clean) return "...";
    const out = [];
    let firstAlpha = false;
    for (let i = 0; i < clean.length; i += 1) {
      const ch = clean[i];
      if (/\s/.test(ch)) { out.push(" "); continue; }
      const code = ch.charCodeAt(0);
      if (code >= 0xAC00 && code <= 0xD7A3) {
        out.push(HANGUL_CHOSEONG[Math.floor((code - 0xAC00) / 588)]);
      } else if (/[A-Za-z]/.test(ch)) {
        if (!firstAlpha) { out.push(ch); firstAlpha = true; } else { out.push("_"); }
      } else if (/\d/.test(ch)) {
        out.push("□");
      } else {
        out.push(ch);
      }
    }
    return out.join(" ").replace(/\s{3,}/g, "  ");
  }

  function generateSocraticHint(frontText, backText, staticHint, level) {
    const lv = Number.isInteger(level) && level >= 1 && level <= 3 ? level : 1;
    const target = extractCleanTargetAnswer(frontText, backText);
    const stripped = String(target || "").replace(/\s*\([^)]*\)\s*$/, "").trim();
    const charCount = stripped.replace(/\s+/g, "").length;
    const cls = _scriptClass(stripped);
    const clsLabel = cls === "hanja" ? "한자어" : cls === "hangul" ? "한글" : cls === "latin" ? "영문" : cls === "num" ? "수치" : "기호";
    if (lv === 1) {
      return { level: 1, text: `힌트 1단계 · ${clsLabel} ${charCount}글자` };
    }
    if (lv === 2) {
      return { level: 2, text: `힌트 2단계(초성/첫글자) · ${_maskTargetForChoseong(stripped)}` };
    }
    const note = String(staticHint || "").trim();
    if (note) {
      return { level: 3, text: `힌트 3단계 · ${note}` };
    }
    const firstChar = stripped ? stripped[0] : "";
    return { level: 3, text: `힌트 3단계 · '${firstChar}'(으)로 시작하는 ${charCount}글자 개념` };
  }

  function detectSpeechLang(rawText) {
    const text = typeof rawText === "string" ? rawText : "";
    if (!text.trim()) return "ko-KR";
    const kanaCount = (text.match(/[\u3040-\u30ff]/g) || []).length;
    if (kanaCount >= 2) return "ja-JP";
    const hangulCount = (text.match(/[\uac00-\ud7a3]/g) || []).length;
    const latinCount = (text.match(/[A-Za-z]/g) || []).length;
    if (latinCount > hangulCount && latinCount >= 2) return "en-US";
    return "ko-KR";
  }

  function resolveSwipeVerdict(dx, dy, thresholdPx) {
    const th = typeof thresholdPx === "number" && thresholdPx > 0 ? thresholdPx : 64;
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return null;
    if (Math.abs(dx) < th) return null;
    if (Math.abs(dx) < Math.abs(dy) * 1.35) return null;
    if (dx > 0) return { direction: "right", rating: 3, label: "알고 있음" };
    return { direction: "left", rating: 1, label: "다시 보기" };
  }

  function isValidFlag(flag) {
    return Number.isInteger(flag) && flag >= 0 && flag <= 7;
  }

  function _fnv1a32(str) {
    let h = 2166136261;
    const s = String(str || "");
    for (let i = 0; i < s.length; i += 1) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
  }

  function _scriptClass(text) {
    const s = String(text || "");
    if (/[\u4E00-\u9FFF]/.test(s)) return "hanja";
    if (/[가-힣]/.test(s)) return "hangul";
    if (/[A-Za-z]/.test(s)) return "latin";
    if (/\d/.test(s)) return "num";
    return "other";
  }

  function _nfcKey(raw) {
    return String(raw || "").normalize("NFC").trim().toLowerCase();
  }

  function buildBalancedChoices(correctBack, candidateBacks, seedKey, maxChoices) {
    const answer = String(correctBack || "").trim();
    if (!answer) return [];
    const cap = Number.isInteger(maxChoices) && maxChoices >= 2 ? maxChoices : 4;
    const seed = String(seedKey || answer);
    const ansClass = _scriptClass(answer);
    const ansLen = answer.length;
    const uniquePool = [];
    const seen = new Set([_nfcKey(answer)]);
    const rawPool = Array.isArray(candidateBacks) ? candidateBacks : [];
    for (let i = 0; i < rawPool.length; i += 1) {
      const cand = String(rawPool[i] || "").trim();
      const cKey = _nfcKey(cand);
      if (!cand || seen.has(cKey)) continue;
      seen.add(cKey);
      uniquePool.push(cand);
    }
    const ranked = uniquePool
      .map((cand) => {
        const sameClass = _scriptClass(cand) === ansClass ? 0 : 1;
        const lenDiff = Math.abs(cand.length - ansLen);
        const tieHash = _fnv1a32(`${seed}|${cand}`);
        return { cand, score: sameClass * 1000 + Math.min(lenDiff, 50) * 10, tieHash };
      })
      .sort((a, b) => (a.score !== b.score ? a.score - b.score : a.tieHash - b.tieHash));

    const picked = ranked.slice(0, cap - 1).map((x) => x.cand);
    const total = picked.length + 1;
    const targetSlot = _fnv1a32(`${seed}|slot|${answer}`) % total;
    const result = picked.slice();
    result.splice(targetSlot, 0, answer);
    return result;
  }

  return Object.freeze({
    CARD_FLAGS,
    parseClozeText,
    extractPrimaryAnswer,
    extractCleanTargetAnswer,
    evaluateTypingAnswer,
    generateSocraticHint,
    detectSpeechLang,
    resolveSwipeVerdict,
    isValidFlag,
    buildBalancedChoices,
  });
});

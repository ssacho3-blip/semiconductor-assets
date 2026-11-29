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

  function evaluateTypingAnswer(userInput, expectedBack) {
    const normIn = _normalizeAnswer(userInput);
    const primary = extractPrimaryAnswer(expectedBack);
    const normPrimary = _normalizeAnswer(primary);
    const normFull = _normalizeAnswer(expectedBack);
    if (!normIn) {
      return { empty: true, match: false, exact: false, targetAnswer: primary };
    }
    const exact = normIn === normPrimary || normIn === normFull;
    const strippedIn = normIn.replace(/\([^)]*\)/g, "").trim();
    const strippedTarget = normPrimary.replace(/\([^)]*\)/g, "").trim();
    const match = exact || (strippedIn.length > 0 && strippedIn === strippedTarget);
    return { empty: false, match, exact, targetAnswer: primary };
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

  return Object.freeze({
    CARD_FLAGS,
    parseClozeText,
    extractPrimaryAnswer,
    evaluateTypingAnswer,
    detectSpeechLang,
    resolveSwipeVerdict,
    isValidFlag,
  });
});

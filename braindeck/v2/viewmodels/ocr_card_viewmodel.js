/* BrainDeck V2.4 — Pure On-Device OCR & Note Text -> Flashcard Extractor ViewModel (<= 450 LOC).
 * Strictly pure JS (ZERO DOM / storage / network I/O, ZERO Fabricated Status).
 */
(function (root, factory) {
  const interactions =
    typeof module === "object" && module.exports
      ? require("../domain/study_interactions.js")
      : (root && root.BrainDeckV2StudyInteractions) || null;
  const api = factory(interactions);
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root && typeof root === "object") root.BrainDeckV2OcrCardVM = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (StudyInteractions) {
  "use strict";

  const PAGE_NOISE_RE = /^(?:p\.?\s*\d+|page\s*\d+|-\s*\d+\s*-|\d{1,3}\s*\/\s*\d{1,3}|\d{1,3})$/i;
  const LEADING_INDEX_RE = /^(?:\(?\d{1,3}\)?[.)]\s*|[-*•·▪▫◦]\s*)/;
  const QA_Q_RE = /^(?:Q\.?\s*\d*\s*[:.)]?\s*|문제\s*\d*\s*[:.)]\s*)/i;
  const QA_A_RE = /^(?:A\.?\s*\d*\s*[:.)]?\s*|정답\s*\d*\s*[:.)]\s*|답\s*[:.)]\s*)/i;
  const DELIM_RE = /\t|\s+(?:->|→|=>|—|–|-)\s+|\s*[:=]\s+/;
  const LATIN_KOREAN_SPLIT_RE = /^([A-Za-z][A-Za-z0-9\s'’/().-]{0,48}?)\s+([가-힣].+)$/;
  const HANJA_KOREAN_SPLIT_RE = /^([\u4E00-\u9FFF][\u4E00-\u9FFF\s()·]{0,20}?)\s+([가-힣].+)$/;
  const STATUTE_RE = /^(제\s*\d+조(?:\s*\([^)]{1,30}\))?)\s+(.{6,})$/;
  const DEFINITION_RE = /^([가-힣A-Za-z0-9\s()·]{2,30}?)(?:이란|란)\s+(.{6,})$/;
  const HISTORY_YEAR_RE = /^((?:기원전\s*)?\d{3,4}년)\s*[:·-]?\s*(.{4,})$/;
  const CONT_BULLET_RE = /^(?:[•·▪▫◦\-*]|①|②|③|④|⑤|\d+\))\s*(.+)$/;

  function _cleanLine(raw) {
    return String(raw || "").replace(/\u00a0/g, " ").replace(/[ \f\v]+/g, " ").trim();
  }

  function _stripBullet(line) {
    return line.replace(LEADING_INDEX_RE, "").trim();
  }

  function _parseSingleLinePair(rawLine) {
    const line = _stripBullet(rawLine);
    if (!line || line.length < 3 || PAGE_NOISE_RE.test(line)) return null;

    if (line.includes("\t")) {
      const cols = line.split("\t").map((s) => s.trim()).filter(Boolean);
      if (cols.length >= 2) {
        return { front: cols[0], back: cols[1], hint: cols[2] || "" };
      }
    }

    const delimMatch = DELIM_RE.exec(line);
    if (delimMatch && delimMatch.index > 0) {
      const left = line.slice(0, delimMatch.index).trim();
      const right = line.slice(delimMatch.index + delimMatch[0].length).trim();
      if (left.length >= 1 && right.length >= 1) {
        return { front: left, back: right, hint: "" };
      }
    }

    const st = STATUTE_RE.exec(line);
    if (st) {
      return { front: st[1].trim(), back: st[2].trim(), hint: "법령·조문" };
    }

    const df = DEFINITION_RE.exec(line);
    if (df && /(?:말한다|뜻한다|의미한다|가리킨다|현상|개념|과정|법칙|원리)/.test(df[2])) {
      return { front: df[1].trim(), back: df[2].trim(), hint: "핵심 정의" };
    }

    const hy = HISTORY_YEAR_RE.exec(line);
    if (hy) {
      return { front: hy[2].trim(), back: hy[1].trim(), hint: "연도·역사" };
    }

    const lk = LATIN_KOREAN_SPLIT_RE.exec(line);
    if (lk) {
      return { front: lk[1].trim(), back: lk[2].trim(), hint: "" };
    }

    const hk = HANJA_KOREAN_SPLIT_RE.exec(line);
    if (hk) {
      return { front: hk[1].trim(), back: hk[2].trim(), hint: "" };
    }

    const commaParts = line.split(",").map((s) => s.trim()).filter(Boolean);
    if (commaParts.length >= 2 && commaParts.length <= 3 && commaParts[0].length <= 60) {
      return { front: commaParts[0], back: commaParts[1], hint: commaParts[2] || "" };
    }

    return null;
  }

  function extractCardsFromOcrLines(linesOrText, maxCards) {
    const limit = Number.isInteger(maxCards) && maxCards > 0 ? maxCards : 200;
    const rawLines = Array.isArray(linesOrText)
      ? linesOrText.map(_cleanLine).filter(Boolean)
      : String(linesOrText || "").split(/\r?\n/).map(_cleanLine).filter(Boolean);

    if (rawLines.length === 0) {
      return { ok: false, error_code: "E_OCR_EMPTY_TEXT", cards: [], skippedCount: 0, rawLineCount: 0 };
    }

    const cards = [];
    const seenFronts = new Set();
    let skippedCount = 0;

    function pushCard(frontRaw, backRaw, hintRaw) {
      const front = String(frontRaw || "").trim().slice(0, 120);
      const back = String(backRaw || "").trim().slice(0, 220);
      const hint = String(hintRaw || "").trim().slice(0, 100);
      if (!front || !back || front.toLowerCase() === back.toLowerCase()) {
        skippedCount += 1;
        return;
      }
      const key = front.toLowerCase();
      if (seenFronts.has(key)) {
        skippedCount += 1;
        return;
      }
      if (cards.length >= limit) return;
      seenFronts.add(key);
      cards.push({ front, back, hint });
    }

    let pendingQuestion = null;
    let lastPushedFromQA = false;
    for (let i = 0; i < rawLines.length; i += 1) {
      const line = rawLines[i];
      if (PAGE_NOISE_RE.test(line)) {
        skippedCount += 1;
        continue;
      }
      if (QA_Q_RE.test(line)) {
        pendingQuestion = line.replace(QA_Q_RE, "").trim();
        lastPushedFromQA = false;
        continue;
      }
      if (QA_A_RE.test(line) && pendingQuestion) {
        pushCard(pendingQuestion, line.replace(QA_A_RE, "").trim(), "OCR Q/A");
        pendingQuestion = null;
        lastPushedFromQA = true;
        continue;
      }
      if (lastPushedFromQA && cards.length > 0 && CONT_BULLET_RE.test(line)) {
        const extra = line.replace(CONT_BULLET_RE, "$1").trim();
        if (extra) {
          const prev = cards[cards.length - 1];
          prev.back = `${prev.back} · ${extra}`.slice(0, 220);
        }
        continue;
      }
      pendingQuestion = null;
      lastPushedFromQA = false;
      const parsed = _parseSingleLinePair(line);
      if (parsed) {
        pushCard(parsed.front, parsed.back, parsed.hint);
      } else {
        skippedCount += 1;
      }
    }

    if (cards.length === 0) {
      return {
        ok: false,
        error_code: "E_OCR_NO_CARD_PAIRS",
        cards: [],
        skippedCount,
        rawLineCount: rawLines.length,
      };
    }
    return {
      ok: true,
      cards,
      skippedCount,
      rawLineCount: rawLines.length,
    };
  }

  function buildDeckFromOcrCards(title, extractedCards, nowMs) {
    const list = Array.isArray(extractedCards) ? extractedCards : [];
    if (list.length === 0) {
      return { ok: false, error_code: "E_OCR_NO_CARDS" };
    }
    const ts = typeof nowMs === "number" && Number.isFinite(nowMs) && nowMs > 0 ? Math.floor(nowMs) : 1;
    const allBacks = Array.from(new Set(list.map((c) => String(c.back || "").trim()).filter(Boolean)));
    const deckCards = list.map((item, idx) => {
      const back = String(item.back || "").trim();
      const front = String(item.front || "").trim();
      const choices =
        StudyInteractions && typeof StudyInteractions.buildBalancedChoices === "function"
          ? StudyInteractions.buildBalancedChoices(back, allBacks, `ocr_${ts}_${idx}_${front}`, 4)
          : [back];
      return {
        cardGuid: "ocr_" + ts + "_" + (idx + 1),
        front,
        back,
        hint: String(item.hint || "").trim() || "사진 OCR 자동 추출",
        choices,
        correctChoice: back,
        memory: { state: "new", stability: 0, difficulty: 0, reps: 0, lapses: 0 },
      };
    });

    return {
      ok: true,
      deck: {
        id: "ocr_" + ts,
        title: String(title || ("사진 OCR 덱 (" + deckCards.length + "장)")).trim().slice(0, 80),
        category: "사진 OCR",
        source: "ocr",
        cards: deckCards,
      },
    };
  }

  return Object.freeze({
    extractCardsFromOcrLines,
    buildDeckFromOcrCards,
  });
});

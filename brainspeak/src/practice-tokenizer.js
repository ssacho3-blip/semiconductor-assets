// AUTO-GENERATED FROM TypeScript SSOT via scripts/compile_ts_ssot.mjs — DO NOT EDIT MANUALLY.
/**
 * Pure-Domain V4 Script Tokenizer, 4-Level Progressive Fading & Normalized LCS Scorer.
 * ZERO DOM, ZERO I/O, ZERO Timers — compiled to .js via scripts/compile_ts_ssot.mjs.
 */

const STOPWORDS = new Set([
  "the", "and", "that", "this", "with", "from", "have", "were", "been",
  "they", "them", "their", "there", "what", "when", "where", "which",
  "into", "about", "just", "very", "also", "then", "than", "some",
  "more", "much", "your", "ours", "will", "would", "could", "should",
  "for", "are", "was", "but", "not", "you", "all", "can", "had", "her",
  "his", "one", "our", "out", "has", "its", "who",
]);

const CONTRACTION_MAP                                   = {
  "i'm": "i am",
  "i've": "i have",
  "i'll": "i will",
  "i'd": "i would",
  "don't": "do not",
  "doesn't": "does not",
  "didn't": "did not",
  "can't": "cannot",
  "won't": "will not",
  "isn't": "is not",
  "aren't": "are not",
  "wasn't": "was not",
  "weren't": "were not",
  "haven't": "have not",
  "hasn't": "has not",
  "it's": "it is",
  "that's": "that is",
  "there's": "there is",
  "we're": "we are",
  "they're": "they are",
  "you're": "you are",
};

export function splitBeatParts(beatText        )           {
  const raw = String(beatText || "").trim();
  if (!raw) return [];
  const matches = raw.match(/\/|[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*|[^\sA-Za-z0-9/]+/g);
  return matches ? Array.from(matches) : [];
}

export function tokenizeBeat(
  scriptId        ,
  revision        ,
  sentenceIndex        ,
  beatText        ,
  keywords                    = [],
  fadeLevel                = 0
)                {
  if (fadeLevel === 3) {
    // L3 Pure Anchor: ZERO English tokens exposed in DOM or accessibility labels.
    return [];
  }
  const kwWords = new Set        ();
  for (const kw of keywords || []) {
    for (const part of String(kw || "").toLowerCase().split(/\s+/)) {
      const clean = part.replace(/[^a-z0-9'-]/g, "");
      if (clean.length >= 2) kwWords.add(clean);
    }
  }

  const parts = splitBeatParts(beatText);
  return parts.map((text, idx) => {
    const id = `${scriptId}:r${revision}:s${sentenceIndex}:t${idx}`;
    if (text === "/") {
      return { id, text: "/", kind: "SLASH", isStress: false, isKeyword: false, hiddenAtFade: false };
    }
    const isWord = /^[A-Za-z0-9]/.test(text);
    if (!isWord) {
      return { id, text, kind: "PUNCTUATION", isStress: false, isKeyword: false, hiddenAtFade: false };
    }
    const lower = text.toLowerCase().replace(/’/g, "'");
    const isKeyword = kwWords.has(lower);
    const isStress = isKeyword || (lower.length >= 4 && !STOPWORDS.has(lower));
    let hiddenAtFade = false;
    if (fadeLevel === 1) {
      // L1 Cloze: hide non-keyword stressed content words on alternating cadence
      hiddenAtFade = isStress && !isKeyword && idx % 2 === 1;
    } else if (fadeLevel === 2) {
      // L2 Keyword-Blind: keep ONLY keywords and '/' breath slashes visible
      hiddenAtFade = !isKeyword;
    }
    return { id, text, kind: "WORD", isStress, isKeyword, hiddenAtFade };
  });
}

export function normalizeSpokenWords(text        )           {
  let s = String(text || "").toLowerCase().replace(/’/g, "'").replace(/\//g, " ");
  for (const [abbr, expanded] of Object.entries(CONTRACTION_MAP)) {
    const re = new RegExp(`\\b${abbr.replace("'", "'")}\\b`, "g");
    s = s.replace(re, expanded);
  }
  const tokens = s.match(/[a-z0-9]+/g);
  return tokens ? Array.from(tokens) : [];
}

export function computeNormalizedLcsPct(targetEn        , spokenEn        )         {
  const a = normalizeSpokenWords(targetEn).slice(0, 220);
  const b = normalizeSpokenWords(spokenEn).slice(0, 220);
  if (a.length === 0) return 0;
  if (b.length === 0) return 0;
  const cols = b.length + 1;
  let prev = new Uint16Array(cols);
  let curr = new Uint16Array(cols);
  for (let i = 1; i <= a.length; i += 1) {
    curr.fill(0);
    for (let j = 1; j <= b.length; j += 1) {
      if (a[i - 1] === b[j - 1]) {
        curr[j] = prev[j - 1] + 1;
      } else {
        curr[j] = prev[j] >= curr[j - 1] ? prev[j] : curr[j - 1];
      }
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return Math.round((prev[b.length] / a.length) * 1000) / 10;
}

export function computeKeywordHitRatio(keywords                   , spokenEn        )         {
  const cleanKws = (keywords || []).map((k) => normalizeSpokenWords(k)).filter((arr) => arr.length > 0);
  if (cleanKws.length === 0) return 0;
  const spokenSet = new Set(normalizeSpokenWords(spokenEn));
  let hits = 0;
  for (const kwTokens of cleanKws) {
    if (kwTokens.every((tok) => spokenSet.has(tok))) {
      hits += 1;
    }
  }
  return Math.round((hits / cleanKws.length) * 1000) / 1000;
}

//# sourceURL=web/src/practice-tokenizer.ts

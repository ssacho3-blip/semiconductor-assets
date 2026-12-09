/* BrainDeck V2 — Pure Domain Offline Family Share Codec (`bdshare1:`) (ZERO DOM, ZERO I/O).
 * Encodes/decodes portable family homework decks with URL-safe Base64 + FNV-1a 32-bit checksum.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.BrainDeckV2ShareCodec = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const PREFIX = "bdshare1:";
  const MAX_CARDS = 60;
  const MAX_TOKEN_LEN = 32768;
  const B64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

  function _fnv1a32Hex(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i += 1) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, "0");
  }

  function _utf8ToBytes(str) {
    const out = [];
    for (let i = 0; i < str.length; i += 1) {
      let cp = str.charCodeAt(i);
      if (cp >= 0xd800 && cp <= 0xdbff && i + 1 < str.length) {
        const lo = str.charCodeAt(i + 1);
        if (lo >= 0xdc00 && lo <= 0xdfff) {
          cp = 0x10000 + ((cp - 0xd800) << 10) + (lo - 0xdc00);
          i += 1;
        }
      }
      if (cp < 0x80) out.push(cp);
      else if (cp < 0x800) out.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
      else if (cp < 0x10000) out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
      else out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    }
    return out;
  }

  function _bytesToUtf8(bytes) {
    let out = "";
    for (let i = 0; i < bytes.length; ) {
      const b0 = bytes[i++];
      if (b0 < 0x80) {
        out += String.fromCharCode(b0);
      } else if ((b0 & 0xe0) === 0xc0 && i < bytes.length) {
        const b1 = bytes[i++];
        out += String.fromCharCode(((b0 & 0x1f) << 6) | (b1 & 0x3f));
      } else if ((b0 & 0xf0) === 0xe0 && i + 1 < bytes.length) {
        const b1 = bytes[i++];
        const b2 = bytes[i++];
        out += String.fromCharCode(((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f));
      } else if ((b0 & 0xf8) === 0xf0 && i + 2 < bytes.length) {
        const b1 = bytes[i++];
        const b2 = bytes[i++];
        const b3 = bytes[i++];
        const cp = (((b0 & 0x07) << 18) | ((b1 & 0x3f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f)) - 0x10000;
        out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
      } else {
        return null;
      }
    }
    return out;
  }

  function _toBase64Url(bytes) {
    let out = "";
    for (let i = 0; i < bytes.length; i += 3) {
      const b0 = bytes[i];
      const has1 = i + 1 < bytes.length;
      const has2 = i + 2 < bytes.length;
      const b1 = has1 ? bytes[i + 1] : 0;
      const b2 = has2 ? bytes[i + 2] : 0;
      out += B64_CHARS[b0 >> 2];
      out += B64_CHARS[((b0 & 3) << 4) | (b1 >> 4)];
      if (has1) out += B64_CHARS[((b1 & 15) << 2) | (b2 >> 6)];
      if (has2) out += B64_CHARS[b2 & 63];
    }
    return out;
  }

  function _fromBase64Url(b64) {
    if (!/^[A-Za-z0-9_-]+$/.test(b64)) return null;
    const out = [];
    for (let i = 0; i < b64.length; i += 4) {
      const c0 = B64_CHARS.indexOf(b64[i]);
      const c1 = i + 1 < b64.length ? B64_CHARS.indexOf(b64[i + 1]) : -1;
      const c2 = i + 2 < b64.length ? B64_CHARS.indexOf(b64[i + 2]) : -1;
      const c3 = i + 3 < b64.length ? B64_CHARS.indexOf(b64[i + 3]) : -1;
      if (c0 < 0 || c1 < 0) return null;
      out.push((c0 << 2) | (c1 >> 4));
      if (c2 >= 0) out.push(((c1 & 15) << 4) | (c2 >> 2));
      if (c3 >= 0) out.push(((c2 & 3) << 6) | c3);
    }
    return out;
  }

  function _buildChoices(cards, idx) {
    const target = cards[idx].back;
    const pool = [target];
    for (let s = 1; s < cards.length && pool.length < 4; s += 1) {
      const cand = cards[(idx + s * 5) % cards.length].back;
      if (cand && !pool.includes(cand)) pool.push(cand);
    }
    const shift = idx % pool.length;
    return pool.slice(shift).concat(pool.slice(0, shift));
  }

  function encodeShareDeck(deck) {
    if (!deck || typeof deck !== "object" || !Array.isArray(deck.cards) || deck.cards.length === 0) {
      return { ok: false, error_code: "E_EMPTY_DECK" };
    }
    const rows = deck.cards
      .slice(0, MAX_CARDS)
      .filter((c) => c && typeof c.front === "string" && typeof c.back === "string" && c.front.trim() && c.back.trim())
      .map((c) => [c.front.trim().slice(0, 200), c.back.trim().slice(0, 240), String(c.hint || "").trim().slice(0, 120)]);
    if (rows.length === 0) return { ok: false, error_code: "E_EMPTY_DECK" };
    const payload = JSON.stringify({
      v: 1,
      t: String(deck.title || "가족 공유 덱").trim().slice(0, 80),
      c: String(deck.category || "가족 숙제").trim().slice(0, 30),
      r: rows,
    });
    const encoded = _toBase64Url(_utf8ToBytes(payload));
    const checksum = _fnv1a32Hex(encoded);
    const token = `${PREFIX}${checksum}.${encoded}`;
    if (token.length > MAX_TOKEN_LEN) return { ok: false, error_code: "E_TOKEN_TOO_LARGE" };
    return {
      ok: true,
      token,
      cardCount: rows.length,
      truncated: deck.cards.length > MAX_CARDS,
      omittedCount: Math.max(0, deck.cards.length - MAX_CARDS),
    };
  }

  function decodeShareDeck(rawToken) {
    if (typeof rawToken !== "string") return { ok: false, error_code: "E_INVALID_TOKEN" };
    const trimmed = rawToken.trim();
    if (!trimmed.startsWith(PREFIX) || trimmed.length > MAX_TOKEN_LEN) {
      return { ok: false, error_code: "E_UNSUPPORTED" };
    }
    const body = trimmed.slice(PREFIX.length);
    const dot = body.indexOf(".");
    if (dot !== 8) return { ok: false, error_code: "E_INVALID_TOKEN" };
    const checksum = body.slice(0, 8).toLowerCase();
    const b64 = body.slice(9);
    if (!b64 || !/^[0-9a-f]{8}$/.test(checksum)) return { ok: false, error_code: "E_INVALID_TOKEN" };
    if (_fnv1a32Hex(b64) !== checksum) return { ok: false, error_code: "E_CHECKSUM" };
    const bytes = _fromBase64Url(b64);
    if (!bytes) return { ok: false, error_code: "E_INVALID_ENCODING" };
    const jsonStr = _bytesToUtf8(bytes);
    if (!jsonStr) return { ok: false, error_code: "E_INVALID_UTF8" };
    let parsed;
    try {
      parsed = JSON.parse(jsonStr);
    } catch (_e) {
      return { ok: false, error_code: "E_CORRUPT_PAYLOAD" };
    }
    if (!parsed || parsed.v !== 1 || !Array.isArray(parsed.r) || parsed.r.length === 0) {
      return { ok: false, error_code: "E_UNSUPPORTED" };
    }
    const base = [];
    for (let i = 0; i < parsed.r.length && base.length < MAX_CARDS; i += 1) {
      const row = parsed.r[i];
      if (!Array.isArray(row) || typeof row[0] !== "string" || typeof row[1] !== "string") continue;
      const front = row[0].trim();
      const back = row[1].trim();
      if (!front || !back) continue;
      base.push({
        cardGuid: `share_${checksum}_${i + 1}`,
        front,
        back,
        hint: typeof row[2] === "string" ? row[2].trim() : "",
        memory: { state: "new", stability: 0, difficulty: 0, reps: 0, lapses: 0 },
      });
    }
    if (base.length === 0) return { ok: false, error_code: "E_EMPTY_DECK" };
    const cards = base.map((c, idx) => ({ ...c, choices: _buildChoices(base, idx), correctChoice: c.back }));
    return {
      ok: true,
      deck: {
        id: `shared_${checksum}`,
        title: String(parsed.t || "가족 공유 덱").trim(),
        category: String(parsed.c || "가족 숙제").trim(),
        source: "family_share",
        cards,
      },
    };
  }

  const REPORT_PREFIX = "bdreport1:";

  function encodeProgressReport(summary) {
    if (!summary || typeof summary !== "object") return { ok: false, error_code: "E_INVALID_REPORT" };
    const completedCards = Math.max(0, Math.floor(Number(summary.completedCards) || 0));
    const accuracyPct = summary.accuracyPct === null || typeof summary.accuracyPct === "undefined"
      ? null : Math.max(0, Math.min(100, Math.round(Number(summary.accuracyPct) || 0)));
    const payload = JSON.stringify({
      v: 1,
      l: String(summary.learner || "학습자").trim().slice(0, 32),
      d: String(summary.deckTitle || "오늘의 숙제").trim().slice(0, 80),
      n: completedCards,
      a: accuracyPct,
      t: Math.max(0, Math.floor(Number(summary.ts) || 0)),
    });
    const encoded = _toBase64Url(_utf8ToBytes(payload));
    const checksum = _fnv1a32Hex(encoded);
    return { ok: true, token: `${REPORT_PREFIX}${checksum}.${encoded}` };
  }

  function decodeProgressReport(rawToken) {
    if (typeof rawToken !== "string") return { ok: false, error_code: "E_INVALID_TOKEN" };
    const trimmed = rawToken.trim();
    if (!trimmed.startsWith(REPORT_PREFIX) || trimmed.length > 2048) return { ok: false, error_code: "E_UNSUPPORTED" };
    const body = trimmed.slice(REPORT_PREFIX.length);
    const dot = body.indexOf(".");
    if (dot !== 8) return { ok: false, error_code: "E_INVALID_TOKEN" };
    const checksum = body.slice(0, 8).toLowerCase();
    const b64 = body.slice(9);
    if (!b64 || !/^[0-9a-f]{8}$/.test(checksum)) return { ok: false, error_code: "E_INVALID_TOKEN" };
    if (_fnv1a32Hex(b64) !== checksum) return { ok: false, error_code: "E_CHECKSUM" };
    const bytes = _fromBase64Url(b64);
    const jsonStr = bytes ? _bytesToUtf8(bytes) : null;
    if (!jsonStr) return { ok: false, error_code: "E_INVALID_ENCODING" };
    try {
      const p = JSON.parse(jsonStr);
      if (!p || p.v !== 1 || typeof p.n !== "number") return { ok: false, error_code: "E_CORRUPT_PAYLOAD" };
      return {
        ok: true,
        report: {
          learner: String(p.l || "학습자"),
          deckTitle: String(p.d || "오늘의 숙제"),
          completedCards: Math.max(0, Math.floor(p.n)),
          accuracyPct: typeof p.a === "number" ? Math.max(0, Math.min(100, Math.round(p.a))) : null,
          ts: Math.max(0, Math.floor(Number(p.t) || 0)),
        },
      };
    } catch (_e) {
      return { ok: false, error_code: "E_CORRUPT_PAYLOAD" };
    }
  }

  return Object.freeze({
    PREFIX, REPORT_PREFIX, MAX_CARDS, MAX_TOKEN_LEN,
    encodeShareDeck, decodeShareDeck, encodeProgressReport, decodeProgressReport,
  });
});

/* BrainDeck V2 Stage S3 — Pure Offline Academy Print Track A Table Parser (M3A-01..M3A-19, Mutation M7).
 * Supports RFC-4180 CSV, TSV, Quizlet (`term\tdef`), and Markdown pipe tables (`| a | b |`).
 * ZERO DOM, ZERO I/O. Enforces UTF-8 BOM strip, CRLF/LF normalization, Hangul NFC, ZWJ emoji preservation,
 * CSV formula-injection neutralization, duplicate header disambiguation, and Fail-Closed E_RAGGED / E_NEED_2COL.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.BrainDeckV2PrintTableParser = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const FORMULA_PREFIXES = new Set(["=", "+", "-", "@"]);
  const MD_SEP_CELL_RE = /^:?-{2,}:?$/;

  function _stripBomAndNormalizeLineEndings(raw) {
    let text = String(raw);
    if (text.charCodeAt(0) === 0xfeff) {
      text = text.slice(1);
    }
    return text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  }

  function _normalizeCellText(cell) {
    // M3A-16 & M3A-17: Hangul NFD -> NFC while preserving emoji ZWJ grapheme sequences intact.
    // M3A-10: Neutralize formula prefixes even after leading whitespace so trim() never re-exposes them.
    const nfc = String(cell).normalize("NFC");
    const trimmedLeading = nfc.trimStart();
    if (trimmedLeading.length > 0 && FORMULA_PREFIXES.has(trimmedLeading[0])) {
      return { value: "'" + trimmedLeading, sanitized: true };
    }
    return { value: nfc, sanitized: false };
  }

  function _isMarkdownTable(lines) {
    const nonEmpty = lines.filter((ln) => ln.trim().length > 0);
    if (nonEmpty.length < 2) return false;
    const first = nonEmpty[0].trim();
    if (first.startsWith('"') || !first.includes("|")) return false;
    const sepCells = _splitMarkdownRow(nonEmpty[1]);
    return sepCells.length >= 2 && sepCells.every((c) => MD_SEP_CELL_RE.test(c.trim()));
  }

  function _splitMarkdownRow(line) {
    let s = line.trim();
    if (s.startsWith("|")) s = s.slice(1);
    if (s.endsWith("|") && !s.endsWith("\\|")) s = s.slice(0, -1);
    const cells = [];
    let cur = "";
    for (let i = 0; i < s.length; i += 1) {
      if (s[i] === "\\" && i + 1 < s.length && s[i + 1] === "|") {
        cur += "|";
        i += 1;
      } else if (s[i] === "|") {
        cells.push(cur.trim());
        cur = "";
      } else {
        cur += s[i];
      }
    }
    cells.push(cur.trim());
    return cells;
  }

  function _detectDelimiter(text) {
    // Scan the entire first logical record (respecting quoted newlines and escaped "") for tab vs comma.
    let inQuotes = false;
    let tabs = 0;
    let commas = 0;
    const n = text.length;
    for (let i = 0; i < n; i += 1) {
      const ch = text[i];
      if (inQuotes) {
        if (ch === '"') {
          if (i + 1 < n && text[i + 1] === '"') i += 1;
          else inQuotes = false;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === "\n") {
        break;
      } else if (ch === "\t") {
        tabs += 1;
      } else if (ch === ",") {
        commas += 1;
      }
    }
    const mixed = tabs > 0 && commas > 0;
    const delimiter = tabs > 0 ? "\t" : ",";
    return { delimiter, mixed };
  }

  function _parseDelimitedRfc4180(text, delimiter) {
    const rows = [];
    let row = [];
    let field = "";
    let inQuotes = false;
    let justClosedQuote = false;
    const n = text.length;

    for (let i = 0; i < n; i += 1) {
      const ch = text[i];
      if (inQuotes) {
        if (ch === '"') {
          if (i + 1 < n && text[i + 1] === '"') {
            field += '"';
            i += 1;
          } else {
            inQuotes = false;
            justClosedQuote = true;
          }
        } else {
          field += ch;
        }
      } else if (justClosedQuote) {
        if (ch === delimiter) {
          row.push(field);
          field = "";
          justClosedQuote = false;
        } else if (ch === "\n") {
          row.push(field);
          rows.push(row);
          row = [];
          field = "";
          justClosedQuote = false;
        } else {
          return { ok: false, error_code: "E_MALFORMED_QUOTE", rowIndex: rows.length };
        }
      } else if (ch === '"' && field.length === 0) {
        inQuotes = true;
      } else if (ch === '"') {
        return { ok: false, error_code: "E_MALFORMED_QUOTE", rowIndex: rows.length };
      } else if (ch === delimiter) {
        row.push(field);
        field = "";
      } else if (ch === "\n") {
        row.push(field);
        rows.push(row);
        row = [];
        field = "";
      } else {
        field += ch;
      }
    }
    if (inQuotes) {
      return { ok: false, error_code: "E_UNCLOSED_QUOTE", rowIndex: rows.length };
    }
    if (field.length > 0 || row.length > 0 || justClosedQuote) {
      row.push(field);
      rows.push(row);
    }
    while (rows.length > 0 && rows[rows.length - 1].length === 1 && rows[rows.length - 1][0] === "") {
      rows.pop();
    }
    return { ok: true, rows };
  }

  function _disambiguateHeaders(rawHeaders) {
    const used = new Set();
    return rawHeaders.map((h, idx) => {
      const base = String(h || "").trim() || `col_${idx + 1}`;
      if (!used.has(base)) {
        used.add(base);
        return base;
      }
      let suffix = 2;
      while (used.has(`${base}_${suffix}`)) {
        suffix += 1;
      }
      const unique = `${base}_${suffix}`;
      used.add(unique);
      return unique;
    });
  }

  function parseTableText(rawInput, options) {
    const opts = options && typeof options === "object" ? options : {};
    const hasHeader = Boolean(opts.hasHeader);
    const requireTwoCols = Boolean(opts.requireTwoCols);

    if (typeof rawInput !== "string") {
      return { ok: false, error_code: "E_INVALID_INPUT", headers: [], rows: [], warnings: [] };
    }
    const normalized = _stripBomAndNormalizeLineEndings(rawInput);
    if (normalized.length === 0 || normalized.trim().length === 0) {
      return {
        ok: true,
        format: "empty",
        headers: [],
        rows: [],
        cards: [],
        sanitizedFormulaCount: 0,
        warnings: [],
      };
    }

    const warnings = [];
    let rawRows = [];
    let format = "csv";

    const lines = normalized.split("\n");
    if (!opts.delimiter && _isMarkdownTable(lines)) {
      format = "markdown";
      const nonEmpty = lines.filter((ln) => ln.trim().length > 0);
      rawRows.push(_splitMarkdownRow(nonEmpty[0]));
      for (let i = 2; i < nonEmpty.length; i += 1) {
        rawRows.push(_splitMarkdownRow(nonEmpty[i]));
      }
    } else {
      const detected = opts.delimiter
        ? { delimiter: opts.delimiter, mixed: false }
        : _detectDelimiter(normalized);
      format = detected.delimiter === "\t" ? "tsv" : "csv";
      if (detected.mixed) {
        warnings.push("WARN_MIXED_DELIMITER");
      }
      const parsed = _parseDelimitedRfc4180(normalized, detected.delimiter);
      if (!parsed.ok) {
        return { ok: false, error_code: parsed.error_code, rowIndex: parsed.rowIndex, headers: [], rows: [], warnings };
      }
      rawRows = parsed.rows;
    }

    // Strip single trailing empty cell caused by trailing tab (M3A-18) when every row ends with empty cell
    if (format === "tsv" && rawRows.length > 0 && rawRows.every((r) => r.length >= 3 && r[r.length - 1] === "")) {
      rawRows = rawRows.map((r) => r.slice(0, -1));
    }

    if (rawRows.length === 0) {
      return { ok: true, format, headers: [], rows: [], cards: [], sanitizedFormulaCount: 0, warnings };
    }

    const expectedCols = rawRows[0].length;
    if (requireTwoCols && expectedCols < 2) {
      return {
        ok: false,
        error_code: "E_NEED_2COL",
        rowIndex: 0,
        headers: [],
        rows: [],
        warnings,
      };
    }

    let sanitizedFormulaCount = 0;
    const cleanRows = [];
    for (let i = 0; i < rawRows.length; i += 1) {
      const r = rawRows[i];
      if (r.length !== expectedCols) {
        return {
          ok: false,
          error_code: "E_RAGGED",
          rowIndex: i,
          expectedCols,
          actualCols: r.length,
          headers: [],
          rows: [],
          warnings,
        };
      }
      const cleanRow = new Array(r.length);
      for (let j = 0; j < r.length; j += 1) {
        const norm = _normalizeCellText(r[j]);
        if (norm.sanitized) sanitizedFormulaCount += 1;
        cleanRow[j] = norm.value;
      }
      cleanRows.push(cleanRow);
    }

    const effectiveHasHeader = hasHeader || format === "markdown";
    const headers = effectiveHasHeader
      ? _disambiguateHeaders(cleanRows[0])
      : Array.from({ length: expectedCols }, (_, idx) => (idx === 0 ? "front" : idx === 1 ? "back" : `col_${idx + 1}`));
    const dataRows = effectiveHasHeader ? cleanRows.slice(1) : cleanRows;

    const cards =
      expectedCols >= 2
        ? dataRows
            .filter((r) => r[0].trim().length > 0 && r[1].trim().length > 0)
            .map((r, idx) => ({
              rowIndex: idx,
              front: r[0].trim(),
              back: r[1].trim(),
              extra: expectedCols >= 3 ? r.slice(2).join(" · ").trim() : "",
            }))
        : [];

    return {
      ok: true,
      format,
      headers,
      rows: dataRows,
      cards,
      sanitizedFormulaCount,
      warnings,
    };
  }

  return Object.freeze({
    parseTableText,
  });
});

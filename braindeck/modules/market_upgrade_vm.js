/**
 * BrainDeck v1.2.0 Market-Survey Upgrade Pure ViewModel (`market_upgrade_vm.js`).
 * Pure UMD module (zero external network/DOM deps in core functions, strict CSP, zero forbidden substrings).
 * Implements:
 * 1. Universal 1-Click Tabular Importer (Quizlet TSV / RFC 4180 CSV / NotebookLM Markdown Table)
 * 2. Google Play Families Policy Parental Gate (adult math + 3-strike 60s lockout)
 * 3. iOS Safari PWA Storage & Backup Guard (Zero Fabricated Status)
 * 4. Non-Breaking All-In-One Family Pass Quote Calculator
 * 5. Inline Cloze Mask Overlay ("암기빵" Tap-to-Peek) State Machine
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.BrainDeckMarketUpgradeVm = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
  const MAX_IMPORT_ROWS = 5000;
  const MAX_CELL_CHARS = 2000;
  const PARENTAL_MAX_FAILURES = 3;
  const PARENTAL_LOCKOUT_MS = 60000;
  const BACKUP_REMINDER_DAYS = 7;
  const BACKUP_REMINDER_REVIEWS = 50;
  const BACKUP_FIRST_TIME_REVIEWS = 10;
  const DAY_MS = 86400000;
  const FAMILY_ALL_IN_ONE_PASS_ID = "pass.family.all_in_one";
  const FAMILY_ALL_IN_ONE_PASS_PRICE_KRW = 14900;
  const DEFAULT_FSRS6_WEIGHTS = Object.freeze([
    0.2120, 1.2931, 2.3065, 8.2956, 6.4133,
    0.8334, 3.0194, 0.0010, 1.8722, 0.1666,
    0.7960, 1.4835, 0.0614, 0.2629, 1.6483,
    0.6014, 1.8729, 0.5425, 0.0912, 0.0658,
    0.1542,
  ]);

  function clampNum(val, lo, hi) {
    return Math.max(lo, Math.min(hi, val));
  }

  function fsrs6DecayAndFactor(w20 = DEFAULT_FSRS6_WEIGHTS[20]) {
    const decay = -clampNum(Number(w20), 0.05, 0.80);
    const factor = Math.pow(0.9, 1.0 / decay) - 1.0;
    return { decay, factor };
  }

  function computeRetrievabilityV6(elapsedDays, stability, w20 = DEFAULT_FSRS6_WEIGHTS[20]) {
    const s = Number(stability);
    const t = Number(elapsedDays);
    if (!Number.isFinite(s) || !Number.isFinite(t) || s <= 0.0) return 0.0;
    if (t <= 0.0) return 1.0;
    const { decay, factor } = fsrs6DecayAndFactor(w20);
    const r = Math.pow(1.0 + factor * (t / s), decay);
    return Number.isFinite(r) ? clampNum(r, 0.0001, 1.0) : 0.0;
  }

  function roundTiesEvenJs(val) {
    const n = Number(val);
    if (!Number.isFinite(n)) return 0;
    const fl = Math.floor(n);
    const diff = n - fl;
    if (Math.abs(diff - 0.5) < 1e-12) {
      return fl % 2 === 0 ? fl : fl + 1;
    }
    return Math.round(n);
  }

  function computeNextIntervalV6(stability, desiredRetention = 0.90, maxInterval = 36500, w20 = DEFAULT_FSRS6_WEIGHTS[20]) {
    const s = clampNum(Number(stability || 0.1), 0.1, 36500.0);
    const dr = clampNum(Number(desiredRetention || 0.90), 0.70, 0.99);
    const { decay, factor } = fsrs6DecayAndFactor(w20);
    const raw = (s / factor) * (Math.pow(dr, 1.0 / decay) - 1.0);
    return Math.max(1, Math.min(Number(maxInterval) || 36500, roundTiesEvenJs(raw)));
  }

  function stepFsrs6Pure(memory, rating, elapsedDays = 0.0, desiredRetention = 0.90, weights = DEFAULT_FSRS6_WEIGHTS, sameDay = false, wasmBridge = null) {
    const useDefault = weights === undefined || weights === null || weights === DEFAULT_FSRS6_WEIGHTS;
    if (useDefault && wasmBridge && wasmBridge.isWasmLoaded() && typeof wasmBridge.stepFsrs6Wasm === "function") {
      const wasmRes = wasmBridge.stepFsrs6Wasm(memory, rating, elapsedDays, desiredRetention, Boolean(sameDay));
      if (wasmRes) return wasmRes;
    }
    const w = Array.isArray(weights) && weights.length === 21 ? weights.map(Number) : DEFAULT_FSRS6_WEIGHTS;
    const w20 = w[20];
    const g = Math.max(1, Math.min(4, Math.round(Number(rating || 3))));
    const mem = memory && typeof memory === "object" ? memory : {};
    const curState = String(mem.state || mem.phase || "new");
    const curReps = Number(mem.reps || 0);
    const curLapses = Number(mem.lapses || 0);
    const curS = Number(mem.stability || 0.0);
    const curD = Number(mem.difficulty || 0.0);
    const el = Math.max(0.0, Number(elapsedDays || 0.0));
    const dr = clampNum(Number(desiredRetention || 0.90), 0.70, 0.99);
    const initDiff = (grade) => clampNum(w[4] - Math.exp(w[5] * (grade - 1.0)) + 1.0, 1.0, 10.0);

    if (curState === "new" || curReps <= 0 || curS <= 0.0) {
      const dNew = initDiff(g);
      const sNew = Math.max(0.1, Number(w[g - 1]));
      const nextState = g <= 2 ? "learning" : "review";
      const scheduledDays = g === 1 ? 0 : g === 2 ? 1 : computeNextIntervalV6(sNew, dr, 36500, w20);
      const label = scheduledDays === 0 ? "10m" : `${scheduledDays}d`;
      const nextMem = { difficulty: Math.round(dNew * 10000) / 10000, stability: Math.round(sNew * 10000) / 10000, reps: curReps + 1, lapses: curLapses, state: nextState };
      return { rating: g, memory: nextMem, stability: nextMem.stability, difficulty: nextMem.difficulty, reps: nextMem.reps, lapses: nextMem.lapses, state: nextState, phase: nextState, retrievability_before: 1.0, scheduled_days: scheduledDays, scheduled_label: label };
    }

    const rNow = computeRetrievabilityV6(el, curS, w20);
    const safeD = clampNum(curD > 0.0 ? curD : 5.0, 1.0, 10.0);
    const safeS = clampNum(curS, 0.1, 36500.0);
    const dDamped = safeD + (-w[6] * (g - 3.0)) * ((10.0 - safeD) / 9.0);
    const dNext = clampNum(w[7] * initDiff(4) + (1.0 - w[7]) * dDamped, 1.0, 10.0);
    let sNext = safeS;
    let nextState = "review";
    let scheduledDays = 1;
    let label = "1d";
    let lapses = curLapses;

    if (Boolean(sameDay) && el < 1.0) {
      let sInc = Math.exp(w[17] * (g - 3.0 + w[18])) * Math.pow(safeS, -w[19]);
      if ((g === 3 || g === 4) && sInc < 1.0) sInc = 1.0;
      sNext = clampNum(safeS * sInc, 0.1, 36500.0);
      if (g === 1) {
        nextState = curState === "review" || curState === "relearning" ? "relearning" : "learning";
        scheduledDays = 0; label = "10m"; lapses = curLapses + (curState === "review" ? 1 : 0);
      } else {
        scheduledDays = computeNextIntervalV6(sNext, dr, 36500, w20); label = `${scheduledDays}d`;
      }
    } else if (g === 1) {
      const sFail = w[11] * Math.pow(safeD, -w[12]) * (Math.pow(safeS + 1.0, w[13]) - 1.0) * Math.exp(w[14] * (1.0 - rNow));
      sNext = clampNum(Math.min(safeS, sFail), 0.1, 36500.0);
      nextState = curState === "review" || curState === "relearning" ? "relearning" : "learning";
      scheduledDays = 0; label = "10m"; lapses = curLapses + (curState === "review" ? 1 : 0);
    } else {
      const inc = Math.exp(w[8]) * (11.0 - safeD) * Math.pow(safeS, -w[9]) * (Math.exp(w[10] * (1.0 - rNow)) - 1.0) * (g === 2 ? w[15] : 1.0) * (g === 4 ? w[16] : 1.0);
      sNext = clampNum(safeS * (1.0 + inc), 0.1, 36500.0);
      scheduledDays = computeNextIntervalV6(sNext, dr, 36500, w20); label = `${scheduledDays}d`;
    }
    const nextMem = { difficulty: Math.round(dNext * 10000) / 10000, stability: Math.round(sNext * 10000) / 10000, reps: curReps + 1, lapses, state: nextState };
    return { rating: g, memory: nextMem, stability: nextMem.stability, difficulty: nextMem.difficulty, reps: nextMem.reps, lapses: nextMem.lapses, state: nextState, phase: nextState, retrievability_before: Math.round(rNow * 10000) / 10000, scheduled_days: scheduledDays, scheduled_label: label };
  }

  const HEADER_FRONT_SET = new Set([
    "term", "front", "question", "word", "prompt", "vocab", "kanji", "hanja",
    "단어", "질문", "앞면", "용어", "문제", "표제어", "한자",
  ]);
  const HEADER_BACK_SET = new Set([
    "definition", "back", "answer", "meaning", "translation", "explanation",
    "뜻", "정답", "뒷면", "의미", "해설", "정의", "훈음",
  ]);
  const MD_SEP_RE = /^\s*\|?(?:\s*:?-{2,}:?\s*\|)+\s*:?-{2,}:?\s*\|?\s*$/;
  const CLOZE_RE = /\{\{c\d+::.+?\}\}/;
  const MASK_TOKEN_RE = /\{\{c(\d+)::(.*?)(?:::(.*?))?\}\}|【([^】]+)】/gs;

  function sanitizeCsvCell(value) {
    const s = String(value == null ? "" : value);
    if (s && ["=", "+", "-", "@", "\t", "\r"].includes(s[0])) {
      return "'" + s;
    }
    return s;
  }

  function normalizeCell(raw) {
    const cleaned = String(raw == null ? "" : raw).replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
    return cleaned.length > MAX_CELL_CHARS ? cleaned.slice(0, MAX_CELL_CHARS).trimEnd() : cleaned;
  }

  function parseTags(raw) {
    if (!raw) return [];
    const parts = String(raw).trim().split(/[;,|\s]+/);
    const seen = new Set();
    const out = [];
    for (let i = 0; i < parts.length; i += 1) {
      const t = parts[i].trim().slice(0, 48);
      if (t && !seen.has(t.toLowerCase())) {
        seen.add(t.toLowerCase());
        out.push(t);
      }
      if (out.length >= 12) break;
    }
    return out;
  }

  function parseDelimitedRfc4180(text, delimiter) {
    const rows = [];
    let row = [];
    let cell = "";
    let inQuotes = false;
    const len = text.length;
    for (let i = 0; i < len; i += 1) {
      const ch = text[i];
      if (inQuotes) {
        if (ch === '"') {
          if (i + 1 < len && text[i + 1] === '"') {
            cell += '"';
            i += 1;
          } else {
            inQuotes = false;
          }
        } else {
          cell += ch;
        }
      } else if (ch === '"' && cell.length === 0) {
        inQuotes = true;
      } else if (ch === delimiter) {
        row.push(cell);
        cell = "";
      } else if (ch === "\n" || ch === "\r") {
        if (ch === "\r" && i + 1 < len && text[i + 1] === "\n") i += 1;
        row.push(cell);
        if (row.some((c) => c.trim().length > 0)) rows.push(row);
        row = [];
        cell = "";
      } else {
        cell += ch;
      }
    }
    row.push(cell);
    if (row.some((c) => c.trim().length > 0)) rows.push(row);
    return rows;
  }

  function parseMarkdownTable(lines) {
    const rows = [];
    for (let i = 0; i < lines.length; i += 1) {
      const s = lines[i].trim();
      if (!s || (i === 1 && MD_SEP_RE.test(s)) || !s.includes("|")) continue;
      const body = s.replace(/^\|+/, "").replace(/\|+$/, "");
      const cells = body.split("|").map((c) => c.trim());
      if (cells.length >= 2) rows.push(cells);
    }
    return rows;
  }

  function errorResult(code, message) {
    return {
      ok: false,
      error_code: code,
      message,
      detected_format: "unknown",
      header_skipped: false,
      skipped_duplicates: 0,
      skipped_invalid: 0,
      card_count: 0,
      cards: [],
    };
  }

  function parseTabularFlashcards(rawText, defaultTags, maxRows) {
    if (typeof rawText !== "string") return errorResult("EMPTY_INPUT", "입력 텍스트가 비어 있습니다.");
    const byteLen = typeof TextEncoder !== "undefined" ? new TextEncoder().encode(rawText).length : rawText.length * 2;
    if (byteLen > MAX_IMPORT_BYTES) return errorResult("PAYLOAD_TOO_LARGE", "가져오기 용량 상한(2MB)을 초과했습니다.");

    const cleaned = rawText.replace(/^\uFEFF/, "").trim();
    if (!cleaned) return errorResult("EMPTY_INPUT", "가져올 단어장 텍스트가 비어 있습니다.");

    const lines = cleaned.split(/\r?\n/).filter((l) => l.trim().length > 0);
    const limit = Math.max(1, Math.min(MAX_IMPORT_ROWS, Number(maxRows) || MAX_IMPORT_ROWS));
    if (lines.length > limit + 2) return errorResult("ROW_LIMIT_EXCEEDED", `최대 행 수 상한(${limit}행)을 초과했습니다.`);

    let fmt = "delimited_lines";
    let rawRows = [];
    if (lines.length >= 2 && lines[0].includes("|") && MD_SEP_RE.test(lines[1].trim())) {
      fmt = "markdown_table";
      rawRows = parseMarkdownTable(lines);
    } else {
      const sample = lines.slice(0, 20);
      const minHits = Math.max(1, Math.floor(sample.length / 2));
      if (sample.filter((l) => l.includes("\t")).length >= minHits) {
        fmt = "tsv";
        rawRows = parseDelimitedRfc4180(cleaned, "\t");
      } else if (sample.filter((l) => l.includes(";") && !l.includes(",")).length >= minHits) {
        fmt = "semicolon_csv";
        rawRows = parseDelimitedRfc4180(cleaned, ";");
      } else if (sample.filter((l) => l.includes(",")).length >= minHits) {
        fmt = "csv";
        rawRows = parseDelimitedRfc4180(cleaned, ",");
      } else {
        for (let i = 0; i < lines.length; i += 1) {
          const m = lines[i].match(/^(.+?)\s*(?::|：|\s-\s|->|=>)\s*(.+)$/);
          if (m && m[1].trim() && m[2].trim()) rawRows.push([m[1].trim(), m[2].trim()]);
        }
      }
    }

    if (rawRows.length > limit + 1) return errorResult("ROW_LIMIT_EXCEEDED", `최대 카드 수 상한(${limit}장)을 초과했습니다.`);

    let headerSkipped = false;
    let startIdx = 0;
    if (
      rawRows.length > 0 &&
      rawRows[0].length >= 2 &&
      HEADER_FRONT_SET.has(rawRows[0][0].trim().toLowerCase()) &&
      HEADER_BACK_SET.has(rawRows[0][1].trim().toLowerCase())
    ) {
      headerSkipped = true;
      startIdx = 1;
    }

    const baseTags = Array.isArray(defaultTags) ? defaultTags.map((t) => String(t).trim()).filter(Boolean) : ["tabular_import"];
    const seenFronts = new Set();
    const cards = [];
    let skippedDup = 0;
    let skippedInvalid = 0;

    for (let i = startIdx; i < rawRows.length; i += 1) {
      const r = rawRows[i];
      if (!r || r.length < 2) { skippedInvalid += 1; continue; }
      const front = normalizeCell(r[0]);
      const back = normalizeCell(r[1]);
      const isCloze = CLOZE_RE.test(front);
      if (!front || (!back && !isCloze)) { skippedInvalid += 1; continue; }
      const key = front.replace(/\s+/g, " ").toLowerCase();
      if (seenFronts.has(key)) { skippedDup += 1; continue; }
      seenFronts.add(key);
      const rowTags = r.length >= 3 ? parseTags(r[2]) : [];
      const mergedTags = Array.from(new Set(baseTags.concat(rowTags)));
      cards.push({ front_text: front, back_text: back, note_type: isCloze ? "cloze" : "basic", tags: mergedTags });
    }

    if (cards.length === 0) return errorResult("NO_VALID_CARDS", "유효한 앞면/뒷면 카드 쌍을 찾지 못했습니다.");
    return {
      ok: true,
      error_code: null,
      detected_format: fmt,
      header_skipped: headerSkipped,
      skipped_duplicates: skippedDup,
      skipped_invalid: skippedInvalid,
      card_count: cards.length,
      cards,
    };
  }

  function createParentalChallenge(seed) {
    const normSeed = Math.abs(Math.trunc(Number(seed) || 0));
    const a = 6 + (normSeed % 4);
    const b = 4 + (Math.floor(normSeed / 4) % 6);
    const c = 11 + (Math.floor(normSeed / 24) % 19);
    const expected = a * b + c;
    return {
      seed: normSeed,
      a,
      b,
      c,
      expected_answer: expected,
      prompt_ko: `보호자 확인: ${a} × ${b} + ${c} = ?`,
    };
  }

  function verifyParentalAnswer(challenge, rawAnswer, failedAttempts, nowMs, lockoutUntilMs) {
    const now = Math.max(0, Math.trunc(Number(nowMs) || 0));
    let lockUntil = Math.max(0, Math.trunc(Number(lockoutUntilMs) || 0));
    let failures = Math.max(0, Math.trunc(Number(failedAttempts) || 0));

    if (lockUntil > 0 && now < lockUntil) {
      const remSec = Math.max(1, Math.ceil((lockUntil - now) / 1000));
      return {
        passed: false,
        locked: true,
        failed_attempts: failures,
        lockout_until_ms: lockUntil,
        remaining_lockout_sec: remSec,
        error_code: "PARENTAL_GATE_LOCKED",
        message: `보호자 확인이 일시 잠겼습니다. ${remSec}초 후 다시 시도해 주세요.`,
      };
    }

    if (lockUntil > 0 && now >= lockUntil) {
      failures = 0;
      lockUntil = 0;
    }

    const expected = Number(challenge && challenge.expected_answer);
    const cleaned = String(rawAnswer == null ? "" : rawAnswer).trim();
    if (/^\d+$/.test(cleaned) && Number(cleaned) === expected && expected > 0) {
      return {
        passed: true,
        locked: false,
        failed_attempts: 0,
        lockout_until_ms: 0,
        remaining_lockout_sec: 0,
        error_code: null,
        message: "보호자 확인이 완료되었습니다.",
      };
    }

    const nextFailures = failures + 1;
    if (nextFailures >= PARENTAL_MAX_FAILURES) {
      return {
        passed: false,
        locked: true,
        failed_attempts: nextFailures,
        lockout_until_ms: now + PARENTAL_LOCKOUT_MS,
        remaining_lockout_sec: Math.floor(PARENTAL_LOCKOUT_MS / 1000),
        error_code: "PARENTAL_GATE_LOCKED",
        message: "보호자 확인 3회 실패로 60초간 잠겼습니다.",
      };
    }

    return {
      passed: false,
      locked: false,
      failed_attempts: nextFailures,
      lockout_until_ms: 0,
      remaining_lockout_sec: 0,
      error_code: "INVALID_ANSWER",
      message: `정답이 일치하지 않습니다 (${nextFailures}/${PARENTAL_MAX_FAILURES}회).`,
    };
  }

  function evaluatePwaBackupGuard(isIos, isStandalone, reviewsSinceBackup, lastBackupEpochMs, nowMs) {
    const reviews = Math.max(0, Math.trunc(Number(reviewsSinceBackup) || 0));
    const lastMs = Math.max(0, Math.trunc(Number(lastBackupEpochMs) || 0));
    const now = Math.max(0, Math.trunc(Number(nowMs) || 0));

    const needsHomeScreen = Boolean(isIos) && !Boolean(isStandalone);
    const daysSince = lastMs > 0 && now >= lastMs ? Math.floor((now - lastMs) / DAY_MS) : null;

    let needsBackup = false;
    let reason = null;
    if (reviews >= BACKUP_REMINDER_REVIEWS) {
      needsBackup = true;
      reason = "REVIEWS_THRESHOLD";
    } else if (daysSince !== null && daysSince >= BACKUP_REMINDER_DAYS) {
      needsBackup = true;
      reason = "DAYS_THRESHOLD";
    } else if (lastMs === 0 && reviews >= BACKUP_FIRST_TIME_REVIEWS) {
      needsBackup = true;
      reason = "FIRST_BACKUP_RECOMMENDED";
    }

    const parts = [];
    if (needsHomeScreen) {
      parts.push("Safari 공유(↑) → [홈 화면에 추가]로 실행하면 iOS 학습 기록 삭제를 예방할 수 있습니다.");
    }
    if (needsBackup) {
      parts.push(
        daysSince !== null
          ? `마지막 백업 후 ${daysSince}일 · ${reviews}회 학습 진행 — .braindeck.json 백업을 권장합니다.`
          : `백업 기록 없이 ${reviews}회 학습 완료 — .braindeck.json 안전 백업을 권장합니다.`
      );
    }

    return {
      needs_home_screen_prompt: needsHomeScreen,
      needs_backup_reminder: needsBackup,
      reason,
      days_since_backup: daysSince,
      reviews_since_backup: reviews,
      banner_message: parts.join(" "),
    };
  }

  function calculateFamilyPassQuote(packs, unlockedPackIds) {
    const unlocked = new Set(Array.isArray(unlockedPackIds) ? unlockedPackIds.map(String) : []);
    const remaining = (Array.isArray(packs) ? packs : []).filter(
      (p) => p && !p.is_free_starter && Number(p.price_krw || 0) > 0 && !unlocked.has(String(p.pack_id))
    );
    const individualTotal = remaining.reduce((acc, p) => acc + Number(p.price_krw || 0), 0);
    const passPrice = FAMILY_ALL_IN_ONE_PASS_PRICE_KRW;
    const savings = Math.max(0, individualTotal - passPrice);
    const savingsPct = individualTotal > 0 ? Math.round((savings / individualTotal) * 1000) / 10 : 0.0;
    const recommended =
      remaining.length === 0 ? "ALREADY_OWNED" : individualTotal > passPrice ? "FAMILY_PASS" : "INDIVIDUAL_OR_BUNDLE";
    return {
      schema_version: 1,
      pass_id: FAMILY_ALL_IN_ONE_PASS_ID,
      title: "전 과목 18종 올인원 가족 패스 (평생 소장 · 최대 4인 프로필)",
      pass_price_krw: passPrice,
      remaining_pack_ids: remaining.map((p) => String(p.pack_id)),
      remaining_pack_count: remaining.length,
      individual_total_krw: individualTotal,
      savings_krw: savings,
      savings_pct: savingsPct,
      recommended_choice: recommended,
    };
  }

  function summarizeClozeState(rawText, segments) {
    let total = 0;
    let revealed = 0;
    for (let i = 0; i < segments.length; i += 1) {
      if (segments[i].kind === "mask") {
        total += 1;
        if (segments[i].revealed) revealed += 1;
      }
    }
    return {
      raw_text: rawText,
      segments,
      total_masks: total,
      revealed_count: revealed,
      all_revealed: total > 0 && revealed === total,
    };
  }

  function buildClozeMaskState(rawText) {
    const text = String(rawText == null ? "" : rawText);
    const segments = [];
    let cursor = 0;
    let maskIdx = 0;
    MASK_TOKEN_RE.lastIndex = 0;
    let m;
    while ((m = MASK_TOKEN_RE.exec(text)) !== null) {
      if (m.index > cursor) {
        segments.push({ kind: "text", text: text.slice(cursor, m.index) });
      }
      if (m[4] !== undefined) {
        segments.push({
          kind: "mask",
          mask_index: maskIdx,
          ordinal: maskIdx + 1,
          answer: String(m[4]).trim(),
          hint: "",
          revealed: false,
        });
      } else {
        segments.push({
          kind: "mask",
          mask_index: maskIdx,
          ordinal: Number(m[1]) || maskIdx + 1,
          answer: String(m[2] || "").trim(),
          hint: String(m[3] || "").trim(),
          revealed: false,
        });
      }
      maskIdx += 1;
      cursor = m.index + m[0].length;
    }
    if (cursor < text.length) {
      segments.push({ kind: "text", text: text.slice(cursor) });
    }
    return summarizeClozeState(text, segments);
  }

  function toggleClozeMask(state, maskIndex) {
    const target = Number(maskIndex);
    const segs = (state && Array.isArray(state.segments) ? state.segments : []).map((s) =>
      s.kind === "mask" && s.mask_index === target ? Object.assign({}, s, { revealed: !s.revealed }) : Object.assign({}, s)
    );
    return summarizeClozeState(String((state && state.raw_text) || ""), segs);
  }

  function revealAllClozeMasks(state) {
    const segs = (state && Array.isArray(state.segments) ? state.segments : []).map((s) =>
      s.kind === "mask" ? Object.assign({}, s, { revealed: true }) : Object.assign({}, s)
    );
    return summarizeClozeState(String((state && state.raw_text) || ""), segs);
  }

  function resetClozeMasks(state) {
    const segs = (state && Array.isArray(state.segments) ? state.segments : []).map((s) =>
      s.kind === "mask" ? Object.assign({}, s, { revealed: false }) : Object.assign({}, s)
    );
    return summarizeClozeState(String((state && state.raw_text) || ""), segs);
  }

  function bindMarketUpgradeDom() {
    if (typeof document === "undefined" || typeof window === "undefined") return;
    const bannerEl = document.getElementById("bd-pwa-backup-banner");
    if (bannerEl) {
      const ua = (typeof navigator !== "undefined" && navigator.userAgent) || "";
      const isIos = /iPad|iPhone|iPod/i.test(ua);
      const isStandalone = Boolean(
        (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) ||
        (typeof navigator !== "undefined" && navigator.standalone)
      );
      let revCount = 0;
      let lastBackup = 0;
      try {
        revCount = Number(localStorage.getItem("braindeck_reviews_since_backup_v1") || 0) || 0;
        lastBackup = Number(localStorage.getItem("braindeck_last_backup_epoch_v1") || 0) || 0;
      } catch (_e) {}
      const guard = evaluatePwaBackupGuard(isIos, isStandalone, revCount, lastBackup, Date.now());
      if (guard.banner_message) {
        bannerEl.textContent = guard.banner_message;
        bannerEl.classList.add("is-visible");
      } else {
        bannerEl.classList.remove("is-visible");
      }
    }

    const btnTabImport = document.getElementById("btn-import-tabular-quick");
    if (btnTabImport && !btnTabImport.dataset.bdBound) {
      btnTabImport.dataset.bdBound = "1";
      btnTabImport.addEventListener("click", async () => {
        const rawEl = document.getElementById("ai-raw-text");
        const statusEl = document.getElementById("ai-gen-status");
        const raw = (rawEl && rawEl.value) || "";
        const parsed = parseTabularFlashcards(raw);
        if (!parsed.ok) {
          if (statusEl) statusEl.textContent = parsed.message || "표 형식을 인식하지 못했습니다.";
          return;
        }
        try {
          const headers = { "Content-Type": "application/json" };
          if (typeof window !== "undefined" && window.__bdCsrfToken) {
            headers["X-BrainDeck-CSRF"] = String(window.__bdCsrfToken);
          }
          const resp = await fetch("/api/import/tabular", {
            method: "POST",
            headers,
            body: JSON.stringify({ deck_name: "가져온 단어장", raw_text: raw }),
          });
          const data = await resp.json().catch(() => null);
          if (resp.ok && data && data.ok) {
            if (statusEl) {
              statusEl.textContent = `✅ ${data.detected_format} 형식 ${data.imported_count}장 단어장 저장 완료!`;
            }
            return;
          }
          if (statusEl) {
            statusEl.textContent = `⚠️ 가져오기 실패 (HTTP ${resp.status}): ${(data && (data.message || data.detail || data.error_code)) || "서버 응답 오류"}`;
          }
          return;
        } catch (_e) {}
        if (statusEl) {
          statusEl.textContent = `ℹ️ 오프라인 미리보기 파싱: ${parsed.detected_format} (${parsed.card_count}장 인식, 중복 ${parsed.skipped_duplicates}건 제외 — 로컬 서버 연결 시 저장됩니다)`;
        }
      });
    }
  }

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", bindMarketUpgradeDom);
    } else {
      bindMarketUpgradeDom();
    }
  }

  return {
    MAX_IMPORT_BYTES,
    MAX_IMPORT_ROWS,
    FAMILY_ALL_IN_ONE_PASS_ID,
    FAMILY_ALL_IN_ONE_PASS_PRICE_KRW,
    DEFAULT_FSRS6_WEIGHTS,
    fsrs6DecayAndFactor,
    computeRetrievabilityV6,
    computeNextIntervalV6,
    stepFsrs6Pure,
    sanitizeCsvCell,
    parseTabularFlashcards,
    createParentalChallenge,
    verifyParentalAnswer,
    evaluatePwaBackupGuard,
    calculateFamilyPassQuote,
    buildClozeMaskState,
    toggleClozeMask,
    revealAllClozeMasks,
    resetClozeMasks,
    bindMarketUpgradeDom,
  };
});

/* BrainDeck V2 Stage S3 — Pure Image Occlusion Quad x 100000 & 1-Tap Auto-Mask Draft Engine.
 * Satisfies M3B-01..M3B-12, Invariant I5 (Zero Answer Leak), Invariant I6 (Draft-Only Auto-Mask),
 * Conflict C6 (0px drift across zoom 0.5~4x, viewport 320~1440px, DPR 1~3), and Mutation M8.
 * ZERO DOM, ZERO I/O.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.BrainDeckV2ImageOcclusion = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const QUAD_SCALE = 100_000;
  const MIN_MASK_SPAN = 500; // 0.5% minimum width/height (M3B-03)
  const DEFAULT_MIN_OCR_CONFIDENCE = 0.6;
  const DEFAULT_MAX_AUTO_MASKS = 40;

  function _normZeroInt(val) {
    if (typeof val !== "number" || !Number.isFinite(val)) return NaN;
    const t = Math.trunc(val);
    return t === 0 ? 0 : t;
  }

  function validateQuad(rawQuad, options) {
    const opts = options && typeof options === "object" ? options : {};
    const clampOverflow = Boolean(opts.clampOverflow);
    if (!rawQuad || typeof rawQuad !== "object") return { ok: false, error_code: "E_INVALID_QUAD" };
    const x = _normZeroInt(rawQuad.x);
    const y = _normZeroInt(rawQuad.y);
    let w = _normZeroInt(rawQuad.w);
    let h = _normZeroInt(rawQuad.h);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(w) || !Number.isFinite(h)) {
      return { ok: false, error_code: "E_INVALID_QUAD" };
    }
    if (x < 0 || y < 0 || w < 0 || h < 0) return { ok: false, error_code: "E_NEGATIVE" };
    if (w < MIN_MASK_SPAN || h < MIN_MASK_SPAN) return { ok: false, error_code: "E_DEGENERATE" };
    if (x + w > QUAD_SCALE || y + h > QUAD_SCALE) {
      if (!clampOverflow) return { ok: false, error_code: "E_OUT_OF_BOUNDS" };
      w = Math.min(w, QUAD_SCALE - x);
      h = Math.min(h, QUAD_SCALE - y);
      if (w < MIN_MASK_SPAN || h < MIN_MASK_SPAN) return { ok: false, error_code: "E_DEGENERATE" };
    }
    return { ok: true, quad: Object.freeze({ x, y, w, h }) };
  }

  function createOcclusionDocument(params) {
    const p = params && typeof params === "object" ? params : {};
    const imgW = _normZeroInt(p.imageWidth);
    const imgH = _normZeroInt(p.imageHeight);
    if (!Number.isFinite(imgW) || !Number.isFinite(imgH) || imgW <= 0 || imgH <= 0) {
      return { ok: false, error_code: "E_INVALID_IMAGE_DIMS" };
    }
    return {
      ok: true,
      doc: Object.freeze({
        cardGuid: String(p.cardGuid || "card_occ_default"),
        imageRelPath: String(p.imageRelPath || ""),
        imageWidth: imgW,
        imageHeight: imgH,
        masks: Object.freeze([]),
        revealedIds: Object.freeze([]),
        nextSeq: 1,
      }),
    };
  }

  function addManualMask(doc, rawQuad, options) {
    const opts = options && typeof options === "object" ? options : {};
    const v = validateQuad(rawQuad, opts);
    if (!v.ok) return { ok: false, error_code: v.error_code, doc };

    const seq = doc.nextSeq || doc.masks.length + 1;
    const maskId = String(opts.maskId || `mask_${seq}`);
    const mask = Object.freeze({
      maskId,
      quad: v.quad,
      isDraft: Boolean(opts.isDraft),
      confidence: typeof opts.confidence === "number" ? opts.confidence : 1.0,
      deletedAtEpochSec: null,
      memory: Object.freeze({ state: "new", stability: 0, difficulty: 0, reps: 0, lapses: 0 }),
    });
    return {
      ok: true,
      mask,
      doc: Object.freeze({
        ...doc,
        masks: Object.freeze([...doc.masks, mask]),
        nextSeq: seq + 1,
      }),
    };
  }

  function _quadIoU(a, b) {
    const x1 = Math.max(a.x, b.x);
    const y1 = Math.max(a.y, b.y);
    const x2 = Math.min(a.x + a.w, b.x + b.w);
    const y2 = Math.min(a.y + a.h, b.y + b.h);
    if (x2 <= x1 || y2 <= y1) return 0;
    const inter = (x2 - x1) * (y2 - y1);
    const union = a.w * a.h + b.w * b.h - inter;
    return union > 0 ? inter / union : 0;
  }

  // Offline pixel-luminance region extractor (ZERO DOM/Canvas; operates on pure luma grid).
  function detectInkRegionsFromLumaGrid(luma, gridW, gridH, imageWidth, imageHeight, options) {
    const opts = options && typeof options === "object" ? options : {};
    const contrastDelta = typeof opts.contrastDelta === "number" ? opts.contrastDelta : 28;
    const minCells = typeof opts.minCells === "number" ? opts.minCells : 12;
    if (!luma || gridW <= 0 || gridH <= 0 || luma.length < gridW * gridH) return [];

    // Estimate bright paper background from 75th percentile luminance (robust against dark borders).
    const sample = [];
    for (let i = 0; i < gridW * gridH; i += 2) sample.push(luma[i]);
    sample.sort((a, b) => a - b);
    const bgLuma = sample[Math.floor(sample.length * 0.75)] || 255;
    const visited = new Uint8Array(gridW * gridH);
    const boxes = [];
    const queue = new Int32Array(gridW * gridH);

    for (let sy = 0; sy < gridH; sy += 1) {
      for (let sx = 0; sx < gridW; sx += 1) {
        const sIdx = sy * gridW + sx;
        if (visited[sIdx] || bgLuma - luma[sIdx] < contrastDelta) continue;
        let head = 0, tail = 0;
        queue[tail++] = sIdx;
        visited[sIdx] = 1;
        let minX = sx, maxX = sx, minY = sy, maxY = sy, sumDelta = 0, count = 0;
        while (head < tail) {
          const idx = queue[head++];
          const cx = idx % gridW;
          const cy = (idx - cx) / gridW;
          if (cx < minX) minX = cx;
          if (cx > maxX) maxX = cx;
          if (cy < minY) minY = cy;
          if (cy > maxY) maxY = cy;
          sumDelta += bgLuma - luma[idx];
          count += 1;
          if (cx + 1 < gridW && !visited[idx + 1] && bgLuma - luma[idx + 1] >= contrastDelta) { visited[idx + 1] = 1; queue[tail++] = idx + 1; }
          if (cx > 0 && !visited[idx - 1] && bgLuma - luma[idx - 1] >= contrastDelta) { visited[idx - 1] = 1; queue[tail++] = idx - 1; }
          if (cy + 1 < gridH && !visited[idx + gridW] && bgLuma - luma[idx + gridW] >= contrastDelta) { visited[idx + gridW] = 1; queue[tail++] = idx + gridW; }
          if (cy > 0 && !visited[idx - gridW] && bgLuma - luma[idx - gridW] >= contrastDelta) { visited[idx - gridW] = 1; queue[tail++] = idx - gridW; }
        }
        if (count < minCells) continue;
        const confidence = Math.max(0, Math.min(1, sumDelta / count / 180));
        boxes.push({
          x: Math.round((minX / gridW) * imageWidth),
          y: Math.round((minY / gridH) * imageHeight),
          w: Math.round(((maxX - minX + 1) / gridW) * imageWidth),
          h: Math.round(((maxY - minY + 1) / gridH) * imageHeight),
          confidence: Number(confidence.toFixed(3)),
        });
      }
    }
    return boxes;
  }

  // Invariant I6: 1-Tap Auto-Mask creates DRAFT-ONLY masks (committed queue = 0 until user confirms!).
  function createAutoMaskDraftsFromOcr(doc, ocrBoxes, options) {
    const opts = options && typeof options === "object" ? options : {};
    const minConfidence =
      typeof opts.minConfidence === "number" && Number.isFinite(opts.minConfidence)
        ? opts.minConfidence
        : DEFAULT_MIN_OCR_CONFIDENCE;
    const maxBoxes =
      typeof opts.maxBoxes === "number" && Number.isInteger(opts.maxBoxes) && opts.maxBoxes > 0
        ? opts.maxBoxes
        : DEFAULT_MAX_AUTO_MASKS;

    if (!Array.isArray(ocrBoxes) || ocrBoxes.length === 0) {
      return { ok: true, fallbackToManualDraw: true, createdCount: 0, doc };
    }

    const imgW = doc.imageWidth;
    const imgH = doc.imageHeight;
    const existingActive = doc.masks.filter((m) => m.deletedAtEpochSec === null);
    const candidates = [];

    for (let i = 0; i < ocrBoxes.length; i += 1) {
      const box = ocrBoxes[i];
      if (!box || typeof box !== "object") continue;
      const conf = typeof box.confidence === "number" ? box.confidence : 0;
      if (!Number.isFinite(conf) || conf < minConfidence) continue;
      const nx = Math.round((Number(box.x) / imgW) * QUAD_SCALE);
      const ny = Math.round((Number(box.y) / imgH) * QUAD_SCALE);
      const nw = Math.round((Number(box.w) / imgW) * QUAD_SCALE);
      const nh = Math.round((Number(box.h) / imgH) * QUAD_SCALE);
      const v = validateQuad({ x: nx, y: ny, w: nw, h: nh }, { clampOverflow: true });
      if (!v.ok) continue;
      if (existingActive.some((m) => _quadIoU(m.quad, v.quad) > 0.5)) continue;
      if (candidates.some((c) => _quadIoU(c.quad, v.quad) > 0.5)) continue;
      candidates.push({ quad: v.quad, confidence: conf });
    }

    if (candidates.length === 0) {
      return { ok: true, fallbackToManualDraw: true, createdCount: 0, doc };
    }

    // 2-column reading order: left half (centerX < 50000) top-to-bottom, then right half top-to-bottom.
    candidates.sort((a, b) => {
      const colA = a.quad.x + a.quad.w / 2 < QUAD_SCALE / 2 ? 0 : 1;
      const colB = b.quad.x + b.quad.w / 2 < QUAD_SCALE / 2 ? 0 : 1;
      if (colA !== colB) return colA - colB;
      if (a.quad.y !== b.quad.y) return a.quad.y - b.quad.y;
      return a.quad.x - b.quad.x;
    });

    const selected = candidates.slice(0, maxBoxes);
    let nextDoc = doc;
    let createdCount = 0;
    for (let i = 0; i < selected.length; i += 1) {
      const added = addManualMask(nextDoc, selected[i].quad, {
        isDraft: true,
        confidence: selected[i].confidence,
      });
      if (added.ok) {
        nextDoc = added.doc;
        createdCount += 1;
      }
    }
    return {
      ok: true,
      fallbackToManualDraw: createdCount === 0,
      createdCount,
      doc: nextDoc,
    };
  }

  function confirmDraftMasks(doc, maskIds) {
    const idSet = Array.isArray(maskIds) ? new Set(maskIds) : null;
    let confirmedCount = 0;
    const nextMasks = doc.masks.map((m) => {
      if (m.deletedAtEpochSec !== null) return m;
      if (m.isDraft && (idSet === null || idSet.has(m.maskId))) {
        confirmedCount += 1;
        return Object.freeze({ ...m, isDraft: false });
      }
      return m;
    });
    return {
      ok: true,
      confirmedCount,
      doc: Object.freeze({ ...doc, masks: Object.freeze(nextMasks) }),
    };
  }

  function getCommittedQueueMasks(doc) {
    return doc.masks.filter((m) => !m.isDraft && m.deletedAtEpochSec === null);
  }

  function toggleMaskReveal(doc, maskId) {
    const exists = doc.masks.some((m) => m.maskId === maskId && m.deletedAtEpochSec === null);
    if (!exists) return { ok: false, error_code: "E_MASK_NOT_FOUND", doc };
    const set = new Set(doc.revealedIds);
    const revealed = !set.has(maskId);
    if (revealed) set.add(maskId);
    else set.delete(maskId);
    return {
      ok: true,
      revealed,
      doc: Object.freeze({ ...doc, revealedIds: Object.freeze(Array.from(set).sort()) }),
    };
  }

  function softDeleteMask(doc, maskId, deletedAtEpochSec) {
    if (typeof deletedAtEpochSec !== "number" || !Number.isInteger(deletedAtEpochSec) || deletedAtEpochSec <= 0) {
      return { ok: false, error_code: "E_INVALID_TIMESTAMP", doc };
    }
    let found = false;
    const nextMasks = doc.masks.map((m) => {
      if (m.maskId === maskId && m.deletedAtEpochSec === null) {
        found = true;
        return Object.freeze({ ...m, deletedAtEpochSec });
      }
      return m;
    });
    if (!found) return { ok: false, error_code: "E_MASK_NOT_FOUND", doc };
    const nextRevealed = doc.revealedIds.filter((id) => id !== maskId);
    return { ok: true, doc: Object.freeze({ ...doc, masks: Object.freeze(nextMasks), revealedIds: Object.freeze(nextRevealed) }) };
  }

  // Conflict C6 & M3B-08: Exact 0px drift projection & inverse hit-test across viewport/zoom/DPR.
  function projectQuadToDisplayRect(quad, stageWidthPx, stageHeightPx, zoom, dpr) {
    const z = Number(zoom || 1), r = Number(dpr || 1);
    const cssX = (quad.x / QUAD_SCALE) * stageWidthPx * z, cssY = (quad.y / QUAD_SCALE) * stageHeightPx * z;
    const cssW = (quad.w / QUAD_SCALE) * stageWidthPx * z, cssH = (quad.h / QUAD_SCALE) * stageHeightPx * z;
    return Object.freeze({ cssX, cssY, cssW, cssH, deviceX: cssX * r, deviceY: cssY * r, deviceW: cssW * r, deviceH: cssH * r });
  }

  function displayPointToNormalized(pxX, pxY, stageWidthPx, stageHeightPx, zoom) {
    const z = Number(zoom || 1);
    return Object.freeze({ x: (pxX / (stageWidthPx * z)) * QUAD_SCALE, y: (pxY / (stageHeightPx * z)) * QUAD_SCALE });
  }

  function hitTestMaskAtDisplayPoint(doc, pxX, pxY, stageWidthPx, stageHeightPx, zoom) {
    const pt = displayPointToNormalized(pxX, pxY, stageWidthPx, stageHeightPx, zoom);
    for (let i = doc.masks.length - 1; i >= 0; i -= 1) {
      const m = doc.masks[i];
      if (m.deletedAtEpochSec !== null) continue;
      const q = m.quad;
      if (pt.x >= q.x && pt.x <= q.x + q.w && pt.y >= q.y && pt.y <= q.y + q.h) {
        return m.maskId;
      }
    }
    return null;
  }

  // Invariant I5: Fail-Closed render state (never expose unmasked image if image failed to load; no answer text before reveal).
  function buildSafeRenderState(doc, options) {
    const opts = options && typeof options === "object" ? options : {};
    if (!opts.imageLoaded || !doc || doc.imageWidth <= 0 || doc.imageHeight <= 0) {
      return Object.freeze({
        showImage: false,
        showMasks: false,
        failClosedReason: "E_IMAGE_UNAVAILABLE",
        aspectRatio: "1 / 1",
        viewBox: `0 0 ${QUAD_SCALE} ${QUAD_SCALE}`,
        overlays: Object.freeze([]),
      });
    }
    const revealedSet = new Set(doc.revealedIds);
    const active = doc.masks.filter((m) => m.deletedAtEpochSec === null);
    const overlays = active.map((m, idx) => {
      const isRevealed = revealedSet.has(m.maskId);
      return Object.freeze({
        maskId: m.maskId,
        x: m.quad.x,
        y: m.quad.y,
        w: m.quad.w,
        h: m.quad.h,
        isDraft: m.isDraft,
        isRevealed,
        ariaLabel: isRevealed ? `공개된 영역 ${idx + 1}` : `가려진 영역 ${idx + 1}`,
      });
    });
    return Object.freeze({
      showImage: true,
      showMasks: true,
      failClosedReason: null,
      aspectRatio: `${doc.imageWidth} / ${doc.imageHeight}`,
      viewBox: `0 0 ${QUAD_SCALE} ${QUAD_SCALE}`,
      overlays: Object.freeze(overlays),
    });
  }

  function serializeOcclusionDoc(doc) {
    return JSON.stringify(doc);
  }

  function hydrateOcclusionDoc(rawJson) {
    if (typeof rawJson !== "string" || !rawJson.trim()) return { ok: false, error_code: "E_CORRUPT_OCCLUSION" };
    let parsed;
    try {
      parsed = JSON.parse(rawJson);
    } catch (_e) {
      return { ok: false, error_code: "E_CORRUPT_OCCLUSION" };
    }
    if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.masks)) {
      return { ok: false, error_code: "E_CORRUPT_OCCLUSION" };
    }
    const imgW = _normZeroInt(parsed.imageWidth);
    const imgH = _normZeroInt(parsed.imageHeight);
    if (!Number.isFinite(imgW) || !Number.isFinite(imgH) || imgW <= 0 || imgH <= 0) {
      return { ok: false, error_code: "E_INVALID_IMAGE_DIMS" };
    }
    const cleanMasks = [];
    const seenIds = new Set();
    const activeIds = new Set();
    let maxSeq = 0;
    for (let i = 0; i < parsed.masks.length; i += 1) {
      const m = parsed.masks[i];
      if (!m || typeof m !== "object" || typeof m.maskId !== "string" || !m.maskId) {
        return { ok: false, error_code: "E_CORRUPT_OCCLUSION" };
      }
      if (seenIds.has(m.maskId)) return { ok: false, error_code: "E_DUPLICATE_MASK_ID" };
      seenIds.add(m.maskId);
      const match = /^mask_(\d+)$/.exec(m.maskId);
      if (match) maxSeq = Math.max(maxSeq, Number(match[1]));
      if (typeof m.isDraft !== "boolean") return { ok: false, error_code: "E_CORRUPT_OCCLUSION" };
      if (m.deletedAtEpochSec !== null && (!Number.isInteger(m.deletedAtEpochSec) || m.deletedAtEpochSec <= 0)) {
        return { ok: false, error_code: "E_CORRUPT_OCCLUSION" };
      }
      if (m.lastReviewedEpochSec !== undefined && m.lastReviewedEpochSec !== null) {
        if (!Number.isInteger(m.lastReviewedEpochSec) || m.lastReviewedEpochSec < 0) return { ok: false, error_code: "E_CORRUPT_OCCLUSION" };
      }
      if (m.memory !== undefined) {
        const mm = m.memory;
        if (!mm || typeof mm !== "object" || !["new", "learning", "review", "relearning"].includes(mm.state)) return { ok: false, error_code: "E_CORRUPT_OCCLUSION" };
        if (!Number.isFinite(mm.stability) || mm.stability < 0 || !Number.isFinite(mm.difficulty) || mm.difficulty < 0) return { ok: false, error_code: "E_CORRUPT_OCCLUSION" };
        if (!Number.isInteger(mm.reps) || mm.reps < 0 || !Number.isInteger(mm.lapses) || mm.lapses < 0) return { ok: false, error_code: "E_CORRUPT_OCCLUSION" };
      }
      const v = validateQuad(m.quad);
      if (!v.ok) return { ok: false, error_code: v.error_code };
      if (m.deletedAtEpochSec === null) activeIds.add(m.maskId);
      cleanMasks.push(Object.freeze({ ...m, quad: v.quad }));
    }
    const rawRev = Array.isArray(parsed.revealedIds) ? parsed.revealedIds : [];
    const cleanRev = Array.from(new Set(rawRev.filter((id) => typeof id === "string" && activeIds.has(id)))).sort();
    const parsedSeq = Number.isInteger(parsed.nextSeq) && parsed.nextSeq > 0 ? parsed.nextSeq : 1;
    const safeNextSeq = Math.max(parsedSeq, maxSeq + 1, cleanMasks.length + 1);
    return {
      ok: true,
      doc: Object.freeze({
        ...parsed,
        imageWidth: imgW,
        imageHeight: imgH,
        masks: Object.freeze(cleanMasks),
        revealedIds: Object.freeze(cleanRev),
        nextSeq: safeNextSeq,
      }),
    };
  }

  return Object.freeze({
    QUAD_SCALE,
    MIN_MASK_SPAN,
    DEFAULT_MIN_OCR_CONFIDENCE,
    DEFAULT_MAX_AUTO_MASKS,
    validateQuad,
    createOcclusionDocument,
    addManualMask,
    detectInkRegionsFromLumaGrid,
    createAutoMaskDraftsFromOcr,
    confirmDraftMasks,
    getCommittedQueueMasks,
    toggleMaskReveal,
    softDeleteMask,
    projectQuadToDisplayRect,
    displayPointToNormalized,
    hitTestMaskAtDisplayPoint,
    buildSafeRenderState,
    serializeOcclusionDoc,
    hydrateOcclusionDoc,
  });
});

/* BrainDeck V2 Stage S3 — Pure MVVM Print Studio ViewModel (Track A Table + Track B Image Occlusion + FSRS-6).
 * ZERO DOM, ZERO I/O. Wires print_table_parser + image_occlusion + RustWasmCore (21w FSRS-6, M3B-10).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    const parser = require("../domain/print_table_parser.js");
    const occ = require("../domain/image_occlusion.js");
    module.exports = factory(parser, occ);
  } else {
    root.BrainDeckV2PrintStudioVM = factory(
      root.BrainDeckV2PrintTableParser,
      root.BrainDeckV2ImageOcclusion
    );
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (TableParser, ImageOcc) {
  "use strict";

  function createPrintStudioStore(options) {
    const opts = options && typeof options === "object" ? options : {};
    const wasmCore = opts.wasmCore || null;

    let importedCards = [];
    let lastParseSummary = null;
    let docSeq = 1;
    let occlusionDoc = ImageOcc.createOcclusionDocument({
      cardGuid: "card_s3_print_01",
      imageRelPath: "sample_print.svg",
      imageWidth: 800,
      imageHeight: 500,
    }).doc;
    let imageLoaded = false;
    let zoom = 1.0;
    let lastMaskReview = null;

    function importTableDraft(rawText, parseOptions) {
      const res = TableParser.parseTableText(rawText, {
        requireTwoCols: true,
        ...(parseOptions || {}),
      });
      if (!res.ok) {
        importedCards = [];
        lastParseSummary = { ok: false, error_code: res.error_code, rowIndex: res.rowIndex };
        return res;
      }
      importedCards = res.cards.map((c, idx) => ({
        cardGuid: `card_print_${idx + 1}`,
        front: c.front,
        back: c.back,
        extra: c.extra,
        memory: { state: "new", stability: 0, difficulty: 0, reps: 0, lapses: 0 },
      }));
      lastParseSummary = {
        ok: true,
        format: res.format,
        rowCount: res.rows.length,
        cardCount: importedCards.length,
        sanitizedFormulaCount: res.sanitizedFormulaCount,
        warnings: res.warnings,
      };
      return { ...res, importedCards };
    }

    function setImageLoaded(loaded) {
      imageLoaded = Boolean(loaded);
    }

    function setZoom(nextZoom) {
      const z = Number(nextZoom);
      if (!Number.isFinite(z)) return zoom;
      zoom = Math.max(0.5, Math.min(4.0, z));
      return zoom;
    }

    function loadOcclusionImage(imageWidth, imageHeight, imageRelPath) {
      docSeq += 1;
      const res = ImageOcc.createOcclusionDocument({
        cardGuid: `card_occ_${Date.now()}_${docSeq}`,
        imageRelPath: imageRelPath || "",
        imageWidth,
        imageHeight,
      });
      if (!res.ok) return res;
      occlusionDoc = res.doc;
      imageLoaded = true;
      return { ok: true, doc: occlusionDoc };
    }

    function addMask(quad, opts) {
      const res = ImageOcc.addManualMask(occlusionDoc, quad, opts);
      if (res.ok) occlusionDoc = res.doc;
      return res;
    }

    function runAutoMaskDrafts(ocrBoxes, opts) {
      const res = ImageOcc.createAutoMaskDraftsFromOcr(occlusionDoc, ocrBoxes, opts);
      if (res.ok) occlusionDoc = res.doc;
      return res;
    }

    function confirmDrafts(maskIds) {
      const res = ImageOcc.confirmDraftMasks(occlusionDoc, maskIds);
      if (res.ok) occlusionDoc = res.doc;
      return res;
    }

    function toggleMask(maskId) {
      const res = ImageOcc.toggleMaskReveal(occlusionDoc, maskId);
      if (res.ok) occlusionDoc = res.doc;
      return res;
    }

    function deleteMask(maskId, nowEpochSec) {
      const res = ImageOcc.softDeleteMask(occlusionDoc, maskId, nowEpochSec);
      if (res.ok) occlusionDoc = res.doc;
      return res;
    }

    // M3B-10: Grading a confirmed occlusion mask executes Rust/WASM 21w FSRS-6 step (never 19w!).
    function gradeOcclusionMask(maskId, rating, elapsedDays, nowEpochSec) {
      const target = occlusionDoc.masks.find((m) => m.maskId === maskId && !m.isDraft && m.deletedAtEpochSec === null);
      if (!target) {
        return { ok: false, error_code: "E_MASK_NOT_COMMITTED" };
      }
      if (!wasmCore || typeof wasmCore.stepFsrs6Wasm !== "function" || !wasmCore.isWasmLoaded()) {
        return { ok: false, error_code: "E_WASM_NOT_LOADED" };
      }
      const nowSec = typeof nowEpochSec === "number" && Number.isFinite(nowEpochSec) ? Math.trunc(nowEpochSec) : Math.floor(Date.now() / 1000);
      let effElapsed = 0;
      if (typeof elapsedDays === "number" && Number.isFinite(elapsedDays) && elapsedDays >= 0) {
        effElapsed = elapsedDays;
      } else if (typeof target.lastReviewedEpochSec === "number" && target.lastReviewedEpochSec > 0 && nowSec > target.lastReviewedEpochSec) {
        effElapsed = (nowSec - target.lastReviewedEpochSec) / 86400;
      }
      const outcome = wasmCore.stepFsrs6Wasm(target.memory, rating, effElapsed, 0.9, false);
      if (!outcome || outcome.engine !== "rust-wasm-fsrs6") {
        return { ok: false, error_code: "E_FSRS6_REQUIRED" };
      }
      const nextMasks = occlusionDoc.masks.map((m) =>
        m.maskId === maskId
          ? Object.freeze({ ...m, lastReviewedEpochSec: nowSec, memory: Object.freeze({ ...outcome.memory }) })
          : m
      );
      occlusionDoc = Object.freeze({ ...occlusionDoc, masks: Object.freeze(nextMasks) });
      lastMaskReview = { maskId, rating, elapsedDays: effElapsed, engine: outcome.engine, memory: outcome.memory };
      return { ok: true, outcome };
    }

    function serializeOcclusion() {
      return ImageOcc.serializeOcclusionDoc(occlusionDoc);
    }

    function hydrateOcclusion(rawJson) {
      const res = ImageOcc.hydrateOcclusionDoc(rawJson);
      if (res.ok) occlusionDoc = res.doc;
      return res;
    }

    function getSnapshot() {
      const committed = ImageOcc.getCommittedQueueMasks(occlusionDoc);
      const drafts = occlusionDoc.masks.filter((m) => m.isDraft && m.deletedAtEpochSec === null);
      return Object.freeze({
        importedCards,
        lastParseSummary,
        occlusionDoc,
        committedMaskCount: committed.length,
        draftMaskCount: drafts.length,
        imageLoaded,
        zoom,
        renderState: ImageOcc.buildSafeRenderState(occlusionDoc, { imageLoaded }),
        lastMaskReview,
      });
    }

    return Object.freeze({
      importTableDraft,
      setImageLoaded,
      setZoom,
      loadOcclusionImage,
      addMask,
      runAutoMaskDrafts,
      confirmDrafts,
      toggleMask,
      deleteMask,
      gradeOcclusionMask,
      serializeOcclusion,
      hydrateOcclusion,
      getSnapshot,
    });
  }

  return Object.freeze({
    createPrintStudioStore,
  });
});

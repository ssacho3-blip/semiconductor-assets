/* BrainDeck V2 Stage S3 — Thin Declarative Print Studio View Binder (Track A Table + Track B 0px-Drift SVG Occlusion).
 * Enforces Conflict C6 DOM hierarchy: `.v2-occ-stage(transform:scale)` -> `.v2-occ-frame(aspect-ratio)` -> `<svg viewBox="0 0 100000 100000">`.
 */
(function () {
  "use strict";

  const PrintVM = window.BrainDeckV2PrintStudioVM;
  const ImageOcc = window.BrainDeckV2ImageOcclusion;
  const Wasm = window.BrainDeckRustWasmCore;
  if (!PrintVM || !ImageOcc) return;

  const SVG_NS = "http://www.w3.org/2000/svg";
  const printStore = PrintVM.createPrintStudioStore({ wasmCore: Wasm });
  const OCC_BUNDLE_KEY = "bd_v2_occlusion_bundle";
  const DEFAULT_CARD_GUID = "card_s3_print_01";
  const DEFAULT_WORKSHEET_SVG =
    "data:image/svg+xml;charset=utf-8," +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500" viewBox="0 0 800 500">' +
        '<rect width="800" height="500" fill="#ffffff"/>' +
        '<rect x="80" y="300" width="220" height="60" fill="#1c1b18"/>' +
        '<rect x="440" y="300" width="220" height="60" fill="#1c1b18"/>' +
        '<rect x="80" y="400" width="180" height="50" fill="#cfcfcf"/>' +
      "</svg>"
    );

  const el = {
    section: document.getElementById("v2-print-studio"),
    tableInput: document.getElementById("v2-print-table-input"),
    btnParseTable: document.getElementById("v2-btn-parse-table"),
    tableStatus: document.getElementById("v2-print-table-status"),
    tablePreview: document.getElementById("v2-print-table-preview"),
    occFileInput: document.getElementById("v2-occ-file-input"),
    occStage: document.getElementById("v2-occ-stage"),
    occFrame: document.getElementById("v2-occ-frame"),
    occImage: document.getElementById("v2-occ-image"),
    occSvg: document.getElementById("v2-occ-svg"),
    occFailBanner: document.getElementById("v2-occ-fail-banner"),
    occZoomInput: document.getElementById("v2-occ-zoom"),
    occZoomLabel: document.getElementById("v2-occ-zoom-label"),
    occStats: document.getElementById("v2-occ-stats"),
    btnAddSampleMasks: document.getElementById("v2-btn-occ-add-sample"),
    btnAutoMask: document.getElementById("v2-btn-occ-automask"),
    btnConfirmDrafts: document.getElementById("v2-btn-occ-confirm-drafts"),
    btnGradeMask: document.getElementById("v2-btn-occ-grade-mask"),
  };

  if (!el.section) return;

  let activeImageSrc = DEFAULT_WORKSHEET_SVG;
  let storageCorrupt = false;
  let uploadSeq = 0;
  let pendingImageReset = null;
  let manualFallbackNotice = false;
  let statusNotice = "";
  let reviewCursor = 0;

  const BlobStore = window.BrainDeckV2BlobStore || null;
  const OCC_BLOB_KEY = "occ_active";
  const IDB_REF_PREFIX = "idb:";
  const SAFE_IMG_SRC_RE = /^data:image\//i;
  let activeIdbKey = null;
  let pendingIdbKey = null;
  let persistSeq = 0;
  let restoreInFlight = false;
  let deferredPersist = false;

  // Restore atomic { docJson, imageSrc | imageRef } bundle (Fail-Closed on corrupt save: never clobber corrupt storage!).
  try {
    const rawBundle = window.localStorage.getItem(OCC_BUNDLE_KEY);
    if (rawBundle) {
      const parsed = JSON.parse(rawBundle);
      const hyd = parsed && typeof parsed.docJson === "string" ? printStore.hydrateOcclusion(parsed.docJson) : { ok: false };
      if (!hyd.ok) {
        storageCorrupt = true;
        activeImageSrc = null;
        statusNotice = "저장 데이터 손상 (E_CORRUPT_OCCLUSION)";
      } else {
        const doc = printStore.getSnapshot().occlusionDoc;
        if (typeof parsed.imageSrc === "string" && SAFE_IMG_SRC_RE.test(parsed.imageSrc)) {
          activeImageSrc = parsed.imageSrc;
        } else if (typeof parsed.imageRef === "string" && parsed.imageRef.startsWith(IDB_REF_PREFIX) && BlobStore && BlobStore.isSupported()) {
          activeImageSrc = null;
          pendingIdbKey = parsed.imageRef.slice(IDB_REF_PREFIX.length);
        } else {
          activeImageSrc = doc.cardGuid === DEFAULT_CARD_GUID ? DEFAULT_WORKSHEET_SVG : null;
        }
      }
    }
  } catch (_e) {
    storageCorrupt = true;
    activeImageSrc = null;
    statusNotice = "저장 데이터 손상 (E_CORRUPT_OCCLUSION)";
  }

  function _scanImageForAutoMaskBoxes() {
    try {
      const snap = printStore.getSnapshot();
      const doc = snap.occlusionDoc;
      if (!snap.imageLoaded || !el.occImage || !el.occImage.complete || el.occImage.naturalWidth <= 0) {
        return [];
      }
      if (window.BrainDeckOcrBridge && typeof window.BrainDeckOcrBridge.detectBoxes === "function") {
        const bridged = window.BrainDeckOcrBridge.detectBoxes(el.occImage, doc);
        return Array.isArray(bridged) ? bridged : [];
      }
      const gridW = 160;
      const gridH = 100;
      const canvas = document.createElement("canvas");
      canvas.width = gridW;
      canvas.height = gridH;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return [];
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, gridW, gridH);
      ctx.drawImage(el.occImage, 0, 0, gridW, gridH);
      const pixels = ctx.getImageData(0, 0, gridW, gridH).data;
      const luma = new Uint8Array(gridW * gridH);
      for (let i = 0; i < gridW * gridH; i += 1) {
        const p = i * 4;
        luma[i] = Math.round(0.299 * pixels[p] + 0.587 * pixels[p + 1] + 0.114 * pixels[p + 2]);
      }
      return ImageOcc.detectInkRegionsFromLumaGrid(luma, gridW, gridH, doc.imageWidth, doc.imageHeight);
    } catch (_err) {
      return [];
    }
  }

  function loadOcclusionImageSource(srcUrl, imageRelPath, expectedSeq) {
    if (!el.occImage) return;
    if (typeof expectedSeq === "number" && expectedSeq !== uploadSeq) return;
    const reqSeq = typeof expectedSeq === "number" ? expectedSeq : (uploadSeq += 1);
    pendingImageReset = { seq: reqSeq, relPath: String(imageRelPath || "user_upload.png"), src: String(srcUrl || "") };
    manualFallbackNotice = false;
    statusNotice = "";
    reviewCursor = 0;
    printStore.setImageLoaded(false);
    renderPrintStudio();
    el.occImage.src = pendingImageReset.src;
  }

  function _writeBundleSync(bundle) {
    try {
      window.localStorage.setItem(OCC_BUNDLE_KEY, JSON.stringify(bundle));
      return true;
    } catch (_e) {
      return false;
    }
  }

  function _persistOcc() {
    if (storageCorrupt) return false;
    if (restoreInFlight) {
      deferredPersist = true;
      return true;
    }
    const mySeq = (persistSeq += 1);
    const src = activeImageSrc || "";
    const docJson = printStore.serializeOcclusion();
    const offload = Boolean(BlobStore && BlobStore.isSupported() && src.length > BlobStore.INLINE_THRESHOLD);
    if (!offload) {
      const ok = _writeBundleSync({ docJson, imageSrc: src });
      if (!ok) {
        statusNotice = "저장 실패 (스토리지 용량/권한 확인)";
        return false;
      }
      if (activeIdbKey && BlobStore) {
        const staleKey = activeIdbKey;
        activeIdbKey = null;
        Promise.resolve().then(() => BlobStore.deleteImage(staleKey)).catch(() => {});
      }
      return true;
    }
    const nextKey = `${OCC_BLOB_KEY}:${Date.now()}_${mySeq}`;
    Promise.resolve()
      .then(() => BlobStore.putImage(nextKey, src))
      .catch(() => false)
      .then((idbOk) => {
        if (mySeq !== persistSeq || storageCorrupt) {
          if (idbOk) Promise.resolve().then(() => BlobStore.deleteImage(nextKey)).catch(() => {});
          return;
        }
        if (idbOk) {
          if (_writeBundleSync({ docJson, imageRef: IDB_REF_PREFIX + nextKey })) {
            const prevKey = activeIdbKey;
            activeIdbKey = nextKey;
            if (prevKey && prevKey !== nextKey) {
              Promise.resolve().then(() => BlobStore.deleteImage(prevKey)).catch(() => {});
            }
            return;
          }
          Promise.resolve().then(() => BlobStore.deleteImage(nextKey)).catch(() => {});
        }
        if (_writeBundleSync({ docJson, imageSrc: src })) return;
        _writeBundleSync({ docJson });
        statusNotice = "이미지 오프라인 캐시 저장 실패 — 다시 첨부 필요";
        renderPrintStudio();
      });
    return true;
  }

  if (el.occImage) {
    el.occImage.addEventListener("load", () => {
      if (pendingImageReset !== null) {
        const asset = pendingImageReset;
        pendingImageReset = null;
        if (asset.seq !== uploadSeq) return;
        restoreInFlight = false;
        deferredPersist = false;
        const w = el.occImage.naturalWidth || 800;
        const h = el.occImage.naturalHeight || 500;
        storageCorrupt = false;
        activeImageSrc = asset.src;
        printStore.loadOcclusionImage(w, h, asset.relPath);
        _persistOcc();
      } else if (!storageCorrupt && activeImageSrc) {
        printStore.setImageLoaded(true);
      }
      renderPrintStudio();
    });
    el.occImage.addEventListener("error", () => {
      pendingImageReset = null;
      printStore.setImageLoaded(false);
      renderPrintStudio();
    });
    if (!storageCorrupt && activeImageSrc) {
      el.occImage.src = activeImageSrc;
    } else if (!storageCorrupt && pendingIdbKey && BlobStore) {
      const restoreKey = pendingIdbKey;
      const restoreUploadSeq = uploadSeq;
      restoreInFlight = true;
      Promise.resolve()
        .then(() => BlobStore.getImage(restoreKey))
        .catch(() => null)
        .then((dataUrl) => {
          restoreInFlight = false;
          if (uploadSeq !== restoreUploadSeq || pendingImageReset !== null || storageCorrupt) return;
          if (dataUrl && SAFE_IMG_SRC_RE.test(dataUrl)) {
            activeIdbKey = restoreKey;
            activeImageSrc = dataUrl;
            el.occImage.src = dataUrl;
          } else {
            printStore.setImageLoaded(false);
            statusNotice = "이미지 복원 실패 — 다시 첨부 필요";
            renderPrintStudio();
          }
          if (deferredPersist) {
            deferredPersist = false;
            _persistOcc();
          }
        });
    } else {
      printStore.setImageLoaded(false);
    }
  } else {
    printStore.setImageLoaded(false);
  }

  if (el.occFileInput) {
    el.occFileInput.addEventListener("change", () => {
      const file = el.occFileInput.files && el.occFileInput.files[0];
      if (!file) return;
      const mySeq = (uploadSeq += 1);
      const reader = new FileReader();
      reader.onload = () => {
        if (mySeq !== uploadSeq) return;
        if (typeof reader.result === "string") loadOcclusionImageSource(reader.result, file.name, mySeq);
      };
      reader.readAsDataURL(file);
    });
  }

  function renderPrintStudio() {
    const snap = printStore.getSnapshot();
    const rs = snap.renderState;

    if (el.occZoomLabel) el.occZoomLabel.textContent = `${snap.zoom.toFixed(1)}x`;
    if (el.occStage) {
      const vp = el.occStage.parentElement;
      const availW = vp && vp.clientWidth > 24 ? vp.clientWidth - 24 : 800;
      const fitScale = Math.min(1, Math.max(0.35, availW / 800));
      el.occStage.style.transform = `scale(${snap.zoom * fitScale})`;
    }
    if (el.occFrame) {
      el.occFrame.style.aspectRatio = rs.aspectRatio;
    }

    if (!rs.showImage) {
      el.occFailBanner.hidden = false;
      el.occFailBanner.textContent = `이미지 표시 불가 (${rs.failClosedReason})`;
      el.occFrame.hidden = true;
    } else {
      el.occFailBanner.hidden = true;
      el.occFrame.hidden = false;
      el.occSvg.setAttribute("viewBox", rs.viewBox);
      el.occSvg.innerHTML = "";
      rs.overlays.forEach((ov) => {
        const rect = document.createElementNS(SVG_NS, "rect");
        rect.setAttribute("x", String(ov.x));
        rect.setAttribute("y", String(ov.y));
        rect.setAttribute("width", String(ov.w));
        rect.setAttribute("height", String(ov.h));
        rect.setAttribute("data-mask-id", ov.maskId);
        rect.setAttribute("data-draft", ov.isDraft ? "true" : "false");
        rect.setAttribute("data-revealed", ov.isRevealed ? "true" : "false");
        rect.setAttribute("aria-label", ov.ariaLabel);
        rect.setAttribute("class", ov.isRevealed ? "v2-occ-rect revealed" : ov.isDraft ? "v2-occ-rect draft" : "v2-occ-rect");
        rect.addEventListener("click", () => {
          printStore.toggleMask(ov.maskId);
          _persistOcc();
          renderPrintStudio();
        });
        el.occSvg.appendChild(rect);
      });
    }

    if (el.occStats) {
      const parts = [`확정 마스크 ${snap.committedMaskCount} · 초안 ${snap.draftMaskCount}`];
      if (manualFallbackNotice) parts.push("수동 드래그 전환");
      if (statusNotice) parts.push(statusNotice);
      el.occStats.textContent = parts.join(" · ");
    }

    if (snap.lastParseSummary) {
      if (snap.lastParseSummary.ok) {
        el.tableStatus.textContent = `${snap.lastParseSummary.format.toUpperCase()} · ${snap.lastParseSummary.cardCount}카드 준비`;
        el.tablePreview.innerHTML = "";
        snap.importedCards.slice(0, 6).forEach((c) => {
          const li = document.createElement("li");
          li.textContent = `${c.front} — ${c.back}`;
          el.tablePreview.appendChild(li);
        });
      } else {
        el.tablePreview.innerHTML = "";
        el.tableStatus.textContent = `파싱 오류 (${snap.lastParseSummary.error_code})`;
      }
    }
  }

  // Invariant I6: Real manual pointer drag-to-draw handler on `#v2-occ-svg` (works at any zoom 0.5x~4.0x).
  let dragOrigin = null;
  if (el.occSvg && el.occFrame) {
    el.occSvg.addEventListener("pointerdown", (ev) => {
      if (ev.target !== el.occSvg) return;
      const frameRect = el.occFrame.getBoundingClientRect();
      if (frameRect.width <= 0 || frameRect.height <= 0) return;
      dragOrigin = {
        nx: ((ev.clientX - frameRect.left) / frameRect.width) * ImageOcc.QUAD_SCALE,
        ny: ((ev.clientY - frameRect.top) / frameRect.height) * ImageOcc.QUAD_SCALE,
      };
    });
    el.occSvg.addEventListener("pointerup", (ev) => {
      if (!dragOrigin) return;
      const start = dragOrigin;
      dragOrigin = null;
      const frameRect = el.occFrame.getBoundingClientRect();
      if (frameRect.width <= 0 || frameRect.height <= 0) return;
      const ex = ((ev.clientX - frameRect.left) / frameRect.width) * ImageOcc.QUAD_SCALE;
      const ey = ((ev.clientY - frameRect.top) / frameRect.height) * ImageOcc.QUAD_SCALE;
      const quad = {
        x: Math.round(Math.max(0, Math.min(start.nx, ex))),
        y: Math.round(Math.max(0, Math.min(start.ny, ey))),
        w: Math.round(Math.abs(ex - start.nx)),
        h: Math.round(Math.abs(ey - start.ny)),
      };
      const added = printStore.addMask(quad, { isDraft: false, clampOverflow: true });
      if (added.ok) {
        manualFallbackNotice = false;
        _persistOcc();
        renderPrintStudio();
      }
    });
  }

  el.btnParseTable.addEventListener("click", () => {
    printStore.importTableDraft(el.tableInput.value, {});
    renderPrintStudio();
  });

  el.occZoomInput.addEventListener("input", () => {
    printStore.setZoom(Number(el.occZoomInput.value));
    renderPrintStudio();
  });

  el.btnAddSampleMasks.addEventListener("click", () => {
    printStore.addMask({ x: 10000, y: 15000, w: 30000, h: 12000 }, { isDraft: false });
    printStore.addMask({ x: 55000, y: 15000, w: 30000, h: 12000 }, { isDraft: false });
    printStore.addMask({ x: 10000, y: 40000, w: 35000, h: 12000 }, { isDraft: false });
    _persistOcc();
    renderPrintStudio();
  });

  el.btnAutoMask.addEventListener("click", () => {
    const detectedBoxes = _scanImageForAutoMaskBoxes();
    const res = printStore.runAutoMaskDrafts(detectedBoxes);
    manualFallbackNotice = Boolean(res && res.fallbackToManualDraw);
    _persistOcc();
    renderPrintStudio();
  });

  el.btnConfirmDrafts.addEventListener("click", () => {
    printStore.confirmDrafts();
    _persistOcc();
    renderPrintStudio();
  });

  el.btnGradeMask.addEventListener("click", () => {
    const snap = printStore.getSnapshot();
    const committed = snap.occlusionDoc.masks.filter((m) => !m.isDraft && m.deletedAtEpochSec === null);
    if (committed.length === 0) {
      statusNotice = "평가 오류 (E_MASK_NOT_COMMITTED)";
      renderPrintStudio();
      return;
    }
    const target = committed[reviewCursor % committed.length];
    const rating = Number(el.btnGradeMask.dataset.rating || 3);
    const res = printStore.gradeOcclusionMask(target.maskId, rating);
    if (!res.ok) {
      statusNotice = `평가 오류 (${res.error_code})`;
    } else {
      statusNotice = `${target.maskId} 평가 완료`;
      reviewCursor = (reviewCursor + 1) % committed.length;
      _persistOcc();
    }
    renderPrintStudio();
  });

  if (window.__braindeck) {
    window.__braindeck.printStore = printStore;
    window.__braindeck.renderPrintStudio = renderPrintStudio;
    window.__braindeck.loadOcclusionImageSource = loadOcclusionImageSource;
    window.__braindeck.getActiveOcclusionImageSrc = () => activeImageSrc;
    window.__braindeck.diag = {
      ...window.__braindeck.diag,
      print: "ok",
      occlusion: "ok",
    };
    if (typeof window.__braindeck.onRender === "function") {
      window.__braindeck.onRender(() => { const p = document.getElementById("v2-print-studio"); if (p && !p.hidden) renderPrintStudio(); });
    }
    window.addEventListener("resize", () => { const p = document.getElementById("v2-print-studio"); if (p && !p.hidden) renderPrintStudio(); });
  }

  renderPrintStudio();
})();

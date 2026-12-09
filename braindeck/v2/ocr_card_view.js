/* BrainDeck V2.4 — Thin On-Device OCR Card Extractor View Binder (<= 450 LOC).
 * Connects Android Google ML Kit Korean OCR (`BrainDeckV2NativeBridge.scanImageOcr`)
 * and Web/OTA text-paste extraction to pure `BrainDeckV2OcrCardVM`.
 */
(function () {
  "use strict";

  const mount = window.BrainDeckV2MountView;
  const OcrVM = window.BrainDeckV2OcrCardVM;
  if (typeof mount !== "function" || !OcrVM) return;

  mount((bd) => {
  const store = bd.store;
  const el = {
    btnScanPhoto: document.getElementById("v2-btn-ocr-scan-photo"),
    rawInput: document.getElementById("v2-ocr-raw-text"),
    btnExtract: document.getElementById("v2-btn-ocr-extract"),
    btnSaveDeck: document.getElementById("v2-btn-ocr-save-deck"),
    status: document.getElementById("v2-ocr-status"),
    previewList: document.getElementById("v2-ocr-preview-list"),
  };

  let extractedCards = [];

  function _bridge() {
    return window.BrainDeckV2NativeBridge || null;
  }

  function _setStatus(msg) {
    if (el.status) el.status.textContent = msg;
  }

  function _renderPreview() {
    if (!el.previewList) return;
    el.previewList.innerHTML = "";
    extractedCards.slice(0, 15).forEach((card, idx) => {
      const li = document.createElement("li");
      li.textContent = `${idx + 1}. ${card.front} → ${card.back}`;
      el.previewList.appendChild(li);
    });
    if (extractedCards.length > 15) {
      const more = document.createElement("li");
      more.textContent = `… 외 ${extractedCards.length - 15}장`;
      el.previewList.appendChild(more);
    }
    if (el.btnSaveDeck) {
      el.btnSaveDeck.disabled = extractedCards.length === 0;
    }
  }

  function _runExtract(linesOrText) {
    const res = OcrVM.extractCardsFromOcrLines(linesOrText, 60);
    if (!res.ok) {
      extractedCards = [];
      _renderPreview();
      _setStatus(
        res.error_code === "E_OCR_EMPTY_TEXT"
          ? "인식된 텍스트가 비어 있습니다."
          : `카드 쌍을 찾지 못했습니다 (줄 ${res.rawLineCount}건 — '단어 - 뜻' 또는 'Q./A.' 형식으로 정리해 주세요).`
      );
      return false;
    }
    extractedCards = res.cards;
    _renderPreview();
    _setStatus(`${res.cards.length}장 추출 완료 (무시 ${res.skippedCount}줄)`);
    return true;
  }

  if (el.btnScanPhoto) {
    const bridge = _bridge();
    const hasNativeOcr = Boolean(bridge && typeof bridge.hasNativeOcr === "function" && bridge.hasNativeOcr());
    if (!hasNativeOcr) {
      el.btnScanPhoto.title = "Android 앱 v2.4.0+에서 사진 온디바이스 한국어 OCR을 지원합니다";
    }
    el.btnScanPhoto.addEventListener("click", () => {
      const b = _bridge();
      if (!b || typeof b.hasNativeOcr !== "function" || !b.hasNativeOcr()) {
        _setStatus("웹·구버전 셸에서는 아래 입력창에 텍스트를 붙여넣어 추출해 주세요.");
        if (el.rawInput) el.rawInput.focus();
        return;
      }
      _setStatus("온디바이스 ML Kit OCR 인식 중…");
      b.scanImageOcr().then((res) => {
        if (!res || res.canceled) {
          _setStatus("사진 선택을 취소했습니다.");
          return;
        }
        if (!res.ok) {
          _setStatus(`OCR 인식 실패 (${res.error || "E_OCR_FAILED"})`);
          return;
        }
        const lines = Array.isArray(res.lines) ? res.lines : [];
        const rawText = typeof res.rawText === "string" && res.rawText.trim()
          ? res.rawText
          : lines.join("\n");
        if (el.rawInput) el.rawInput.value = rawText;
        _runExtract(lines.length > 0 ? lines : rawText);
      });
    });
  }

  if (el.btnExtract) {
    el.btnExtract.addEventListener("click", () => {
      _runExtract(el.rawInput ? el.rawInput.value : "");
    });
  }

  if (el.btnSaveDeck) {
    el.btnSaveDeck.disabled = true;
    el.btnSaveDeck.addEventListener("click", () => {
      const built = OcrVM.buildDeckFromOcrCards(`사진 OCR 덱 (${extractedCards.length}장)`, extractedCards, Date.now());
      if (!built.ok) {
        bd.showStatus("먼저 사진 스캔 또는 텍스트 추출로 카드를 생성해 주세요.", true);
        return;
      }
      store.dispatch({ type: "DECK/UPSERT", deck: built.deck, activate: true });
      const snap = store.getSnapshot();
      const targetRoute = snap.mode === "kids"
        ? "/kids/review"
        : snap.mode === "pro"
          ? "/pro/review"
          : "/student/review";
      store.dispatch({ type: "NAV/GO", route: targetRoute, entryKind: "nav" });
      bd.persistState();
      bd.showStatus(`OCR 카드 ${built.deck.cards.length}장을 새 덱에 저장하고 학습을 시작합니다!`, false);
      bd.render();
    });
  }
  });
})();

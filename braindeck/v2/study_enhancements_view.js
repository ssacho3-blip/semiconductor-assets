/* BrainDeck V2 — Study Arena Enhancements View Binder.
 * Wires: Audio TTS, Hanja Handwriting Canvas Pad, Cloze {{c1::...}} Tap-to-Peek,
 * Pro Free-Recall Typing, 7-Color Flags, Mobile Swipe Grading, and Print Track B Deck Save.
 */
(function () {
  "use strict";

  const mount = window.BrainDeckV2MountView;
  const SI = window.BrainDeckV2StudyInteractions;
  if (typeof mount !== "function" || !SI) return;

  mount((bd) => {
  const store = bd.store;
  const el = {
    arena: document.getElementById("v2-arena-section"),
    cardFront: document.getElementById("v2-card-front"),
    cardHint: document.getElementById("v2-card-hint"),
    answerDetails: document.getElementById("v2-answer-details"),
    btnHintToggle: document.getElementById("v2-btn-hint-toggle"),
    btnSpeak: document.getElementById("v2-btn-speak"),
    btnTogglePad: document.getElementById("v2-btn-toggle-pad"),
    padWrap: document.getElementById("v2-handwriting-wrap"),
    padCanvas: document.getElementById("v2-handwriting-canvas"),
    btnClearPad: document.getElementById("v2-btn-clear-pad"),
    typingRow: document.getElementById("v2-pro-typing-row"),
    typingInput: document.getElementById("v2-pro-typing-input"),
    btnCheckTyping: document.getElementById("v2-btn-check-typing"),
    typingFeedback: document.getElementById("v2-pro-typing-feedback"),
    flagRow: document.getElementById("v2-flag-row"),
    swipeHint: document.getElementById("v2-swipe-hint"),
    btnSaveOccDeck: document.getElementById("v2-btn-save-occ-deck"),
  };

  let lastCardGuid = null;
  let padOpen = false;
  let hintLevel = 0;
  let lastSuggestedRating = 0;
  let occRenderSeq = 0;
  let drawing = false;
  let swipeStartX = null;
  let swipeStartY = null;
  const SVG_NS = "http://www.w3.org/2000/svg";

  function _renderArenaOcclusion(card, answerRevealed) {
    let wrap = document.getElementById("v2-arena-occlusion-wrap");
    const occ = card && card.occlusion && typeof card.occlusion === "object" ? card.occlusion : null;
    if (!occ || !Array.isArray(occ.masks) || occ.masks.length === 0) {
      if (wrap) wrap.hidden = true;
      return;
    }
    if (!wrap && el.cardFront && el.cardFront.parentNode) {
      wrap = document.createElement("div");
      wrap.id = "v2-arena-occlusion-wrap";
      wrap.className = "v2-occ-stage";
      el.cardFront.insertAdjacentElement("afterend", wrap);
    }
    if (!wrap) return;
    wrap.hidden = false;
    wrap.innerHTML = "";
    const img = document.createElement("img");
    img.className = "v2-occ-img";
    img.alt = "프린트 가림막 카드 이미지";
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("class", "v2-occ-svg");
    svg.setAttribute("viewBox", "0 0 100000 100000");
    svg.setAttribute("preserveAspectRatio", "none");
    occ.masks.forEach((m) => {
      const isTarget = m.id === occ.targetMaskId;
      if (isTarget && answerRevealed) return;
      const rect = document.createElementNS(SVG_NS, "rect");
      rect.setAttribute("x", String(Number(m.x) || 0));
      rect.setAttribute("y", String(Number(m.y) || 0));
      rect.setAttribute("width", String(Number(m.w) || 12000));
      rect.setAttribute("height", String(Number(m.h) || 6000));
      rect.setAttribute("fill", isTarget ? "rgba(220,38,38,0.88)" : "rgba(15,23,42,0.82)");
      rect.setAttribute("stroke", isTarget ? "#fef08a" : "#94a3b8");
      rect.setAttribute("stroke-width", isTarget ? "450" : "250");
      if (isTarget) rect.setAttribute("data-target", "true");
      svg.appendChild(rect);
    });
    wrap.appendChild(img);
    wrap.appendChild(svg);
    const seq = (occRenderSeq += 1);
    const BS = window.BrainDeckV2BlobStore;
    if (occ.imageSrc && /^data:image\//i.test(occ.imageSrc)) {
      img.src = occ.imageSrc;
    } else if (occ.imageBlobKey && BS && typeof BS.getImage === "function") {
      BS.getImage(occ.imageBlobKey).then((dataUrl) => {
        if (seq === occRenderSeq && dataUrl && /^data:image\//i.test(dataUrl)) img.src = dataUrl;
      });
    }
  }

  function _clearCanvas() {
    if (!el.padCanvas) return;
    const ctx = el.padCanvas.getContext("2d");
    if (ctx) ctx.clearRect(0, 0, el.padCanvas.width, el.padCanvas.height);
  }

  function _setupCanvas() {
    if (!el.padCanvas) return;
    const ctx = el.padCanvas.getContext("2d");
    if (!ctx) return;

    function _pt(ev) {
      const rect = el.padCanvas.getBoundingClientRect();
      const sx = rect.width > 0 ? el.padCanvas.width / rect.width : 1;
      const sy = rect.height > 0 ? el.padCanvas.height / rect.height : 1;
      return { x: (ev.clientX - rect.left) * sx, y: (ev.clientY - rect.top) * sy };
    }

    el.padCanvas.addEventListener("pointerdown", (ev) => {
      drawing = true;
      el.padCanvas.setPointerCapture(ev.pointerId);
      const p = _pt(ev);
      ctx.strokeStyle = "#1c1b18";
      ctx.lineWidth = 4;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
    });
    el.padCanvas.addEventListener("pointermove", (ev) => {
      if (!drawing) return;
      const p = _pt(ev);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
    });
    const endDraw = () => { drawing = false; };
    el.padCanvas.addEventListener("pointerup", endDraw);
    el.padCanvas.addEventListener("pointercancel", endDraw);
  }

  function _renderClozeFront(card, revealed) {
    if (!el.cardFront || !card) return;
    const parsed = SI.parseClozeText(card.front);
    if (!parsed.hasCloze) return;
    el.cardFront.textContent = "";
    parsed.tokens.forEach((tok) => {
      if (tok.type === "text") {
        el.cardFront.appendChild(document.createTextNode(tok.value));
      } else {
        const pill = document.createElement("button");
        pill.type = "button";
        pill.className = "v2-cloze-chip";
        const showAns = Boolean(revealed);
        pill.dataset.revealed = showAns ? "true" : "false";
        pill.textContent = showAns ? tok.answer : (tok.hint ? `[${tok.hint}]` : "[빈칸 탭]");
        pill.addEventListener("click", () => {
          const cur = pill.dataset.revealed === "true";
          pill.dataset.revealed = cur ? "false" : "true";
          pill.textContent = cur ? (tok.hint ? `[${tok.hint}]` : "[빈칸 탭]") : tok.answer;
        });
        el.cardFront.appendChild(pill);
      }
    });
  }

  function _renderFlags(snap) {
    if (!el.flagRow) return;
    const showFlags = snap.mode === "pro" && Boolean(snap.currentCard);
    el.flagRow.hidden = !showFlags;
    if (!showFlags) return;
    const currentFlag = Number.isInteger(snap.currentCard.flag) ? snap.currentCard.flag : 0;
    el.flagRow.innerHTML = "";
    SI.CARD_FLAGS.forEach((f) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = `v2-flag-dot v2-flag-${f.token}`;
      b.setAttribute("aria-label", `플래그 ${f.name}`);
      b.setAttribute("aria-pressed", f.id === currentFlag ? "true" : "false");
      b.title = f.name;
      b.textContent = f.id === 0 ? "×" : String(f.id);
      b.addEventListener("click", () => {
        store.dispatch({ type: "CARD/SET_FLAG", flag: f.id });
        bd.persistState();
        bd.render();
      });
      el.flagRow.appendChild(b);
    });
  }

  function _readPrefs() {
    try {
      const raw = window.localStorage.getItem("bd_v2_study_prefs");
      return raw ? JSON.parse(raw) : { dailyGoal: 20, studyStyle: "auto", autoTts: false };
    } catch (_e) {
      return { dailyGoal: 20, studyStyle: "auto", autoTts: false };
    }
  }

  function _speakCurrent(card, mode) {
    if (!card) return false;
    const cleanText = card.front.replace(/\{\{c\d+::((?:(?!::|\}\}).)+)(?:::[^}]+?)?\}\}/g, "$1");
    const lang = SI.detectSpeechLang(cleanText);
    const rate = mode === "kids" ? 0.9 : 1.0;
    const bridge = window.BrainDeckV2NativeBridge;
    if (bridge && typeof bridge.speak === "function") {
      return bridge.speak(cleanText, lang, rate);
    }
    if (typeof window.speechSynthesis === "undefined" || typeof window.SpeechSynthesisUtterance === "undefined") return false;
    const utt = new window.SpeechSynthesisUtterance(cleanText);
    utt.lang = lang;
    utt.rate = rate;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utt);
    return true;
  }

  function _renderEnhancements(snap) {
    const card = snap.currentCard;
    const prefs = _readPrefs();
    const guid = card ? card.cardGuid : null;
    if (guid !== lastCardGuid) {
      lastCardGuid = guid;
      hintLevel = 0;
      lastSuggestedRating = 0;
      bd.hintUsed = false;
      if (el.answerDetails) el.answerDetails.open = false;
      _clearCanvas();
      if (el.typingInput) el.typingInput.value = "";
      if (el.typingFeedback) el.typingFeedback.textContent = "";
      if (prefs.autoTts && card && el.arena && !el.arena.hidden) {
        _speakCurrent(card, snap.mode);
      }
    }
    const staticHint = card && card.hint ? String(card.hint).trim() : "";
    const canHint = Boolean(card && (staticHint || (card.back && String(card.back).trim())));
    if (el.cardHint) {
      if (canHint && hintLevel > 0) {
        const sHint = typeof SI.generateSocraticHint === "function"
          ? SI.generateSocraticHint(card.front, card.back, staticHint, hintLevel)
          : { text: staticHint };
        el.cardHint.textContent = sHint.text;
        el.cardHint.hidden = false;
      } else {
        el.cardHint.hidden = true;
      }
    }
    if (el.btnHintToggle) {
      el.btnHintToggle.hidden = !(canHint && !snap.answerRevealed);
      el.btnHintToggle.textContent = hintLevel === 0 ? "힌트 1단계" : hintLevel < 3 ? `힌트 ${hintLevel + 1}단계` : "힌트 숨기기";
      el.btnHintToggle.setAttribute("aria-pressed", hintLevel > 0 ? "true" : "false");
    }
    if (card) _renderClozeFront(card, snap.answerRevealed);
    _renderArenaOcclusion(card, snap.answerRevealed);
    if (el.padWrap) el.padWrap.hidden = !padOpen;
    if (el.typingRow) {
      const showTyping = prefs.studyStyle === "typing" || (prefs.studyStyle === "auto" && snap.mode === "pro");
      el.typingRow.hidden = !(showTyping && card && !snap.answerRevealed);
    }
    if (el.swipeHint) {
      el.swipeHint.hidden = !snap.answerRevealed;
    }
    _renderFlags(snap);
    _renderRatingIntervalPreviews(snap);
  }

  function _renderRatingIntervalPreviews(snap) {
    const row = document.getElementById("v2-rating-row");
    if (!row) return;
    row.querySelectorAll(".v2-rate-interval").forEach((n) => n.remove());
    const PreviewVM = window.BrainDeckV2FsrsPreviewVM;
    if (!PreviewVM || !snap || !snap.answerRevealed || !snap.currentCard || !snap.modeMeta) return;
    const seed = snap.currentCard.cardGuid || `idx_${snap.cardIndex}`;
    const previews = PreviewVM.computeRatingPreviews(
      snap.currentCard.memory,
      window.BrainDeckRustWasmCore,
      snap.modeMeta.ratingButtons,
      snap.allowFsrsWrite,
      Date.now(),
      snap.mode,
      new Date().getTimezoneOffset(),
      snap.resolvedPolicy || null,
      seed
    );
    row.querySelectorAll("button.v2-rate-btn").forEach((btn) => {
      if (lastSuggestedRating > 0 && Number(btn.dataset.rating) === lastSuggestedRating) {
        btn.dataset.recommended = "true";
      } else {
        delete btn.dataset.recommended;
      }
      const lbl = previews[btn.dataset.rating];
      if (lbl) {
        const tag = document.createElement("span");
        tag.className = "v2-rate-interval";
        tag.textContent = lbl;
        btn.appendChild(tag);
      }
    });
  }

  if (el.btnSpeak) {
    el.btnSpeak.addEventListener("click", () => {
      const snap = store.getSnapshot(Date.now());
      if (!snap.currentCard) return;
      if (!_speakCurrent(snap.currentCard, snap.mode)) {
        bd.showStatus("현재 브라우저에서 음성 발음(TTS)을 지원하지 않습니다.", true);
      }
    });
  }

  if (el.btnTogglePad) {
    el.btnTogglePad.addEventListener("click", () => {
      padOpen = !padOpen;
      if (el.padWrap) el.padWrap.hidden = !padOpen;
    });
  }
  if (el.btnClearPad) el.btnClearPad.addEventListener("click", _clearCanvas);

  function _submitTyping() {
    const snap = store.getSnapshot(Date.now());
    if (!snap.currentCard || !el.typingInput) return;
    const res = SI.evaluateTypingAnswer(el.typingInput.value, snap.currentCard.back, snap.currentCard.front);
    if (res.empty) {
      bd.showStatus("답안을 입력해 주세요.", true);
      return;
    }
    lastSuggestedRating = Number(res.suggestedRating) || 0;
    if (el.typingFeedback) {
      el.typingFeedback.textContent = res.feedback
        ? `${res.feedback} · 정답: ${res.targetAnswer}`
        : (res.match ? `정답입니다! (${res.targetAnswer})` : `다시 확인하세요 · 정답: ${res.targetAnswer}`);
      el.typingFeedback.dataset.tone = res.match ? "ok" : "error";
    }
    store.dispatch({ type: "STUDY/REVEAL_ANSWER" });
    bd.render();
  }
  if (el.btnCheckTyping) el.btnCheckTyping.addEventListener("click", _submitTyping);
  if (el.typingInput) {
    el.typingInput.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") { ev.preventDefault(); _submitTyping(); }
    });
  }

  if (el.arena) {
    el.arena.addEventListener("pointerdown", (ev) => {
      if (ev.target && ev.target.closest("canvas, input, textarea, select, button, details, summary")) return;
      swipeStartX = ev.clientX;
      swipeStartY = ev.clientY;
    });
    el.arena.addEventListener("pointerup", (ev) => {
      if (swipeStartX === null || swipeStartY === null) return;
      const dx = ev.clientX - swipeStartX;
      const dy = ev.clientY - swipeStartY;
      swipeStartX = null;
      swipeStartY = null;
      const verdict = SI.resolveSwipeVerdict(dx, dy, 72);
      if (!verdict) return;
      const snap = store.getSnapshot();
      if (!snap.answerRevealed) return;
      const res = typeof bd.gradeFromInput === "function"
        ? bd.gradeFromInput(verdict.rating, "swipe")
        : store.dispatch({ type: "STUDY/GRADE_CARD", rating: verdict.rating, source: "swipe" });
      if (res && res.ok && !res.allDueCompleted) bd.showStatus(`스와이프 채점: ${verdict.label}`, false);
      if (typeof bd.gradeFromInput !== "function") { bd.persistState(); bd.render(); }
    });
  }

  if (el.btnSaveOccDeck) {
    el.btnSaveOccDeck.addEventListener("click", () => {
      const pStore = bd.printStore;
      if (!pStore) return;
      const ps = pStore.getSnapshot();
      const ImageOcc = window.BrainDeckV2ImageOcclusion;
      const doc = ps && ps.occlusionDoc ? ps.occlusionDoc : null;
      let boxes = [];
      if (doc) {
        try {
          const committed = ImageOcc && typeof ImageOcc.getCommittedQueueMasks === "function"
            ? ImageOcc.getCommittedQueueMasks(doc) : null;
          boxes = Array.isArray(committed)
            ? committed
            : (Array.isArray(doc.masks) ? doc.masks.filter((m) => m && m.deletedAtEpochSec === null && !m.isDraft) : []);
        } catch (_e) {
          boxes = Array.isArray(doc.masks) ? doc.masks.filter((m) => m && m.deletedAtEpochSec === null && !m.isDraft) : [];
        }
      }
      if (!boxes || boxes.length === 0) {
        bd.showStatus("먼저 프린트 사진 위의 가림막 박스를 1개 이상 확정해 주세요.", true);
        return;
      }
      const deckTs = Date.now();
      const deckId = `print_occ_${deckTs}`;
      const rawImgSrc = typeof bd.getActiveOcclusionImageSrc === "function" ? String(bd.getActiveOcclusionImageSrc() || "") : "";
      const BS = window.BrainDeckV2BlobStore;
      const imageBlobKey = rawImgSrc ? `occ_deck_${deckId}` : "";
      const inlineSrc = rawImgSrc && (!BS || rawImgSrc.length <= BS.INLINE_THRESHOLD) ? rawImgSrc : "";
      const needsIdbCommit = Boolean(rawImgSrc && !inlineSrc);
      const commitImageStep = imageBlobKey && BS && typeof BS.putImage === "function"
        ? Promise.resolve().then(() => BS.putImage(imageBlobKey, rawImgSrc)).catch(() => false)
        : Promise.resolve(!needsIdbCommit);
      commitImageStep.then((imgOk) => {
        if (needsIdbCommit && !imgOk) { bd.showStatus("대용량 프린트 이미지 저장 실패(IDB). 덱 저장을 중단했습니다.", true); return; }
        const normMasks = boxes.map((b, j) => {
          const q = b.quad || b;
          return { id: String(b.maskId || `m_${j + 1}`), x: Number(q.x) || 0, y: Number(q.y) || 0, w: Number(q.w) || 12000, h: Number(q.h) || 6000, label: b.label || `영역 ${j + 1}` };
        });
        const allLabels = normMasks.map((m) => m.label);
        const cards = normMasks.map((m, idx) => {
          const ans = m.label;
          const choices = typeof SI.buildBalancedChoices === "function" ? SI.buildBalancedChoices(ans, allLabels, `occ_${deckTs}_${idx}_${ans}`, 4) : [ans];
          return {
            cardGuid: `occ_${deckTs}_${idx + 1}`, front: `프린트 이미지 가림막 #${idx + 1}`, back: ans, hint: `가려진 영역 #${idx + 1}`,
            choices, correctChoice: ans, occlusion: { imageBlobKey: imgOk ? imageBlobKey : "", imageSrc: inlineSrc, targetMaskId: m.id, masks: normMasks },
            memory: { state: "new", stability: 0, difficulty: 0, reps: 0, lapses: 0 },
          };
        });
        store.dispatch({
          type: "DECK/UPSERT",
          deck: { id: deckId, title: `프린트 가림막 덱 (${cards.length}장)`, category: "내 프린트", source: "print_occlusion", cards },
          activate: true,
        });
        const snap = store.getSnapshot();
        store.dispatch({ type: "NAV/GO", route: snap.mode === "student" ? "/student/review" : "/pro/review", entryKind: "nav" });
        bd.persistState();
        bd.showStatus(`이미지 가리기 ${cards.length}장을 내 덱으로 저장했습니다!`, false);
        bd.render();
      });
    });
  }

  if (el.btnHintToggle) {
    el.btnHintToggle.addEventListener("click", () => {
      hintLevel = (hintLevel + 1) % 4;
      if (hintLevel > 0) bd.hintUsed = true;
      _renderEnhancements(store.getSnapshot(Date.now()));
    });
  }
  document.addEventListener("keydown", (ev) => {
    if (ev.code !== "KeyH" && ev.key !== "h" && ev.key !== "H") return;
    const tag = ev.target && ev.target.tagName ? ev.target.tagName.toUpperCase() : "";
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (el.btnHintToggle && !el.btnHintToggle.hidden) { ev.preventDefault(); el.btnHintToggle.click(); }
  });

  _setupCanvas();
  bd.onRender((snap) => _renderEnhancements(snap));
  _renderEnhancements(store.getSnapshot());
  });
})();

/* BrainDeck V2 — Study Arena Enhancements View Binder.
 * Wires: Audio TTS, Hanja Handwriting Canvas Pad, Cloze {{c1::...}} Tap-to-Peek,
 * Pro Free-Recall Typing, 7-Color Flags, Mobile Swipe Grading, and Print Track B Deck Save.
 */
(function () {
  "use strict";

  const SI = window.BrainDeckV2StudyInteractions;
  const bd = window.__braindeck;
  if (!SI || !bd || !bd.store) return;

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
  let hintOpen = false;
  let drawing = false;
  let swipeStartX = null;
  let swipeStartY = null;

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
        store.setCurrentCardFlag(f.id);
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
      hintOpen = false;
      bd.hintUsed = false;
      if (el.answerDetails) el.answerDetails.open = false;
      _clearCanvas();
      if (el.typingInput) el.typingInput.value = "";
      if (el.typingFeedback) el.typingFeedback.textContent = "";
      if (prefs.autoTts && card && el.arena && !el.arena.hidden) {
        _speakCurrent(card, snap.mode);
      }
    }
    const hasHint = Boolean(el.cardHint && el.cardHint.textContent && el.cardHint.textContent.trim());
    if (el.cardHint) el.cardHint.hidden = !(hasHint && hintOpen);
    if (el.btnHintToggle) {
      el.btnHintToggle.hidden = !(hasHint && !snap.answerRevealed);
      el.btnHintToggle.textContent = hintOpen ? "힌트 숨기기" : "힌트 보기";
      el.btnHintToggle.setAttribute("aria-pressed", hintOpen ? "true" : "false");
    }
    if (card) _renderClozeFront(card, snap.answerRevealed);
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
    const previews = PreviewVM.computeRatingPreviews(
      snap.currentCard.memory,
      window.BrainDeckRustWasmCore,
      snap.modeMeta.ratingButtons,
      snap.allowFsrsWrite,
      Date.now(),
      snap.mode,
      new Date().getTimezoneOffset()
    );
    row.querySelectorAll("button.v2-rate-btn").forEach((btn) => {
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
    const res = SI.evaluateTypingAnswer(el.typingInput.value, snap.currentCard.back);
    if (res.empty) {
      bd.showStatus("답안을 입력해 주세요.", true);
      return;
    }
    if (el.typingFeedback) {
      el.typingFeedback.textContent = res.match
        ? `정답입니다! (${res.targetAnswer})`
        : `다시 확인하세요 · 정답: ${res.targetAnswer}`;
      el.typingFeedback.dataset.tone = res.match ? "ok" : "error";
    }
    store.revealAnswer();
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
      const snap = store.getSnapshot(Date.now());
      if (!snap.answerRevealed) return;
      const eff = window.BrainDeckV2CardPresenterVM ? window.BrainDeckV2CardPresenterVM.gradeWithHint(verdict.rating, Boolean(window.__braindeck && window.__braindeck.hintUsed)) : verdict.rating;
      store.gradeCurrentCard(eff, Date.now(), new Date().getTimezoneOffset());
      bd.persistState();
      bd.showStatus(`스와이프 채점: ${verdict.label}`, false);
      bd.render();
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
      const allLabels = boxes.map((x, j) => x.label || `영역 ${j + 1}`);
      const cards = boxes.map((b, idx) => {
        const ans = allLabels[idx];
        const choices = Array.from(new Set([ans, ...allLabels.filter((x) => x !== ans)])).slice(0, 4);
        const q = b.quad || b;
        const pctX = Math.round((Number(q.x) || 0) / 1000);
        const pctY = Math.round((Number(q.y) || 0) / 1000);
        return {
          cardGuid: `occ_${Date.now()}_${idx + 1}`,
          front: `프린트 가림막 #${idx + 1} · {{c1::${ans}::사진 가림막}}`,
          back: `${ans} (영역 ${pctX}%, ${pctY}%)`,
          hint: "이미지 가리기 변환 카드",
          choices,
          correctChoice: ans,
          memory: { state: "new", stability: 0, difficulty: 0, reps: 0, lapses: 0 },
        };
      });
      store.upsertDeck({
        id: `print_occ_${Date.now()}`,
        title: `프린트 가림막 덱 (${cards.length}장)`,
        category: "내 프린트",
        source: "print_occlusion",
        cards,
      }, true);
      const snap = store.getSnapshot(Date.now());
      store.navigate(snap.mode === "student" ? "/student/review" : "/pro/review", Date.now(), "nav");
      bd.persistState();
      bd.showStatus(`이미지 가리기 ${cards.length}장을 내 덱으로 저장했습니다!`, false);
      bd.render();
    });
  }

  if (el.btnHintToggle) {
    el.btnHintToggle.addEventListener("click", () => {
      hintOpen = !hintOpen;
      if (hintOpen) bd.hintUsed = true;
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
  _renderEnhancements(store.getSnapshot(Date.now()));
})();

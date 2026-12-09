/* BrainDeck V2.7 — Per-Deck Options, 3-Color Queue Counters, Undo & Leech Suspend Binder (<= 450 LOC). */
(function () {
  "use strict";

  const Srs = window.BrainDeckV2SrsScheduler;
  const bd = window.__braindeck;
  if (!Srs || !bd || !bd.store) return;

  const store = bd.store;
  const el = {
    queueBar: document.getElementById("v2-queue-counters"),
    btnUndo: document.getElementById("v2-btn-undo-grade"),
    leechAlert: document.getElementById("v2-leech-alert"),
    deckOptTitle: document.getElementById("v2-deck-opt-title"),
    deckOptNew: document.getElementById("v2-deck-opt-new-chips"),
    deckOptRev: document.getElementById("v2-deck-opt-rev-chips"),
    deckOptSteps: document.getElementById("v2-deck-opt-steps-chips"),
    deckOptRet: document.getElementById("v2-deck-opt-ret-chips"),
    deckGrid: document.getElementById("v2-deck-grid"),
  };

  function _readGlobalDailyGoal() {
    try { const p = JSON.parse(window.localStorage.getItem("bd_v2_study_prefs") || "{}"); return Number(p.dailyGoal) > 0 ? Number(p.dailyGoal) : 20; } catch (_e) { return 20; }
  }

  function _resolveDeckOptions(deck) {
    const fallback = { ...Srs.DEFAULT_DECK_OPTIONS, newCardsPerDay: _readGlobalDailyGoal() };
    return Srs.normalizeDeckOptions(deck && deck.options ? deck.options : {}, fallback);
  }

  function _renderChipRow(container, items, isMatch, onSelect) {
    if (!container) return;
    container.innerHTML = "";
    items.forEach((item) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "v2-chip-btn";
      b.textContent = item.label;
      b.setAttribute("aria-pressed", isMatch(item.value) ? "true" : "false");
      b.addEventListener("click", () => onSelect(item.value));
      container.appendChild(b);
    });
  }

  function _applyDeckOptPatch(deckId, patch, toastMsg) {
    if (typeof store.updateDeckOptions !== "function") return;
    store.updateDeckOptions(deckId, patch);
    if (typeof bd.syncQueue === "function") bd.syncQueue();
    bd.persistState();
    if (toastMsg) bd.showStatus(toastMsg, false);
    bd.render();
  }

  function _renderThreeColorBar(snap) {
    if (!el.queueBar) return;
    const deck = snap.decks.find((d) => d.id === snap.activeDeckId);
    const hide = !deck || !snap.allowFsrsWrite || snap.dailyQueueCompleted;
    el.queueBar.hidden = hide;
    if (hide) return;
    const opts = _resolveDeckOptions(deck);
    const bonus = typeof bd.getQueueOpts === "function" ? bd.getQueueOpts(deck.id) : {};
    const q3 = Srs.computeThreeColorQueue(deck.cards, snap.reviewHistory, Date.now(), new Date().getTimezoneOffset(), opts, deck.id, bonus);
    if (q3.isCompleted) { el.queueBar.hidden = true; return; }
    el.queueBar.innerHTML = "";
    const parts = [
      { cls: "v2-q-new", text: `새 ${q3.newRemaining}`, tip: "오늘 남은 새 카드" },
      { cls: "v2-q-learn", text: `재학습 ${q3.learningRemaining}`, tip: "단기 확인·재학습 카드" },
      { cls: "v2-q-rev", text: `복습 ${q3.reviewRemaining}`, tip: "오늘 기한 도래 복습 카드" },
    ];
    parts.forEach((p) => {
      const sp = document.createElement("span");
      sp.className = `v2-q-pill ${p.cls}`;
      sp.textContent = p.text;
      sp.title = p.tip;
      el.queueBar.appendChild(sp);
    });
  }

  function _renderUndoAndLeech(snap) {
    if (el.btnUndo) {
      el.btnUndo.hidden = !snap.canUndo;
    }
    if (!el.leechAlert) return;
    const deck = snap.decks.find((d) => d.id === snap.activeDeckId);
    const card = snap.currentCard;
    if (!deck || !card || snap.dailyQueueCompleted || !snap.allowFsrsWrite) {
      el.leechAlert.hidden = true;
      return;
    }
    const opts = _resolveDeckOptions(deck);
    const leech = Srs.evaluateCardLeech(card, opts.leechThreshold);
    el.leechAlert.hidden = !leech.isLeech;
    if (!leech.isLeech) return;
    el.leechAlert.innerHTML = "";
    const msg = document.createElement("span");
    msg.className = "v2-mono-meta";
    msg.textContent = leech.message;
    const btnSus = document.createElement("button");
    btnSus.type = "button";
    btnSus.id = "v2-btn-suspend-card";
    btnSus.className = "v2-btn-quiet v2-btn-danger";
    btnSus.textContent = "이 카드 일시 보류";
    btnSus.addEventListener("click", () => {
      if (typeof store.setCardSuspended !== "function") return;
      store.setCardSuspended(card.cardGuid, true);
      if (typeof bd.syncQueue === "function") bd.syncQueue();
      bd.persistState();
      bd.showStatus("반복 오답 카드를 일시 보류했습니다. [학습 초기화]로 언제든 복구할 수 있습니다.", false);
      bd.render();
    });
    el.leechAlert.append(msg, btnSus);
  }

  function _renderDeckOptionsPanel(snap) {
    const deck = snap.decks.find((d) => d.id === snap.activeDeckId);
    if (!deck || !el.deckOptNew) return;
    const opts = _resolveDeckOptions(deck);
    if (el.deckOptTitle) el.deckOptTitle.textContent = `현재 덱 전용 설정 · ${deck.title}`;
    _renderChipRow(
      el.deckOptNew,
      [10, 20, 30, 50].map((n) => ({ value: n, label: `${n}장` })),
      (v) => opts.newCardsPerDay === v,
      (v) => _applyDeckOptPatch(deck.id, { newCardsPerDay: v }, `"${deck.title}" 하루 새 카드 한도를 ${v}장으로 설정했습니다.`)
    );
    _renderChipRow(
      el.deckOptRev,
      [100, 200, 500].map((n) => ({ value: n, label: `${n}장` })),
      (v) => opts.maxReviewsPerDay === v,
      (v) => _applyDeckOptPatch(deck.id, { maxReviewsPerDay: v }, `"${deck.title}" 하루 최대 복습을 ${v}장으로 설정했습니다.`)
    );
    const stepKey = JSON.stringify(opts.learningStepsMin || []);
    _renderChipRow(
      el.deckOptSteps,
      [
        { value: [1, 10], label: "1분→10분 (표준)" },
        { value: [10], label: "10분 (빠름)" },
        { value: [], label: "즉시 졸업" },
      ],
      (v) => JSON.stringify(v) === stepKey,
      (v) => _applyDeckOptPatch(deck.id, { learningStepsMin: v }, `"${deck.title}" 학습 단계를 변경했습니다.`)
    );
    _renderChipRow(
      el.deckOptRet,
      [
        { value: null, label: "모드 기본" },
        { value: 0.85, label: "85%" },
        { value: 0.90, label: "90%" },
        { value: 0.94, label: "94%" },
      ],
      (v) => opts.desiredRetention === v,
      (v) => _applyDeckOptPatch(deck.id, { desiredRetention: v }, `"${deck.title}" 목표 기억률을 변경했습니다.`)
    );
  }

  function _decorateDeckGridCounts(snap) {
    if (!el.deckGrid) return;
    const cards = el.deckGrid.querySelectorAll(".v2-deck-card");
    const tzMin = new Date().getTimezoneOffset();
    const nowMs = Date.now();
    const visibleDecks = snap.decks.filter((d) => d && d.source !== "weak_focus");
    cards.forEach((node, idx) => {
      const deck = visibleDecks[idx];
      if (!deck) return;
      const prev = node.querySelector(".v2-deck-q3");
      if (prev) prev.remove();
      const opts = _resolveDeckOptions(deck);
      const q3 = Srs.computeThreeColorQueue(deck.cards, snap.reviewHistory, nowMs, tzMin, opts, deck.id, {});
      const row = document.createElement("div");
      row.className = "v2-deck-q3";
      const susTxt = q3.suspendedCount > 0 ? ` · 보류 ${q3.suspendedCount}` : "";
      row.innerHTML = `<span class="v2-q-pill v2-q-new">새 ${q3.newRemaining}</span><span class="v2-q-pill v2-q-learn">재학습 ${q3.learningRemaining}</span><span class="v2-q-pill v2-q-rev">복습 ${q3.reviewRemaining}</span>${susTxt ? `<span class="v2-mono-meta">${susTxt}</span>` : ""}`;
      const btn = node.querySelector("button");
      if (btn) node.insertBefore(row, btn);
      else node.appendChild(row);
    });
  }

  function _triggerUndo() {
    if (typeof store.undoLastGrade !== "function") return;
    const res = store.undoLastGrade();
    if (!res || !res.ok) return;
    bd.persistState();
    bd.showStatus("방금 평가를 실행 취소했습니다.", false);
    bd.render();
  }

  if (el.btnUndo) el.btnUndo.addEventListener("click", _triggerUndo);
  document.addEventListener("keydown", (ev) => {
    if (ev.isComposing) return;
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "z" && !ev.shiftKey) {
      if (ev.target && (["INPUT", "TEXTAREA", "SELECT"].includes(ev.target.tagName) || ev.target.isContentEditable)) return;
      const snap = store.getSnapshot(Date.now());
      if (snap.canUndo) { ev.preventDefault(); _triggerUndo(); }
    }
  });

  bd.onRender((snap) => {
    _renderThreeColorBar(snap);
    _renderUndoAndLeech(snap);
    _renderDeckOptionsPanel(snap);
    _decorateDeckGridCounts(snap);
  });

  const initSnap = store.getSnapshot(Date.now());
  _renderThreeColorBar(initSnap);
  _renderUndoAndLeech(initSnap);
  _renderDeckOptionsPanel(initSnap);
  _decorateDeckGridCounts(initSnap);
})();

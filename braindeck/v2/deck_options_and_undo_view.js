/* BrainDeck V2.8 — Per-Deck Sparse Overrides, 3-Color Queue Counters, Undo & Leech Suspend Binder. */
(function () {
  "use strict";

  const mount = window.BrainDeckV2MountView;
  const Srs = window.BrainDeckV2SrsScheduler;
  const StudyPolicy = window.BrainDeckV2StudyPolicy;
  if (typeof mount !== "function" || !Srs) return;

  mount((bd) => {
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
      btnResetDeckOpts: document.getElementById("v2-btn-reset-deck-overrides"),
      deckGrid: document.getElementById("v2-deck-grid"),
    };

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
      store.dispatch({ type: "DECK/PATCH_OVERRIDES", deckId, patch });
      bd.persistState();
      if (toastMsg) bd.showStatus(toastMsg, false);
      bd.render();
    }

    function _renderThreeColorBar(snap) {
      if (!el.queueBar) return;
      const outcome = snap.dayOutcome;
      const hide = !outcome || !snap.allowFsrsWrite || snap.dailyQueueCompleted || outcome.queueDone;
      el.queueBar.hidden = hide;
      if (hide) return;
      const b = outcome.badge;
      el.queueBar.innerHTML = "";
      const isKids = snap.mode === "kids";
      const parts = [
        { cls: "v2-q-new", text: isKids ? `새 카드 ${b.newLeft}` : `새 ${b.newLeft}`, tip: "오늘 남은 새 카드" },
        { cls: "v2-q-learn", text: isKids ? `다시 확인 ${b.learningLeft}` : `재학습 ${b.learningLeft}`, tip: "2단계 확인·재학습 카드" },
        { cls: "v2-q-rev", text: `복습 ${b.reviewLeft}`, tip: "오늘 기한 도래 복습 카드" },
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
      if (el.btnUndo) el.btnUndo.hidden = !snap.canUndo;
      if (!el.leechAlert) return;
      const deck = snap.decks.find((d) => d.id === snap.activeDeckId);
      const card = snap.currentCard;
      if (!deck || !card || snap.dailyQueueCompleted || !snap.allowFsrsWrite) {
        el.leechAlert.hidden = true;
        return;
      }
      const threshold = snap.resolvedPolicy ? snap.resolvedPolicy.leechThreshold : 4;
      const leech = Srs.evaluateCardLeech(card, threshold);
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
        store.dispatch({ type: "CARD/SET_SUSPENDED", cardGuid: card.cardGuid, suspended: true });
        bd.persistState();
        bd.showStatus("반복 오답 카드를 일시 보류했습니다. [학습 초기화]로 복구할 수 있습니다.", false);
        bd.render();
      });
      el.leechAlert.append(msg, btnSus);
    }

    function _renderDeckOptionsPanel(snap) {
      const deck = snap.decks.find((d) => d.id === snap.activeDeckId);
      if (!deck || !el.deckOptNew || !snap.resolvedPolicy) return;
      const pol = snap.resolvedPolicy;
      const ov = deck.options && typeof deck.options === "object" ? deck.options : null;
      if (el.deckOptTitle) {
        const badge = pol.overrideKeys.length > 0 ? ` (${pol.overrideKeys.length}개 맞춤)` : " (모드 기본)";
        el.deckOptTitle.textContent = `현재 덱 전용 설정 · ${deck.title}${badge}`;
      }
      if (el.btnResetDeckOpts) el.btnResetDeckOpts.hidden = !ov;

      _renderChipRow(
        el.deckOptNew,
        [10, 20, 30, 50].map((n) => ({ value: n, label: `${n}장` })),
        (v) => pol.newCardsPerDay === v,
        (v) => _applyDeckOptPatch(deck.id, { newCardsPerDay: v }, `"${deck.title}" 하루 새 카드 한도를 ${v}장으로 설정했습니다.`)
      );
      _renderChipRow(
        el.deckOptRev,
        [100, 200, 500].map((n) => ({ value: n, label: `${n}장` })),
        (v) => pol.maxReviewsPerDay === v,
        (v) => _applyDeckOptPatch(deck.id, { maxReviewsPerDay: v }, `"${deck.title}" 하루 최대 복습을 ${v}장으로 설정했습니다.`)
      );
      const stepKey = JSON.stringify(pol.learningStepsMin || []);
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
      const retOverride = ov && typeof ov.desiredRetention === "number" ? ov.desiredRetention : null;
      _renderChipRow(
        el.deckOptRet,
        [
          { value: null, label: "모드 기본" },
          { value: 0.85, label: "85%" },
          { value: 0.90, label: "90%" },
          { value: 0.94, label: "94%" },
        ],
        (v) => retOverride === v,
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
        const pol = StudyPolicy
          ? StudyPolicy.resolveStudyPolicy({
            mode: snap.mode, allowFsrsWrite: true, deckOverrides: deck.options || null, globalPrefs: snap.globalPrefs,
          }) : snap.resolvedPolicy;
        const q3 = Srs.computeThreeColorQueue(deck.cards, snap.reviewHistory, nowMs, tzMin, pol, deck.id, {});
        const row = document.createElement("div");
        row.className = "v2-deck-q3";
        const susTxt = q3.suspendedCount > 0 ? ` · 보류 ${q3.suspendedCount}` : "";
        row.innerHTML = `<span class="v2-q-pill v2-q-new">새 ${q3.newRemaining}</span>`
          + `<span class="v2-q-pill v2-q-learn">재학습 ${q3.learningRemaining}</span>`
          + `<span class="v2-q-pill v2-q-rev">복습 ${q3.reviewRemaining}</span>`
          + (susTxt ? `<span class="v2-mono-meta">${susTxt}</span>` : "");
        const btn = node.querySelector("button");
        if (btn) node.insertBefore(row, btn);
        else node.appendChild(row);
      });
    }

    function _triggerUndo() {
      const res = store.dispatch({ type: "STUDY/UNDO_GRADE" });
      if (!res || !res.ok) return;
      bd.persistState();
      bd.showStatus("방금 평가를 실행 취소했습니다.", false);
      bd.render();
    }

    if (el.btnUndo) el.btnUndo.addEventListener("click", _triggerUndo);
    if (el.btnResetDeckOpts) {
      el.btnResetDeckOpts.addEventListener("click", () => {
        const snap = store.getSnapshot();
        store.dispatch({ type: "DECK/RESET_OVERRIDES", deckId: snap.activeDeckId });
        bd.persistState();
        bd.showStatus("현재 덱 설정을 모드/전역 기본값으로 복원했습니다.", false);
        bd.render();
      });
    }
    document.addEventListener("keydown", (ev) => {
      if (ev.isComposing) return;
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "z" && !ev.shiftKey) {
        if (ev.target && (["INPUT", "TEXTAREA", "SELECT"].includes(ev.target.tagName) || ev.target.isContentEditable)) return;
        if (store.getSnapshot().canUndo) { ev.preventDefault(); _triggerUndo(); }
      }
    });

    bd.onRender((snap) => {
      _renderThreeColorBar(snap);
      _renderUndoAndLeech(snap);
      _renderDeckOptionsPanel(snap);
      _decorateDeckGridCounts(snap);
    });

    const initSnap = store.getSnapshot();
    _renderThreeColorBar(initSnap);
    _renderUndoAndLeech(initSnap);
    _renderDeckOptionsPanel(initSnap);
    _decorateDeckGridCounts(initSnap);
  });
})();

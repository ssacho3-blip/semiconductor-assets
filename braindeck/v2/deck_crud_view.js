/* BrainDeck V2 — Thin Declarative Deck & Card CRUD View Binder (<= 450 LOC).
 * Renders deck rename/delete controls and active-deck card editor inside `#v2-decks-panel`
 * while delegating all mutations through pure `BrainDeckV2DeckCrudVM` + `store.hydrateLibraryState`.
 */
(function () {
  "use strict";

  const mount = window.BrainDeckV2MountView;
  const CrudVM = window.BrainDeckV2DeckCrudVM;
  if (typeof mount !== "function" || !CrudVM) return;

  mount((bd) => {
  const store = bd.store;
  const el = {
    renameInput: document.getElementById("v2-rename-deck-input"),
    btnRenameDeck: document.getElementById("v2-btn-rename-deck"),
    btnDeleteDeck: document.getElementById("v2-btn-delete-deck"),
    cardSearch: document.getElementById("v2-card-search-input"),
    cardCountBadge: document.getElementById("v2-card-count-badge"),
    cardList: document.getElementById("v2-card-crud-list"),
    bulkInput: document.getElementById("v2-bulk-cards-input"),
    btnBulkImport: document.getElementById("v2-btn-bulk-import"),
    decksPanel: document.getElementById("v2-decks-panel"),
  };

  let editingCardGuid = null;
  let searchQuery = "";
  let visibleLimit = 30;
  let lastRenderedDeckId = null;

  function _readLibState() {
    try {
      return JSON.parse(store.serializeLibraryState());
    } catch (_e) {
      return null;
    }
  }

  function _commitState(nextState, successMsg) {
    const hyd = store.hydrateLibraryState(JSON.stringify(nextState));
    if (!hyd || !hyd.ok) {
      bd.showStatus(`변경 저장 실패 (${(hyd && hyd.error_code) || "E_COMMIT_FAILED"})`, true);
      return false;
    }
    if (bd.persistState()) {
      bd.showStatus(successMsg, false);
    }
    bd.render();
    return true;
  }

  function renderCrud(snap) {
    if (!el.decksPanel || el.decksPanel.hidden) return;
    if (el.renameInput && document.activeElement !== el.renameInput) {
      el.renameInput.value = snap.activeDeckTitle || "";
    }
    if (!el.cardList) return;
    const deck = snap.decks.find((d) => d.id === snap.activeDeckId);
    if (lastRenderedDeckId !== snap.activeDeckId) {
      lastRenderedDeckId = snap.activeDeckId;
      visibleLimit = 30;
    }
    el.cardList.innerHTML = "";
    if (!deck || !Array.isArray(deck.cards)) return;

    const filtered = CrudVM.filterDeckCards(deck.cards, searchQuery);
    const shown = filtered.slice(0, visibleLimit);
    if (el.cardCountBadge) {
      el.cardCountBadge.textContent = searchQuery
        ? `검색 ${filtered.length} / 전체 ${deck.cards.length}장`
        : `표시 ${shown.length} / 전체 ${deck.cards.length}장`;
    }

    shown.forEach((card) => {
      const row = document.createElement("div");
      row.className = "v2-crud-row";
      row.dataset.cardGuid = card.cardGuid;

      if (editingCardGuid === card.cardGuid) {
        const inpF = document.createElement("input");
        inpF.className = "v2-text-input";
        inpF.type = "text";
        inpF.value = card.front || "";
        inpF.setAttribute("aria-label", "카드 앞면 수정");
        const inpB = document.createElement("input");
        inpB.className = "v2-text-input";
        inpB.type = "text";
        inpB.value = card.back || "";
        inpB.setAttribute("aria-label", "카드 뒷면 수정");
        const inpH = document.createElement("input");
        inpH.className = "v2-text-input";
        inpH.type = "text";
        inpH.value = card.hint || "";
        inpH.placeholder = "힌트 (선택)";
        const acts = document.createElement("div");
        acts.className = "v2-brand-group";
        const btnSave = document.createElement("button");
        btnSave.type = "button";
        btnSave.className = "v2-btn-primary";
        btnSave.textContent = "저장";
        btnSave.addEventListener("click", () => {
          const cur = _readLibState();
          const res = CrudVM.updateCardInLibrary(cur, deck.id, card.cardGuid, {
            front: inpF.value,
            back: inpB.value,
            hint: inpH.value,
          });
          if (!res.ok) {
            bd.showStatus(`카드 수정 오류 (${res.error_code})`, true);
            return;
          }
          editingCardGuid = null;
          _commitState(res.state, "카드를 수정했습니다.");
        });
        const btnCancel = document.createElement("button");
        btnCancel.type = "button";
        btnCancel.className = "v2-btn-quiet";
        btnCancel.textContent = "취소";
        btnCancel.addEventListener("click", () => {
          editingCardGuid = null;
          bd.render();
        });
        acts.append(btnSave, btnCancel);
        row.append(inpF, inpB, inpH, acts);
      } else {
        const info = document.createElement("div");
        info.className = "v2-crud-info";
        const strong = document.createElement("strong");
        strong.textContent = card.front;
        const sub = document.createElement("span");
        sub.className = "v2-pack-desc";
        sub.textContent = card.hint ? `${card.back} · ${card.hint}` : card.back;
        info.append(strong, sub);

        const acts = document.createElement("div");
        acts.className = "v2-brand-group";
        const btnEdit = document.createElement("button");
        btnEdit.type = "button";
        btnEdit.className = "v2-btn-quiet";
        btnEdit.textContent = "수정";
        btnEdit.addEventListener("click", () => {
          editingCardGuid = card.cardGuid;
          bd.render();
        });
        const btnDel = document.createElement("button");
        btnDel.type = "button";
        btnDel.className = "v2-btn-quiet";
        btnDel.textContent = "삭제";
        btnDel.addEventListener("click", () => {
          const cur = _readLibState();
          const res = CrudVM.deleteCardInLibrary(cur, deck.id, card.cardGuid);
          if (!res.ok) {
            bd.showStatus(
              res.error_code === "E_LAST_CARD_PROTECTED"
                ? "덱의 마지막 1장 카드는 삭제할 수 없습니다."
                : `카드 삭제 오류 (${res.error_code})`,
              true
            );
            return;
          }
          _commitState(res.state, `카드를 삭제했습니다 (남은 카드 ${res.remainingCards}장).`);
        });
        acts.append(btnEdit, btnDel);
        row.append(info, acts);
      }
      el.cardList.appendChild(row);
    });
    if (filtered.length > shown.length) {
      const btnMore = document.createElement("button");
      btnMore.type = "button";
      btnMore.className = "v2-btn-quiet";
      btnMore.textContent = `더 보기 (+${Math.min(30, filtered.length - shown.length)}장 · 남은 ${filtered.length - shown.length}장)`;
      btnMore.addEventListener("click", () => {
        visibleLimit += 30;
        renderCrud(store.getSnapshot(Date.now()));
      });
      el.cardList.appendChild(btnMore);
    }
  }

  if (el.cardSearch) {
    el.cardSearch.addEventListener("input", () => {
      searchQuery = el.cardSearch.value || "";
      visibleLimit = 30;
      renderCrud(store.getSnapshot(Date.now()));
    });
  }

  if (el.btnBulkImport && el.bulkInput) {
    let bulkInFlight = false;
    el.btnBulkImport.addEventListener("click", () => {
      if (bulkInFlight) return;
      bulkInFlight = true;
      el.btnBulkImport.disabled = true;
      try {
        const snap = store.getSnapshot(Date.now());
        const cur = _readLibState();
        const res = CrudVM.appendBulkCardsToDeck(cur, snap.activeDeckId, el.bulkInput.value, Date.now());
        if (!res.ok) {
          const msg =
            res.error_code === "E_BATCH_TOO_LARGE"
              ? `한 번에 최대 ${res.maxBatch}장까지 추가할 수 있습니다 (현재 ${res.totalCount}줄). 나누어 입력해 주세요.`
              : "유효한 카드가 없습니다. '앞면, 뒷면' 또는 탭으로 구분해 입력해 주세요.";
          bd.showStatus(msg, true);
          return;
        }
        const skipNote = res.skippedCount > 0 ? ` (건너뜀 ${res.skippedCount}줄)` : "";
        if (_commitState(res.state, `카드 ${res.addedCount}장을 일괄 추가했습니다.${skipNote}`)) {
          el.bulkInput.value = "";
        }
      } finally {
        bulkInFlight = false;
        el.btnBulkImport.disabled = false;
      }
    });
  }

  if (el.btnRenameDeck) {
    el.btnRenameDeck.addEventListener("click", () => {
      const snap = store.getSnapshot(Date.now());
      const cur = _readLibState();
      const res = CrudVM.renameDeckInLibrary(cur, snap.activeDeckId, el.renameInput ? el.renameInput.value : "");
      if (!res.ok) {
        bd.showStatus("새 덱 이름을 입력해 주세요.", true);
        return;
      }
      _commitState(res.state, `덱 이름을 "${res.title}"(으)로 변경했습니다.`);
    });
  }

  if (el.btnDeleteDeck) {
    el.btnDeleteDeck.addEventListener("click", () => {
      const snap = store.getSnapshot(Date.now());
      const cur = _readLibState();
      const res = CrudVM.deleteDeckInLibrary(cur, snap.activeDeckId);
      if (!res.ok) {
        bd.showStatus(
          res.error_code === "E_LAST_DECK_PROTECTED"
            ? "마지막 남은 학습 덱은 삭제할 수 없습니다."
            : `덱 삭제 오류 (${res.error_code})`,
          true
        );
        return;
      }
      editingCardGuid = null;
      _commitState(res.state, `"${snap.activeDeckTitle}" 덱을 삭제했습니다.`);
    });
  }

  bd.onRender((snap) => renderCrud(snap));
  renderCrud(store.getSnapshot());
  });
})();

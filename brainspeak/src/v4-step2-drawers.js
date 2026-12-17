/**
 * V4.5 Step 2 Drawers — Personal FSRS Active Recall Review, Script Edit/Delete & 3-Grade Comparison.
 * ZERO <textarea> (uses accessible contenteditable textbox for multiline script editing).
 */

import { apiJson, escapeHtml, getSilentCommuteMode, showToast } from "./api-client.js";
import { speakEnglishText, stopActiveSpeech } from "./speech-playback.js";

function formatIntervalPreview(card, rating) {
  const stab = Number(card?.stability || 0);
  if (rating === 1) return "10분";
  if (stab <= 0) return rating === 2 ? "1일" : rating === 3 ? "3일" : "7일";
  const mult = rating === 2 ? 1.2 : rating === 3 ? 2.2 : 3.2;
  const days = Math.max(1, Math.round(stab * mult));
  return `${days}일`;
}

function renderFsrsDrawer(mountEl, { profileId, personalCards, fsrsState, onClose, onRefreshLists, onReRender }) {
  const safeCards = Array.isArray(personalCards) ? personalCards : [];
  const now = Date.now();
  const dueCards = safeCards.filter((c) => Number(c.due_at_ms || 0) <= now);
  const mode = fsrsState.mode || (dueCards.length > 0 ? "review" : "manage");
  const direction = fsrsState.direction || "ko2en";
  const manageLimit = Number(fsrsState.manageLimit || 20);
  const reviewPool = dueCards.length > 0 ? dueCards : safeCards;
  const activeCard = dueCards.length > 0 ? dueCards[0] : (reviewPool[fsrsState.reviewIdx % Math.max(1, reviewPool.length)] || null);
  if (activeCard && fsrsState.turnCardId !== activeCard.card_id) {
    fsrsState.turnCardId = activeCard.card_id;
    fsrsState.turnReviewId = `rev_${activeCard.card_id}_${Date.now()}`;
  }

  mountEl.innerHTML = `
    <section class="v4-card">
      <div class="row-wrap">
        <h2>내 표현장 (${Number(safeCards.length)} · 복습 대상 ${Number(dueCards.length)})</h2>
        ${mode === "review" ? `<button type="button" id="v4FsrsDirBtn" class="btn">${direction === "ko2en" ? "한→영 말하기" : "영→한 뜻확인"}</button>` : ""}
        <button type="button" id="v4FsrsModeBtn" class="btn">${mode === "review" ? "목록 관리" : "복습 시작"}</button>
        <button type="button" id="v4CloseDrawerBtn" class="btn">닫기</button>
      </div>
      ${
        safeCards.length === 0
          ? `<p class="muted">저장된 표현이 없습니다. 연습 중 단어를 탭하거나 표현 저장을 눌러 추가하세요.</p>`
          : mode === "review" && activeCard
            ? `<div class="v4-card" id="v4FsrsReviewCard">
                <div class="row-wrap">
                  <span class="badge badge-accent">${dueCards.length > 0 ? `오늘 복습 (${dueCards.length}개 남음)` : "자유 복습"}</span>
                  <span class="badge">복습 ${Number(activeCard.reps || 0)}회</span>
                  <span class="badge">${direction === "ko2en" ? "한→영 구술 인출" : "영→한 의미 인출"}</span>
                </div>
                <div class="beat-stage">
                  ${
                    direction === "ko2en"
                      ? `<div><strong>${escapeHtml(activeCard.meaning_ko || "(뜻 미입력 — 목록에서 수정 가능)")}</strong></div>
                         ${
                           fsrsState.revealed
                             ? `<p class="mt-6"><strong>${escapeHtml(activeCard.expression)}</strong></p>
                                <p class="muted">${escapeHtml(activeCard.example_en || "")}</p>`
                             : `<p class="muted">영어로 입 밖으로 말해본 뒤 정답을 확인하세요</p>`
                         }`
                      : `<div><strong>${escapeHtml(activeCard.expression)}</strong></div>
                         ${
                           fsrsState.revealed
                             ? `<p class="mt-6">${escapeHtml(activeCard.meaning_ko || "")}</p>
                                <p class="muted">${escapeHtml(activeCard.example_en || "")}</p>`
                             : `<p class="muted">뜻을 떠올린 뒤 아래 버튼을 눌러 확인하세요</p>`
                         }`
                  }
                </div>
                <div class="row-wrap">
                  <button type="button" id="v4FsrsSpeakBtn" class="btn" ${direction === "ko2en" && !fsrsState.revealed ? "disabled" : ""}>발음 듣기</button>
                  ${
                    !fsrsState.revealed
                      ? `<button type="button" id="v4FsrsRevealBtn" class="btn btn-primary">${direction === "ko2en" ? "영어 정답 보기" : "뜻 보기"}</button>`
                      : `<button type="button" class="btn btn-crit" data-fsrs-rate="1">다시 (${formatIntervalPreview(activeCard, 1)})</button>
                         <button type="button" class="btn btn-warn" data-fsrs-rate="2">어려움 (${formatIntervalPreview(activeCard, 2)})</button>
                         <button type="button" class="btn btn-primary" data-fsrs-rate="3">보통 (${formatIntervalPreview(activeCard, 3)})</button>
                         <button type="button" class="btn btn-good" data-fsrs-rate="4">쉬움 (${formatIntervalPreview(activeCard, 4)})</button>`
                  }
                </div>
              </div>`
            : `<div id="v4FsrsManageList">
                ${safeCards
                  .slice(0, manageLimit)
                  .map(
                    (c) => `<div class="v4-card" data-card-row="${escapeHtml(c.card_id)}">
                      <div class="row-wrap">
                        <strong>${escapeHtml(c.expression)}</strong>
                        <span class="badge">복습 ${Number(c.reps || 0)}회</span>
                        <span class="q-listen-chip" role="button" tabindex="0" data-card-speak="${escapeHtml(c.expression)}">발음</span>
                        <span class="q-listen-chip" role="button" tabindex="0" data-card-edit="${escapeHtml(c.card_id)}">뜻 수정</span>
                        <span class="q-listen-chip" role="button" tabindex="0" data-card-del="${escapeHtml(c.card_id)}">삭제</span>
                      </div>
                      <div class="muted">${escapeHtml(c.meaning_ko || "")}</div>
                      ${
                        fsrsState.editingCardId === c.card_id
                          ? `<div class="row-wrap">
                              <input type="text" id="v4EditCardMeaningInput" maxlength="160" value="${escapeHtml(c.meaning_ko || "")}" />
                              <button type="button" id="v4SaveCardMeaningBtn" class="btn btn-primary" data-save-card="${escapeHtml(c.card_id)}">저장</button>
                            </div>`
                          : ""
                      }
                    </div>`
                  )
                  .join("")}
                ${safeCards.length > manageLimit ? `<div class="row-wrap mt-8"><button type="button" id="v4FsrsMoreBtn" class="btn">더 보기 (+${safeCards.length - manageLimit})</button></div>` : ""}
              </div>`
      }
    </section>
  `;

  mountEl.querySelector("#v4CloseDrawerBtn")?.addEventListener("click", () => { stopActiveSpeech(); onClose(); });
  mountEl.querySelector("#v4FsrsDirBtn")?.addEventListener("click", () => {
    fsrsState.direction = direction === "ko2en" ? "en2ko" : "ko2en";
    fsrsState.revealed = false;
    onReRender();
  });
  mountEl.querySelector("#v4FsrsMoreBtn")?.addEventListener("click", () => {
    fsrsState.manageLimit = manageLimit + 20;
    onReRender();
  });
  mountEl.querySelector("#v4FsrsModeBtn")?.addEventListener("click", () => {
    fsrsState.mode = mode === "review" ? "manage" : "review";
    fsrsState.revealed = false;
    fsrsState.editingCardId = null;
    onReRender();
  });
  mountEl.querySelector("#v4FsrsSpeakBtn")?.addEventListener("click", () => {
    if (getSilentCommuteMode()) { showToast("무음 모드에서는 발음을 재생하지 않습니다.", "warn"); return; }
    if (activeCard?.expression) speakEnglishText(activeCard.expression, 1.0);
  });
  mountEl.querySelector("#v4FsrsRevealBtn")?.addEventListener("click", () => {
    fsrsState.revealed = true;
    onReRender();
  });
  mountEl.querySelectorAll("[data-fsrs-rate]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!activeCard || fsrsState.submitting) return;
      fsrsState.submitting = true;
      mountEl.querySelectorAll("[data-fsrs-rate]").forEach((b) => { b.disabled = true; });
      const rating = Number(btn.dataset.fsrsRate || 3);
      try {
        const res = await apiJson(
          `/api/v1/profile/${profileId}/personal-cards/${encodeURIComponent(activeCard.card_id)}/review`,
          { method: "POST", body: JSON.stringify({ rating, review_id: fsrsState.turnReviewId || undefined }) },
          profileId
        );
        fsrsState.revealed = false;
        fsrsState.turnCardId = null;
        fsrsState.turnReviewId = null;
        if (dueCards.length === 0) fsrsState.reviewIdx += 1;
        showToast(`복습 기록됨 (${res?.scheduled_label || "스케줄 갱신"})`, "good");
        await onRefreshLists();
        onReRender();
      } catch (err) {
        showToast(`복습 저장 실패: ${err.message}`, "crit");
        onReRender();
      } finally {
        fsrsState.submitting = false;
      }
    });
  });

  mountEl.querySelector("#v4FsrsManageList")?.addEventListener("click", async (ev) => {
    const speakEl = ev.target.closest("[data-card-speak]");
    if (speakEl) {
      if (getSilentCommuteMode()) { showToast("무음 모드에서는 발음을 재생하지 않습니다.", "warn"); return; }
      speakEnglishText(speakEl.dataset.cardSpeak, 1.0);
      return;
    }
    const editEl = ev.target.closest("[data-card-edit]");
    if (editEl) {
      fsrsState.editingCardId = fsrsState.editingCardId === editEl.dataset.cardEdit ? null : editEl.dataset.cardEdit;
      onReRender();
      return;
    }
    const delEl = ev.target.closest("[data-card-del]");
    if (delEl) {
      try {
        await apiJson(`/api/v1/profile/${profileId}/personal-cards/${encodeURIComponent(delEl.dataset.cardDel)}`, { method: "DELETE" }, profileId);
        showToast("표현이 삭제되었습니다.", "good");
        await onRefreshLists();
        onReRender();
      } catch (err) {
        showToast(`삭제 실패: ${err.message}`, "crit");
      }
    }
  });

  mountEl.querySelector("#v4SaveCardMeaningBtn")?.addEventListener("click", async (ev) => {
    const cid = ev.target.dataset.saveCard;
    const meaning = (mountEl.querySelector("#v4EditCardMeaningInput")?.value || "").trim();
    if (!meaning) { showToast("뜻을 입력해 주세요.", "warn"); return; }
    try {
      await apiJson(
        `/api/v1/profile/${profileId}/personal-cards/${encodeURIComponent(cid)}`,
        { method: "PATCH", body: JSON.stringify({ meaning_ko: meaning }) },
        profileId
      );
      fsrsState.editingCardId = null;
      showToast("표현 뜻이 수정되었습니다.", "good");
      await onRefreshLists();
      onReRender();
    } catch (err) {
      showToast(`수정 실패: ${err.message}`, "crit");
    }
  });
}

function renderEditScriptDrawer(mountEl, { profileId, script, editState, onClose, onScriptUpdated, onScriptDeleted, onReRender }) {
  if (!script) { onClose(); return; }
  const wc = String(script.naturalScriptEn || "").trim().split(/\s+/).filter(Boolean).length;
  mountEl.innerHTML = `
    <section class="v4-card">
      <div class="row-wrap">
        <h2>스크립트 편집 (${wc}단어)</h2>
        <button type="button" id="v4CloseDrawerBtn" class="btn">취소</button>
      </div>
      <div class="field-row">
        <label for="v4EditTitleInput">제목</label>
        <input type="text" id="v4EditTitleInput" maxlength="120" value="${escapeHtml(script.title)}" />
      </div>
      <div class="field-row">
        <label for="v4EditAnchorInput">내 경험 한 줄</label>
        <input type="text" id="v4EditAnchorInput" maxlength="120" value="${escapeHtml(script.personalAnchorCue)}" />
      </div>
      <div class="field-row">
        <label for="v4EditKwInput">핵심 영어 키워드 (3~5개, 쉼표 구분)</label>
        <input type="text" id="v4EditKwInput" value="${escapeHtml((script.keywords || []).join(", "))}" />
      </div>
      <div class="field-row">
        <label>영어 스크립트 본문 (직접 수정 · 붙여넣기 가능)</label>
        <div id="v4EditScriptBody" class="beat-stage" contenteditable="true" role="textbox" aria-multiline="true" aria-label="영어 스크립트 본문">${escapeHtml(script.naturalScriptEn)}</div>
      </div>
      <div class="row-wrap">
        <button type="button" id="v4SaveScriptEditBtn" class="btn btn-primary">변경 저장</button>
        <button type="button" id="v4DeleteScriptBtn" class="btn btn-crit">${editState.confirmDelete ? "정말 삭제 (다시 탭)" : "스크립트 삭제"}</button>
      </div>
    </section>
  `;

  const bodyEl = mountEl.querySelector("#v4EditScriptBody");
  bodyEl?.addEventListener("paste", (ev) => {
    ev.preventDefault();
    const plain = (ev.clipboardData || window.clipboardData)?.getData("text/plain") || "";
    const sel = window.getSelection?.();
    if (sel && sel.rangeCount > 0) {
      sel.deleteFromDocument();
      sel.getRangeAt(0).insertNode(document.createTextNode(plain));
      sel.collapseToEnd();
    } else {
      bodyEl.textContent = `${bodyEl.textContent || ""}${plain}`;
    }
  });
  mountEl.querySelector("#v4CloseDrawerBtn")?.addEventListener("click", () => { editState.confirmDelete = false; onClose(); });
  mountEl.querySelector("#v4SaveScriptEditBtn")?.addEventListener("click", async () => {
    const title = (mountEl.querySelector("#v4EditTitleInput")?.value || "").trim();
    const anchor = (mountEl.querySelector("#v4EditAnchorInput")?.value || "").trim();
    const kws = (mountEl.querySelector("#v4EditKwInput")?.value || "").split(",").map((s) => s.trim()).filter(Boolean);
    const rawBody = bodyEl ? (typeof bodyEl.innerText === "string" ? bodyEl.innerText : bodyEl.textContent || "") : "";
    const bodyText = rawBody.replace(/\s+/g, " ").trim();
    if (!title || !anchor || kws.length < 3 || kws.length > 5 || bodyText.length < 20) {
      showToast("제목·경험 한 줄·키워드 3~5개·20자 이상 영어 본문을 확인해 주세요.", "warn");
      return;
    }
    try {
      const updated = await apiJson(
        `/api/v1/profile/${profileId}/scripts/${encodeURIComponent(script.id)}`,
        {
          method: "PATCH",
          headers: { "If-Match": `"${script.revision || 1}"` },
          body: JSON.stringify({ title, personal_anchor_cue: anchor, keywords: kws, natural_script_en: bodyText }),
        },
        profileId
      );
      editState.confirmDelete = false;
      showToast("스크립트가 수정되었습니다.", "good");
      await onScriptUpdated(updated);
    } catch (err) {
      showToast(`수정 실패: ${err.message}`, "crit");
    }
  });

  mountEl.querySelector("#v4DeleteScriptBtn")?.addEventListener("click", async () => {
    if (!editState.confirmDelete) {
      editState.confirmDelete = true;
      onReRender();
      return;
    }
    try {
      await apiJson(`/api/v1/profile/${profileId}/scripts/${encodeURIComponent(script.id)}`, { method: "DELETE" }, profileId);
      editState.confirmDelete = false;
      showToast("스크립트가 삭제되었습니다.", "good");
      await onScriptDeleted();
    } catch (err) {
      showToast(`삭제 실패: ${err.message}`, "crit");
    }
  });
}

export function renderStep2Drawer(mountEl, ctx) {
  const { drawerMode, gradeVariants, onClose } = ctx;
  if (drawerMode === "fsrs") {
    renderFsrsDrawer(mountEl, ctx);
    return;
  }
  if (drawerMode === "edit") {
    renderEditScriptDrawer(mountEl, ctx);
    return;
  }
  if (drawerMode === "grades") {
    const order = gradeVariants?.IM1 ? ["IM1", "IM2", "IH", "AL"] : ["IM2", "IH", "AL"];
    mountEl.innerHTML = `<section class="v4-card">
      <div class="row-wrap">
        <h2>등급별 비교 (${order.join(" · ")})</h2>
        <button type="button" id="v4CloseDrawerBtn" class="btn">닫기</button>
      </div>
      ${
        gradeVariants
          ? order
              .filter((g) => gradeVariants[g])
              .map((g) => {
                const txt = String(gradeVariants[g].script_en || "");
                const wc = txt.trim() ? txt.trim().split(/\s+/).length : 0;
                return `<div class="v4-card">
                  <div class="row-wrap">
                    <span class="badge badge-accent">${g} · ${wc}단어</span>
                    <span class="muted">${escapeHtml(gradeVariants[g].note_ko || "")}</span>
                    <span class="q-listen-chip" role="button" tabindex="0" data-grade-listen="${g}">예시 듣기</span>
                  </div>
                  <p>${escapeHtml(txt)}</p>
                </div>`;
              })
              .join("")
          : `<p class="muted">불러오는 중...</p>`
      }
    </section>`;
    mountEl.querySelector("#v4CloseDrawerBtn")?.addEventListener("click", () => { stopActiveSpeech(); onClose(); });
    mountEl.querySelectorAll("[data-grade-listen]").forEach((el) => {
      el.addEventListener("click", () => {
        if (getSilentCommuteMode()) { showToast("무음 모드에서는 재생하지 않습니다.", "warn"); return; }
        const g = el.dataset.gradeListen;
        if (gradeVariants?.[g]?.script_en) speakEnglishText(gradeVariants[g].script_en, 1.0);
      });
    });
  }
}

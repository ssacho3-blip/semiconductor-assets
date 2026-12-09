/* BrainDeck V2.8 — Thin Declarative 3-Mode Persona Home, Family Share (bdshare1:) & Android Widget Binder.
 * Single dispatch entrypoint, non-vanishing 10-stamp board, mission completion badge, ZERO __braindeck ref.
 */
(function () {
  "use strict";

  const mount = window.BrainDeckV2MountView;
  const HomeVM = window.BrainDeckV2PersonaHomeVM;
  const ShareCodec = window.BrainDeckV2ShareCodec;
  if (typeof mount !== "function" || !HomeVM) return;

  mount((bd) => {
    const store = bd.store;
    const KEY_HOMEWORK = "bd_v2_kids_homework_deck_id";
    const KEY_EXAM_GOAL = "bd_v2_student_exam_goal";
    const KEY_STUDY_PREFS = "bd_v2_study_prefs";
    const QUICK_SUBJECTS = [
      { id: "eng_elem34", label: "초등 영단어" },
      { id: "hanja_8geup", label: "급수한자 8급" },
      { id: "eng_mid1200", label: "중학 영단어" },
      { id: "eng_high_csat", label: "수능 영단어" },
      { id: "history", label: "한국사" },
      { id: "cert_it", label: "정보처리기사" },
    ];
    let easySetupOpen = false;
    let lastWidgetFingerprint = "";

    const el = {
      homeSection: document.getElementById("v2-persona-home"),
      btnEasySetup: document.getElementById("v2-btn-easy-setup"),
      btnFooterSetup: document.getElementById("v2-btn-footer-setup"),
      btnCloseEasySetup: document.getElementById("v2-btn-close-easy-setup"),
      easyPanel: document.getElementById("v2-easy-settings-panel"),
      quickSubjects: document.getElementById("v2-quick-subjects"),
      goalChips: document.getElementById("v2-goal-chips"),
      styleChips: document.getElementById("v2-style-chips"),
      ttsChips: document.getElementById("v2-tts-chips"),
      btnAssignHomework: document.getElementById("v2-btn-assign-homework"),
      btnCopyShare: document.getElementById("v2-btn-copy-share"),
      shareOutput: document.getElementById("v2-share-token-output"),
      shareInput: document.getElementById("v2-share-token-input"),
      btnImportShare: document.getElementById("v2-btn-import-share"),
    };

    function _readLocal(k) { try { return window.localStorage.getItem(k); } catch (_e) { return null; } }
    function _writeLocal(k, v) { try { window.localStorage.setItem(k, String(v)); return true; } catch (_e) { return false; } }
    function _todayIso() {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    }
    function _readExamGoal() {
      try { const raw = _readLocal(KEY_EXAM_GOAL); return raw ? JSON.parse(raw) : { title: "", dateIso: "" }; }
      catch (_e) { return { title: "", dateIso: "" }; }
    }

    function _syncAndroidWidget(snap) {
      const bridge = window.BrainDeckAndroidBridge;
      if (!bridge || typeof bridge.writeWidgetStateJson !== "function") return;
      const w = HomeVM.buildWidgetStatePayload(snap, Date.now());
      const fp = `${w.mode}|${w.activeDeckTitle}|${w.totalCards}|${w.dueTodayCount}|${w.completedReviews}|${w.sessionStatus}`;
      if (fp === lastWidgetFingerprint) return;
      lastWidgetFingerprint = fp;
      try { bridge.writeWidgetStateJson(JSON.stringify(w)); } catch (_e) {}
    }

    function _startKidsMission(mission) {
      if (!mission.deckId) {
        bd.showStatus("아직 배정된 부모님 숙제가 없습니다. 보호자 확인 후 덱을 숙제로 배정해 주세요.", false);
        return;
      }
      if (mission.packId && typeof bd.installPackById === "function") {
        bd.installPackById(mission.packId, { missionId: mission.id, durationMs: mission.durationMs }).then((ok) => {
          if (!ok) {
            store.dispatch({ type: "DECK/SELECT", deckId: mission.deckId });
            store.dispatch({ type: "SESSION/START", missionId: mission.id, deckId: mission.deckId, replaceActive: true });
            store.dispatch({ type: "NAV/GO", route: "/kids/review", entryKind: "nav" });
            bd.persistState();
            bd.render();
          }
        });
        return;
      }
      store.dispatch({ type: "DECK/SELECT", deckId: mission.deckId });
      store.dispatch({ type: "SESSION/START", missionId: mission.id, deckId: mission.deckId, replaceActive: true });
      store.dispatch({ type: "NAV/GO", route: "/kids/review", entryKind: "nav" });
      bd.persistState();
      bd.render();
    }

    function _renderKidsHome(snap) {
      const hwId = _readLocal(KEY_HOMEWORK) || "";
      const model = HomeVM.buildKidsHomeModel(snap, hwId, Date.now(), new Date().getTimezoneOffset());
      const wrap = document.createElement("div");
      wrap.className = "v2-persona-wrap";

      const head = document.createElement("div");
      head.className = "v2-panel-head";
      const title = document.createElement("div");
      title.className = "v2-section-label v2-label-flush";
      title.textContent = "오늘의 어린이 미션";
      const badge = document.createElement("span");
      badge.className = "v2-mono-meta";
      const boardNote = model.boardJustCompleted ? ` · ★ 10칸 완성(${model.completedBoards}판)` : "";
      badge.textContent = `완료 스탬프 ${model.filledStamps} / ${model.stampSlots}${boardNote} · 누적 ${model.completedCount}문제`;
      head.append(title, badge);

      const grid = document.createElement("div");
      grid.className = "v2-mission-grid";
      model.missions.forEach((m) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "v2-mission-card";
        btn.dataset.missionId = m.id;
        if (m.completed) btn.dataset.completed = "true";
        const t = document.createElement("span");
        t.className = "v2-pack-title";
        t.textContent = m.completed ? `✓ ${m.title} (완료)` : m.title;
        const sub = document.createElement("span");
        sub.className = "v2-pack-desc";
        sub.textContent = m.subtitle;
        btn.append(t, sub);
        btn.addEventListener("click", () => _startKidsMission(m));
        grid.appendChild(btn);
      });

      const stamps = document.createElement("div");
      stamps.id = "v2-kids-stamp-board";
      stamps.className = model.boardJustCompleted ? "v2-stamp-row is-board-complete" : "v2-stamp-row";
      stamps.setAttribute("aria-label", `학습 스탬프 ${model.filledStamps}개`);
      for (let i = 0; i < model.stampSlots; i += 1) {
        const dot = document.createElement("span");
        dot.className = i < model.filledStamps ? "v2-stamp-slot filled" : "v2-stamp-slot";
        dot.textContent = i < model.filledStamps ? "★" : String(i + 1);
        stamps.appendChild(dot);
      }

      wrap.append(head, grid, stamps);
      return wrap;
    }

    function _renderStudentHome(snap) {
      const goal = _readExamGoal();
      const model = HomeVM.buildStudentHomeModel(snap, goal, _todayIso());
      const wrap = document.createElement("div");
      wrap.className = "v2-persona-wrap";

      const head = document.createElement("div");
      head.className = "v2-panel-head";
      const title = document.createElement("div");
      title.className = "v2-pack-title";
      title.textContent = `${model.examTitle} · ${model.dday.label}`;
      const meta = document.createElement("span");
      meta.className = "v2-mono-meta";
      meta.textContent = `보유 ${model.deckCount}덱 · ${model.totalCards}장`;
      head.append(title, meta);

      const actions = document.createElement("div");
      actions.className = "v2-chip-row";
      const btnPrint = document.createElement("button");
      btnPrint.type = "button"; btnPrint.className = "v2-btn-primary"; btnPrint.textContent = "프린트 촬영·가리기 1탭";
      btnPrint.addEventListener("click", () => { store.dispatch({ type: "NAV/GO", route: "/student/print" }); bd.render(); });
      const btnCram = document.createElement("button");
      btnCram.type = "button"; btnCram.className = "v2-btn-quiet"; btnCram.textContent = "시험 직전 벼락치기";
      btnCram.addEventListener("click", () => { store.dispatch({ type: "NAV/GO", route: "/student/cram" }); bd.render(); });
      actions.append(btnPrint, btnCram);

      model.quickPresets.forEach((p) => {
        const b = document.createElement("button");
        b.type = "button"; b.className = "v2-chip-btn"; b.textContent = p.label;
        b.addEventListener("click", () => {
          store.dispatch({ type: "SESSION/START", durationMs: p.durationMs, deckId: snap.activeDeckId, replaceActive: true });
          store.dispatch({ type: "NAV/GO", route: "/student/review", entryKind: "nav" });
          bd.persistState(); bd.render();
        });
        actions.appendChild(b);
      });

      const form = document.createElement("div");
      form.className = "v2-form-row";
      const inpName = document.createElement("input");
      inpName.className = "v2-text-input"; inpName.type = "text";
      inpName.placeholder = "시험 이름 (예: 중간고사 영어)"; inpName.value = goal.title || "";
      const inpDate = document.createElement("input");
      inpDate.className = "v2-text-input"; inpDate.type = "date"; inpDate.value = goal.dateIso || "";
      const btnSaveGoal = document.createElement("button");
      btnSaveGoal.type = "button"; btnSaveGoal.className = "v2-btn-quiet"; btnSaveGoal.textContent = "D-Day 저장";
      btnSaveGoal.addEventListener("click", () => {
        _writeLocal(KEY_EXAM_GOAL, JSON.stringify({ title: inpName.value.trim(), dateIso: inpDate.value.trim() }));
        bd.showStatus("시험 D-Day 목표를 저장했습니다.", false);
        bd.render();
      });
      form.append(inpName, inpDate, btnSaveGoal);
      wrap.append(head, actions, form);
      return wrap;
    }

    function _renderProHome(snap) {
      const model = HomeVM.buildProHomeModel(snap);
      const wrap = document.createElement("div");
      wrap.className = "v2-persona-wrap";
      const head = document.createElement("div");
      head.className = "v2-panel-head";
      const title = document.createElement("div");
      title.className = "v2-section-label v2-label-flush"; title.textContent = "프로 덱 개요 (FSRS-6 실측)";
      const meta = document.createElement("span");
      meta.className = "v2-mono-meta"; meta.textContent = `누적 복습 ${model.totalReviews}회 · FSRS 기록 ${model.fsrsWriteCount}건`;
      head.append(title, meta);

      const list = document.createElement("div");
      list.className = "v2-deck-grid";
      model.rows.forEach((r) => {
        const card = document.createElement("div");
        card.className = "v2-deck-card";
        const t = document.createElement("p"); t.className = "v2-pack-title"; t.textContent = r.title;
        const m = document.createElement("span"); m.className = "v2-mono-meta"; m.textContent = r.metaText;
        const b = document.createElement("button");
        b.type = "button"; b.className = r.isActive ? "v2-btn-primary" : "v2-btn-quiet";
        b.textContent = r.isActive ? "활성 덱" : "열기";
        b.addEventListener("click", () => {
          store.dispatch({ type: "DECK/SELECT", deckId: r.id });
          store.dispatch({ type: "NAV/GO", route: "/pro/review", entryKind: "nav" });
          bd.persistState(); bd.render();
        });
        card.append(t, m, b);
        list.appendChild(card);
      });
      wrap.append(head, list);
      return wrap;
    }

    function _readPrefs() {
      try {
        const raw = _readLocal(KEY_STUDY_PREFS);
        return raw ? { dailyGoal: 20, studyStyle: "auto", autoTts: false, ...JSON.parse(raw) }
          : { dailyGoal: 20, studyStyle: "auto", autoTts: false };
      } catch (_e) { return { dailyGoal: 20, studyStyle: "auto", autoTts: false }; }
    }
    function _savePrefs(patch) {
      const next = { ..._readPrefs(), ...patch };
      _writeLocal(KEY_STUDY_PREFS, JSON.stringify(next));
      store.dispatch({ type: "PREFS/UPDATE_GLOBAL", patch });
      bd.persistState();
      bd.render();
    }
    function _renderChipGroup(container, options, activeVal, onPick) {
      if (!container) return;
      container.innerHTML = "";
      options.forEach((opt) => {
        const b = document.createElement("button");
        b.type = "button"; b.className = "v2-chip-btn"; b.textContent = opt.label;
        b.setAttribute("aria-pressed", opt.value === activeVal ? "true" : "false");
        b.addEventListener("click", () => onPick(opt.value));
        container.appendChild(b);
      });
    }
    function _renderEasySettings(snap) {
      if (!el.easyPanel) return;
      const locked = snap.mode === "kids" && !snap.parentUnlocked;
      if (locked) easySetupOpen = false;
      const show = !locked && (easySetupOpen || snap.route === "/pro/settings");
      el.easyPanel.hidden = !show;
      if (el.btnEasySetup) el.btnEasySetup.setAttribute("aria-expanded", show ? "true" : "false");
      if (el.btnFooterSetup) el.btnFooterSetup.setAttribute("aria-expanded", show ? "true" : "false");
      if (!show) return;
      const prefs = _readPrefs();
      _renderChipGroup(el.quickSubjects, QUICK_SUBJECTS.map((s) => ({ value: s.id, label: s.label })), "", (packId) => {
        easySetupOpen = false;
        if (typeof bd.installPackById === "function") bd.installPackById(packId);
      });
      const activeGoal = snap.resolvedPolicy ? snap.resolvedPolicy.newCardsPerDay : prefs.dailyGoal;
      _renderChipGroup(el.goalChips, [10, 20, 30, 50].map((n) => ({ value: n, label: `${n}장` })), activeGoal, (v) => {
        _savePrefs({ dailyGoal: v });
        if (snap.resolvedPolicy && snap.resolvedPolicy.hasDeckNewCapOverride) {
          bd.showStatus(`전역 목표를 ${v}장으로 변경했습니다 (현재 덱 전용 설정이 우선 중).`, false);
        }
      });
      _renderChipGroup(el.styleChips, [
        { value: "auto", label: "모드 자동" }, { value: "quiz", label: "4지선다 퀴즈" },
        { value: "flip", label: "카드 뒤집기" }, { value: "typing", label: "직접 타이핑" },
      ], prefs.studyStyle, (v) => _savePrefs({ studyStyle: v }));
      _renderChipGroup(el.ttsChips, [{ value: true, label: "켜기" }, { value: false, label: "끄기" }],
        prefs.autoTts, (v) => _savePrefs({ autoTts: v }));
    }

    function renderPersonaHome(snap) {
      _syncAndroidWidget(snap);
      _renderEasySettings(snap);
      if (!el.homeSection) return;
      const isHomeRoute = snap.route === "/kids/home" || snap.route === "/student/home" || snap.route === "/pro/home";
      el.homeSection.hidden = !isHomeRoute;
      if (!isHomeRoute) return;
      el.homeSection.innerHTML = "";
      if (snap.mode === "kids") el.homeSection.appendChild(_renderKidsHome(snap));
      else if (snap.mode === "student") el.homeSection.appendChild(_renderStudentHome(snap));
      else el.homeSection.appendChild(_renderProHome(snap));
    }

    function _closeEasySetup() {
      easySetupOpen = false;
      if (store.getSnapshot().route === "/pro/settings") {
        const b = store.dispatch({ type: "NAV/BACK" });
        if (!b || !b.popped) store.dispatch({ type: "NAV/GO", route: "/pro/home", entryKind: "nav" });
        bd.persistState();
      }
      bd.render();
    }
    function _toggleEasySetup(moveFocus) {
      const snap = store.getSnapshot();
      if (snap.mode === "kids" && !snap.parentUnlocked) {
        if (typeof bd.openParentGate === "function") bd.openParentGate(null);
        bd.showStatus("보호자 확인 후 과목과 학습 방식을 쉽게 바꿀 수 있어요.", false);
        return;
      }
      if (easySetupOpen || snap.route === "/pro/settings") { _closeEasySetup(); return; }
      easySetupOpen = true;
      bd.render();
      if (moveFocus && el.easyPanel && typeof el.easyPanel.scrollIntoView === "function") {
        el.easyPanel.scrollIntoView({ behavior: "smooth", block: "nearest" });
        if (el.btnCloseEasySetup) el.btnCloseEasySetup.focus();
      }
    }
    if (el.btnEasySetup) el.btnEasySetup.addEventListener("click", () => _toggleEasySetup(false));
    if (el.btnFooterSetup) el.btnFooterSetup.addEventListener("click", () => _toggleEasySetup(true));
    if (el.btnCloseEasySetup) el.btnCloseEasySetup.addEventListener("click", _closeEasySetup);

    function _importShareToken(rawToken) {
      if (!ShareCodec) return;
      const snap = store.getSnapshot();
      if (snap.mode === "kids" && !snap.parentUnlocked) {
        if (typeof bd.openParentGate === "function") bd.openParentGate(null);
        bd.showStatus("어린이 모드에서는 보호자 확인 후 공유 덱을 불러올 수 있습니다.", true);
        return;
      }
      const res = ShareCodec.decodeShareDeck(rawToken);
      if (!res.ok) { bd.showStatus(`공유 코드 오류: ${res.error_code}`, true); return; }
      store.dispatch({ type: "DECK/UPSERT", deck: res.deck, activate: true });
      _writeLocal(KEY_HOMEWORK, res.deck.id);
      if (bd.persistState()) bd.showStatus(`가족 공유 덱 "${res.deck.title}" (${res.deck.cards.length}장) 가져오기 완료!`, false);
      bd.render();
    }

    if (el.btnAssignHomework) {
      el.btnAssignHomework.addEventListener("click", () => {
        const snap = store.getSnapshot();
        if (snap.mode === "kids" && !snap.parentUnlocked) { bd.openParentGate(null); return; }
        _writeLocal(KEY_HOMEWORK, snap.activeDeckId);
        bd.showStatus(`"${snap.activeDeckTitle}" 덱을 어린이 홈 [부모님 숙제]로 배정했습니다!`, false);
        bd.render();
      });
    }
    if (el.btnCopyShare) {
      el.btnCopyShare.addEventListener("click", () => {
        if (!ShareCodec) return;
        const snap = store.getSnapshot();
        const activeDeck = snap.decks.find((d) => d.id === snap.activeDeckId);
        const res = ShareCodec.encodeShareDeck(activeDeck);
        if (!res.ok) { bd.showStatus(`공유 코드 생성 실패: ${res.error_code}`, true); return; }
        if (el.shareOutput) el.shareOutput.value = res.token;
        const bridge = window.BrainDeckV2NativeBridge;
        if (bridge && typeof bridge.copyText === "function") bridge.copyText(res.token);
        else if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(res.token).catch(() => {});
        bd.showStatus(`가족 공유 코드(${res.cardCount}장)를 생성·복사했습니다.`, false);
      });
    }
    if (el.btnImportShare) {
      el.btnImportShare.addEventListener("click", () => _importShareToken(el.shareInput ? el.shareInput.value : ""));
    }

    bd.onRender((snap) => renderPersonaHome(snap));
    renderPersonaHome(store.getSnapshot());

    if (typeof window.location === "object" && typeof window.location.hash === "string"
      && window.location.hash.startsWith("#share=")) {
      try {
        const token = decodeURIComponent(window.location.hash.slice("#share=".length));
        if (el.shareInput) el.shareInput.value = token;
        const snap = store.getSnapshot();
        if (snap.mode === "kids" && !snap.parentUnlocked) {
          bd.openParentGate(null);
          bd.showStatus("공유 링크가 감지되었습니다. 보호자 확인 후 [공유 덱 불러오기]를 눌러주세요.", false);
        } else {
          bd.showStatus("공유 코드가 입력란에 준비되었습니다. [내 덱]에서 [공유 덱 불러오기]를 눌러 확인하세요.", false);
        }
      } catch (_e) { bd.showStatus("잘못된 형식의 공유 링크입니다.", true); }
    }
  });
})();

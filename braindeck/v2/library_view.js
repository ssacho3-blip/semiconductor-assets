/* BrainDeck V2 — Thin Declarative Library, 25-Pack BrainPack Store, Real Stats & Legacy v1.1 Import View Binder.
 * Lazy-loads `../curriculum_corpus_v8.js` ONLY on demand so initial V2 shell remains fast (<500KB).
 */
(function () {
  "use strict";

  const LibVM = window.BrainDeckV2LibraryVM;
  const bd = window.__braindeck;
  if (!LibVM || !bd || !bd.store) return;

  const store = bd.store;
  const el = {
    deckSelect: document.getElementById("v2-deck-select"),
    btnOpenPacks: document.getElementById("v2-btn-open-pack-drawer"),
    btnImportV1: document.getElementById("v2-btn-import-v1"),
    deckGrid: document.getElementById("v2-deck-grid"),
    btnExportBackup: document.getElementById("v2-btn-export-backup"),
    btnImportBackup: document.getElementById("v2-btn-import-backup"),
    quickFront: document.getElementById("v2-quick-front"),
    quickBack: document.getElementById("v2-quick-back"),
    quickHint: document.getElementById("v2-quick-hint"),
    btnAddQuick: document.getElementById("v2-btn-add-quick-card"),
    storePanel: document.getElementById("v2-store-panel"),
    storeStatus: document.getElementById("v2-store-status"),
    storeSearch: document.getElementById("v2-store-search"),
    storeCats: document.getElementById("v2-store-categories"),
    packGrid: document.getElementById("v2-pack-grid"),
    statsTiles: document.getElementById("v2-stats-tiles"),
    statsDecks: document.getElementById("v2-stats-decks"),
    btnSaveTableDeck: document.getElementById("v2-btn-save-table-deck"),
  };

  let activeCategory = "전체";
  let searchQuery = "";
  let corpusLoading = false;
  let corpusLoadFailed = false;
  let corpusLoadPromise = null;

  function ensureCorpusLoaded() {
    if (window.__BRAINDECK_CORPUS_V8__) {
      return Promise.resolve(window.__BRAINDECK_CORPUS_V8__);
    }
    if (corpusLoadPromise) return corpusLoadPromise;
    corpusLoading = true;
    if (el.storeStatus) el.storeStatus.textContent = "교육과정 25종 불러오는 중...";
    corpusLoadPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "../curriculum_corpus_v8.js";
      script.async = true;
      script.onload = () => {
        corpusLoading = false;
        if (window.__BRAINDECK_CORPUS_V8__) resolve(window.__BRAINDECK_CORPUS_V8__);
        else reject(new Error("E_CORPUS_EMPTY"));
      };
      script.onerror = () => {
        corpusLoading = false;
        corpusLoadFailed = true;
        corpusLoadPromise = null;
        reject(new Error("E_CORPUS_LOAD_FAILED"));
      };
      document.head.appendChild(script);
    });
    return corpusLoadPromise;
  }

  function _isTruncatedBrainPack(deck) {
    if (!deck || !String(deck.id || "").startsWith("pack_") || deck.source !== "brainpack") return false;
    return Number(deck.packExpandedVersion || 0) < (LibVM.PACK_EXPANDED_VERSION || 2);
  }

  function _installPack(packId, opts) {
    const o = opts && typeof opts === "object" ? opts : {};
    const existingId = `pack_${packId}`;
    const snapNow = store.getSnapshot(Date.now());
    const existingDeck = snapNow.decks.find((d) => d.id === existingId);
    if (existingDeck && !_isTruncatedBrainPack(existingDeck)) {
      store.selectDeck(existingId, Date.now(), new Date().getTimezoneOffset(), bd.getQueueOpts ? bd.getQueueOpts(existingId) : undefined);
      const targetRoute = snapNow.mode === "kids" ? "/kids/review" : snapNow.mode === "student" ? "/student/review" : "/pro/review";
      if (o.durationMs) store.startMiniSession(o.durationMs, Date.now(), existingId, performance.now());
      store.navigate(targetRoute, Date.now(), "nav");
      bd.toggleStoreDrawer(false);
      bd.persistState();
      bd.render();
      return Promise.resolve(true);
    }
    corpusLoadFailed = false;
    bd.showStatus(existingDeck ? "선택한 과목 팩의 전체 카드를 확장하는 중입니다..." : "선택한 과목 팩을 불러오는 중입니다...", false);
    return ensureCorpusLoaded()
      .then((bundle) => {
        const res = LibVM.buildDeckFromCorpusPack(bundle, packId, o.limit ? { limit: o.limit } : {});
        if (!res.ok) {
          bd.showStatus(`팩 로드 실패: ${res.error_code}`, true);
          return false;
        }
        const liveExisting = store.getSnapshot(Date.now()).decks.find((d) => d.id === existingId);
        const finalDeck = liveExisting ? LibVM.mergeExpandedDeck(liveExisting, res.deck) : res.deck;
        store.upsertDeck(finalDeck, true);
        const snap = store.getSnapshot(Date.now());
        if (o.durationMs) store.startMiniSession(o.durationMs, Date.now(), finalDeck.id, performance.now());
        const targetRoute = snap.mode === "kids" ? "/kids/review" : snap.mode === "student" ? "/student/review" : "/pro/review";
        store.navigate(targetRoute, Date.now(), "nav");
        bd.toggleStoreDrawer(false);
        bd.persistState();
        bd.showStatus(`"${finalDeck.title}" 전체 ${finalDeck.cards.length}장 준비 완료 — 바로 학습을 시작하세요!`, false);
        bd.render();
        return true;
      })
      .catch(() => {
        bd.showStatus("오프라인 상태입니다. 기본 학습 덱으로 시작합니다.", false);
        return false;
      });
  }
  bd.installPackById = _installPack;

  function renderDeckSelector(snap) {
    const kidsLocked = snap.mode === "kids" && !snap.parentUnlocked;
    if (el.btnOpenPacks) el.btnOpenPacks.hidden = kidsLocked;
    if (el.btnImportV1) el.btnImportV1.hidden = true;
    if (!el.deckSelect) return;
    el.deckSelect.innerHTML = "";
    snap.decks.forEach((d) => {
      const opt = document.createElement("option");
      opt.value = d.id;
      opt.textContent = `${d.title} (${d.cards.length}장)`;
      if (d.id === snap.activeDeckId) opt.selected = true;
      el.deckSelect.appendChild(opt);
    });
  }

  function renderDecksPanel(snap) {
    if (!el.deckGrid) return;
    const stats = LibVM.computeStudyStats(snap.decks, snap.reviewHistory);
    el.deckGrid.innerHTML = "";
    stats.deckSummaries.forEach((d) => {
      const card = document.createElement("div");
      card.className = "v2-deck-card";
      const title = document.createElement("p");
      title.className = "v2-pack-title";
      title.textContent = d.title;
      const meta = document.createElement("p");
      meta.className = "v2-pack-desc";
      meta.textContent = `${d.category} · 총 ${d.total}장 · 학습 ${d.learned}장 (${d.pct}%)`;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = d.id === snap.activeDeckId ? "v2-btn-primary" : "v2-btn-quiet";
      btn.textContent = d.id === snap.activeDeckId ? "현재 학습 중" : "이 덱 학습하기";
      btn.addEventListener("click", () => {
        store.selectDeck(d.id, Date.now(), new Date().getTimezoneOffset(), bd.getQueueOpts ? bd.getQueueOpts(d.id) : undefined);
        const target = snap.mode === "student" ? "/student/review" : "/pro/review";
        store.navigate(target, Date.now(), "nav");
        bd.persistState();
        bd.render();
      });
      card.append(title, meta, btn);
      el.deckGrid.appendChild(card);
    });
  }

  function renderStorePanel(snap) {
    if (!el.storePanel || el.storePanel.hidden) return;
    if (!window.__BRAINDECK_CORPUS_V8__ && !corpusLoading && !corpusLoadFailed) {
      ensureCorpusLoaded()
        .then(() => renderStorePanel(store.getSnapshot(Date.now())))
        .catch(() => {
          if (el.storeStatus) el.storeStatus.textContent = "오프라인 (목록 미리보기)";
        });
    }
    const items = LibVM.listCatalogWithCounts(window.__BRAINDECK_CORPUS_V8__ || null);
    if (el.storeStatus) {
      el.storeStatus.textContent = window.__BRAINDECK_CORPUS_V8__ ? `25종 코퍼스 준비됨` : "팩 선택 시 자동 로드";
    }
    if (el.storeCats) {
      el.storeCats.innerHTML = "";
      LibVM.PACK_CATEGORIES.forEach((cat) => {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "v2-chip-btn";
        chip.textContent = cat;
        chip.setAttribute("aria-pressed", cat === activeCategory ? "true" : "false");
        chip.addEventListener("click", () => {
          activeCategory = cat;
          renderStorePanel(store.getSnapshot(Date.now()));
        });
        el.storeCats.appendChild(chip);
      });
    }
    if (!el.packGrid) return;
    const filtered = LibVM.filterCatalog(items, activeCategory, searchQuery);
    const installedIds = new Set(snap.decks.map((d) => d.id));
    el.packGrid.innerHTML = "";
    filtered.forEach((pack) => {
      const card = document.createElement("div");
      card.className = "v2-pack-card";
      const head = document.createElement("p");
      head.className = "v2-pack-title";
      head.textContent = pack.title;
      const sub = document.createElement("span");
      sub.className = "v2-mono-meta";
      sub.textContent = `${pack.category} · ${pack.audience}${pack.availableCount > 0 ? ` · ${pack.availableCount}문항` : ""}`;
      const desc = document.createElement("p");
      desc.className = "v2-pack-desc";
      desc.textContent = pack.desc;
      const btn = document.createElement("button");
      btn.type = "button";
      const isInstalled = installedIds.has(`pack_${pack.id}`);
      btn.className = isInstalled ? "v2-btn-quiet" : "v2-btn-primary";
      btn.textContent = isInstalled ? "설치됨 · 다시 열기" : "덱 설치 및 학습";
      btn.addEventListener("click", () => {
        if (isInstalled) {
          const pid = `pack_${pack.id}`;
          store.selectDeck(pid, Date.now(), new Date().getTimezoneOffset(), bd.getQueueOpts ? bd.getQueueOpts(pid) : undefined);
          const cur = store.getSnapshot(Date.now());
          const targetRoute = cur.mode === "kids" ? "/kids/review" : cur.mode === "student" ? "/student/review" : "/pro/review";
          store.navigate(targetRoute, Date.now(), "nav");
          bd.toggleStoreDrawer(false);
          bd.persistState();
          bd.render();
          return;
        }
        _installPack(pack.id);
      });
      card.append(head, sub, desc, btn);
      el.packGrid.appendChild(card);
    });
  }

  function renderStatsPanel(snap) {
    if (!el.statsTiles || !el.statsDecks) return;
    const stats = LibVM.computeStudyStats(snap.decks, snap.reviewHistory);
    el.statsTiles.innerHTML = "";
    [
      { label: "누적 복습", value: `${stats.totalReviews}회` },
      { label: "정답률 (알맞음 이상)", value: stats.accuracyPct === null ? "집계 없음" : `${stats.accuracyPct}%` },
      { label: "보유 덱 / 전체 카드", value: `${stats.deckCount}덱 · ${stats.totalCards}장` },
      { label: "완료 미니 세션 보상", value: `${snap.session.rewardCount}회` },
    ].forEach((m) => {
      const tile = document.createElement("div");
      tile.className = "v2-stat-tile";
      const lbl = document.createElement("span");
      lbl.className = "v2-mono-meta";
      lbl.textContent = m.label;
      const val = document.createElement("span");
      val.className = "v2-stat-value";
      val.textContent = m.value;
      tile.append(lbl, val);
      el.statsTiles.appendChild(tile);
    });

    el.statsDecks.innerHTML = "";
    stats.deckSummaries.forEach((d) => {
      const row = document.createElement("div");
      row.className = "v2-deck-card";
      const t = document.createElement("p");
      t.className = "v2-pack-title";
      t.textContent = d.title;
      const m = document.createElement("span");
      m.className = "v2-mono-meta";
      m.textContent = `학습 ${d.learned} / ${d.total}장 (${d.pct}%)`;
      const prog = document.createElement("progress");
      prog.className = "v2-deck-progress";
      prog.max = 100;
      prog.value = Math.max(0, Math.min(100, d.pct));
      row.append(t, m, prog);
      el.statsDecks.appendChild(row);
    });
  }

  if (el.deckSelect) {
    el.deckSelect.addEventListener("change", () => {
      const did = el.deckSelect.value;
      store.selectDeck(did, Date.now(), new Date().getTimezoneOffset(), bd.getQueueOpts ? bd.getQueueOpts(did) : undefined);
      bd.persistState();
      bd.render();
    });
  }

  if (el.btnOpenPacks) {
    el.btnOpenPacks.addEventListener("click", () => {
      const snap = store.getSnapshot(Date.now());
      if (snap.mode === "kids" && !snap.parentUnlocked) {
        if (typeof bd.openParentGate === "function") bd.openParentGate(null);
        return;
      }
      const isCurrentlyOpen = el.storePanel && !el.storePanel.hidden;
      bd.toggleStoreDrawer(!isCurrentlyOpen);
    });
  }

  if (el.btnImportV1) {
    el.btnImportV1.addEventListener("click", () => {
      const snap = store.getSnapshot(Date.now());
      if (snap.mode === "kids" && !snap.parentUnlocked) {
        if (typeof bd.openParentGate === "function") bd.openParentGate(null);
        return;
      }
      let raw = null;
      if (window.BrainDeckAndroidBridge && typeof window.BrainDeckAndroidBridge.readLegacyRoomSnapshotJson === "function") {
        try { raw = window.BrainDeckAndroidBridge.readLegacyRoomSnapshotJson(); } catch (_e) {}
      }
      if (!raw) {
        try { raw = window.localStorage.getItem("braindeck_standalone_v56_db"); } catch (_e) {}
      }
      const res = LibVM.importLegacyV1Snapshot(raw);
      if (!res.ok) {
        bd.showStatus("현재 브라우저에 저장된 기존 v1.1 학습 덱이 없습니다.", true);
        return;
      }
      res.decks.forEach((d, idx) => store.upsertDeck(d, idx === 0));
      if (Array.isArray(res.revlogs) && typeof store.mergeReviewHistory === "function") store.mergeReviewHistory(res.revlogs);
      if (bd.persistState()) {
        bd.showStatus(`기존 v1.1 덱 ${res.decks.length}개를 안전하게(읽기 전용) 가져왔습니다!`, false);
      }
      bd.render();
    });
  }

  if (el.btnAddQuick) {
    el.btnAddQuick.addEventListener("click", () => {
      const res = store.addQuickCard(el.quickFront.value, el.quickBack.value, el.quickHint.value, Date.now());
      if (!res.ok) {
        bd.showStatus("앞면과 뒷면을 모두 입력해 주세요.", true);
        return;
      }
      el.quickFront.value = "";
      el.quickBack.value = "";
      el.quickHint.value = "";
      bd.persistState();
      bd.showStatus(`새 카드를 추가했습니다 (현재 덱 총 ${res.total}장).`, false);
      bd.render();
    });
  }

  if (el.btnExportBackup) {
    el.btnExportBackup.addEventListener("click", () => {
      const bridge = window.BrainDeckV2NativeBridge;
      if (!bridge || typeof bridge.exportJsonBackup !== "function") { bd.showStatus("백업 모듈이 로드되지 않았습니다.", true); return; }
      const BS = window.BrainDeckV2BlobStore;
      const libJson = store.serializeLibraryState();
      const keys = BS && typeof BS.collectReferencedImageKeys === "function" ? BS.collectReferencedImageKeys(store.getSnapshot(Date.now()).decks) : [];
      const packPromise = keys.length > 0 && BS && typeof BS.exportMediaMap === "function"
        ? BS.exportMediaMap(keys).then((mRes) => (!mRes.ok ? { blocked: true, missing: mRes.missingKeys } : { blocked: false, payload: BS.buildBackupEnvelope(libJson, mRes.mediaBlobs) }))
        : Promise.resolve({ blocked: false, payload: libJson });
      packPromise.then((packed) => {
        if (packed.blocked) { bd.showStatus(`백업 중단: 이미지 누락 (${packed.missing.join(", ")})`, true); return; }
        bridge.exportJsonBackup(packed.payload, "braindeck-v2-backup.json").then((res) => {
          if (res && res.ok) bd.showStatus("V2 학습 데이터 백업(braindeck-v2-backup.json)을 저장했습니다.", false);
          else if (res && res.canceled) bd.showStatus("백업 파일 저장을 취소했습니다.", false);
          else bd.showStatus(`백업 저장 실패 (${(res && res.error) || "E_EXPORT_FAILED"})`, true);
        });
      });
    });
  }

  if (el.btnImportBackup) {
    el.btnImportBackup.addEventListener("click", () => {
      const bridge = window.BrainDeckV2NativeBridge;
      if (!bridge || typeof bridge.importJsonBackup !== "function") { bd.showStatus("백업 복원 모듈이 로드되지 않았습니다.", true); return; }
      const BS = window.BrainDeckV2BlobStore;
      bridge.importJsonBackup().then((res) => {
        if (!res || res.canceled) { if (res && res.canceled) bd.showStatus("백업 복원을 취소했습니다.", false); return; }
        if (!res.ok || typeof res.data !== "string") { bd.showStatus(`백업 파일 읽기 실패 (${res.error || "E_IMPORT_FAILED"})`, true); return; }
        const env = BS && typeof BS.parseBackupEnvelope === "function" ? BS.parseBackupEnvelope(res.data) : { ok: true, libraryJson: res.data, mediaBlobs: {} };
        if (!env.ok) { bd.showStatus(`손상되었거나 유효하지 않은 V2 백업 파일입니다 (${env.error_code || "E_CORRUPT_BACKUP"}).`, true); return; }
        const staged = BS && typeof BS.stageRemappedBackup === "function" ? BS.stageRemappedBackup(env) : { ok: true, libraryJson: env.libraryJson, stagedMediaBlobs: env.mediaBlobs };
        if (!staged.ok) { bd.showStatus("백업 미디어 스테이징 실패(E_STAGE_BACKUP).", true); return; }
        const mediaStep = BS && typeof BS.importMediaMap === "function" ? BS.importMediaMap(staged.stagedMediaBlobs) : Promise.resolve({ ok: true, writtenKeys: [] });
        mediaStep.then((mRes) => {
          if (!mRes || !mRes.ok) { bd.showStatus("백업 이미지 저장 실패로 복원을 중단했습니다(기존 데이터 보존).", true); return; }
          const hyd = store.hydrateLibraryState(staged.libraryJson);
          if (!hyd || !hyd.ok) {
            if (BS && typeof BS.deleteImage === "function") mRes.writtenKeys.forEach((k) => BS.deleteImage(k));
            bd.showStatus(`손상되었거나 유효하지 않은 V2 백업 파일입니다 (${(hyd && hyd.error_code) || "E_CORRUPT_BACKUP"}).`, true);
            return;
          }
          if (bd.persistState()) bd.showStatus(`V2 백업 복원 완료 (${hyd.deckCount}개 덱 불러옴).`, false);
          bd.render();
        });
      });
    });
  }

  if (el.storeSearch) {
    el.storeSearch.addEventListener("input", () => {
      searchQuery = el.storeSearch.value || "";
      renderStorePanel(store.getSnapshot(Date.now()));
    });
  }

  if (el.btnSaveTableDeck) {
    el.btnSaveTableDeck.addEventListener("click", () => {
      const pStore = bd.printStore;
      if (!pStore) return;
      const ps = pStore.getSnapshot();
      const rows = Array.isArray(ps.importedCards) ? ps.importedCards : [];
      const built = LibVM.buildDeckFromTableRows(`프린트 변환 덱 (${rows.length}장)`, rows, Date.now());
      if (!built.ok) {
        bd.showStatus("먼저 [오프라인 표 변환]으로 카드를 변환해 주세요.", true);
        return;
      }
      store.upsertDeck(built.deck, true);
      const snap = store.getSnapshot(Date.now());
      store.navigate(snap.mode === "student" ? "/student/review" : "/pro/review", Date.now(), "nav");
      bd.persistState();
      bd.showStatus(`프린트 표 ${built.deck.cards.length}장을 내 덱에 저장했습니다!`, false);
      bd.render();
    });
  }

  bd.onRender((snap) => {
    renderDeckSelector(snap);
    renderDecksPanel(snap);
    renderStorePanel(snap);
    renderStatsPanel(snap);
  });

  // Initial sync render + silent auto-expansion for legacy <=120-card truncated BrainPacks
  const initialSnap = store.getSnapshot(Date.now());
  renderDeckSelector(initialSnap);
  renderDecksPanel(initialSnap);
  renderStatsPanel(initialSnap);

  const truncatedPackIds = initialSnap.decks.filter(_isTruncatedBrainPack).map((d) => d.id);
  if (truncatedPackIds.length > 0) {
    ensureCorpusLoaded()
      .then((bundle) => {
        let upgraded = 0;
        const liveDecks = store.getSnapshot(Date.now()).decks;
        truncatedPackIds.forEach((deckId) => {
          const liveExisting = liveDecks.find((d) => d.id === deckId);
          if (!liveExisting || !_isTruncatedBrainPack(liveExisting)) return;
          const packId = String(deckId).slice(5);
          const res = LibVM.buildDeckFromCorpusPack(bundle, packId);
          if (res.ok && res.deck.cards.length > liveExisting.cards.length) {
            store.upsertDeck(LibVM.mergeExpandedDeck(liveExisting, res.deck), false);
            upgraded += 1;
          }
        });
        if (upgraded > 0) {
          bd.persistState();
          bd.showStatus(`설치된 브레인팩 ${upgraded}종을 전체 카드 분량으로 자동 확장했습니다.`, false);
          bd.render();
        }
      })
      .catch(() => {});
  }
})();

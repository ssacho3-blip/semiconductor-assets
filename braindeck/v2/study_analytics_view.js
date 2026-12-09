/* BrainDeck V2.4 — Thin 7-Day Analytics & Weak-Card Focus View Binder (<= 450 LOC).
 * Renders real 7-day Streak/accuracy summary + Top weak cards inside `#v2-stats-panel`
 * and launches 1-tap Weak-Card Focus review without fabricating any status.
 */
(function () {
  "use strict";

  const mount = window.BrainDeckV2MountView;
  const AnalyticsVM = window.BrainDeckV2StudyAnalyticsVM;
  if (typeof mount !== "function" || !AnalyticsVM) return;

  mount((bd) => {
  const store = bd.store;
  const el = {
    statsPanel: document.getElementById("v2-stats-panel"),
    summaryRow: document.getElementById("v2-stats-7day-summary"),
    barsRow: document.getElementById("v2-stats-7day-bars"),
    weakList: document.getElementById("v2-weak-cards-list"),
    weakEmpty: document.getElementById("v2-weak-cards-empty"),
    btnStartWeak: document.getElementById("v2-btn-start-weak-focus"),
  };

  let lastWeakItems = [];

  function _localTzOffsetMin() {
    return -new Date().getTimezoneOffset();
  }

  function _makeMetricTile(label, valueText) {
    const tile = document.createElement("div");
    tile.className = "v2-pack-card";
    const t = document.createElement("div");
    t.className = "v2-mono-meta";
    t.textContent = label;
    const v = document.createElement("div");
    v.className = "v2-pack-title";
    v.textContent = valueText;
    tile.appendChild(t);
    tile.appendChild(v);
    return tile;
  }

  function renderAnalytics(snap) {
    if (!el.statsPanel || el.statsPanel.hidden) return;
    const nowMs = Date.now();
    const tzMin = _localTzOffsetMin();
    const sevenDay = AnalyticsVM.computeSevenDayAnalytics(snap.reviewHistory, nowMs, tzMin);
    lastWeakItems = AnalyticsVM.extractWeakCards(snap.decks, snap.reviewHistory, 20);

    if (el.summaryRow) {
      el.summaryRow.innerHTML = "";
      const accText = sevenDay.last7DaysAccuracyPct === null
        ? "—"
        : `${sevenDay.last7DaysAccuracyPct}%`;
      el.summaryRow.appendChild(_makeMetricTile("연속 학습일", `${sevenDay.streakDays}일`));
      el.summaryRow.appendChild(_makeMetricTile("최근 7일 복습", `${sevenDay.last7DaysTotal}회`));
      el.summaryRow.appendChild(_makeMetricTile("7일 정답률", accText));
      el.summaryRow.appendChild(_makeMetricTile("약점 카드", `${lastWeakItems.length}장`));
    }

    if (el.barsRow) {
      el.barsRow.innerHTML = "";
      sevenDay.dailyBars.forEach((day) => {
        const chip = document.createElement("span");
        chip.className = "v2-status-chip";
        chip.textContent = `${day.label} ${day.count}`;
        if (day.isToday) chip.setAttribute("aria-current", "date");
        el.barsRow.appendChild(chip);
      });
    }

    if (el.weakList) {
      el.weakList.innerHTML = "";
      lastWeakItems.slice(0, 8).forEach((item) => {
        const li = document.createElement("li");
        const front = String(item.card.front || "").trim().slice(0, 40);
        const back = String(item.card.back || "").trim().slice(0, 36);
        li.textContent = `${front} → ${back} (오답 ${item.missCount} · 재학습 ${item.lapses} · ${item.sourceDeckTitle})`;
        el.weakList.appendChild(li);
      });
    }

    if (el.weakEmpty) {
      el.weakEmpty.hidden = lastWeakItems.length > 0;
    }
    if (el.btnStartWeak) {
      el.btnStartWeak.disabled = lastWeakItems.length === 0;
      el.btnStartWeak.textContent = lastWeakItems.length > 0
        ? `약점 카드 ${lastWeakItems.length}장 집중 복습 시작`
        : "약점 카드 없음";
    }
  }

  if (el.btnStartWeak) {
    el.btnStartWeak.addEventListener("click", () => {
      const built = AnalyticsVM.buildWeakFocusDeck(lastWeakItems);
      if (!built.ok) {
        bd.showStatus("집중 복습할 약점 카드가 아직 없습니다.", true);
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
      bd.showStatus(`약점 집중 복습 덱(${built.deck.cards.length}장)을 열었습니다!`, false);
      bd.render();
    });
  }

  bd.onRender((snap) => renderAnalytics(snap));
  renderAnalytics(store.getSnapshot());
  });
})();

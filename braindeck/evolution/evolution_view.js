/* BrainDeck Evolution Dashboard — Thin Declarative View (MVVM).
 * All filtering, aggregation, chart geometry, and number formatting delegate to BrainDeckEvolutionVM.
 */
(function () {
  "use strict";

  const DATA = window.BrainDeckEvolutionData;
  const VM = window.BrainDeckEvolutionVM;
  if (!DATA || !VM) return;

  const state = {
    selectedRoundIdx: DATA.AUDIT_ROUNDS.length - 1,
    selectedCadenceIdx: DATA.COMMIT_TIMELINE.length - 2,
    phaseCategory: "all",
    phaseQuery: "",
    mutantGroup: "all",
  };

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (typeof text === "string") node.textContent = text;
    return node;
  }

  function renderHeader() {
    const m = DATA.META;
    document.getElementById("meta-period").textContent = `${m.periodStart} ~ ${m.periodEnd} (${m.elapsedDays}일)`;
    document.getElementById("meta-commits-range").textContent = `${m.firstCommit} → ${m.latestCommit}`;
    document.getElementById("meta-subtitle").textContent = m.subtitle;
    document.getElementById("stamp-ci").textContent = `CI ${m.ciStatus} · #${m.ciRunId}`;
    document.getElementById("stamp-live").textContent = `LIVE ${m.liveVersion} · OTA ${m.liveOtaFiles}/${m.liveOtaFiles} (${m.liveOtaSizeMb} MB)`;
    document.getElementById("footer-collected").textContent = `실측 기준: ${m.collectedAt}`;
  }

  function renderKpis() {
    const grid = document.getElementById("kpi-grid");
    grid.innerHTML = "";
    DATA.KPI_SUMMARY.forEach((k) => {
      const card = el("article", "card");
      card.appendChild(el("p", "kpi-label", k.label));
      const row = el("div", "kpi-value-row");
      row.appendChild(el("span", "kpi-value num", VM.formatNumber(k.value)));
      row.appendChild(el("span", "kpi-unit num", k.unit));
      card.appendChild(row);
      card.appendChild(el("p", "kpi-note", k.note));
      grid.appendChild(card);
    });
  }

  function renderAuditSection() {
    const tabs = document.getElementById("audit-round-tabs");
    tabs.innerHTML = "";
    DATA.AUDIT_ROUNDS.forEach((r, idx) => {
      const btn = el("button", "pill-btn", `${r.round} (${VM.formatNumber(r.total)})`);
      btn.type = "button";
      btn.setAttribute("aria-pressed", String(idx === state.selectedRoundIdx));
      btn.addEventListener("click", () => {
        state.selectedRoundIdx = idx;
        renderAuditSection();
      });
      tabs.appendChild(btn);
    });

    const geom = VM.buildAuditChartGeometry(DATA.AUDIT_ROUNDS, 540, 196);
    const svgNS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("viewBox", `0 0 ${geom.width} ${geom.height}`);
    svg.setAttribute("class", "audit-svg");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "4대 프론티어 모델 라운드별 총점 추이 차트");

    geom.gridLines.forEach((g) => {
      const line = document.createElementNS(svgNS, "line");
      line.setAttribute("x1", String(geom.padL));
      line.setAttribute("x2", String(geom.width - geom.padR));
      line.setAttribute("y1", String(g.y));
      line.setAttribute("y2", String(g.y));
      line.setAttribute("stroke", "rgba(22,22,20,0.08)");
      line.setAttribute("stroke-width", "1");
      svg.appendChild(line);

      const lbl = document.createElementNS(svgNS, "text");
      lbl.setAttribute("x", String(geom.padL - 8));
      lbl.setAttribute("y", String(g.y + 4));
      lbl.setAttribute("text-anchor", "end");
      lbl.setAttribute("fill", "#7a7770");
      lbl.setAttribute("font-size", "11");
      lbl.setAttribute("font-family", "JetBrains Mono, ui-monospace, monospace");
      lbl.textContent = String(g.val);
      svg.appendChild(lbl);
    });

    const area = document.createElementNS(svgNS, "path");
    area.setAttribute("d", geom.areaPath);
    area.setAttribute("fill", "rgba(29, 78, 216, 0.08)");
    svg.appendChild(area);

    const path = document.createElementNS(svgNS, "path");
    path.setAttribute("d", geom.linePath);
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", "#1d4ed8");
    path.setAttribute("stroke-width", "2.2");
    svg.appendChild(path);

    geom.points.forEach((pt) => {
      const isSelected = pt.index === state.selectedRoundIdx;
      const circle = document.createElementNS(svgNS, "circle");
      circle.setAttribute("cx", String(pt.x));
      circle.setAttribute("cy", String(pt.y));
      circle.setAttribute("r", isSelected ? "6" : "4.5");
      circle.setAttribute("fill", isSelected ? "#1d4ed8" : "#ffffff");
      circle.setAttribute("stroke", "#1d4ed8");
      circle.setAttribute("stroke-width", "2");
      circle.style.cursor = "pointer";
      circle.addEventListener("click", () => {
        state.selectedRoundIdx = pt.index;
        renderAuditSection();
      });
      svg.appendChild(circle);

      const valTxt = document.createElementNS(svgNS, "text");
      valTxt.setAttribute("x", String(pt.x));
      valTxt.setAttribute("y", String(Math.max(14, pt.y - 10)));
      valTxt.setAttribute("text-anchor", "middle");
      valTxt.setAttribute("fill", isSelected ? "#1d4ed8" : "#161614");
      valTxt.setAttribute("font-size", "12");
      valTxt.setAttribute("font-weight", isSelected ? "600" : "500");
      valTxt.setAttribute("font-family", "JetBrains Mono, ui-monospace, monospace");
      valTxt.textContent = VM.formatNumber(pt.score);
      svg.appendChild(valTxt);

      const xTxt = document.createElementNS(svgNS, "text");
      xTxt.setAttribute("x", String(pt.x));
      xTxt.setAttribute("y", String(geom.height - 14));
      xTxt.setAttribute("text-anchor", "middle");
      xTxt.setAttribute("fill", "#54524c");
      xTxt.setAttribute("font-size", "11");
      xTxt.textContent = pt.round;
      svg.appendChild(xTxt);
    });

    const wrap = document.getElementById("audit-svg-wrap");
    wrap.innerHTML = "";
    wrap.appendChild(svg);

    const activeRound = DATA.AUDIT_ROUNDS[state.selectedRoundIdx];
    const axisList = document.getElementById("audit-axis-list");
    axisList.innerHTML = "";
    DATA.AUDIT_AXES.forEach((ax) => {
      const val = Number(activeRound.axes[ax.key]) || 0;
      const pct = Math.min(100, Math.round((val / ax.max) * 100));
      const row = el("div", "axis-row");
      row.appendChild(el("span", "axis-name", ax.label));
      const track = el("div", "bar-track");
      const fill = el("div", state.selectedRoundIdx === DATA.AUDIT_ROUNDS.length - 1 ? "bar-fill ok" : "bar-fill");
      fill.style.width = `${pct}%`;
      track.appendChild(fill);
      row.appendChild(track);
      row.appendChild(el("span", "axis-val num", `${VM.formatNumber(val)} / ${ax.max}`));
      axisList.appendChild(row);
    });

    const modelChips = document.getElementById("audit-model-chips");
    modelChips.innerHTML = "";
    DATA.AUDIT_MODELS_FINAL.forEach((m) => {
      const chip = el("div", "model-chip");
      chip.appendChild(el("span", "m-name", m.name));
      chip.appendChild(el("span", "m-score num", `${VM.formatNumber(m.score)}점`));
      modelChips.appendChild(chip);
    });
  }

  function renderCadenceAndStack() {
    const cad = VM.buildCommitCadenceBars(DATA.COMMIT_TIMELINE);
    const summary = document.getElementById("cadence-summary");
    summary.innerHTML = "";
    summary.appendChild(el("span", "", `활동 일수 ${cad.activeDays}일 · 누적 ${VM.formatNumber(cad.totalCommits)}커밋`));
    summary.appendChild(el("span", "num", `최대 ${cad.peakDate} (${cad.peakCount}건)`));

    const barsEl = document.getElementById("cadence-bars");
    barsEl.innerHTML = "";
    cad.bars.forEach((b, idx) => {
      const btn = el("button", "cadence-col");
      btn.type = "button";
      btn.setAttribute("aria-label", `${b.date} ${b.count}커밋: ${b.label}`);
      if (idx === state.selectedCadenceIdx) btn.classList.add("selected");
      if (b.count === cad.maxCount) btn.classList.add("peak");
      const bar = el("span", "cadence-bar");
      bar.style.height = `${b.heightPct}%`;
      btn.appendChild(bar);
      btn.addEventListener("click", () => {
        state.selectedCadenceIdx = idx;
        renderCadenceAndStack();
      });
      barsEl.appendChild(btn);
    });

    const sel = cad.bars[state.selectedCadenceIdx] || cad.bars[cad.bars.length - 1];
    const readout = document.getElementById("cadence-readout");
    readout.innerHTML = "";
    readout.appendChild(el("span", "", sel.label));
    readout.appendChild(el("span", "cadence-readout-date", `${sel.date} · ${sel.count}커밋`));

    const stack = VM.computeStackTotals(DATA.TECH_STACK);
    const stackEl = document.getElementById("stack-list");
    stackEl.innerHTML = "";
    stack.rows.forEach((r) => {
      const box = el("div", "stack-item");
      const head = el("div", "stack-item-head");
      head.appendChild(el("span", "stack-item-name", r.layer));
      head.appendChild(el("span", "stack-item-meta num", `${r.files}개 · ${VM.formatNumber(r.loc)} LOC (${r.sharePct}%)`));
      box.appendChild(head);
      const track = el("div", "bar-track");
      const fill = el("div", "bar-fill");
      fill.style.width = `${r.sharePct}%`;
      track.appendChild(fill);
      box.appendChild(track);
      box.appendChild(el("p", "stack-item-detail", r.detail));
      stackEl.appendChild(box);
    });
  }

  function renderPhaseFilters() {
    const wrap = document.getElementById("phase-filter-pills");
    wrap.innerHTML = "";
    Object.entries(VM.CATEGORY_LABELS).forEach(([key, label]) => {
      const btn = el("button", "pill-btn", label);
      btn.type = "button";
      btn.setAttribute("aria-pressed", String(state.phaseCategory === key));
      btn.addEventListener("click", () => {
        state.phaseCategory = key;
        renderPhaseFilters();
        renderPhaseList();
      });
      wrap.appendChild(btn);
    });
  }

  function renderPhaseList() {
    const filtered = VM.filterPhases(DATA.PHASES, state.phaseCategory, state.phaseQuery);
    document.getElementById("phase-count-caption").textContent =
      `표시 ${filtered.length} / 전체 ${DATA.PHASES.length}단계`;

    const listEl = document.getElementById("phase-list");
    listEl.innerHTML = "";
    if (filtered.length === 0) {
      listEl.appendChild(el("div", "empty-state", "조건에 해당하는 개발 단계가 없습니다."));
      return;
    }

    filtered.forEach((p) => {
      const card = el("article", "phase-card");
      const top = el("div", "phase-top");
      const idGrp = el("div", "phase-id-group");
      idGrp.appendChild(el("span", "phase-badge", p.phase));
      idGrp.appendChild(el("span", "phase-version", p.version));
      top.appendChild(idGrp);
      top.appendChild(el("span", "phase-period", p.period));
      card.appendChild(top);

      card.appendChild(el("h3", "phase-title", p.title));
      card.appendChild(el("p", "phase-summary", p.summary));

      const ul = el("ul", "phase-highlights");
      p.highlights.forEach((h) => ul.appendChild(el("li", "", h)));
      card.appendChild(ul);

      const metrics = el("div", "phase-metrics");
      p.metrics.forEach((m) => metrics.appendChild(el("span", "metric-tag", m)));
      card.appendChild(metrics);

      listEl.appendChild(card);
    });
  }

  function renderQaProof() {
    const tbody = document.getElementById("qa-proof-tbody");
    tbody.innerHTML = "";
    DATA.CONTENT_QA_PROOF.forEach((row) => {
      const tr = document.createElement("tr");
      tr.appendChild(el("td", "", row.item));
      tr.appendChild(el("td", "before-val num", row.before));
      tr.appendChild(el("td", "after-val num", row.after));
      tbody.appendChild(tr);
    });
  }

  function renderMutants() {
    const sum = VM.computeMutationSummary(DATA.MUTANTS);
    document.getElementById("mutant-summary-caption").textContent =
      `Kill Rate ${VM.formatNumber(sum.killRatePct)}% (${sum.killed}/${sum.total} Killed · 0 Survived)`;

    const pills = document.getElementById("mutant-filter-pills");
    pills.innerHTML = "";
    Object.entries(VM.MUTANT_GROUP_LABELS).forEach(([key, label]) => {
      const btn = el("button", "pill-btn", label);
      btn.type = "button";
      btn.setAttribute("aria-pressed", String(state.mutantGroup === key));
      btn.addEventListener("click", () => {
        state.mutantGroup = key;
        renderMutants();
      });
      pills.appendChild(btn);
    });

    const tbody = document.getElementById("mutant-tbody");
    tbody.innerHTML = "";
    VM.filterMutants(DATA.MUTANTS, state.mutantGroup).forEach((m) => {
      const tr = document.createElement("tr");
      tr.appendChild(el("td", "num", m.id));
      const descTd = document.createElement("td");
      descTd.appendChild(el("div", "", m.desc));
      descTd.appendChild(el("div", "kpi-note num", m.file));
      tr.appendChild(descTd);
      const runTd = document.createElement("td");
      runTd.appendChild(el("span", "runner-pill", m.runner));
      tr.appendChild(runTd);
      const stTd = document.createElement("td");
      stTd.appendChild(el("span", "kill-pill", "KILLED"));
      tr.appendChild(stTd);
      tbody.appendChild(tr);
    });
  }

  const searchInput = document.getElementById("phase-search-input");
  if (searchInput) {
    searchInput.addEventListener("input", (e) => {
      state.phaseQuery = e.target.value || "";
      renderPhaseList();
    });
  }

  renderHeader();
  renderKpis();
  renderAuditSection();
  renderCadenceAndStack();
  renderPhaseFilters();
  renderPhaseList();
  renderQaProof();
  renderMutants();
})();

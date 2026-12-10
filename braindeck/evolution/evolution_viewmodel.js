/* BrainDeck Evolution Dashboard — Pure MVVM ViewModel (ZERO DOM, ZERO I/O).
 * Handles filtering, aggregation, SVG chart geometry, and deterministic Korean number formatting.
 */
(function (root) {
  "use strict";

  const CATEGORY_LABELS = Object.freeze({
    all: "전체 11단계",
    engine: "엔진·아키텍처",
    content: "콘텐츠·커리큘럼",
    ux: "UX·3-Mode·모바일",
    security: "보안·IP·컴플라이언스",
    quality: "품질·CI·변이 게이트",
  });

  const MUTANT_GROUP_LABELS = Object.freeze({
    all: "전체 15종",
    v28: "V2.8 신규 (M13~M15)",
    v2: "V2 셸·도메인 (M4~M8)",
    core: "Rust Core (M1~M3)",
    security: "OTA·보안 (M9~M11)",
    quality: "정적 게이트 (M12)",
  });

  function formatNumber(n) {
    if (typeof n !== "number" || !Number.isFinite(n)) return "집계 없음";
    if (Number.isInteger(n)) return n.toLocaleString("ko-KR");
    return n.toLocaleString("ko-KR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  }

  function filterPhases(phases, category, query) {
    const list = Array.isArray(phases) ? phases : [];
    const cat = typeof category === "string" && category.trim() ? category.trim() : "all";
    const q = typeof query === "string" ? query.trim().toLowerCase() : "";
    return list.filter((p) => {
      if (cat !== "all" && p.category !== cat) return false;
      if (!q) return true;
      const hay = [
        p.phase,
        p.version,
        p.title,
        p.summary,
        ...(Array.isArray(p.highlights) ? p.highlights : []),
        ...(Array.isArray(p.metrics) ? p.metrics : []),
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }

  function filterMutants(mutants, group) {
    const list = Array.isArray(mutants) ? mutants : [];
    const g = typeof group === "string" && group.trim() ? group.trim() : "all";
    if (g === "all") return list.slice();
    return list.filter((m) => m.group === g);
  }

  function computeStackTotals(stack) {
    const list = Array.isArray(stack) ? stack : [];
    const totalFiles = list.reduce((acc, s) => acc + (Number(s.files) || 0), 0);
    const totalLoc = list.reduce((acc, s) => acc + (Number(s.loc) || 0), 0);
    const rows = list.map((s) => {
      const loc = Number(s.loc) || 0;
      const pct = totalLoc > 0 ? Math.round((loc / totalLoc) * 1000) / 10 : 0;
      return Object.freeze({ ...s, sharePct: pct });
    });
    return Object.freeze({ totalFiles, totalLoc, rows: Object.freeze(rows) });
  }

  function buildAuditChartGeometry(rounds, width, height) {
    const list = Array.isArray(rounds) ? rounds : [];
    const padL = 44;
    const padR = 28;
    const padT = 24;
    const padB = 42;
    const innerW = Math.max(100, width - padL - padR);
    const innerH = Math.max(80, height - padT - padB);
    const stepX = list.length > 1 ? innerW / (list.length - 1) : 0;

    const points = list.map((r, idx) => {
      const score = Math.max(0, Math.min(100, Number(r.total) || 0));
      const x = Math.round((padL + idx * stepX) * 10) / 10;
      const y = Math.round((padT + innerH * (1 - score / 100)) * 10) / 10;
      return Object.freeze({
        index: idx,
        round: r.round,
        label: r.label,
        score,
        x,
        y,
      });
    });

    const linePath = points.map((p, i) => `${i === 0 ? "M" : "L"}${p.x},${p.y}`).join(" ");
    const baselineY = padT + innerH;
    const areaPath = points.length
      ? `${linePath} L${points[points.length - 1].x},${baselineY} L${points[0].x},${baselineY} Z`
      : "";

    const gridLines = [0, 25, 50, 75, 100].map((val) => ({
      val,
      y: Math.round((padT + innerH * (1 - val / 100)) * 10) / 10,
    }));

    return Object.freeze({
      width,
      height,
      padL,
      padR,
      padT,
      padB,
      baselineY,
      points: Object.freeze(points),
      linePath,
      areaPath,
      gridLines: Object.freeze(gridLines),
    });
  }

  function buildCommitCadenceBars(timeline) {
    const list = Array.isArray(timeline) ? timeline : [];
    const maxCount = list.reduce((m, item) => Math.max(m, Number(item.count) || 0), 1);
    const totalCommits = list.reduce((sum, item) => sum + (Number(item.count) || 0), 0);
    const peak = list.reduce(
      (best, item) => ((Number(item.count) || 0) > (Number(best.count) || 0) ? item : best),
      { date: "", count: 0, label: "" }
    );
    const bars = list.map((item) => {
      const count = Number(item.count) || 0;
      const heightPct = Math.max(6, Math.round((count / maxCount) * 100));
      const shortDate = typeof item.date === "string" && item.date.length >= 10
        ? item.date.slice(5).replace("-", "/")
        : "";
      return Object.freeze({
        ...item,
        shortDate,
        heightPct,
      });
    });
    return Object.freeze({
      totalCommits,
      activeDays: list.length,
      maxCount,
      peakDate: peak.date,
      peakCount: peak.count,
      bars: Object.freeze(bars),
    });
  }

  function computeMutationSummary(mutants) {
    const list = Array.isArray(mutants) ? mutants : [];
    const total = list.length;
    const killed = list.filter((m) => m.status === "killed").length;
    const killRatePct = total > 0 ? Math.round((killed / total) * 1000) / 10 : 0;
    return Object.freeze({ total, killed, survived: total - killed, killRatePct });
  }

  const api = Object.freeze({
    CATEGORY_LABELS,
    MUTANT_GROUP_LABELS,
    formatNumber,
    filterPhases,
    filterMutants,
    computeStackTotals,
    buildAuditChartGeometry,
    buildCommitCadenceBars,
    computeMutationSummary,
  });

  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.BrainDeckEvolutionVM = api;
})(typeof globalThis !== "undefined" ? globalThis : this);

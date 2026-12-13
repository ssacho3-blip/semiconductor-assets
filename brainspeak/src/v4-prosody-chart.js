/**
 * Pure SVG Pitch Contour (Prosody) Overlay & L1 Watchlist Renderer (Zero External Deps, Zero Fabricated Status).
 * Visualizes Zero-Crate Rust F0 semitone contour (user) vs Native Kokoro reference contour.
 */

function esc(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildPolylinePoints(bins, width, height, padX, padY) {
  if (!Array.isArray(bins) || bins.length === 0) return [];
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;
  const segments = [];
  let cur = [];
  for (let i = 0; i < bins.length; i += 1) {
    const v = bins[i];
    if (typeof v !== "number" || !Number.isFinite(v)) {
      if (cur.length >= 2) segments.push(cur.join(" "));
      cur = [];
      continue;
    }
    const clamped = Math.max(-10, Math.min(10, v));
    const x = padX + (bins.length > 1 ? (i / (bins.length - 1)) * innerW : innerW / 2);
    const y = padY + ((10 - clamped) / 20) * innerH;
    cur.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }
  if (cur.length >= 2) segments.push(cur.join(" "));
  return segments;
}

export function buildProsodyOverlayHtml({
  userBins = [],
  refBins = null,
  f0MeanHz = 0,
  semitoneSd = 0,
  tailFadeWarning = false,
  tailDropDb = 0,
  gop = null,
} = {}) {
  const w = 320;
  const h = 92;
  const padX = 10;
  const padY = 10;
  const userSegs = buildPolylinePoints(userBins, w, h, padX, padY);
  const refSegs = Array.isArray(refBins) ? buildPolylinePoints(refBins, w, h, padX, padY) : [];
  const midY = (h / 2).toFixed(1);

  const hasUserCurve = userSegs.length > 0;
  const svgHtml = hasUserCurve
    ? `<svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}" role="img" aria-label="억양 피치 곡선 비교" style="display:block;background:rgba(15,23,42,0.45);border-radius:8px;border:1px solid var(--border);">
        <line x1="${padX}" y1="${midY}" x2="${w - padX}" y2="${midY}" stroke="rgba(148,163,184,0.3)" stroke-dasharray="3 3" stroke-width="1" />
        ${refSegs.map((pts) => `<polyline fill="none" stroke="#14b8a6" stroke-width="2" stroke-dasharray="4 3" points="${pts}" />`).join("")}
        ${userSegs.map((pts) => `<polyline fill="none" stroke="#38bdf8" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" points="${pts}" />`).join("")}
      </svg>`
    : `<div class="muted small">유성음 피치 구간이 짧아 억양 곡선을 표시하지 않았습니다.</div>`;

  const badges = [];
  if (Number(f0MeanHz) > 0) {
    badges.push(`<span class="chip">평균 F0 ${Math.round(Number(f0MeanHz))}Hz · 억양폭 ±${Number(semitoneSd || 0).toFixed(1)}반음</span>`);
  }
  if (tailFadeWarning) {
    badges.push(`<span class="chip chip-warn">말끝 힘 빠짐 -${Number(tailDropDb || 0).toFixed(1)}dB</span>`);
  }
  if (gop && gop.status === "READY" && typeof gop.gop_score === "number") {
    badges.push(`<span class="chip chip-good">CTC 발음 확신도 ${gop.gop_score.toFixed(1)}점</span>`);
  } else if (gop && gop.status === "UNAVAILABLE") {
    badges.push(`<span class="chip">CTC 발음 분석 미탑재 (UNAVAILABLE)</span>`);
  }

  const l1List = Array.isArray(gop?.l1_watchlist) ? gop.l1_watchlist.slice(0, 3) : [];
  const l1Html = l1List.length > 0
    ? `<div class="muted small" style="margin-top:6px;">
        <strong>한국인 발음 주의 (텍스트 체크):</strong>
        ${l1List.map((item) => `<span>${esc(item.phoneme_group)} (${esc((item.sample_words || []).join(", "))})</span>`).join(" · ")}
      </div>`
    : "";

  return `
    <div class="prosody-box" style="margin-top:10px;padding:10px;border:1px solid var(--border);border-radius:10px;">
      <div class="row-between" style="margin-bottom:6px;">
        <strong class="small">억양(Prosody) 피치 곡선</strong>
        <span class="muted small">${refSegs.length > 0 ? "청록 점선: 원어민 · 하늘 실선: 내 억양" : "하늘 실선: 내 억양 (Rust F0 실측)"}</span>
      </div>
      ${svgHtml}
      ${badges.length > 0 ? `<div class="chip-row" style="margin-top:6px;">${badges.join("")}</div>` : ""}
      ${l1Html}
    </div>
  `;
}

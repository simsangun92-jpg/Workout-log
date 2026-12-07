/* charts.js — 의존성 없는 SVG 차트 */
import { fmtNum, fmtDate, parseISO } from "./util.js?v=174";

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

/**
 * 꺾은선 차트
 * @param {Array<{date:string,value:number}>} series
 */
export function lineChart(series, opts = {}) {
  const {
    height = 168, unit = "kg", color = "#f97316", digits = 1,
    yPad = 0.15, showLast = true, emptyText = "기록이 2개 이상이면 추이가 보입니다"
  } = opts;
  const pts = (series || []).filter((p) => Number.isFinite(Number(p.value)));
  if (pts.length === 0) {
    return `<div class="empty" style="padding:18px"><b>${esc(emptyText)}</b><span class="tiny">몸 기록을 추가해 주세요</span></div>`;
  }
  const W = 340, H = height, padL = 34, padR = 12, padT = 14, padB = 32;
  const vals = pts.map((p) => Number(p.value));
  let min = Math.min(...vals), max = Math.max(...vals);
  if (min === max) { min -= 1; max += 1; }
  const span = max - min;
  min -= span * yPad; max += span * yPad;
  const x = (i) => padL + (pts.length === 1 ? (W - padL - padR) / 2 : (i * (W - padL - padR)) / (pts.length - 1));
  const y = (v) => padT + (1 - (v - min) / (max - min)) * (H - padT - padB);

  const line = pts.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(" ");
  const area = `${line} L${x(pts.length - 1).toFixed(1)},${H - padB} L${x(0).toFixed(1)},${H - padB} Z`;
  const gid = `g${Math.random().toString(36).slice(2, 7)}`;

  const grid = [0, 0.5, 1].map((t) => {
    const v = min + (max - min) * (1 - t);
    const yy = padT + t * (H - padT - padB);
    return `<line x1="${padL}" x2="${W - padR}" y1="${yy.toFixed(1)}" y2="${yy.toFixed(1)}" stroke="#2a2c33" stroke-width="1" stroke-dasharray="3 4"/>
      <text x="${padL - 6}" y="${(yy + 3.5).toFixed(1)}" text-anchor="end" font-size="9" fill="#6b7280">${fmtNum(v, digits)}</text>`;
  }).join("");

  const dots = pts.map((p, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(p.value).toFixed(1)}" r="${i === pts.length - 1 ? 3.6 : 2.4}" fill="${i === pts.length - 1 ? color : "#101012"}" stroke="${color}" stroke-width="1.8"/>`).join("");

  const first = pts[0], last = pts[pts.length - 1];
  const lastLabel = showLast ? `
    <g transform="translate(${Math.min(W - padR - 30, Math.max(padL + 28, x(pts.length - 1))).toFixed(1)},${Math.max(12, y(last.value) - 12).toFixed(1)})">
      <rect x="-27" y="-11" width="54" height="17" rx="6" fill="${color}" opacity="0.16"/>
      <text x="0" y="1.5" text-anchor="middle" font-size="10.5" font-weight="800" fill="${color}">${digits > 0 ? Number(last.value).toFixed(digits) : fmtNum(last.value)}${unit}</text>
    </g>` : "";

  const dateLbl = (p) => { const d = parseISO(p.date); return d ? `${d.getMonth() + 1}/${d.getDate()}` : ""; };
  const midIdx = Math.floor((pts.length - 1) / 2);
  const xlabels = pts.length > 1 ? `
    <text x="${padL}" y="${H - 10}" font-size="9" fill="#6b7280">${esc(dateLbl(first))}</text>
    ${pts.length > 2 ? `<text x="${x(midIdx).toFixed(1)}" y="${H - 10}" font-size="9" fill="#6b7280" text-anchor="middle">${esc(dateLbl(pts[midIdx]))}</text>` : ""}
    <text x="${W - padR}" y="${H - 10}" font-size="9" fill="#6b7280" text-anchor="end">${esc(dateLbl(last))}</text>` : "";

  return `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" role="img" aria-label="추이 그래프" style="display:block">
    <defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${color}" stop-opacity="0.30"/>
      <stop offset="100%" stop-color="${color}" stop-opacity="0"/>
    </linearGradient></defs>
    ${grid}
    <path d="${area}" fill="url(#${gid})"/>
    <path d="${line}" fill="none" stroke="${color}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>
    ${dots}${lastLabel}${xlabels}
  </svg>`;
}

export function miniSpark(values, { color = "#f97316", width = 74, height = 26 } = {}) {
  const vals = (values || []).filter(Number.isFinite);
  if (vals.length < 2) return "";
  const min = Math.min(...vals), max = Math.max(...vals);
  const span = max - min || 1;
  const d = vals.map((v, i) => `${i ? "L" : "M"}${(i * width) / (vals.length - 1)},${height - ((v - min) / span) * (height - 4) - 2}`).join(" ");
  return `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><path d="${d}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round"/></svg>`;
}

/** 부위 분포: [{label, count, color}] */
export function distributionBars(items) {
  const total = items.reduce((a, b) => a + b.count, 0) || 1;
  return `<div class="dist">${items.map((it) => `
    <div class="dist-row">
      <span class="dist-k">${esc(it.label)}</span>
      <span class="dist-bar"><i style="width:${Math.max(3, (it.count / total) * 100).toFixed(1)}%;background:${it.color}"></i></span>
      <span class="dist-v">${it.count}</span>
    </div>`).join("")}</div>`;
}

/** 세로 막대 (주차별 볼륨 등) */
export function barChart(series, { height = 120, color = "#f97316", unit = "" } = {}) {
  const pts = (series || []).filter((p) => Number.isFinite(Number(p.value)));
  if (!pts.length) return `<div class="empty" style="padding:16px"><b>아직 데이터가 없습니다</b></div>`;
  const W = 340, H = height, padB = 18, padT = 12;
  const max = Math.max(...pts.map((p) => Number(p.value))) || 1;
  const bw = Math.min(28, (W - 12) / pts.length * 0.62);
  const step = (W - 12) / pts.length;
  const bars = pts.map((p, i) => {
    const h = Math.max(2, (Number(p.value) / max) * (H - padT - padB));
    const x = 6 + i * step + (step - bw) / 2;
    return `<rect x="${x.toFixed(1)}" y="${(H - padB - h).toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="4" fill="${i === pts.length - 1 ? color : "#3b3e46"}"/>
      <text x="${(x + bw / 2).toFixed(1)}" y="${(H - padB - h - 4).toFixed(1)}" text-anchor="middle" font-size="8.5" fill="#9aa0aa">${Math.round(Number(p.value)).toLocaleString("ko-KR")}</text>
      <text x="${(x + bw / 2).toFixed(1)}" y="${H - 5}" text-anchor="middle" font-size="8.5" fill="#6b7280">${esc(p.label || "")}</text>`;
  }).join("");
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" style="display:block">${bars}</svg>`;
}

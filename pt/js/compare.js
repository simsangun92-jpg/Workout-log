/* compare.js — 비포/애프터 슬라이더 + 2분할 PNG 저장 */
import { esc, fmtDate, fmtDelta, fmtNum, downloadBlob } from "./util.js?v=176";

/** 슬라이더 비교 HTML */
export function compareHTML({ before, after, beforeLabel = "BEFORE", afterLabel = "AFTER", id = "" }) {
  if (!before && !after) return "";
  const b = before || after, a = after || before;
  return `<div class="cmp" data-cmp ${id ? `id="${esc(id)}"` : ""}>
    <div class="cmp layer before-layer" style="background-image:url('${esc(b)}')"></div>
    <div class="cmp layer after-layer" style="background-image:url('${esc(a)}')"></div>
    <span class="lbl left">${esc(beforeLabel)}</span>
    <span class="lbl right">${esc(afterLabel)}</span>
    <div class="handle"><div class="knob">⇄</div></div>
    <input type="range" min="0" max="100" value="50" step="0.5" aria-label="비포 애프터 비교 위치">
  </div>`;
}

export function initCompares(root = document) {
  root.querySelectorAll("[data-cmp]").forEach((box) => {
    if (box.dataset.ready) return;
    box.dataset.ready = "1";
    const input = box.querySelector("input[type=range]");
    const afterLayer = box.querySelector(".after-layer");
    const handle = box.querySelector(".handle");
    const knob = box.querySelector(".knob");
    const set = (v) => {
      afterLayer.style.clipPath = `inset(0 0 0 ${v}%)`;
      handle.style.left = `${v}%`;
      knob.style.left = `${v}%`;
    };
    input.addEventListener("input", () => set(input.value));
    set(input.value);
  });
}

/** canvas에 이미지 cover-fit */
function drawCover(ctx, img, x, y, w, h) {
  const ir = img.width / img.height;
  const r = w / h;
  let sx = 0, sy = 0, sw = img.width, sh = img.height;
  if (ir > r) { sw = img.height * r; sx = (img.width - sw) / 2; }
  else { sh = img.width / r; sy = (img.height - sh) / 2; }
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}

function loadImage(src) {
  return new Promise((resolve) => {
    const img = new Image();
    if (/^https?:/i.test(src)) img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/**
 * 상담·인스타용 2분할 비교 이미지 저장
 * @param {object} o {name, beforeUrl, afterUrl, beforeDate, afterDate, stats:[{label,text,tone}]}
 */
export async function exportComparePNG(o) {
  const W = 1080, H = 1350;
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const ctx = c.getContext("2d");

  // 배경
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, "#17181c");
  bg.addColorStop(1, "#0c0c0e");
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);

  // 헤더
  ctx.fillStyle = "#f97316";
  ctx.font = "800 26px -apple-system, 'Apple SD Gothic Neo', 'Noto Sans KR', sans-serif";
  ctx.fillText("BEFORE & AFTER", 64, 96);
  ctx.fillStyle = "#ffffff";
  ctx.font = "900 54px -apple-system, 'Apple SD Gothic Neo', 'Noto Sans KR', sans-serif";
  ctx.fillText(o.name || "회원", 62, 162);
  ctx.fillStyle = "#9aa0aa";
  ctx.font = "600 24px -apple-system, 'Apple SD Gothic Neo', 'Noto Sans KR', sans-serif";
  const range = [o.beforeDate, o.afterDate].filter(Boolean).map((d) => fmtDate(d, true)).join("  →  ");
  if (range) ctx.fillText(range, 64, 202);

  // 사진 2분할
  const padX = 56, gap = 12, top = 240, imgW = (W - padX * 2 - gap) / 2, imgH = 760;
  const [bImg, aImg] = await Promise.all([loadImage(o.beforeUrl || ""), loadImage(o.afterUrl || "")]);

  const drawPanel = (img, x, label, date) => {
    ctx.save();
    roundRect(ctx, x, top, imgW, imgH, 26);
    ctx.clip();
    ctx.fillStyle = "#202227"; ctx.fillRect(x, top, imgW, imgH);
    if (img) drawCover(ctx, img, x, top, imgW, imgH);
    else {
      ctx.fillStyle = "#4b5563";
      ctx.font = "600 26px -apple-system, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("사진 없음", x + imgW / 2, top + imgH / 2);
      ctx.textAlign = "left";
    }
    const grad = ctx.createLinearGradient(0, top + imgH - 160, 0, top + imgH);
    grad.addColorStop(0, "rgba(0,0,0,0)");
    grad.addColorStop(1, "rgba(0,0,0,0.75)");
    ctx.fillStyle = grad; ctx.fillRect(x, top + imgH - 160, imgW, 160);
    ctx.restore();

    // 라벨
    ctx.fillStyle = label === "BEFORE" ? "rgba(12,12,14,0.62)" : "rgba(249,115,22,0.95)";
    roundRect(ctx, x + 16, top + 16, 128, 44, 10); ctx.fill();
    ctx.fillStyle = label === "BEFORE" ? "#ffffff" : "#1a0e05";
    // (BEFORE는 어두운 칩 위 흰 글씨)
    ctx.font = "900 24px -apple-system, sans-serif";
    ctx.fillText(label, x + 34, top + 46);
    if (date) {
      ctx.fillStyle = "rgba(255,255,255,0.85)";
      ctx.font = "700 22px -apple-system, 'Apple SD Gothic Neo', sans-serif";
      ctx.textAlign = "right";
      ctx.fillText(fmtDate(date, true), x + imgW - 18, top + imgH - 22);
      ctx.textAlign = "left";
    }
  };
  drawPanel(bImg, padX, "BEFORE", o.beforeDate);
  drawPanel(aImg, padX + imgW + gap, "AFTER", o.afterDate);

  // 수치
  const stats = (o.stats || []).slice(0, 3);
  if (stats.length) {
    const sy = top + imgH + 34, sh = 150;
    const sw = (W - padX * 2 - gap * (stats.length - 1)) / stats.length;
    stats.forEach((s, i) => {
      const x = padX + i * (sw + gap);
      ctx.fillStyle = "#1b1c20";
      roundRect(ctx, x, sy, sw, sh, 20); ctx.fill();
      ctx.fillStyle = "#9aa0aa";
      ctx.font = "700 22px -apple-system, 'Apple SD Gothic Neo', sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(s.label, x + sw / 2, sy + 48);
      ctx.fillStyle = s.tone === "good" ? "#4ade80" : s.tone === "warn" ? "#f87171" : s.tone === "info" ? "#38bdf8" : s.tone === "none" ? "#6b7280" : "#ffffff";
      ctx.font = "900 44px -apple-system, 'Apple SD Gothic Neo', sans-serif";
      ctx.fillText(s.text, x + sw / 2, sy + 105);
      ctx.textAlign = "left";
    });
  }

  // 푸터
  ctx.fillStyle = "#3f434b";
  ctx.font = "700 20px -apple-system, 'Apple SD Gothic Neo', sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(o.footer || "PT MEMBER LOG", W / 2, H - 46);
  ctx.textAlign = "left";

  const blob = await new Promise((res) => c.toBlob(res, "image/png", 0.95));
  if (!blob) throw new Error("이미지 생성에 실패했습니다");
  const safe = (o.name || "member").replace(/[^\w가-힣]+/g, "_");
  const stamp = (o.afterDate || "").replace(/[^\d]/g, "") || "export";
  downloadBlob(blob, `BA_${safe}_${stamp}.png`);
  return true;
}

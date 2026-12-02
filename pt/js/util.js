/* util.js — 공통 헬퍼 */
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

export function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

export function uid(prefix = "id") {
  const t = Date.now().toString(36);
  const r = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${t}${r}`;
}

export function makeShareCode(len = 8) {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";
  const buf = new Uint8Array(len);
  (crypto.getRandomValues ? crypto : { getRandomValues: (a) => { for (let i = 0; i < a.length; i++) a[i] = Math.floor(Math.random() * 256); } }).getRandomValues(buf);
  for (let i = 0; i < len; i++) out += abc[buf[i] % abc.length];
  return out;
}

export const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

export function todayISO() {
  const d = new Date();
  const off = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - off).toISOString().slice(0, 10);
}

export function parseISO(s) {
  if (!s) return null;
  const m = String(s).match(/(\d{4})[-.\/]\s?(\d{1,2})[-.\/]\s?(\d{1,2})/);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

export function fmtDate(s, withYear = false) {
  const d = parseISO(s);
  if (!d) return s || "";
  const base = `${d.getMonth() + 1}/${d.getDate()}(${WEEKDAYS[d.getDay()]})`;
  return withYear ? `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}(${WEEKDAYS[d.getDay()]})` : base;
}

export function fmtDateLong(s) {
  const d = parseISO(s);
  if (!d) return s || "";
  return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 (${WEEKDAYS[d.getDay()]})`;
}

export function daysBetween(a, b) {
  const da = parseISO(a), db = parseISO(b);
  if (!da || !db) return null;
  return Math.round((db - da) / 86400000);
}

export function num(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = parseFloat(String(v).replace(/[^0-9.\-]/g, ""));
  return Number.isFinite(n) ? n : null;
}

/** 무게 표기: 60 / 60.5 / 7핀 / 15lb */
export function parseWeight(v) {
  const s = String(v ?? "").trim();
  const n = num(s);
  if (n === null) return { num: null, pin: /핀/.test(s), unit: "" };
  const pin = /핀/.test(s);
  const unit = pin ? "핀" : /lb/i.test(s) ? "lb" : "kg";
  return { num: n, pin, unit };
}

export function fmtNum(n, digits = 1) {
  if (n === null || n === undefined || !Number.isFinite(Number(n))) return "–";
  const v = Number(n);
  return Number.isInteger(v) ? String(v) : v.toFixed(digits).replace(/\.0+$/, "");
}

export function fmt1(n) {
  if (n === null || n === undefined || !Number.isFinite(Number(n))) return "–";
  return Number(n).toFixed(1);
}

export function fmtDelta(n, digits = 1, unit = "") {
  if (n === null || n === undefined || !Number.isFinite(Number(n))) return null;
  const v = Math.round(Number(n) * 10 ** digits) / 10 ** digits;
  if (v === 0) return `±0${unit}`;
  const txt = digits > 0 ? Number(v).toFixed(digits) : String(Math.round(v));
  return `${v > 0 ? "+" : ""}${txt}${unit}`;
}

export function fmtVolume(n) {
  if (!Number.isFinite(n)) return "–";
  return Math.round(n).toLocaleString("ko-KR");
}

export function sum(arr) {
  return arr.reduce((a, b) => a + (Number.isFinite(b) ? b : 0), 0);
}

export function byDateDesc(a, b) {
  return String(b.date || b.log_date || "").localeCompare(String(a.date || a.log_date || ""));
}

/* ---------------- UI: toast ---------------- */
let toastTimer = null;
export function toast(msg, opts = {}) {
  const root = $("#toast-root");
  if (!root) return;
  const el = document.createElement("div");
  el.className = "toast";
  el.innerHTML = `<span>${esc(msg)}</span>${opts.undo ? `<button class="undo" data-toast-undo>되돌리기</button>` : ""}`;
  root.appendChild(el);
  const kill = () => { el.style.opacity = "0"; el.style.transform = "translateY(8px)"; setTimeout(() => el.remove(), 180); };
  let timer = setTimeout(kill, opts.duration || 2200);
  if (opts.undo) {
    el.querySelector("[data-toast-undo]").addEventListener("click", () => {
      clearTimeout(timer); kill(); opts.undo();
    });
  }
  while (root.children.length > 3) root.firstChild.remove();
}

/* ---------------- UI: sheet ---------------- */
export function openSheet(html, { onMount, dismissible = true } = {}) {
  const root = $("#sheet-root");
  root.innerHTML = `<div class="sheet-back"><div class="sheet" role="dialog" aria-modal="true">
    <div class="sheet-grip"></div>${html}</div></div>`;
  const back = $(".sheet-back", root);
  if (dismissible) {
    back.addEventListener("click", (e) => { if (e.target === back) closeSheet(); });
  }
  document.body.style.overflow = "hidden";
  if (onMount) onMount($(".sheet", root));
  return $(".sheet", root);
}

export function closeSheet() {
  const root = $("#sheet-root");
  root.innerHTML = "";
  document.body.style.overflow = "";
}

/* 사진을 카메라로 찍을지 갤러리에서 고를지 선택하는 시트.
   다른 시트 위에도 겹쳐 뜨도록 별도 루트(#pick-root)를 쓴다. */
export function pickPhotoSource(title, onPick) {
  let root = document.getElementById("pick-root");
  if (!root) { root = document.createElement("div"); root.id = "pick-root"; document.body.appendChild(root); }
  const prevOverflow = document.body.style.overflow;
  root.innerHTML = `<div class="sheet-back pick-back"><div class="sheet" role="dialog" aria-modal="true">
    <div class="sheet-grip"></div>
    <h3>${esc(title)}</h3>
    <p class="sub">사진을 어떻게 가져올까요?</p>
    <div class="pick-grid">
      <button type="button" class="pick-card" data-src="camera"><span class="em">📷</span><b>카메라로 찍기</b><span class="tiny">지금 바로 촬영</span></button>
      <button type="button" class="pick-card" data-src="gallery"><span class="em">🖼️</span><b>갤러리에서 고르기</b><span class="tiny">저장된 사진에서 선택</span></button>
    </div>
    <button type="button" class="btn block ghost mt10" data-pick-cancel>취소</button>
  </div></div>`;
  const back = root.querySelector(".sheet-back");
  const close = () => { root.innerHTML = ""; document.body.style.overflow = prevOverflow; };
  back.addEventListener("click", (e) => { if (e.target === back) close(); });
  root.querySelector("[data-pick-cancel]").onclick = close;
  root.querySelectorAll("[data-src]").forEach((b) => {
    b.onclick = () => { const src = b.dataset.src; close(); onPick(src); };
  });
  document.body.style.overflow = "hidden";
}

export function confirmSheet({ title, body = "", ok = "확인", cancel = "취소", danger = false }) {
  return new Promise((resolve) => {
    openSheet(`<h3>${esc(title)}</h3>${body ? `<p class="sub">${esc(body)}</p>` : ""}
      <div class="btn-row mt10">
        <button class="btn" data-cancel>${esc(cancel)}</button>
        <button class="btn ${danger ? "danger" : "primary"}" data-ok>${esc(ok)}</button>
      </div>`, {
      onMount(sheet) {
        sheet.querySelector("[data-cancel]").onclick = () => { closeSheet(); resolve(false); };
        sheet.querySelector("[data-ok]").onclick = () => { closeSheet(); resolve(true); };
      }
    });
  });
}

/* ---------------- files ---------------- */
export function compressImage(file, { max = 1280, quality = 0.82 } = {}) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("파일을 읽지 못했습니다"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("이미지 형식이 아닙니다"));
      img.onload = () => {
        let { width: w, height: h } = img;
        if (Math.max(w, h) > max) {
          const k = max / Math.max(w, h);
          w = Math.round(w * k); h = Math.round(h * k);
        }
        const c = document.createElement("canvas");
        c.width = w; c.height = h;
        const ctx = c.getContext("2d");
        ctx.drawImage(img, 0, 0, w, h);
        const type = /png/i.test(file.type) && file.size < 400000 ? "image/png" : "image/jpeg";
        resolve(c.toDataURL(type, quality));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch { ok = false; }
    ta.remove();
    return ok;
  }
}

/* ---------------- device feedback ---------------- */
export function vibrate(pattern = [80, 40, 80]) {
  try { navigator.vibrate && navigator.vibrate(pattern); } catch {}
}

let audioCtx = null;
export function beep(times = 2) {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const ctx = audioCtx;
    if (ctx.state === "suspended") ctx.resume();
    for (let i = 0; i < times; i++) {
      const t = ctx.currentTime + i * 0.28;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(880, t);
      osc.frequency.exponentialRampToValueAtTime(1180, t + 0.09);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.35, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t); osc.stop(t + 0.26);
    }
  } catch {}
}

export function scrollTopRestore(fn) {
  const y = window.scrollY;
  fn();
  window.scrollTo(0, y);
}

/* sharecard.js — 회원 데이터로 만드는 1080×1350 SNS 홍보 카드
 *
 *  · 카드에는 회원 이름·얼굴·사진을 넣지 않는다(익명). 숫자만 담는다.
 *  · 체중 기록이 2건 이상이면 '체중 변화' 카드(A),
 *    아니면 같은 종목의 첫 기록 vs 최근 기록 '기록 변화' 카드(B).
 *  · Canvas API 로만 그린다(외부 라이브러리 없음). DB 쓰기 없음(읽기 전용).
 */
import { openSheet, closeSheet, toast, downloadBlob, todayISO } from "./util.js?v=176";

const C = {
  bg: "#14161A", panel: "#1C1F25", panelHi: "#241a12",
  line: "#2A2E35", orange: "#FF7A2F", white: "#F5F6F8", gray: "#969CA6"
};
const W = 1080, H = 1350, PAD = 80;
const FONT = '"Pretendard","Apple SD Gothic Neo","Malgun Gothic","Noto Sans KR",sans-serif';
const f = (size, weight = 400) => `${weight} ${size}px ${FONT}`;

const num = (v) => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const kg = (v) => String(Math.round(Number(v) * 10) / 10).replace(/\.0$/, "");
const dayDiff = (a, b) => Math.round((new Date(b + "T00:00:00") - new Date(a + "T00:00:00")) / 86400000);
const weeksBetween = (a, b) => Math.max(1, Math.round(dayDiff(a, b) / 7));
const dateText = (iso, short = false) => {
  if (!iso) return "";
  const [y, m, d] = String(iso).split("-").map(Number);
  return short ? `${m}월 ${d}일` : `${y}년 ${m}월 ${d}일`;
};
const mdText = (iso) => (iso ? `${Number(iso.slice(5, 7))}월 ${Number(iso.slice(8, 10))}일` : "");

/* ---------------- 데이터 ---------------- */
function weightSeries(m) {
  return (m.bodyLogs || [])
    .map((l) => ({ date: l.date, w: num(l.weight) }))
    .filter((p) => p.date && p.w !== null && p.w > 0)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
}

function metricPairs(m) {
  const out = [];
  const pick = (key, label, unit, digits = 1) => {
    const s = (m.bodyLogs || [])
      .map((l) => ({ date: l.date, v: num(l[key]) }))
      .filter((p) => p.v !== null)
      .sort((a, b) => String(a.date).localeCompare(String(b.date)));
    if (s.length < 2) return;
    const a = s[0].v, b = s[s.length - 1].v;
    if (a === b) return;
    out.push(`${label} ${a.toFixed(digits)} → ${b.toFixed(digits)}${unit}`);
  };
  pick("smm", "골격근량", "kg");
  pick("fatKg", "체지방", "kg");
  pick("fatPct", "체지방률", "%");
  return out;
}

/* 같은 종목의 첫 기록 vs 최근 기록 (무게가 달라진 종목 중 상승폭이 가장 큰 것) */
function exerciseCompare(m) {
  const sessions = (m.sessions || []).slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const map = new Map();
  sessions.forEach((s) => {
    (s.exercises || []).forEach((ex) => {
      const name = String(ex.name || "").trim();
      if (!name) return;
      const sets = (ex.sets || []).filter((st) => num(st.w) !== null && num(st.w) > 0);
      if (!sets.length) return;
      const best = sets.reduce((a, b) => (num(b.w) > num(a.w) ? b : a));
      const used = (ex.sets || []).filter((st) => num(st.w) !== null || num(st.r) !== null).length || sets.length;
      const rec = { date: s.date, w: num(best.w), r: num(best.r) || 0, n: used };
      const arr = map.get(name) || [];
      arr.push(rec);
      map.set(name, arr);
    });
  });
  let best = null;
  map.forEach((arr, name) => {
    const list = arr.slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));
    if (list.length < 2) return;
    const first = list[0], last = list[list.length - 1];
    const gain = last.w - first.w;
    if (gain <= 0) return;
    const cand = { name, first, last, gain };
    if (!best || gain > best.gain || (gain === best.gain && list.length > best.count)) {
      best = { ...cand, count: list.length };
    }
  });
  return best;
}

/* ---------------- 그리기 도구 ---------------- */
function rr(ctx, x, y, w, h, r, fill, stroke = "", lw = 2) {
  ctx.beginPath();
  const p = ctx;
  p.moveTo(x + r, y);
  p.lineTo(x + w - r, y); p.quadraticCurveTo(x + w, y, x + w, y + r);
  p.lineTo(x + w, y + h - r); p.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  p.lineTo(x + r, y + h); p.quadraticCurveTo(x, y + h, x, y + h - r);
  p.lineTo(x, y + r); p.quadraticCurveTo(x, y, x + r, y);
  p.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
}

function txt(ctx, str, x, y, { size = 32, weight = 700, color = C.white, align = "left", baseline = "alphabetic" } = {}) {
  ctx.font = f(size, weight);
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = baseline;
  ctx.fillText(str, x, y);
  return ctx.measureText(str).width;
}

/* 줄바꿈(\n) + 폭 맞춤. 마지막 줄 아래 y 를 돌려준다. */
function wrapText(ctx, str, x, y, maxW, size, weight, color, lh) {
  ctx.font = f(size, weight);
  ctx.fillStyle = color;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  const lines = [];
  String(str).split("\n").forEach((para) => {
    let line = "";
    para.split(/\s+/).filter(Boolean).forEach((word) => {
      const test = line ? line + " " + word : word;
      if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = word; }
      else line = test;
    });
    if (line) lines.push(line);
  });
  lines.forEach((ln, i) => ctx.fillText(ln, x, y + i * lh));
  return y + Math.max(0, lines.length - 1) * lh;
}

function footer(ctx) {
  ctx.strokeStyle = C.line; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(PAD, 1210); ctx.lineTo(W - PAD, 1210); ctx.stroke();
  txt(ctx, "심상운 · 1:1 퍼스널트레이너", PAD, 1262, { size: 36, weight: 800 });
  txt(ctx, "회원 동의 후 게시 · 이름 비공개", W - PAD, 1258, { size: 22, weight: 600, color: C.gray, align: "right" });
  txt(ctx, "시니어 · 운동이 처음인 분을 위한 근력 수업", PAD, 1312, { size: 28, weight: 700, color: C.gray });
}

function header(ctx, label, note) {
  txt(ctx, label, PAD, 126, { size: 36, weight: 800, color: C.orange });
  txt(ctx, note, W - PAD, 126, { size: 30, weight: 600, color: C.gray, align: "right" });
}

/* ---------------- 카드 A · 체중 변화 ---------------- */
function drawWeightCard(ctx, m) {
  const s = weightSeries(m);
  const first = s[0], last = s[s.length - 1];
  const weeks = weeksBetween(first.date, last.date);
  const delta = Math.round((last.w - first.w) * 10) / 10;
  const w1txt = `${first.w.toFixed(1)}kg`, w2txt = `${last.w.toFixed(1)}kg`;

  ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);
  header(ctx, `${weeks}주 체중 변화`, "회원");

  /* 헤드라인: 시작 → 끝 (숫자는 크게) */
  ctx.textBaseline = "alphabetic";
  txt(ctx, w1txt, PAD, 252, { size: 88, weight: 800, color: C.white });
  const w1 = ctx.measureText(w1txt).width;
  txt(ctx, "→", PAD + w1 + 26, 246, { size: 64, weight: 700, color: C.white });
  txt(ctx, w2txt, PAD + w1 + 130, 252, { size: 88, weight: 800, color: C.orange });

  const deltaTxt = `${delta > 0 ? "+" : ""}${delta.toFixed(1)}kg · ${weeks}주`;
  txt(ctx, deltaTxt, PAD, 312, { size: 40, weight: 700, color: C.gray });

  /* 패널 + 꺾은선 */
  const px = PAD, py = 356, pw = W - PAD * 2, ph = 470;
  rr(ctx, px, py, pw, ph, 28, C.panel);
  const ix = px + 70, iy = py + 80, iw = pw - 140, ih = ph - 160;
  const vals = s.map((p) => p.w);
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const span = Math.max(0.1, hi - lo);
  const yOf = (v) => iy + ih - ((v - lo) / span) * ih * 0.86 - ih * 0.07;
  const xOf = (i) => ix + (s.length === 1 ? 0 : (i * iw) / (s.length - 1));

  ctx.strokeStyle = C.line; ctx.lineWidth = 2;
  [0, 0.5, 1].forEach((t) => {
    ctx.beginPath(); ctx.moveTo(ix, iy + ih * t); ctx.lineTo(ix + iw, iy + ih * t); ctx.stroke();
  });

  ctx.strokeStyle = C.orange; ctx.lineWidth = 5;
  ctx.lineJoin = "round"; ctx.lineCap = "round";
  ctx.beginPath();
  s.forEach((p, i) => { const x = xOf(i), y = yOf(p.w); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
  ctx.stroke();

  // 시작점(흰) — 라벨
  ctx.fillStyle = C.white;
  ctx.beginPath(); ctx.arc(xOf(0), yOf(first.w), 11, 0, Math.PI * 2); ctx.fill();
  txt(ctx, kg(first.w), xOf(0) + 26, yOf(first.w) + 11, { size: 30, weight: 700, color: C.white });
  // 끝점(주황)
  ctx.fillStyle = C.orange;
  ctx.beginPath(); ctx.arc(xOf(s.length - 1), yOf(last.w), 13, 0, Math.PI * 2); ctx.fill();

  /* 패널 아래 좌우 날짜 */
  txt(ctx, dateText(first.date), px, py + ph + 46, { size: 28, weight: 600, color: C.gray });
  txt(ctx, mdText(last.date), px + pw, py + ph + 46, { size: 28, weight: 700, color: C.orange, align: "right" });

  /* 캡션 2줄 + 회색 한 줄 */
  const line1 = "매일 체중을 적고, 주 두 번 수업.";
  const line2 = delta < -0.3
    ? "숫자가 오르내려도 선은 아래로 내려왔습니다."
    : delta > 0.3
      ? "숫자가 조금씩 위로, 그게 계획대로입니다."
      : "숫자는 그대로, 몸은 조금씩 달라지고 있습니다.";
  const grayLine = delta < -0.3
    ? `급하게 빠지지 않았습니다. ${weeks}주 동안 천천히, 대신 계속.`
    : `${weeks}주 동안 흔들리지 않고 이어 온 기록입니다.`;
  const y1 = wrapText(ctx, line1, PAD, 962, W - PAD * 2, 44, 700, C.white, 60);
  const y2 = wrapText(ctx, line2, PAD, y1 + 60, W - PAD * 2, 44, 700, C.white, 60);
  wrapText(ctx, grayLine, PAD, Math.max(1146, y2 + 58), W - PAD * 2, 33, 600, C.gray, 46);

  /* 골격근·체지방 — 값이 있는 것만 */
  const pairs = metricPairs(m);
  if (pairs.length) {
    ctx.font = f(30, 700);
    let line = pairs.join("   ·   ");
    while (pairs.length > 1 && ctx.measureText(line).width > W - PAD * 2) {
      pairs.pop();
      line = pairs.join("   ·   ");
    }
    txt(ctx, line, PAD, 1184, { size: 30, weight: 700, color: C.gray });
  }

  footer(ctx);
}

/* ---------------- 카드 B · 종목 기록 변화 ---------------- */
function drawExerciseCard(ctx, m, cmp) {
  const weeks = weeksBetween(cmp.first.date, cmp.last.date);
  ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);
  header(ctx, `${weeks}주 기록 변화`, "회원");

  // 종목명: 한 줄에 맞게 줄이기
  let nameSize = 56;
  ctx.font = f(nameSize, 800);
  while (ctx.measureText(cmp.name).width > W - PAD * 2 && nameSize > 34) {
    nameSize -= 4; ctx.font = f(nameSize, 800);
  }
  txt(ctx, cmp.name, PAD, 236, { size: nameSize, weight: 800, color: C.white });

  // 헤드라인 kg → kg
  txt(ctx, `${kg(cmp.first.w)}kg`, PAD, 344, { size: 92, weight: 800, color: C.white });
  const w1 = ctx.measureText(`${kg(cmp.first.w)}kg`).width;
  txt(ctx, "→", PAD + w1 + 26, 338, { size: 66, weight: 700, color: C.gray });
  txt(ctx, `${kg(cmp.last.w)}kg`, PAD + w1 + 124, 344, { size: 92, weight: 800, color: C.orange });
  ctx.fillStyle = C.orange;
  ctx.fillRect(PAD, 366, 110, 8);

  /* 좌우 비교 패널 */
  const bw = 440, bh = 330, by = 430, bx1 = PAD, bx2 = W - PAD - bw;
  const panel = (x, label, rec, hot) => {
    rr(ctx, x, by, bw, bh, 26, hot ? C.panelHi : C.panel, hot ? C.orange : C.line, hot ? 3 : 2);
    txt(ctx, label, x + bw / 2, by + 62, { size: 32, weight: 700, color: hot ? C.orange : C.gray, align: "center" });
    const big = kg(rec.w);
    ctx.font = f(112, 800);
    const bwid = ctx.measureText(big).width;
    ctx.font = f(40, 700);
    const uw = ctx.measureText("kg").width;
    const startX = x + bw / 2 - (bwid + uw + 6) / 2;
    txt(ctx, big, startX, by + 210, { size: 112, weight: 800, color: hot ? C.orange : C.white });
    txt(ctx, "kg", startX + bwid + 6, by + 210, { size: 40, weight: 700, color: hot ? C.orange : C.gray });
    txt(ctx, `${rec.r || "-"}회 · ${rec.n}세트`, x + bw / 2, by + 280, { size: 32, weight: 700, color: hot ? C.white : C.gray, align: "center" });
  };
  panel(bx1, "처음", cmp.first, false);
  panel(bx2, `${weeks}주 뒤`, cmp.last, true);

  const gain = Math.round((cmp.last.w - cmp.first.w) * 10) / 10;
  const line1 = `${weeks}주 동안 같은 종목을 계속 기록했습니다.`;
  const line2 = `무게가 ${kg(gain)}kg 올랐습니다. 기록이 쌓이면 무게는 따라옵니다.`;
  const y1 = wrapText(ctx, line1, PAD, 872, W - PAD * 2, 44, 700, C.white, 60);
  const y2 = wrapText(ctx, line2, PAD, y1 + 60, W - PAD * 2, 44, 700, C.white, 60);
  wrapText(ctx, "숫자만 보지 마세요. 그 숫자를 만든 건 매주 두 번의 꾸준함입니다.", PAD, Math.max(1080, y2 + 58), W - PAD * 2, 33, 600, C.gray, 46);

  footer(ctx);
}

/* ---------------- 카드 만들기 ---------------- */
export function buildShareCard(member) {
  const canvas = document.createElement("canvas");
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext("2d");
  const s = weightSeries(member);
  let kind = "";
  if (s.length >= 2 && s[0].w !== s[s.length - 1].w) {
    drawWeightCard(ctx, member); kind = "weight";
  } else {
    const cmp = exerciseCompare(member);
    if (!cmp) return { canvas: null, reason: s.length >= 2 ? "체중 변화가 아직 없고, 비교할 종목 기록도 없습니다." : "비교할 기록이 아직 없습니다." };
    drawExerciseCard(ctx, member, cmp); kind = "exercise";
  }
  return { canvas, kind };
}

function blobOf(canvas) {
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), "image/png"));
}

export async function openShareCard(member) {
  let built;
  try { built = buildShareCard(member); } catch (e) { console.error(e); return toast("카드를 만들지 못했습니다"); }
  if (!built.canvas) {
    openSheet(`<h3>📸 홍보 카드</h3><p class="sub">${built.reason}</p>
      <p class="hint">몸 기록(체중 2건 이상)이나 같은 종목 수업 기록이 쌓이면 자동으로 카드가 만들어집니다.</p>
      <div class="btn-row mt10"><button class="btn primary" data-cancel>확인</button></div>`, {
      onMount(sheet) { sheet.querySelector("[data-cancel]").onclick = closeSheet; }
    });
    return;
  }

  const blob = await blobOf(built.canvas);
  if (!blob) return toast("카드를 만들지 못했습니다");
  const url = URL.createObjectURL(blob);
  const fileName = `sns-card-${built.kind}-${todayISO()}.png`;

  openSheet(`<h3>📸 홍보 카드</h3>
    <p class="sub">${built.kind === "weight" ? "체중 변화" : "종목 기록 변화"} 카드 · 1080×1350 · 이름·얼굴 없이 숫자만 담았습니다.</p>
    <img src="${url}" alt="홍보 카드 미리보기" style="width:100%;border-radius:14px;border:1px solid var(--line);margin-top:10px">
    <p class="hint">회원 동의 후 게시하세요. 폰에서는 이미지를 길게 눌러 저장할 수도 있습니다.</p>
    <div class="btn-row mt10">
      <button class="btn" data-cancel>닫기</button>
      <button class="btn primary" data-save>PNG 저장</button>
    </div>`, {
    onMount(sheet) {
      const revoke = () => URL.revokeObjectURL(url);
      sheet.querySelector("[data-cancel]").onclick = () => { revoke(); closeSheet(); };
      sheet.querySelector("[data-save]").onclick = () => {
        downloadBlob(blob, fileName);
        toast("PNG로 저장했습니다");
      };
    }
  });
}

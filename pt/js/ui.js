/* ui.js — 화면 공통 조각 */
import { esc, fmtDate, fmtDelta, fmtNum, fmt1, Secret } from "./util.js?v=175";

/* 💳 시크릿(금액 숨김) 토글 버튼 — 홈·회원 상세 헤더 */
export function secretBtn() {
  return `<button class="icon-btn secret${Secret.on() ? " on" : ""}" data-act="secret-toggle" aria-label="${esc(Secret.label())}" title="${esc(Secret.label())}">${Secret.eye()}</button>`;
}

export function topBar({ title, sub = "", back = "", actions = "" }) {
  return `<header class="top">
    <div class="top-row">
      <div class="brand">
        ${back ? `<button class="icon-btn" data-go="${esc(back)}" aria-label="뒤로">‹</button>` : `<span class="brand-mark"><img src="./img/wooni-workout.png" alt="" style="width:26px;height:26px;object-fit:contain"></span>`}
        <div>
          <div class="brand-name">${esc(title)}</div>
          ${sub ? `<div class="brand-sub">${esc(sub)}</div>` : ""}
        </div>
      </div>
      <div class="top-actions">${actions}</div>
    </div>
  </header>`;
}

export function avatar(member, cls = "avatar") {
  const photos = member?.bodyLogs || [];
  const latest = [...photos].reverse().find((l) => (l.photos?.body || []).length);
  const src = latest?.photos?.body?.[0];
  const initial = (member?.name || "?").trim().charAt(0);
  if (src) return `<div class="${cls}"><img src="${esc(src)}" alt=""></div>`;
  return `<div class="${cls}">${esc(initial)}</div>`;
}

export function toneFor(metric, v) {
  if (v === null || v === undefined || !Number.isFinite(Number(v)) || Number(v) === 0) return "none";
  const n = Number(v);
  if (metric === "smm") return n > 0 ? "good" : "warn";
  if (metric === "fatKg" || metric === "fatPct") return n < 0 ? "good" : "warn";
  return "info";
}

export function deltaChip(v, metric = "weight", digits = 1, unit = "kg") {
  if (v === null || v === undefined || !Number.isFinite(Number(v))) return `<span class="delta none">–</span>`;
  const tone = toneFor(metric, v);
  const txt = fmtDelta(v, digits, unit);
  return `<span class="delta ${tone}">${esc(txt)}</span>`;
}

export function statCard({ k, v, unit = "", delta, metric = "weight" }) {
  const has = v !== null && v !== undefined && Number.isFinite(Number(v));
  const text = has ? (unit === "%" || unit === "kg" ? fmt1(v) : fmtNum(v)) : "–";
  return `<div class="stat">
    <div class="k">${esc(k)}</div>
    <div class="v">${esc(text)}${has && unit ? `<span style="font-size:11px;color:var(--muted);font-weight:700">${esc(unit)}</span>` : ""}</div>
    <div class="d">${has ? deltaChip(delta, metric) : `<span class="delta none">–</span>`}</div>
  </div>`;
}

export function emptyState({ em = "📷", title = "아직 기록이 없습니다", desc = "", action = "" }) {
  return `<div class="empty"><span class="em">${em}</span><b>${esc(title)}</b>${desc ? `<span class="tiny">${esc(desc)}</span>` : ""}${action ? `<div class="mt10">${action}</div>` : ""}</div>`;
}

export function memberHeadline(member) {
  const total = Number(member.roundsTotal) || 0;
  const done = Number(member.roundsDone) || 0;
  const pct = total ? Math.min(100, Math.round((done / total) * 100)) : 0;
  return `<div class="row between">
    <div class="grow">
      <div class="row" style="gap:7px">
        <span class="portal-name" style="font-size:20px">${esc(member.name)}</span>
        ${member.tag ? `<span class="tag accent">${esc(member.tag)}</span>` : ""}
      </div>
    </div>
    <div style="text-align:right;flex-shrink:0">
      <div class="rounds"><b>${done}</b> / ${total || "–"}회</div>
      <div class="progress" style="width:78px"><i style="width:${pct}%"></i></div>
    </div>
  </div>`;
}

/* 날짜별 회원 특이사항 한 줄 */
export function noteRow(note, { showDate = false, showMember = true, link = true } = {}) {
  const m = link && note.memberId ? note.memberId : "";
  const d = note.date ? note.date.slice(5).replace("-", "/") : "";
  return `<div class="note-item${note.done ? " done" : ""}">
    <button class="note-check${note.done ? " on" : ""}" data-note-done="${esc(note.id)}" aria-label="완료 표시">✓</button>
    <div class="grow" ${m ? `data-go="#/m/${esc(m)}"` : ""} style="min-width:0">
      <div class="note-text">${esc(note.content)}</div>
      <div class="note-meta">${showDate && d ? `<span>${esc(d)}</span> · ` : ""}${showMember ? esc(note.memberName || "회원 미지정") : ""}</div>
    </div>
    <button class="note-x" data-note-edit="${esc(note.id)}" aria-label="수정">✎</button>
    <button class="note-x" data-note-del="${esc(note.id)}" aria-label="삭제">✕</button>
  </div>`;
}

export function dateRangeText(logs) {
  if (!logs?.length) return "";
  const first = logs[0]?.date, last = logs[logs.length - 1]?.date;
  if (!first || !last) return "";
  return first === last ? fmtDate(first, true) : `${fmtDate(first, true)} → ${fmtDate(last, true)}`;
}

/* member.js — 회원 상세(요약·몸기록·수업·수업 흐름·루틴) / 몸 기록 입력 / 회원 공유 화면 */
import { $, $$, esc, toast, openSheet, closeSheet, confirmSheet, compressImage, todayISO, fmtDate, fmtNum, fmt1, fmtDelta, fmtVolume, parseISO, copyText, downloadBlob, makeShareCode, Secret, won, commaNum } from "./util.js?v=176";
import { photoList, pickPhotoSource } from "./photo.js?v=176";
import { Store, Pin, Cloud } from "./store.js?v=176";
import { lineChart, distributionBars, barChart, miniSpark } from "./charts.js?v=176";
import { compareHTML, initCompares, exportComparePNG } from "./compare.js?v=176";
import { Workout, PARTS, partGroup } from "./workout.js?v=176";
import { topBar, avatar, deltaChip, statCard, emptyState, memberHeadline, noteRow, secretBtn } from "./ui.js?v=176";
import { renderAI as renderMemberAI, mountAI as mountMemberAI } from "./ai.js?v=176";
import { weightAiHtml, openWeightFeedback, copyWeightFeedback, saveWeightFeedback } from "./weight-ai.js?v=176";
import { renewalInfo, renewalLabel } from "./renewal.js?v=176";
import { openShareCard } from "./sharecard.js?v=176";
import { bodyMapHTML, painLabels } from "./bodymap.js?v=176";
import { periodInfo, normalizePeriod, SYMPTOMS, careMessage, shortBadge, weightMark } from "./period.js?v=176";

const METRICS = [
  { key: "weight", label: "체중", unit: "kg", digits: 1, color: "#f97316" },
  { key: "smm", label: "골격근량", unit: "kg", digits: 1, color: "#22c55e" },
  { key: "fatKg", label: "체지방량", unit: "kg", digits: 1, color: "#38bdf8" },
  { key: "fatPct", label: "체지방률", unit: "%", digits: 1, color: "#a78bfa" }
];

const val = (log, k) => {
  const v = log?.[k];
  return v === null || v === undefined || v === "" ? null : Number(v);
};

function seriesOf(member, key) {
  return (member.bodyLogs || []).map((l) => ({ date: l.date, value: val(l, key) })).filter((p) => Number.isFinite(p.value));
}
function firstLast(member, key) {
  const s = seriesOf(member, key);
  if (!s.length) return { first: null, last: null, delta: null };
  const first = s[0].value, last = s[s.length - 1].value;
  return { first, last, delta: Math.round((last - first) * 10) / 10, firstDate: s[0].date, lastDate: s[s.length - 1].date };
}
function latestLog(member) {
  const logs = (member.bodyLogs || []).slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));
  return logs.length ? logs[logs.length - 1] : null;
}
function firstPhoto(logs, kind) {
  for (const l of logs) { const p = photoList(l, kind); if (p.length) return { url: p[0], date: l.date }; }
  return null;
}
function lastPhoto(logs, kind) {
  for (let i = logs.length - 1; i >= 0; i--) { const p = photoList(logs[i], kind); if (p.length) return { url: p[p.length - 1], date: logs[i].date }; }
  return null;
}

/* =========================================================
   회원 상세
   ========================================================= */
export function renderMemberDetail(member, tab = "summary", opts = {}) {
  const m = member;
  document.title = `${m.name} · PT Member Log`;
  const tabs = [
    ["summary", "요약"], ["body", "몸 기록"], ["sessions", "수업"], ["flow", "흐름"], ["routines", "루틴"], ["ai", "🤖 AI"]
  ];
  const share = shareUrl(m);
  const partners = Store.sharedPartners(m);
  const rn = renewalInfo(m);
  return `${topBar({
    title: m.name, sub: `${m.roundsDone || 0}/${m.roundsTotal || 30}회 · ${m.tag || "PT"}`,
    back: "#/",
    actions: `${secretBtn()}<button class="icon-btn" data-act="share" aria-label="공유">🔗</button><button class="icon-btn" data-act="edit-member" aria-label="회원 수정">✎</button>`
  })}
  <div class="page">
    <div class="card" style="background:linear-gradient(160deg,#1d1f24,#16171b)">
      ${memberHeadline(m)}
      ${heroPay(m)}
      <div class="row mt10" style="gap:6px;flex-wrap:wrap">
        ${partners.length ? `<span class="tag share">🔗 ${esc(partners.map((p) => p.name).join("·"))} 님과 회차 공유</span>` : ""}
        ${rn.due ? `<span class="tag danger">🔔 ${renewalLabel(rn)}</span>` : ""}
        ${periodInfo(m) ? `<span class="tag ${periodInfo(m).phase.tone}">${esc(shortBadge(periodInfo(m)))}</span>` : ""}
        ${latestLog(m) ? `<span class="tag">최근 체중 ${fmt1(val(latestLog(m), "weight"))}kg</span>` : ""}
        ${firstLast(m, "weight").delta !== null ? `<span class="tag ${firstLast(m, "weight").delta < 0 ? "blue" : "ok"}">첫날 대비 ${fmtDelta(firstLast(m, "weight").delta, 1, "kg")}</span>` : ""}
        ${(m.sessions || []).length ? `<span class="tag">수업 ${(m.sessions || []).length}회</span>` : ""}
      </div>
      <div class="btn-row mt10">
        <button class="btn sm soft" data-go="#/m/${m.id}/body/new">＋ 몸 기록</button>
        <button class="btn sm primary" data-go="#/m/${m.id}/session/new">▶ 수업 시작</button>
        <button class="btn sm" data-act="share-card">📸 홍보 카드</button>
      </div>
    </div>

    ${tab === "ai" ? "" : goalCard(m)}
    ${tab === "ai" ? "" : painCard(m)}
    ${tab === "ai" ? "" : periodCard(m)}

    <div class="seg six mt10" style="display:grid;grid-template-columns:repeat(6,1fr)">
      ${tabs.map(([k, l]) => `<button data-tab="${k}" class="${tab === k ? "active" : ""}">${l}</button>`).join("")}
    </div>

    <div id="tab-body">
      ${tab === "summary" ? paymentCard(m) : ""}
      ${tab === "ai" ? "" : memberNotesCard(m)}
      ${tab === "summary" ? summaryTab(m) : ""}
      ${tab === "body" ? bodyTab(m) : ""}
      ${tab === "sessions" ? sessionsTab(m) : ""}
      ${tab === "flow" ? flowTab(m, opts.flowExercise) : ""}
      ${tab === "routines" ? routinesTab(m) : ""}
      ${tab === "ai" ? `<div id="memberAI">${renderMemberAI(m.id, { member: m, embed: true })}</div>` : ""}
    </div>

    ${tab === "ai" ? "" : `<div class="notice mt14" style="margin-bottom:18px">
      <span class="ic">🔗</span>
      <div style="min-width:0">
        <b style="color:var(--text2)">회원 공유 링크</b><br>
        <span class="tiny" style="word-break:break-all">${esc(share)}</span>
        <div class="mt6"><button class="btn sm" data-act="copy-link">링크 복사</button></div>
      </div>
    </div>`}
  </div>
  <nav class="bottom"><div class="nav-inner" style="grid-template-columns:1fr 1fr">
    <button class="nav-item" data-go="#/"><span class="ic">👥</span>회원</button>
    <button class="nav-item" data-go="#/settings"><span class="ic">⚙️</span>설정</button>
  </div></nav>`;
}

export function shareUrl(member) {
  const base = location.origin + location.pathname;
  return `${base}?member=${encodeURIComponent(member.shareCode)}`;
}

/* =========================================================
   🎯 목표 · 🩺 통증 (회차별 진행)
   ========================================================= */
function ddayOf(iso) {
  if (!iso) return null;
  const t = new Date(`${iso}T00:00:00`);
  if (isNaN(t.getTime())) return null;
  const now = new Date(`${todayISO()}T00:00:00`);
  return Math.round((t - now) / 86400000);
}

function roundTitle(h) {
  return h.round !== null && h.round !== undefined ? `#${h.round}회차` : fmtDate(h.date, true);
}

function goalProgress(m) {
  const target = Number(m.goalWeight);
  if (!Number.isFinite(target) || !target) return null;
  const logs = (m.bodyLogs || []).filter((l) => l.weight !== null && l.weight !== undefined && l.weight !== "")
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  if (!logs.length) return { target, hasWeight: false };
  const start = Number(logs[0].weight);
  const cur = Number(logs[logs.length - 1].weight);
  const span = start - target;
  let pct = null;
  if (Math.abs(span) >= 0.1) pct = Math.max(0, Math.min(100, Math.round(((start - cur) / span) * 100)));
  return { target, hasWeight: true, start, cur, pct, remain: Math.round((cur - target) * 10) / 10 };
}

function tagSelHTML(parts) {
  if (!parts || !parts.length) return `<span class="tiny muted">아픈 부위 없음</span>`;
  return painLabels(parts).map((lb) => `<span class="pm-tag">${esc(lb)}</span>`).join("");
}

function goalCard(m) {
  const gp = goalProgress(m);
  const dd = ddayOf(m.goalDue);
  const chips = [];
  if (m.goalWeight) chips.push(`<span class="tag accent">🎯 ${esc(m.goalWeight)}kg</span>`);
  if (m.goalDue) {
    const label = dd === null ? esc(m.goalDue) : dd >= 0 ? `D-${dd}` : `D+${-dd}`;
    chips.push(`<span class="tag ${dd !== null && dd < 0 ? "danger" : "blue"}">${esc(m.goalDue.replace(/-/g, "."))}${dd === null ? "" : ` · ${label}`}</span>`);
  }
  if (gp && gp.hasWeight) {
    chips.push(`<span class="tag ${gp.remain <= 0 ? "ok" : ""}">${gp.remain <= 0 ? "목표 달성 🎉" : `남은 ${Math.abs(gp.remain)}kg`}</span>`);
  }
  return `<div class="card mt10" id="goalCard">
    <div class="gp-head">
      <div class="gp-title">🎯 목표</div>
      <button class="btn sm soft" data-act="goal-edit">${m.goal || m.goalWeight ? "수정" : "설정"}</button>
    </div>
    ${m.goal
      ? `<div class="gp-goal">${esc(m.goal)}</div>`
      : `<div class="gp-goal empty">목표를 정해 두면 수업·AI가 같이 참고합니다</div>`}
    ${chips.length ? `<div class="gp-chips">${chips.join("")}</div>` : ""}
    ${gp && gp.hasWeight && gp.pct !== null ? `<div class="mt10">
      <div class="gp-bar"><i style="width:${gp.pct}%"></i></div>
      <div class="tiny muted mt6">시작 ${fmt1(gp.start)}kg → 현재 ${fmt1(gp.cur)}kg · 목표 ${esc(m.goalWeight)}kg <b class="gp-pct">${gp.pct}%</b></div>
    </div>` : ""}
    ${m.goalMemo ? `<div class="tiny muted mt8" style="white-space:pre-wrap">${esc(m.goalMemo)}</div>` : ""}
    ${goalRoundsHTML(m)}
  </div>`;
}

function goalRoundsHTML(m) {
  const hist = Store.roundHistory(m);
  if (!hist.length) return `<div class="gp-sub mt12">회차별 목표 진행</div><div class="tiny muted mt6">수업을 저장하면 그 회차의 목표 진행 메모가 여기에 쌓입니다.</div>`;
  const from = Math.max(0, hist.length - 8);
  const chips = hist.slice(from).map((h, k) => {
    const i = from + k;
    const on = i === hist.length - 1;
    return `<button class="rh-chip${on ? " on" : ""}${h.goalDone ? " done" : ""}${h.goalNote ? " has" : ""}" data-act="goal-round" data-i="${i}">${esc(roundTitle(h).replace("회차", ""))}${h.goalDone ? " ✓" : ""}</button>`;
  }).join("");
  return `<div class="gp-sub mt12">회차별 목표 진행 <span class="tiny dim">${hist.length}회차</span></div>
    <div class="rh-chips">${chips}</div>
    <div id="goalRoundDetail">${goalRoundDetailHTML(hist, hist.length - 1)}</div>`;
}

function goalRoundDetailHTML(hist, i) {
  const h = hist[i];
  if (!h) return "";
  return `<div class="rh-panel">
    <div class="row between">
      <span class="tiny muted">${esc(roundTitle(h))} · ${esc(fmtDate(h.date, true))}</span>
      ${h.goalDone ? `<span class="tag ok">단계 달성</span>` : ""}
    </div>
    ${h.goalNote ? `<div class="tiny mt6" style="white-space:pre-wrap">${esc(h.goalNote)}</div>` : `<div class="tiny dim mt6">이 회차에 적어 둔 목표 메모가 없습니다</div>`}
  </div>`;
}

function painCard(m) {
  const hist = Store.roundHistory(m);
  const has = (m.painParts || []).length || m.painMemo;
  return `<div class="card mt10" id="painCard">
    <div class="gp-head">
      <div class="gp-title">🩺 통증 부위</div>
      <button class="btn sm soft" data-act="pain-edit">${has ? "수정" : "선택"}</button>
    </div>
    <div id="painSummary">${painSummaryHTML(m)}</div>
    <div id="painEditor" class="hide"></div>
    <div id="painHistory">
      <div class="gp-sub mt12">회차별 통증 변화 ${hist.length ? `<span class="tiny dim">${hist.length}회차</span>` : ""}</div>
      ${hist.length
        ? `<div class="rh-chips" id="painRoundChips">${hist.map((h, i) => {
            const t = Store.painTrend(hist, i);
            return `<button class="rh-chip t-${t?.key || "none"}" data-act="pain-round" data-i="${i}">${esc(roundTitle(h).replace("회차", ""))}</button>`;
          }).join("")}</div>
          <div id="painRoundView"></div>`
        : `<div class="tiny muted mt6">수업을 저장하면 그날의 통증 부위가 회차별로 쌓입니다.</div>`}
    </div>
  </div>`;
}

function painSummaryHTML(m) {
  const parts = m.painParts || [];
  if (!parts.length && !m.painMemo) return `<div class="tiny muted mt6">특이 통증 없음</div>`;
  return `<div class="row mt8" style="gap:10px;align-items:flex-start">
    <div style="width:108px;flex:0 0 108px">${bodyMapHTML(parts, { compact: true })}</div>
    <div style="min-width:0;flex:1">
      <div class="pm-tags">${parts.length ? tagSelHTML(parts) : `<span class="tiny muted">부위 선택 없음</span>`}</div>
      ${m.painMemo ? `<div class="tiny muted mt8" style="white-space:pre-wrap">${esc(m.painMemo)}</div>` : ""}
      ${m.painUpdated ? `<div class="tiny dim mt6">${esc(String(m.painUpdated).slice(0, 10).replace(/-/g, "."))} 기준</div>` : ""}
    </div>
  </div>`;
}

function painRoundPanel(m, hist, i) {
  const h = hist[i];
  if (!h) return "";
  const t = Store.painTrend(hist, i);
  const cls = { clear: "ok", better: "blue", same: "", worse: "danger", mix: "danger", start: "", none: "" }[t?.key] || "";
  const parts = h.painParts || [];
  return `<div class="rh-panel">
    <div class="row between">
      <span class="tiny muted">${esc(roundTitle(h))} · ${esc(fmtDate(h.date, true))}</span>
      ${t ? `<span class="tag ${cls}">${esc(t.label)}</span>` : ""}
    </div>
    ${parts.length
      ? `<div class="row mt8" style="gap:10px;align-items:flex-start">
          <div style="width:96px;flex:0 0 96px">${bodyMapHTML(parts, { compact: true })}</div>
          <div style="min-width:0;flex:1"><div class="pm-tags">${tagSelHTML(parts)}</div>
          ${h.intensity != null ? `<div class="tiny mt6" style="color:var(--accent2);font-weight:800">통증 강도 ${h.intensity}/10</div>` : ""}
          ${h.painMemo ? `<div class="tiny muted mt8" style="white-space:pre-wrap">${esc(h.painMemo)}</div>` : ""}</div>
        </div>`
      : `<div class="tiny muted mt6">이 회차는 통증 없음으로 기록됐습니다${h.intensity != null ? ` · 강도 ${h.intensity}/10` : ""}</div>`}
  </div>`;
}

function painEditorHTML(parts, memo) {
  return `<div class="mt8">
    ${bodyMapHTML(parts, {})}
    <div class="pm-tags mt8" id="pmTags">${tagSelHTML(parts)}</div>
    <div class="field mt10"><label>통증 메모</label>
      <textarea class="input" id="pmMemo" rows="2" placeholder="예) 스쿼트 시 왼쪽 무릎 찌릿함">${esc(memo || "")}</textarea>
    </div>
    <div class="row between mt8">
      <button class="btn sm" data-act="pain-clear">전체 해제</button>
      <div class="row" style="gap:6px">
        <button class="btn sm" data-act="pain-cancel">취소</button>
        <button class="btn sm primary" data-act="pain-save">저장</button>
      </div>
    </div>
    <p class="hint">아픈 부위를 그림에서 눌러 켜고 끄세요. 좌·우는 회원 신체 기준입니다(정면 그림의 좌는 화면 오른쪽).</p>
  </div>`;
}

/* ---------- 🌸 생리 케어 ---------- */
function periodCard(m) {
  const info = periodInfo(m);
  if (!info) {
    const off = normalizePeriod(m.period);
    return `<button class="gp-link mt10" data-act="period-edit">🌸 생리 케어 프로그램 ${off.start ? "· 꺼둠" : "설정"}</button>`;
  }
  const p = info.phase;
  return `<div class="card mt10" id="periodCard">
    <div class="gp-head">
      <div class="gp-title">🌸 생리 케어</div>
      <div class="row" style="gap:6px">
        <button class="btn sm soft" data-act="period-today">오늘 시작</button>
        <button class="btn sm soft" data-act="period-edit">설정</button>
      </div>
    </div>
    <div class="row between mt8" style="gap:8px;align-items:center;flex-wrap:wrap">
      <span class="tag ${p.tone}">${esc(info.badge)}</span>
      <span class="tiny muted">주기 ${info.cycle}일 · 다음 ${esc(String(info.nextStart).slice(5).replace("-", "."))}${info.dday >= 0 ? ` (D-${info.dday})` : ""}</span>
    </div>
    ${info.symptomText.length ? `<div class="pm-tags mt8">${info.symptomText.map((x) => `<span class="tag">${esc(x)}</span>`).join("")}</div>` : ""}
    <div class="pc-guide mt10">
      <div class="pc-g"><b>운동</b><span>${esc(p.workout[0])}</span><span>${esc(p.workout[1])}</span></div>
      <div class="pc-g"><b>식단</b><span>${esc(p.diet[0])}</span><span>${esc(p.diet[1])}</span></div>
    </div>
    <button class="btn sm block soft mt10" data-act="period-copy">💬 케어 카톡 한 줄 복사</button>
  </div>`;
}

function periodSheet(m, rerender) {
  const p = normalizePeriod(m.period);
  const sel = new Set(p.symptoms);
  openSheet(`<h3>🌸 생리 케어</h3>
    <p class="sub">민감한 정보라 회원 공유 링크·홍보 카드에는 나오지 않고, 트레이너 화면과 AI 코칭에만 쓰입니다.</p>
    <label class="rc-done"><input type="checkbox" id="pdOn"${p.on ? " checked" : ""}> 이 회원 케어 켜기</label>
    <div class="grid2 mt8">
      <div class="field"><label>마지막 시작일</label><input class="input" id="pdStart" type="date" value="${esc(p.start)}"></div>
      <div class="field"><label>평균 주기(일)</label><input class="input" id="pdCycle" type="number" inputmode="numeric" value="${p.cycle}"></div>
    </div>
    <div class="grid2">
      <div class="field"><label>월경 기간(일)</label><input class="input" id="pdLen" type="number" inputmode="numeric" value="${p.len}"></div>
      <div class="field"><label>&nbsp;</label><button class="btn block" id="pdToday">오늘 시작으로 맞추기</button></div>
    </div>
    <div class="field"><label>자주 겪는 증상</label>
      <div class="pm-tags" id="pdSym">${SYMPTOMS.map(([id, label]) => `<button class="pm-tag-s${sel.has(id) ? " on" : ""}" data-sym="${id}">${esc(label)}</button>`).join("")}</div>
    </div>
    <div class="btn-row mt10"><button class="btn" data-cancel>취소</button><button class="btn primary" data-ok>저장</button></div>`, {
    onMount(sheet) {
      sheet.querySelector("#pdToday").onclick = () => { sheet.querySelector("#pdStart").value = todayISO(); };
      sheet.querySelectorAll("[data-sym]").forEach((b) => {
        b.onclick = () => {
          const id = b.dataset.sym;
          if (sel.has(id)) { sel.delete(id); b.classList.remove("on"); }
          else { sel.add(id); b.classList.add("on"); }
        };
      });
      sheet.querySelector("[data-cancel]").onclick = closeSheet;
      sheet.querySelector("[data-ok]").onclick = async () => {
        const btn = sheet.querySelector("[data-ok]");
        const next = {
          on: sheet.querySelector("#pdOn").checked,
          start: sheet.querySelector("#pdStart").value || (p.start || ""),
          cycle: Number(sheet.querySelector("#pdCycle").value) || 28,
          len: Number(sheet.querySelector("#pdLen").value) || 5,
          symptoms: [...sel]
        };
        btn.disabled = true;
        try {
          await Store.saveExtras(m.id, { period: next });
          closeSheet(); toast(next.on ? "생리 케어를 저장했습니다" : "생리 케어를 꿨습니다"); rerender();
        } catch (e) { btn.disabled = false; toast(e.message); }
      };
    }
  });
}

function goalSheet(m, rerender) {
  openSheet(`<h3>🎯 목표</h3>
    <p class="sub">수업 기록·AI가 함께 참고합니다. 체중 목표를 넣으면 몸 기록과 이어서 진행 바를 보여 줍니다.</p>
    <div class="field"><label>주요 목표</label>
      <textarea class="input" id="gText" rows="2" placeholder="예) 3개월 안에 -5kg, 허리 통증 없이 스쿼트 60kg">${esc(m.goal || "")}</textarea>
    </div>
    <div class="grid2">
      <div class="field"><label>목표 체중 (kg)</label><input class="input" id="gWeight" inputmode="decimal" value="${esc(m.goalWeight || "")}" placeholder="70"></div>
      <div class="field"><label>목표 기한</label><input class="input" id="gDue" type="date" value="${esc(m.goalDue || "")}"></div>
    </div>
    <div class="pill-row mb10" style="margin-top:-4px">
      ${[3, 6, 12].map((n) => `<button class="tag" data-quickdue="${n}">${n}개월 뒤</button>`).join("")}
      <button class="tag" data-quickdue="0">기한 지우기</button>
    </div>
    <div class="field"><label>세부 메모</label>
      <textarea class="input" id="gMemo" rows="2" placeholder="예) 주 3회 하체, 스쿼트 60kg × 8회">${esc(m.goalMemo || "")}</textarea>
    </div>
    <div class="btn-row mt10">
      <button class="btn" data-cancel>취소</button>
      <button class="btn primary" data-ok>저장</button>
    </div>`, {
    onMount(sheet) {
      sheet.querySelectorAll("[data-quickdue]").forEach((b) => {
        b.onclick = () => {
          const n = Number(b.dataset.quickdue);
          const el = sheet.querySelector("#gDue");
          if (!n) { el.value = ""; return; }
          const d = new Date();
          d.setMonth(d.getMonth() + n);
          el.value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
        };
      });
      sheet.querySelector("[data-cancel]").onclick = () => closeSheet();
      sheet.querySelector("[data-ok]").onclick = async () => {
        const btn = sheet.querySelector("[data-ok]");
        const text = sheet.querySelector("#gText").value.trim();
        btn.disabled = true;
        try {
          if (text !== (m.goal || "")) await Store.updateMember(m.id, { goal: text });
          await Store.saveExtras(m.id, {
            goalWeight: sheet.querySelector("#gWeight").value.trim(),
            goalDue: sheet.querySelector("#gDue").value,
            goalMemo: sheet.querySelector("#gMemo").value.trim()
          });
          closeSheet(); toast("목표를 저장했습니다"); rerender();
        } catch (e) { btn.disabled = false; toast(e.message); }
      };
    }
  });
}

/* 회원별 특이사항 */
function memberNotesCard(m) {
  const notes = Store.notesForMember ? Store.notesForMember(m.id) : [];
  return `<div class="card mt10">
    <div class="row between">
      <div class="bold">📌 특이사항</div>
      <button class="btn sm" data-note-add-member="${esc(m.id)}">＋ 추가</button>
    </div>
    ${notes.length
      ? `<div class="note-list mt8">${notes.map((n) => noteRow(n, { showDate: true, showMember: false })).join("")}</div>`
      : `<div class="tiny muted mt6">등록된 특이사항이 없습니다. 인바디·재측정·전달사항을 적어 두세요.</div>`}
  </div>`;
}

/* =========================================================
   💳 재등록 · 결제
   ========================================================= */
/* 히어로 카드의 두 칸 — 잔여 세션 / 누적 결제 */
function heroPay(m) {
  const p = Store.payInfo(m);
  return `<div class="hero-pay mt10">
    <div class="hero-cell">
      <div class="k">잔여 세션</div>
      <div class="v">${p.total ? p.remain : "–"}<span>회</span></div>
    </div>
    <div class="hero-cell">
      <div class="k">누적 결제</div>
      <div class="v sm">${p.count ? Secret.money(p.totalPaid) : "–"}</div>
    </div>
  </div>`;
}

/* 요약 탭 맨 위의 재등록·결제 카드 */
function paymentCard(m) {
  const p = Store.payInfo(m);
  const regs = Store.registrations(m);
  return `<div class="card mt10 pay-card" id="payCard">
    <div class="gp-head">
      <div class="gp-title">💳 재등록 · 결제</div>
      <button class="btn sm soft" data-act="reg-add">＋ 재등록 추가</button>
    </div>
    <div class="pay-4">
      <div class="pay-cell"><div class="k">잔여 세션</div><div class="v">${p.total ? p.remain : "–"}<span>회</span></div></div>
      <div class="pay-cell"><div class="k">진행 회차</div><div class="v">${p.done}<span>/${p.total || "–"}</span></div></div>
      <div class="pay-cell"><div class="k">총결제금액</div><div class="v sm">${p.count ? Secret.money(p.totalPaid) : "–"}</div></div>
      <div class="pay-cell"><div class="k">재등록</div><div class="v">${p.renewCount}<span>회</span></div></div>
    </div>
    <div class="gp-sub">결제 이력 <span class="tiny dim">${regs.length ? `${regs.length}건` : "없음"}${p.unitPrice ? ` · 단가 ${won(p.unitPrice)}` : ""}</span></div>
    ${regs.length
      ? `<div class="pay-list">${regs.map(payRow).join("")}</div>`
      : `<div class="tiny muted mt6">아직 결제 이력이 없습니다. 재등록할 때마다 회차·금액을 남겨 두면 잔여 세션과 누적 결제가 자동으로 계산됩니다.</div>`}
    <button class="pay-add" data-act="reg-add">＋ 재등록 · 결제 추가</button>
  </div>`;
}

function payRow(r) {
  const dateTxt = r.date ? r.date.replace(/-/g, ".") : "날짜 미기록";
  return `<div class="pay-row">
    <div class="grow">
      <div class="pay-row-top">
        <span class="pay-date">${esc(dateTxt)}</span>
        <span class="tag ${r.kind === "재등록" ? "accent" : "blue"}">${esc(r.kind || "재등록")}</span>
        <span class="pay-sess">${r.sessions ? `${r.sessions}회` : "회차 미기록"}</span>
      </div>
      <div class="pay-amt">${Secret.money(r.amount)}${r.share ? ` <span class="pay-share">🔗 공유</span>` : ""}</div>
      ${r.memo ? `<div class="tiny muted mt6" style="white-space:pre-wrap">${esc(r.memo)}</div>` : ""}
    </div>
    <div class="pay-tools">
      <button class="mini" data-act="reg-edit" data-rid="${esc(r.id)}" aria-label="수정">✏</button>
      <button class="mini" data-act="reg-del" data-rid="${esc(r.id)}" aria-label="삭제">🗑</button>
    </div>
  </div>`;
}

/* 재등록 추가 / 수정 바텀시트 */
const STD_UNIT = 110000; // PT 정상가(회당)

function registrationSheet(m, rerender, regId = "") {
  const reg = regId ? (m.registrations || []).find((r) => r.id === regId) : null;
  const unit = Number(m.unitPrice) || 0;
  const total = Number(m.roundsTotal) || 0;
  const sel = {
    kind: reg?.kind || "재등록",
    sessions: reg ? Number(reg.sessions) || 0 : 0,
    date: reg?.date || todayISO(),
    addRounds: !reg
  };
  openSheet(`<h3>${reg ? "재등록 · 결제 수정" : "재등록 · 결제 추가"}</h3>
    <p class="sub">${esc(m.name)} · 총 회차 ${total}회${unit ? ` · 단가 ${won(unit)}` : ""}</p>
    <div class="field"><label>날짜</label><input class="input" type="date" id="regDate" value="${esc(sel.date)}"></div>
    <div class="field"><label>구분</label>
      <div class="seg-kind" id="regKind">
        ${["재등록", "신규"].map((k) => `<button type="button" class="seg-k${sel.kind === k ? " on" : ""}" data-kind="${k}">${k}</button>`).join("")}
      </div>
    </div>
    <div class="field"><label>추가 회차</label>
      <div class="pill-row" id="regSessChips">
        ${[10, 20, 30, 50].map((n) => `<button type="button" class="tag${sel.sessions === n ? " accent" : ""}" data-sess="${n}">${n}회</button>`).join("")}
      </div>
      <div class="input-group mt6"><input class="input" id="regSess" inputmode="numeric" placeholder="직접 입력" value="${sel.sessions || ""}"><span class="unit">회</span></div>
    </div>
    <div class="field"><label>결제금액</label>
      <div class="input-group"><input class="input" id="regAmount" inputmode="numeric" placeholder="0" value="${reg && reg.amount ? commaNum(reg.amount) : ""}"><span class="unit">원</span></div>
      <div class="pill-row mt6" id="regAmtChips"></div>
    </div>
    <div class="field"><label>메모</label>
      <input class="input" id="regMemo" placeholder="예) 체지방 목표 재설정 후 연장" value="${esc(reg?.memo || "")}">
    </div>
    <label class="rc-done"><input type="checkbox" id="regAddRounds"${sel.addRounds ? " checked" : ""}> 총 회차에 이번 등록 회차 더하기</label>
    <div class="tiny muted" id="regRoundPreview" style="margin:-2px 0 4px 26px"></div>
    <div class="btn-row mt10"><button class="btn" data-cancel>취소</button><button class="btn primary" data-ok>${reg ? "수정" : "저장"}</button></div>`, {
    onMount(sheet) {
      const sessEl = sheet.querySelector("#regSess");
      const amtEl = sheet.querySelector("#regAmount");
      const addEl = sheet.querySelector("#regAddRounds");
      let manualAmt = !!reg;
      const sessNow = () => Number(String(sessEl.value).replace(/[^0-9]/g, "")) || 0;

      const paintSess = () => {
        const n = sessNow();
        sheet.querySelectorAll("[data-sess]").forEach((b) => b.classList.toggle("accent", Number(b.dataset.sess) === n));
      };
      const paintChips = () => {
        const n = sessNow();
        const box = sheet.querySelector("#regAmtChips");
        const chips = [];
        if (unit && n) chips.push(`<button type="button" class="tag" data-amt="${unit * n}">단가 ${commaNum(unit)} × ${n}회 = ${commaNum(unit * n)}원</button>`);
        if (n) chips.push(`<button type="button" class="tag" data-amt="${STD_UNIT * n}">정가 ${commaNum(STD_UNIT)} × ${n}회 = ${commaNum(STD_UNIT * n)}원</button>`);
        box.innerHTML = chips.join("");
        box.querySelectorAll("[data-amt]").forEach((b) => {
          b.onclick = () => { manualAmt = true; amtEl.value = commaNum(Number(b.dataset.amt)); };
        });
      };
      const paintPreview = () => {
        const n = sessNow();
        const prev = reg ? Number(reg.sessions) || 0 : 0;
        const base = total;
        const next = addEl.checked ? Math.max(0, base - prev + n) : base;
        sheet.querySelector("#regRoundPreview").textContent = addEl.checked ? `저장하면 총 회차 ${base} → ${next}회` : `총 회차는 그대로 ${base}회`;
      };
      const autoAmt = () => {
        if (manualAmt) return;
        const n = sessNow();
        amtEl.value = unit && n ? commaNum(unit * n) : "";
      };

      sheet.querySelectorAll("[data-kind]").forEach((b) => {
        b.onclick = () => {
          sel.kind = b.dataset.kind;
          sheet.querySelectorAll("[data-kind]").forEach((x) => x.classList.toggle("on", x.dataset.kind === sel.kind));
        };
      });
      sheet.querySelectorAll("[data-sess]").forEach((b) => {
        b.onclick = () => {
          sessEl.value = b.dataset.sess;
          manualAmt = false;
          paintSess(); paintChips(); autoAmt(); paintPreview();
        };
      });
      sessEl.addEventListener("input", () => {
        sessEl.value = String(sessEl.value).replace(/[^0-9]/g, "").slice(0, 4);
        paintSess(); paintChips(); autoAmt(); paintPreview();
      });
      amtEl.addEventListener("input", () => {
        manualAmt = true;
        amtEl.value = commaNum(amtEl.value);
      });
      addEl.addEventListener("change", paintPreview);

      paintSess(); paintChips(); paintPreview();

      sheet.querySelector("[data-cancel]").onclick = closeSheet;
      sheet.querySelector("[data-ok]").onclick = async () => {
        const btn = sheet.querySelector("[data-ok]");
        const n = sessNow();
        const amount = Number(String(amtEl.value).replace(/[^0-9]/g, "")) || 0;
        if (!n && !amount) return toast("회차나 결제금액을 입력하세요");
        const entry = {
          date: sheet.querySelector("#regDate").value || todayISO(),
          kind: sel.kind,
          sessions: n,
          amount,
          memo: sheet.querySelector("#regMemo").value.trim(),
          addToRounds: addEl.checked
        };
        btn.disabled = true; btn.textContent = "저장 중…";
        try {
          if (reg) await Store.updateRegistration(m.id, reg.id, entry);
          else await Store.addRegistration(m.id, entry);
          closeSheet();
          toast(reg ? "결제 이력을 수정했습니다" : "재등록 · 결제를 저장했습니다");
          rerender();
        } catch (e) {
          btn.disabled = false; btn.textContent = reg ? "수정" : "저장";
          toast(e.message || "저장 실패");
        }
      };
    }
  });
}

/* =========================================================
   요약
   ========================================================= */
function summaryTab(m) {
  const logs = m.bodyLogs || [];
  const w = firstLast(m, "weight"), s = firstLast(m, "smm"), f = firstLast(m, "fatKg");
  const latest = latestLog(m);
  const feedback = [...logs].reverse().find((l) => l.feedback);
  const beforeBody = firstPhoto(logs, "body"), afterBody = lastPhoto(logs, "body");
  const beforeIn = firstPhoto(logs, "inbody"), afterIn = lastPhoto(logs, "inbody");
  const useBody = beforeBody && afterBody && beforeBody.url !== afterBody.url;
  const useIn = beforeIn && afterIn && beforeIn.url !== afterIn.url;
  const cmpKind = useBody ? "body" : useIn ? "inbody" : null;
  const before = useBody ? beforeBody : useIn ? beforeIn : null;
  const after = useBody ? afterBody : useIn ? afterIn : null;

  return `
    <div class="stat-grid" style="margin-top:10px">
      ${statCard({ k: "체중", v: w.last, unit: "kg", delta: w.delta, metric: "weight" })}
      ${statCard({ k: "골격근량", v: s.last, unit: "kg", delta: s.delta, metric: "smm" })}
      ${statCard({ k: "체지방량", v: f.last, unit: "kg", delta: f.delta, metric: "fatKg" })}
    </div>

    <div class="section-title">추이 <span class="muted small" style="font-weight:600">${logs.length}회 기록</span></div>
    <div class="card">
      ${chartBlock(m, "weight")}
      ${periodInfo(m) && logs.some((l) => weightMark(m.period, l.date)) ? `<div class="tiny muted mt6">🌸 = 생리 전·월경기 기록 · 이때 체중은 수분 정체로 1~2kg 늘어 보일 수 있어요</div>` : ""}
    </div>

    <div class="section-title">비포 / 애프터</div>
    ${cmpKind ? `
      <div class="card pad-sm">
        ${compareHTML({ before: before.url, after: after.url, beforeLabel: `BEFORE`, afterLabel: "AFTER" })}
        <div class="row between mt10">
          <div class="tiny muted">${esc(fmtDate(before.date, true))} → ${esc(fmtDate(after.date, true))}</div>
          <button class="btn sm soft" data-act="save-ba">이미지 저장</button>
        </div>
      </div>` : emptyState({
        em: "🖼️", title: "비포/애프터 사진이 없습니다",
        desc: "몸 사진이나 인바디 사진을 2장 이상 올리면 슬라이더로 비교할 수 있습니다",
        action: `<button class="btn sm soft" data-go="#/m/${m.id}/body/new">사진 올리기</button>`
      })}

    ${feedback ? `<div class="section-title">최근 피드백</div>
      <div class="memo feedback"><div class="who">TRAINER · ${esc(fmtDate(feedback.date))}</div>${esc(feedback.feedback)}</div>` : ""}

    ${latest?.memo ? `<div class="section-title">최근 메모</div>
      <div class="memo"><div class="who muted" style="color:var(--muted)">MEMBER · ${esc(fmtDate(latest.date))}</div>${esc(latest.memo)}</div>` : ""}
  `;
}

function chartBlock(m, activeKey = "weight") {
  const metric = METRICS.find((x) => x.key === activeKey) || METRICS[0];
  return `<div class="pill-row mb10">
      ${METRICS.map((x) => `<button class="tag ${x.key === activeKey ? "accent" : ""}" data-metric="${x.key}">${x.label}</button>`).join("")}
    </div>
    ${lineChart(seriesOf(m, activeKey), { unit: metric.unit, color: metric.color, digits: metric.digits })}`;
}

/* ---------- 몸 기록 ---------- */
function bodyTab(m) {
  const logs = (m.bodyLogs || []).slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
  if (!logs.length) return emptyState({
    em: "📋", title: "몸 기록이 없습니다", desc: "체중·인바디·식단·몸 사진을 날짜별로 쌓아 보세요",
    action: `<button class="btn sm primary" data-go="#/m/${m.id}/body/new">첫 기록 추가</button>`
  });
  const firstW = firstLast(m, "weight").first;
  return `<div class="btn-row mb10">
      <button class="btn primary" data-go="#/m/${m.id}/body/new">＋ 오늘 기록 추가</button>
    </div>
    <div class="tl">
      ${logs.map((l) => {
        const wv = val(l, "weight");
        const d = wv !== null && firstW !== null ? Math.round((wv - firstW) * 10) / 10 : null;
        const photos = ["body", "inbody", "diet"].flatMap((k) => photoList(l, k).map((url) => ({ url, k })));
        return `<div class="tl-item ${l === logs[0] ? "hi" : ""}">
          <div class="log-card" data-go="#/m/${m.id}/body/${l.id}">
            <div class="row between">
              <span class="log-date">${esc(fmtDate(l.date, true))}${(() => { const mk = weightMark(m.period, l.date); return mk ? ` <span class="tag ${mk.key === "period" ? "danger" : "accent"}" style="margin-left:4px">🌸 ${mk.label}</span>` : ""; })()}</span>
              <span class="tiny dim">✎</span>
            </div>
            <div class="log-vals">
              ${wv !== null ? `<span>체중 <b>${fmt1(wv)}kg</b> ${d !== null && d !== 0 ? deltaChip(d, "weight") : ""}</span>` : ""}
              ${val(l, "smm") !== null ? `<span>골격 <b>${fmt1(val(l, "smm"))}</b></span>` : ""}
              ${val(l, "fatKg") !== null ? `<span>체지방 <b>${fmt1(val(l, "fatKg"))}kg</b></span>` : ""}
              ${val(l, "fatPct") !== null ? `<span><b>${fmt1(val(l, "fatPct"))}%</b></span>` : ""}
            </div>
            ${l.memo ? `<div class="memo" style="margin-top:7px">${esc(l.memo)}</div>` : ""}
            ${l.feedback ? `<div class="memo feedback"><div class="who">TRAINER</div>${esc(l.feedback)}</div>` : ""}
            ${photos.length ? `<div class="thumb-strip">${photos.map((p) => `<img src="${esc(p.url)}" alt="${esc(p.k)}" loading="lazy">`).join("")}</div>` : ""}
          </div>
          ${weightAiHtml(m, l, l === logs[0])}
        </div>`;
      }).join("")}
    </div>`;
}

/* ---------- 수업 ---------- */
function sessionsTab(m) {
  const sessions = (m.sessions || []).slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
  if (!sessions.length) return emptyState({
    em: "🏋️", title: "수업 기록이 없습니다", desc: "첫 수업을 기록하면 직전 기록이 자동으로 채워집니다",
    action: `<button class="btn sm primary" data-go="#/m/${m.id}/session/new">수업 시작</button>`
  });
  return `<button class="btn block primary mb10" data-go="#/m/${m.id}/session/new">＋ 새 수업 기록</button>
    ${sessions.map((s) => sessionCard(s, m)).join("")}`;
}

function sessionCard(s, m) {
  const vol = s.volume ?? Workout.volume(s.exercises);
  const prev = s.prevVolume;
  const focus = Workout.focus(s.exercises);
  const top = (s.exercises || [])[0];
  const topSet = top?.sets?.find((x) => x.w && x.r);
  return `<div class="card click mb6" data-go="#/m/${m.id}/session/${s.id}">
    <div class="row between">
      <div class="row" style="gap:7px">
        <span class="tag accent">${s.rounds ? `#${esc(s.rounds)}` : "수업"}</span>
        <span class="bold">${esc(fmtDate(s.date, true))}</span>
      </div>
      <span class="tiny dim">${(s.exercises || []).length}종목</span>
    </div>
    <div class="tiny muted mt6">${esc(focus)}${top ? ` · ${esc(top.name)}${topSet ? ` ${esc(topSet.w)}kg×${esc(topSet.r)}` : ""}` : ""}</div>
    <div class="row between mt6">
      <span class="small" style="color:var(--text2)">총 볼륨 <b style="font-variant-numeric:tabular-nums">${fmtVolume(vol)}kg</b></span>
      ${prev ? `<span class="delta ${vol - prev >= 0 ? "good" : "warn"}">${fmtDelta(vol - prev, 0, "kg")}</span>` : ""}
    </div>
    ${s.memo ? `<div class="tiny muted mt6" style="white-space:pre-wrap">${esc(s.memo)}</div>` : ""}
  </div>`;
}

/* ---------- 수업 흐름 ---------- */
function flowTab(m, exerciseName) {
  const sessions = (m.sessions || []).slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));
  if (!sessions.length) return emptyState({ em: "📈", title: "아직 수업 기록이 없습니다", desc: "수업을 기록하면 회차별 흐름이 여기에 쌓입니다" });

  // 부위 분포
  const groups = ["상체 밀기", "상체 당기기", "하체", "코어", "전신", "기타"];
  const colors = { "상체 밀기": "#f97316", "상체 당기기": "#38bdf8", "하체": "#22c55e", "코어": "#a78bfa", "전신": "#fbbf24", "기타": "#6b7280" };
  const counts = Object.fromEntries(groups.map((g) => [g, 0]));
  sessions.forEach((s) => (s.exercises || []).forEach((e) => { counts[partGroup(e.part)] = (counts[partGroup(e.part)] || 0) + 1; }));
  const dist = groups.filter((g) => counts[g] > 0).map((g) => ({ label: g, count: counts[g], color: colors[g] }));

  const vols = sessions.map((s) => ({ label: s.rounds ? `#${s.rounds}` : fmtDate(s.date), value: s.volume ?? Workout.volume(s.exercises) })).slice(-12);
  const names = [...new Set(sessions.flatMap((s) => (s.exercises || []).map((e) => e.name)))].filter(Boolean);
  const pick = exerciseName || names[0] || "";
  const exSeries = sessions.map((s) => {
    const ex = (s.exercises || []).find((e) => e.name === pick);
    if (!ex) return null;
    const ws = (ex.sets || []).map((x) => parseFloat(String(x.w).replace(/[^0-9.]/g, ""))).filter(Number.isFinite);
    return ws.length ? { date: s.date, value: Math.max(...ws), label: s.rounds ? `#${s.rounds}` : fmtDate(s.date) } : null;
  }).filter(Boolean);
  const exVol = sessions.map((s) => {
    const ex = (s.exercises || []).find((e) => e.name === pick);
    return ex ? { date: s.date, value: Workout.volume([ex]) } : null;
  }).filter(Boolean);
  const totalVol = sessions.reduce((a, s) => a + (s.volume ?? Workout.volume(s.exercises)), 0);

  return `
    <div class="stat-grid">
      <div class="stat"><div class="k">수업</div><div class="v">${sessions.length}<span style="font-size:11px;color:var(--muted)">회</span></div><div class="d muted">${esc(fmtDate(sessions[0].date))}~</div></div>
      <div class="stat"><div class="k">총 볼륨</div><div class="v" style="font-size:16px">${fmtVolume(totalVol)}<span style="font-size:10px;color:var(--muted)">kg</span></div><div class="d muted">누적</div></div>
      <div class="stat"><div class="k">평균 볼륨</div><div class="v" style="font-size:16px">${fmtVolume(totalVol / sessions.length)}<span style="font-size:10px;color:var(--muted)">kg</span></div><div class="d muted">회당</div></div>
    </div>

    <div class="section-title">부위별 분포 <span class="tiny dim">종목 수 기준</span></div>
    <div class="card">${distributionBars(dist)}</div>

    <div class="section-title">회차별 볼륨</div>
    <div class="card">${barChart(vols, { unit: "kg" })}</div>

    <div class="section-title">종목 추이</div>
    <div class="card">
      <select class="input mb10" data-flow-ex="${esc(pick)}">
        ${names.map((n) => `<option value="${esc(n)}"${n === pick ? " selected" : ""}>${esc(n)}</option>`).join("")}
      </select>
      <div class="tiny muted mb6">최고 무게(kg)</div>
      ${lineChart(exSeries, { unit: "kg", color: "#f97316", digits: 1, emptyText: "이 종목의 무게 기록이 없습니다" })}
      <div class="tiny muted mb6 mt10">이 종목 볼륨(kg)</div>
      ${lineChart(exVol, { unit: "kg", color: "#22c55e", digits: 0 })}
    </div>

    <div class="section-title">회차 타임라인</div>
    <div class="tl">
      ${sessions.slice().reverse().map((s) => {
        const vol = s.volume ?? Workout.volume(s.exercises);
        const top = (s.exercises || [])[0];
        const topSet = top?.sets?.find((x) => x.w && x.r);
        return `<div class="tl-item">
          <div class="log-card" data-go="#/m/${m.id}/session/${s.id}">
            <div class="row between">
              <span class="log-date">${s.rounds ? `#${esc(s.rounds)} · ` : ""}${esc(fmtDate(s.date, true))}</span>
              <span class="tag">${esc(Workout.focus(s.exercises))}</span>
            </div>
            <div class="tiny muted mt6">${esc((s.exercises || []).map((e) => e.name).slice(0, 4).join(" · "))}${(s.exercises || []).length > 4 ? " …" : ""}</div>
            <div class="row between mt6">
              <span class="small">${top ? `${esc(top.name)}${topSet ? ` <b>${esc(topSet.w)}kg×${esc(topSet.r)}</b>` : ""}` : ""}</span>
              <span class="tiny muted" style="font-variant-numeric:tabular-nums">${fmtVolume(vol)}kg</span>
            </div>
          </div>
        </div>`;
      }).join("")}
    </div>`;
}

/* ---------- 루틴 ---------- */
function routinesTab(m) {
  const routines = m.routines || [];
  return `<button class="btn block primary mb10" data-go="#/m/${m.id}/routine/new">＋ 새 루틴 만들기</button>
    ${routines.length ? routines.map((r) => `<div class="card mb6">
      <div class="row between">
        <div class="bold">${esc(r.name)}</div>
        <div class="row" style="gap:4px">
          <button class="btn sm soft" data-act="start-routine" data-rid="${esc(r.id)}">시작</button>
          <button class="mini" data-go="#/m/${m.id}/routine/${esc(r.id)}" aria-label="수정">✎</button>
          <button class="mini" data-act="del-routine" data-rid="${esc(r.id)}" aria-label="삭제">✕</button>
        </div>
      </div>
      <div class="pill-row mt6">${(r.exercises || []).map((e) => `<span class="tag">${esc(e.name)} ${e.sets}×</span>`).join("")}</div>
    </div>`).join("") : emptyState({ em: "📝", title: "루틴이 없습니다", desc: "자주 쓰는 종목 순서를 저장해 두면 수업 시작이 빨라집니다" })}`;
}

/* =========================================================
   회원 상세 이벤트
   ========================================================= */
export function mountMemberDetail(member, tab, rerender) {
  const m = member;
  if (tab === "ai") mountMemberAI(m.id, rerender, { member: m });
  $$("[data-tab]").forEach((b) => b.addEventListener("click", () => {
    location.hash = `#/m/${m.id}?tab=${b.dataset.tab}`;
  }));
  $$("[data-metric]").forEach((b) => b.addEventListener("click", () => {
    const box = b.closest(".card");
    const key = b.dataset.metric;
    $$("[data-metric]", box).forEach((x) => x.classList.toggle("accent", x.dataset.metric === key));
    box.innerHTML = chartBlock(m, key);
    box.querySelectorAll("[data-metric]").forEach((y) => y.addEventListener("click", () => {
      const box2 = y.closest(".card"); const k2 = y.dataset.metric;
      box2.innerHTML = chartBlock(m, k2);
      mountMetric(box2, m);
    }));
  }));

  const root = $("#view");

  /* 🎯 목표 · 🩺 통증 — 바디맵 토글 · 에디터 · 회차 보기 */
  const painCardEl = $("#painCard");
  const goalHist = Store.roundHistory(m);
  let painSel = new Set(m.painParts || []);
  let painEditing = false;

  const paintPainSel = () => {
    const ed = $("#painEditor");
    if (!ed) return;
    ed.querySelectorAll("[data-part]").forEach((g) => g.classList.toggle("on", painSel.has(g.dataset.part)));
    const box = $("#pmTags");
    if (box) box.innerHTML = tagSelHTML([...painSel]);
  };

  const openPainEditor = () => {
    const ed = $("#painEditor");
    if (!ed) return;
    painSel = new Set(m.painParts || []);
    ed.innerHTML = painEditorHTML([...painSel], m.painMemo);
    ed.classList.remove("hide");
    $("#painSummary")?.classList.add("hide");
    $("#painHistory")?.classList.add("hide");
    painEditing = true;
    const btn = painCardEl?.querySelector('[data-act="pain-edit"]');
    if (btn) btn.textContent = "닫기";
  };

  const closePainEditor = () => {
    const ed = $("#painEditor");
    if (ed) { ed.innerHTML = ""; ed.classList.add("hide"); }
    $("#painSummary")?.classList.remove("hide");
    $("#painHistory")?.classList.remove("hide");
    painEditing = false;
    const btn = painCardEl?.querySelector('[data-act="pain-edit"]');
    if (btn) btn.textContent = (m.painParts || []).length || m.painMemo ? "수정" : "선택";
  };

  if (painCardEl) {
    painCardEl.addEventListener("click", (e) => {
      const regEl = e.target.closest("[data-part]");
      if (!regEl || !painEditing) return;
      const id = regEl.dataset.part;
      if (painSel.has(id)) painSel.delete(id); else painSel.add(id);
      paintPainSel();
    });
  }

  const selectPainRound = (i) => {
    const box = $("#painRoundView");
    if (!box) return;
    $("#painRoundChips")?.querySelectorAll('[data-act="pain-round"]').forEach((c) => c.classList.toggle("on", Number(c.dataset.i) === i));
    box.innerHTML = painRoundPanel(m, goalHist, i);
  };

  const selectGoalRound = (i) => {
    const box = $("#goalRoundDetail");
    if (!box) return;
    $("#goalCard")?.querySelectorAll('[data-act="goal-round"]').forEach((c) => c.classList.toggle("on", Number(c.dataset.i) === i));
    box.innerHTML = goalRoundDetailHTML(goalHist, i);
  };

  root.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    const act = b.dataset.act;
    if (act === "wai-open") { e.stopPropagation(); return openWeightFeedback(m, b.dataset.date, rerender); }
    if (act === "wai-copy") { e.stopPropagation(); return copyWeightFeedback(m, b.dataset.date); }
    if (act === "wai-save") { e.stopPropagation(); return saveWeightFeedback(m, b.dataset.date, rerender); }
    if (act === "share") return shareSheet(m);
    if (act === "share-card") return openShareCard(m);
    if (act === "copy-link") {
      const ok = await copyText(shareUrl(m));
      return toast(ok ? "회원 공유 링크를 복사했습니다" : "복사 실패");
    }
    if (act === "edit-member") return editMemberSheet(m, rerender);
    if (act === "reg-add") return registrationSheet(m, rerender);
    if (act === "reg-edit") return registrationSheet(m, rerender, b.dataset.rid);
    if (act === "reg-del") {
      const r = (m.registrations || []).find((x) => x.id === b.dataset.rid);
      if (!r) return;
      const ok = await confirmSheet({
        title: "결제 이력 삭제",
        body: `${r.date ? r.date.replace(/-/g, ".") + " " : ""}${r.kind} ${r.sessions}회 · ${Secret.money(r.amount)} 기록을 지웁니다. 총 회차(진행 회차)는 그대로 둡니다.`,
        ok: "삭제", danger: true
      });
      if (!ok) return;
      try {
        await Store.deleteRegistration(m.id, r.id);
        toast("결제 이력을 삭제했습니다"); rerender();
      } catch (err) { toast(err.message); }
      return;
    }
    if (act === "goal-edit") return goalSheet(m, rerender);
    if (act === "period-edit") return periodSheet(m, rerender);
    if (act === "period-today") {
      b.disabled = true;
      try {
        const p = normalizePeriod(m.period);
        await Store.saveExtras(m.id, { period: { ...p, on: true, start: todayISO() } });
        toast("오늘을 시작일로 맞췄습니다"); rerender();
      } catch (err) { b.disabled = false; toast(err.message); }
      return;
    }
    if (act === "period-copy") {
      const info = periodInfo(m);
      if (!info) return toast("생리 케어가 꺼져 있습니다");
      const ok = await copyText(careMessage(m, info));
      return toast(ok ? "케어 카톡 문구를 복사했습니다" : "복사 실패");
    }
    if (act === "goal-round") return selectGoalRound(Number(b.dataset.i));
    if (act === "pain-edit") return painEditing ? closePainEditor() : openPainEditor();
    if (act === "pain-cancel") return closePainEditor();
    if (act === "pain-clear") { painSel.clear(); return paintPainSel(); }
    if (act === "pain-round") return selectPainRound(Number(b.dataset.i));
    if (act === "pain-save") {
      const memo = $("#pmMemo")?.value.trim() || "";
      b.disabled = true;
      try {
        await Store.saveExtras(m.id, {
          painParts: [...painSel], painMemo: memo, painUpdated: new Date().toISOString()
        });
        toast("통증 부위를 저장했습니다"); rerender();
      } catch (err) { b.disabled = false; toast(err.message); }
      return;
    }
    if (act === "save-ba") return saveBA(m);
    if (act === "del-routine") {
      const r = (m.routines || []).find((x) => x.id === b.dataset.rid);
      if (!r) return;
      const ok = await confirmSheet({ title: `'${r.name}' 삭제`, body: "루틴을 지웁니다.", ok: "삭제", danger: true });
      if (!ok) return;
      await Store.deleteRoutine(m.id, r.id);
      toast("루틴 삭제"); rerender(); return;
    }
    if (act === "start-routine") {
      const r = (m.routines || []).find((x) => x.id === b.dataset.rid);
      if (!r) return;
      location.hash = `#/m/${m.id}/session/new?routine=${encodeURIComponent(r.id)}`;
    }
  });

  const sel = $("[data-flow-ex]");
  if (sel) sel.addEventListener("change", () => {
    location.hash = `#/m/${m.id}?tab=flow&ex=${encodeURIComponent(sel.value)}`;
  });
  initCompares(root);
}

function mountMetric(box, m) {
  box.querySelectorAll("[data-metric]").forEach((y) => y.addEventListener("click", () => {
    const b2 = y.closest(".card");
    b2.innerHTML = chartBlock(m, y.dataset.metric);
    mountMetric(b2, m);
  }));
}

function shareSheet(m) {
  const url = shareUrl(m);
  openSheet(`<h3>회원 공유 링크</h3>
    <p class="sub">${esc(m.name)}님에게 이 링크만 보내면 본인 기록·피드백만 보입니다.</p>
    <div class="code-box">${esc(url)}</div>
    <div class="field mt14"><label>공유 코드</label><div class="code-box">${esc(m.shareCode)}</div></div>
    <div class="btn-row mt10">
      <button class="btn" data-copy>링크 복사</button>
      <button class="btn primary" data-preview>회원 화면 미리보기</button>
    </div>
    <p class="hint mt10">코드를 바꾸면 이전 링크는 즉시 열리지 않습니다.</p>
    <button class="btn block ghost mt10" data-newcode>새 코드로 바꾸기</button>`, {
    onMount(sheet) {
      sheet.querySelector("[data-copy]").onclick = async () => {
        const ok = await copyText(url);
        toast(ok ? "복사했습니다" : "복사 실패");
      };
      sheet.querySelector("[data-preview]").onclick = () => { closeSheet(); location.href = url; };
      sheet.querySelector("[data-newcode]").onclick = async () => {
        const ok = await confirmSheet({ title: "공유 코드 변경", body: "기존 링크는 더 이상 열리지 않습니다.", ok: "변경" });
        if (!ok) return;
        const code = makeShareCode(8);
        await Store.updateMember(m.id, { shareCode: code });
        closeSheet(); toast("새 코드로 바꿨습니다"); location.reload();
      };
    }
  });
}

function editMemberSheet(m, rerender) {
  const partners = Store.sharedPartners(m);
  const others = Store.allMembers().filter((x) => !x.archived && x.id !== m.id);
  openSheet(`<h3>회원 정보</h3>
    <div class="field"><label>이름</label><input class="input" id="nm" value="${esc(m.name)}"></div>
    <div class="field"><label>태그</label><input class="input" id="tg" value="${esc(m.tag || "")}" placeholder="다이어트·재활 등"></div>
    <div class="grid2">
      <div class="field"><label>총 회차</label><input class="input" id="rt" type="number" value="${m.roundsTotal || 30}"></div>
      <div class="field"><label>진행 회차</label><input class="input" id="rd" type="number" value="${m.roundsDone || 0}"></div>
    </div>
    <div class="field"><label>공유 회차권 (부부·가족)</label>
      ${partners.length
        ? `<div class="share-box"><span>🔗 <b>${partners.map((p) => esc(p.name)).join("·")}</b> 님과 회차를 같이 씁니다</span><button class="btn sm" data-unlink>해제</button></div>`
        : `<div class="row" style="gap:6px">
             <select class="input" id="sgPartner">
               <option value="">공유할 회원 선택</option>
               ${others.map((x) => `<option value="${esc(x.id)}">${esc(x.name)}${x.sharedGroup ? " (다른 회원과 공유 중)" : ""}</option>`).join("")}
             </select>
             <button class="btn" data-link>연동</button>
           </div>
           <p class="hint">회차(N/총회차)만 함께 움직입니다. 운동 기록·몸 기록·공유 링크는 각자 그대로 남습니다.</p>`}
    </div>
    <div class="field"><label>메모</label><textarea class="input" id="nt" rows="2">${esc(m.note || "")}</textarea></div>
    <div class="btn-row mt10"><button class="btn danger" data-del>회원 삭제</button><button class="btn primary" data-ok>저장</button></div>`, {
    onMount(sheet) {
      const linkBtn = sheet.querySelector("[data-link]");
      if (linkBtn) linkBtn.onclick = async () => {
        const pid = sheet.querySelector("#sgPartner")?.value;
        if (!pid) return toast("공유할 회원을 선택하세요");
        try {
          await Store.setSharedGroup(m.id, pid);
          closeSheet(); toast("공유 회차권을 연동했습니다"); rerender();
        } catch (e) { toast(e.message); }
      };
      const unlinkBtn = sheet.querySelector("[data-unlink]");
      if (unlinkBtn) unlinkBtn.onclick = async () => {
        try {
          await Store.clearSharedGroup(m.id);
          closeSheet(); toast("공유를 해제했습니다"); rerender();
        } catch (e) { toast(e.message); }
      };
      sheet.querySelector("[data-ok]").onclick = async () => {
        await Store.updateMember(m.id, {
          name: sheet.querySelector("#nm").value.trim() || m.name,
          tag: sheet.querySelector("#tg").value.trim(),
          roundsTotal: Number(sheet.querySelector("#rt").value) || 0,
          roundsDone: Number(sheet.querySelector("#rd").value) || 0,
          note: sheet.querySelector("#nt").value.trim()
        });
        closeSheet(); toast("저장했습니다"); rerender();
      };
      sheet.querySelector("[data-del]").onclick = async () => {
        const ok = await confirmSheet({ title: `${m.name} 삭제`, body: "회원과 모든 기록이 삭제됩니다.", ok: "삭제", danger: true });
        if (!ok) return;
        await Store.deleteMember(m.id);
        closeSheet(); toast("회원을 삭제했습니다");
        location.hash = "#/";
      };
    }
  });
}

async function saveBA(m) {
  const logs = m.bodyLogs || [];
  let before = firstPhoto(logs, "body"), after = lastPhoto(logs, "body");
  if (!before || !after || before.url === after.url) { before = firstPhoto(logs, "inbody"); after = lastPhoto(logs, "inbody"); }
  if (!before || !after || before.url === after.url) return toast("비교할 사진이 2장 이상 필요합니다");
  const w = firstLast(m, "weight"), s = firstLast(m, "smm"), f = firstLast(m, "fatKg");
  toast("이미지를 만드는 중…");
  try {
    await exportComparePNG({
      name: m.name,
      beforeUrl: before.url, afterUrl: after.url,
      beforeDate: before.date, afterDate: after.date,
      stats: [
        { label: "체중", text: w.delta != null ? fmtDelta(w.delta, 1, "kg") : "–", tone: w.delta != null ? "info" : "none" },
        { label: "골격근량", text: s.delta != null ? fmtDelta(s.delta, 1, "kg") : "–", tone: s.delta != null ? "good" : "none" },
        { label: "체지방량", text: f.delta != null ? fmtDelta(f.delta, 1, "kg") : "–", tone: f.delta != null ? "good" : "none" }
      ],
      footer: "PT MEMBER LOG · 그라운드피트니스"
    });
  } catch (e) { toast(e.message || "이미지 저장 실패"); }
}

/* =========================================================
   몸 기록 입력
   ========================================================= */
let PhotoState = { body: [], inbody: [], diet: [] };

export function renderBodyForm(member, logId) {
  const log = logId ? (member.bodyLogs || []).find((l) => l.id === logId) : null;
  document.title = `몸 기록 · ${member.name}`;
  PhotoState = { body: [], inbody: [], diet: [] };
  ["body", "inbody", "diet"].forEach((k) => { PhotoState[k] = log ? [...photoList(log, k)] : []; });
  return `${topBar({ title: log ? "몸 기록 수정" : "몸 기록 추가", sub: member.name, back: `#/m/${member.id}?tab=body` })}
  <div class="page">
    <div class="card">
      <div class="field"><label>날짜</label><input class="input" type="date" id="fDate" value="${esc(log?.date || todayISO())}"></div>
      <div class="grid2">
        <div class="field"><label>체중</label><div class="input-group"><input class="input" id="fWeight" inputmode="decimal" placeholder="0.0" value="${log?.weight ?? ""}"><span class="unit">kg</span></div></div>
        <div class="field"><label>골격근량</label><div class="input-group"><input class="input" id="fSmm" inputmode="decimal" placeholder="0.0" value="${log?.smm ?? ""}"><span class="unit">kg</span></div></div>
        <div class="field"><label>체지방량</label><div class="input-group"><input class="input" id="fFatKg" inputmode="decimal" placeholder="0.0" value="${log?.fatKg ?? ""}"><span class="unit">kg</span></div></div>
        <div class="field"><label>체지방률</label><div class="input-group"><input class="input" id="fFatPct" inputmode="decimal" placeholder="0.0" value="${log?.fatPct ?? ""}"><span class="unit">%</span></div></div>
      </div>
    </div>

    <div class="section-title">사진</div>
    <div class="card">
      ${photoField("body", "몸 사진 (눈바디)")}
      ${photoField("inbody", "인바디 결과지")}
      ${photoField("diet", "식단 사진")}
      <p class="hint">사진은 올릴 때 자동으로 줄여 저장합니다. 인바디 결과지처럼 글자가 있으면 원본 화질이 좋습니다.</p>
    </div>

    <div class="section-title">메모</div>
    <div class="card">
      <div class="field"><label>회원 메모 / 컨디션</label><textarea class="input" id="fMemo" rows="2" placeholder="예) 생리 주기, 야근, 무릎 통증">${esc(log?.memo || "")}</textarea></div>
      <div class="field" style="margin-bottom:0"><label>트레이너 피드백</label><textarea class="input" id="fFeedback" rows="3" placeholder="예) 체중 -0.6kg, 골격근 유지. 다음 주 탄수 20g 증량">${esc(log?.feedback || "")}</textarea></div>
    </div>

    <div class="btn-row mt14">
      ${log ? `<button class="btn danger" data-act="del-log">삭제</button>` : ""}
      <button class="btn primary" data-act="save-log">저장</button>
    </div>
    <div style="height:20px"></div>
  </div>`;
}

function photoField(kind, label) {
  return `<div class="field">
    <label>${esc(label)}</label>
    <div class="photo-row" data-photos="${kind}">
      ${PhotoState[kind].map((url, i) => `<div class="photo-thumb"><img src="${esc(url)}" alt=""><button type="button" class="photo-del" data-del-photo="${kind}" data-i="${i}" aria-label="사진 삭제">×</button></div>`).join("")}
      <button type="button" class="photo-add" data-pick="${kind}" data-label="${esc(label)}" aria-label="${esc(label)} 추가"><span>＋</span>추가</button>
      <input type="file" accept="image/*" capture="environment" hidden data-file="${kind}" data-src="camera" aria-label="${esc(label)} 촬영">
      <input type="file" accept="image/*" multiple hidden data-file="${kind}" data-src="gallery" aria-label="${esc(label)} 갤러리에서 고르기">
    </div>
  </div>`;
}

function repaintPhotos(kind) {
  const box = document.querySelector(`[data-photos="${kind}"]`);
  if (!box) return;
  box.querySelectorAll(".photo-thumb").forEach((n) => n.remove());
  const add = box.querySelector(".photo-add");
  PhotoState[kind].forEach((url, i) => {
    const d = document.createElement("div");
    d.className = "photo-thumb";
    d.innerHTML = `<img src="${esc(url)}" alt=""><button type="button" class="photo-del" data-del-photo="${kind}" data-i="${i}" aria-label="사진 삭제">×</button>`;
    box.insertBefore(d, add);
  });
}

export function mountBodyForm(member, logId, rerender) {
  const log = logId ? (member.bodyLogs || []).find((l) => l.id === logId) : null;
  // 기존 사진의 × 버튼까지 지금 바로 동작하도록: 사진 칸마다 삭제를 위임받아 처리한다
  // (예전에는 repaintPhotos가 사진을 다시 그린 뒤에야 × 가 붙어서, 저장된 사진은 지울 수 없었다)
  document.querySelectorAll("[data-photos]").forEach((box) => {
    box.addEventListener("click", (e) => {
      const b = e.target.closest("[data-del-photo]");
      if (!b || !box.contains(b)) return;
      e.preventDefault();
      e.stopPropagation();
      PhotoState[b.dataset.delPhoto].splice(Number(b.dataset.i), 1);
      repaintPhotos(b.dataset.delPhoto);
    });
    repaintPhotos(box.dataset.photos);
  });
  $$("[data-file]").forEach((inp) => {
    inp.addEventListener("change", async () => {
      const kind = inp.dataset.file;
      const files = [...(inp.files || [])];
      if (!files.length) { inp.value = ""; return; }
      for (const file of files) {
        try {
          const dataUrl = await compressImage(file, { max: 1400, quality: 0.82 });
          PhotoState[kind].push(dataUrl);
        } catch (e) { toast(e.message); }
      }
      repaintPhotos(kind);
      inp.value = "";
    });
  });
  document.querySelectorAll("[data-pick]").forEach((b) => {
    b.onclick = (e) => {
      e.preventDefault();
      const kind = b.dataset.pick;
      pickPhotoSource(b.dataset.label || "사진 추가", (src) => {
        document.querySelector(`input[data-file="${kind}"][data-src="${src}"]`)?.click();
      });
    };
  });
  const root = $("#view");
  root.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    if (b.dataset.act === "save-log") {
      b.disabled = true; b.textContent = "저장 중…";
      try {
        // 세 가지 사진 칸을 항상 함께 보낸다. 비운 칸은 빈 배열로 보내야
        // 저장된 사진을 지웠을 때 예전 사진이 다시 살아나지 않는다.
        const photos = {};
        for (const kind of ["body", "inbody", "diet"]) {
          const urls = [];
          for (const item of PhotoState[kind]) {
            if (item.startsWith("data:")) urls.push(await Store.uploadPhoto(item, member));
            else urls.push(item);
          }
          photos[kind] = urls;
        }
        await Store.saveBodyLog(member.id, {
          id: log?.id,
          replace: !!log, // 몸 기록 수정 화면: 지금 화면에 남은 사진·메모 그대로 덮어쓴다
          date: $("#fDate").value,
          weight: $("#fWeight").value,
          smm: $("#fSmm").value,
          fatKg: $("#fFatKg").value,
          fatPct: $("#fFatPct").value,
          memo: $("#fMemo").value.trim(),
          feedback: $("#fFeedback").value.trim(),
          photos
        });
        toast("몸 기록을 저장했습니다");
        location.hash = `#/m/${member.id}?tab=body`;
      } catch (err) {
        b.disabled = false; b.textContent = "저장";
        toast(err.message || "저장 실패");
      }
    }
    if (b.dataset.act === "del-log") {
      const ok = await confirmSheet({ title: "기록 삭제", body: "이 날짜의 몸 기록을 삭제합니다.", ok: "삭제", danger: true });
      if (!ok) return;
      await Store.deleteBodyLog(member.id, log.id);
      toast("삭제했습니다");
      location.hash = `#/m/${member.id}?tab=body`;
    }
  });
}

/* =========================================================
   루틴 편집
   ========================================================= */
export function renderRoutineForm(member, routineId) {
  const r = routineId ? (member.routines || []).find((x) => x.id === routineId) : null;
  document.title = `루틴 · ${member.name}`;
  const exs = r?.exercises?.length ? r.exercises : [{ name: "", part: "하체", sets: 3, rest: 90, goal: "" }];
  return `${topBar({ title: r ? "루틴 수정" : "새 루틴", sub: member.name, back: `#/m/${member.id}?tab=routines` })}
  <div class="page">
    <div class="card">
      <div class="field"><label>루틴 이름</label><input class="input" id="rName" value="${esc(r?.name || "")}" placeholder="예) 하체 A · 스쿼트 중심"></div>
    </div>
    <div class="section-title">종목 <span class="tiny dim">순서대로 진행됩니다</span></div>
    <div id="rList">
      ${exs.map((e, i) => routineRow(e, i)).join("")}
    </div>
    <button class="btn block ghost mt10" data-act="add-row">＋ 종목 추가</button>
    <div class="btn-row mt14"><button class="btn" data-go="#/m/${member.id}?tab=routines">취소</button><button class="btn primary" data-act="save-routine">저장</button></div>
    <div style="height:20px"></div>
  </div>`;
}

function routineRow(e, i) {
  return `<div class="card pad-sm mb6" data-row="${i}">
    <div class="row" style="gap:6px">
      <span class="ex-idx">${i + 1}</span>
      <input class="input" data-k="name" value="${esc(e.name || "")}" placeholder="종목명" style="min-height:40px">
      <button class="mini wide" data-rm-row="${i}" aria-label="${esc(e.name || "종목")} 삭제" title="종목 삭제">삭제</button>
    </div>
    <div class="grid3 mt6">
      <select class="input" data-k="part" style="min-height:38px;padding:6px 10px;font-size:12.5px">${PARTS.map((p) => `<option value="${p.key}"${p.key === (e.part || "하체") ? " selected" : ""}>${p.key}</option>`).join("")}</select>
      <input class="input" data-k="sets" type="number" min="1" max="12" value="${e.sets || 3}" placeholder="세트" style="min-height:38px;padding:6px 10px;font-size:12.5px">
      <input class="input" data-k="goal" value="${esc(e.goal || "")}" placeholder="3 x 10~12" style="min-height:38px;padding:6px 10px;font-size:12.5px">
    </div>
  </div>`;
}

export function mountRoutineForm(member, routineId, rerender) {
  const root = $("#view");
  let rows = routineId ? [...(member.routines || []).find((x) => x.id === routineId)?.exercises || []] : [{ name: "", part: "하체", sets: 3, rest: 90, goal: "" }];
  if (!rows.length) rows = [{ name: "", part: "하체", sets: 3, rest: 90, goal: "" }];
  const sync = () => {
    document.querySelectorAll("[data-row]").forEach((card) => {
      const i = Number(card.dataset.row);
      rows[i] = rows[i] || {};
      card.querySelectorAll("[data-k]").forEach((inp) => { rows[i][inp.dataset.k] = inp.value; });
    });
  };
  root.addEventListener("click", async (e) => {
    const rm = e.target.closest("[data-rm-row]");
    if (rm) {
      sync();
      const idx = Number(rm.dataset.rmRow);
      const [removed] = rows.splice(idx, 1);
      if (!rows.length) rows.push({ name: "", part: "하체", sets: 3, rest: 90, goal: "" });
      $("#rList").innerHTML = rows.map((r, i) => routineRow(r, i)).join("");
      return toast(`${removed?.name || "종목"} 삭제`, {
        undo: () => {
          rows.splice(Math.min(idx, rows.length), 0, removed);
          $("#rList").innerHTML = rows.map((r, i) => routineRow(r, i)).join("");
        }
      });
    }
    const b = e.target.closest("[data-act]");
    if (!b) return;
    if (b.dataset.act === "add-row") {
      sync();
      rows.push({ name: "", part: "하체", sets: 3, rest: 90, goal: "" });
      $("#rList").innerHTML = rows.map((r, i) => routineRow(r, i)).join("");
      return;
    }
    if (b.dataset.act === "save-routine") {
      sync();
      const name = $("#rName").value.trim();
      if (!name) return toast("루틴 이름을 입력하세요");
      const exercises = rows.filter((r) => r.name && r.name.trim()).map((r) => ({
        name: r.name.trim(), part: r.part || "하체",
        sets: Math.max(1, Math.min(12, Number(r.sets) || 3)),
        rest: 90, goal: r.goal || ""
      }));
      if (!exercises.length) return toast("종목을 1개 이상 입력하세요");
      await Store.saveRoutine(member.id, { id: routineId || undefined, name, exercises });
      toast("루틴을 저장했습니다");
      location.hash = `#/m/${member.id}?tab=routines`;
    }
  });
}

/* =========================================================
   회원 공유 화면
   ========================================================= */
let PortalExpanded = false;
export function resetPortalExpand() { PortalExpanded = false; }

export function renderPortal(member, code, tab = "home") {
  const m = member;
  document.title = `${m.name} · 운동 기록`;
  const logs = (m.bodyLogs || []).slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const w = firstLast(m, "weight"), s = firstLast(m, "smm"), f = firstLast(m, "fatKg");
  const feedback = [...logs].reverse().find((l) => l.feedback);
  const beforeBody = firstPhoto(logs, "body"), afterBody = lastPhoto(logs, "body");
  const beforeIn = firstPhoto(logs, "inbody"), afterIn = lastPhoto(logs, "inbody");
  const useBody = beforeBody && afterBody && beforeBody.url !== afterBody.url;
  const useIn = beforeIn && afterIn && beforeIn.url !== afterIn.url;
  const before = useBody ? beforeBody : useIn ? beforeIn : null;
  const after = useBody ? afterBody : useIn ? afterIn : null;
  const sessions = (m.sessions || []).slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const total = Number(m.roundsTotal) || 0, done = Number(m.roundsDone) || 0;
  const pct = total ? Math.min(100, Math.round((done / total) * 100)) : 0;

  return `<div class="portal-hero">
    <div class="row between">
      <div class="row" style="gap:9px">
        <img src="./img/wooni-workout.png" alt="" style="width:38px;height:38px;object-fit:contain">
        <div>
          <div class="tiny" style="color:var(--accent2);font-weight:900;letter-spacing:.08em">PT MEMBER LOG</div>
          <div class="tiny muted">${esc(Store.db?.trainer?.gym || "그라운드피트니스")} · ${esc(Store.db?.trainer?.name || "심상운")} 트레이너</div>
        </div>
      </div>
      <span class="tag ok" id="livePill">${Store.mode === "cloud" ? "실시간" : "내 기록"}</span>
    </div>
    <div class="mt14">
      <div class="portal-name">${esc(m.name)}님</div>
      <div class="portal-sub">${esc(m.tag || "PT")}${m.goal ? ` · 목표 ${esc(m.goal)}` : ""}</div>
    </div>
    <div class="portal-round">
      <div class="row between">
        <span class="lbl">진행 회차</span>
        <span class="val">${done}<small> / ${total || "–"}회</small></span>
      </div>
      <div class="progress mt6" style="background:#2b2e34"><i style="width:${pct}%"></i></div>
    </div>
  </div>

  <div class="page">
    ${feedback ? `<div class="card" style="border-color:rgba(249,115,22,.45);background:linear-gradient(160deg,rgba(249,115,22,.12),rgba(26,27,31,.95))">
      <div class="tiny" style="color:var(--accent2);font-weight:900;letter-spacing:.06em">트레이너 피드백 · ${esc(fmtDate(feedback.date, true))}</div>
      <div class="mt6" style="white-space:pre-wrap;font-size:13.5px;line-height:1.6">${esc(feedback.feedback)}</div>
    </div>` : ""}

    <div class="stat-grid mt10">
      ${statCard({ k: "체중", v: w.last, unit: "kg", delta: w.delta, metric: "weight" })}
      ${statCard({ k: "골격근량", v: s.last, unit: "kg", delta: s.delta, metric: "smm" })}
      ${statCard({ k: "체지방량", v: f.last, unit: "kg", delta: f.delta, metric: "fatKg" })}
    </div>
    <div class="tiny dim center mt6">첫 기록 대비 변화</div>

    <div class="section-title">몸 변화 추이</div>
    <div class="card" id="portalChart">${chartBlock(m, "weight")}</div>

    <div class="section-title">비포 / 애프터</div>
    ${before ? `<div class="card pad-sm">
      ${compareHTML({ before: before.url, after: after.url })}
      <div class="tiny muted mt6 center">${esc(fmtDate(before.date, true))} → ${esc(fmtDate(after.date, true))} · 좌우로 밀어 보세요</div>
    </div>` : `<div class="empty"><span class="em">🖼️</span><b>사진을 올리면 여기에 비교가 나타납니다</b><span class="tiny">아래 버튼으로 몸 사진·인바디를 올려 주세요</span></div>`}

    <div class="section-title">내 기록 <button class="link" data-act="open-upload">＋ 오늘 기록</button></div>
    <div class="btn-row mb10">
      <button class="btn primary" data-act="open-upload">체중·사진 올리기</button>
    </div>
    ${logs.length ? `<div class="tl">${(PortalExpanded ? logs.slice().reverse() : logs.slice(-10).reverse()).map((l) => {
      const photos = ["body", "inbody", "diet"].flatMap((k) => photoList(l, k));
      return `<div class="tl-item">
        <div class="log-card">
          <div class="log-date">${esc(fmtDate(l.date, true))}</div>
          <div class="log-vals">
            ${val(l, "weight") !== null ? `<span>체중 <b>${fmt1(val(l, "weight"))}kg</b></span>` : ""}
            ${val(l, "smm") !== null ? `<span>골격 <b>${fmt1(val(l, "smm"))}</b></span>` : ""}
            ${val(l, "fatKg") !== null ? `<span>체지방 <b>${fmt1(val(l, "fatKg"))}kg</b></span>` : ""}
          </div>
          ${l.memo ? `<div class="memo">${esc(l.memo)}</div>` : ""}
          ${l.feedback ? `<div class="memo feedback"><div class="who">TRAINER</div>${esc(l.feedback)}</div>` : ""}
          ${photos.length ? `<div class="thumb-strip">${photos.map((u) => `<img src="${esc(u)}" loading="lazy" alt="">`).join("")}</div>` : ""}
        </div>
      </div>`;
    }).join("")}</div>${logs.length > 10 && !PortalExpanded ? `<button class="btn block ghost mt6" data-act="expand-logs">이전 기록 ${logs.length - 10}개 더 보기</button>` : ""}` : emptyState({ em: "📋", title: "아직 기록이 없습니다", desc: "체중과 사진을 올리면 트레이너와 함께 볼 수 있습니다" })}

    <div class="section-title">수업 기록 <span class="tiny dim">${sessions.length}회</span></div>
    ${sessions.length ? sessions.slice(0, 8).map((x) => `<div class="card mb6">
      <div class="row between">
        <span class="bold">${x.rounds ? `#${esc(x.rounds)} · ` : ""}${esc(fmtDate(x.date, true))}</span>
        <span class="tag">${esc(Workout.focus(x.exercises))}</span>
      </div>
      <div class="tiny muted mt6">${esc((x.exercises || []).map((e) => e.name).join(" · "))}</div>
      <div class="tiny muted mt6">총 볼륨 ${fmtVolume(x.volume ?? Workout.volume(x.exercises))}kg</div>
    </div>`).join("") : `<p class="tiny dim center">수업 기록이 쌓이면 보여 드립니다.</p>`}

    <p class="tiny dim center mt18">${Store.mode === "cloud" ? "트레이너가 기록하면 자동으로 새로 고쳐집니다." : "체험 모드: 이 기기에 저장됩니다."}</p>
    <div style="height:20px"></div>
  </div>`;
}

export function mountPortal(member, code, rerender) {
  const m = member;
  const root = $("#view");
  $$("[data-metric]").forEach((b) => b.addEventListener("click", () => {
    $("#portalChart").innerHTML = chartBlock(m, b.dataset.metric);
    mountMetric($("#portalChart"), m);
  }));
  root.addEventListener("click", (e) => {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    if (b.dataset.act === "open-upload") portalUploadSheet(m, code, rerender);
    if (b.dataset.act === "expand-logs") { PortalExpanded = true; rerender(); }
  });
  initCompares(root);
}

function portalUploadSheet(m, code, rerender) {
  const P = { body: [], inbody: [], diet: [] };
  openSheet(`<h3>오늘 기록 올리기</h3>
    <p class="sub">체중과 사진을 올리면 트레이너가 바로 확인합니다.</p>
    <div class="field"><label>날짜</label><input class="input" type="date" id="pDate" value="${todayISO()}"></div>
    <div class="field"><label>체중</label><div class="input-group"><input class="input" id="pWeight" inputmode="decimal" placeholder="예) 62.4"><span class="unit">kg</span></div></div>
    <div class="field"><label>사진</label>
      <div class="photo-row" id="pPhotos">
        <button type="button" class="photo-add" data-pickp="body" aria-label="몸 사진 추가"><span>＋</span>몸</button>
        <button type="button" class="photo-add" data-pickp="inbody" aria-label="인바디 사진 추가"><span>＋</span>인바디</button>
        <button type="button" class="photo-add" data-pickp="diet" aria-label="식단 사진 추가"><span>＋</span>식단</button>
        <input type="file" accept="image/*" capture="environment" hidden data-pfile="body:camera">
        <input type="file" accept="image/*" multiple hidden data-pfile="body:gallery">
        <input type="file" accept="image/*" capture="environment" hidden data-pfile="inbody:camera">
        <input type="file" accept="image/*" multiple hidden data-pfile="inbody:gallery">
        <input type="file" accept="image/*" capture="environment" hidden data-pfile="diet:camera">
        <input type="file" accept="image/*" multiple hidden data-pfile="diet:gallery">
      </div>
    </div>
    <div class="field"><label>한마디 (선택)</label><input class="input" id="pMemo" placeholder="예) 야식 참았어요!"></div>
    <div class="btn-row mt10"><button class="btn" data-cancel>취소</button><button class="btn primary" data-ok>올리기</button></div>`, {
    onMount(sheet) {
      const addThumb = (kind, url) => {
        const t = document.createElement("div");
        t.className = "photo-thumb";
        t.innerHTML = `<img src="${url}" alt="">`;
        const row = sheet.querySelector("#pPhotos");
        row.insertBefore(t, row.querySelector(".photo-add"));
      };
      sheet.querySelectorAll("[data-pfile]").forEach((inp) => {
        const kind = inp.dataset.pfile.split(":")[0];
        inp.addEventListener("change", async (ev) => {
          const files = [...(ev.target.files || [])];
          if (!files.length) return;
          for (const f of files) {
            try {
              const url = await compressImage(f, { max: 1400, quality: 0.8 });
              P[kind].push(url);
              addThumb(kind, url);
            } catch (err) { toast(err.message); }
          }
          inp.value = "";
        });
      });
      const KIND_LABEL = { body: "몸 사진 추가", inbody: "인바디 사진 추가", diet: "식단 사진 추가" };
      sheet.querySelectorAll("[data-pickp]").forEach((b) => {
        b.onclick = () => {
          const kind = b.dataset.pickp;
          pickPhotoSource(KIND_LABEL[kind] || "사진 추가", (src) => {
            sheet.querySelector(`[data-pfile="${kind}:${src}"]`)?.click();
          });
        };
      });
      sheet.querySelector("[data-cancel]").onclick = closeSheet;
      sheet.querySelector("[data-ok]").onclick = async () => {
        const btn = sheet.querySelector("[data-ok]");
        btn.disabled = true; btn.textContent = "올리는 중…";
        try {
          const files = [];
          ["body", "inbody", "diet"].forEach((k) => P[k].forEach((u) => files.push({ kind: k, dataUrl: u })));
          await Store.portalSaveBody(code, {
            date: sheet.querySelector("#pDate").value,
            weight: sheet.querySelector("#pWeight").value,
            memo: sheet.querySelector("#pMemo").value.trim(),
            photoFiles: files
          });
          closeSheet();
          toast("올렸습니다! 트레이너가 확인할 수 있어요");
          rerender();
        } catch (err) {
          btn.disabled = false; btn.textContent = "올리기";
          toast(err.message || "저장 실패");
        }
      };
    }
  });
}

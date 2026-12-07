/* app.js — 부트·라우터·회원 목록·오늘 현황·설정 */
import { $, $$, esc, toast, openSheet, closeSheet, confirmSheet, todayISO, fmtDate, fmtNum, fmt1, fmtDelta, copyText, Secret, won } from "./util.js?v=174";
import { Store, Pin, Cloud } from "./store.js?v=174";
import { Workout } from "./workout.js?v=174";
import { topBar, avatar, deltaChip, emptyState, noteRow, secretBtn } from "./ui.js?v=174";
import { renderMemberDetail, mountMemberDetail, renderBodyForm, mountBodyForm, renderRoutineForm, mountRoutineForm, renderPortal, mountPortal, resetPortalExpand } from "./member.js?v=174";
import { renderAI, mountAI } from "./ai.js?v=174";
import { renewalInfo, renewalLabel, renewalList, renewalSoonList, expiredList } from "./renewal.js?v=174";
import { periodInfo, shortBadge } from "./period.js?v=174";

const VERSION = "1.7.4";
let gateUnlocked = false;
let syncStop = null;
let lastZone = "today"; // 홈 마지막 구역 (회원 상세에서 돌아올 때 그 구역으로)
let listQuery = "";
let renewalFilter = "all"; // 재등록 탭 필터: all | low | done

/* ---------------- router ---------------- */
function parse() {
  const qs = new URLSearchParams(location.search);
  const memberCode = qs.get("member");
  if (memberCode) return { view: "portal", code: memberCode };
  const raw = location.hash.replace(/^#\/?/, "");
  const [pathPart, queryPart] = raw.split("?");
  const query = new URLSearchParams(queryPart || "");
  const seg = pathPart.split("/").filter(Boolean);
  if (!seg.length) return { view: "list", zone: query.get("zone") || "" };
  if (seg[0] === "settings") return { view: "settings" };
  if (seg[0] === "today") return { view: "today" };
  if (seg[0] === "ai") return { view: "ai", memberId: query.get("m") || "" };
  if (seg[0] === "m" && seg[1]) {
    const id = decodeURIComponent(seg[1]);
    const tail = seg[2] || "";
    if (tail === "body") return { view: "bodyForm", id, logId: seg[3] && seg[3] !== "new" ? decodeURIComponent(seg[3]) : null };
    if (tail === "session") return { view: "session", id, sid: seg[3] ? decodeURIComponent(seg[3]) : "new", query };
    if (tail === "routine") return { view: "routineForm", id, routineId: seg[3] && seg[3] !== "new" ? decodeURIComponent(seg[3]) : null };
    return { view: "member", id, tab: query.get("tab") || "summary", exercise: query.get("ex") || "" };
  }
  return { view: "list", zone: query.get("zone") || "" };
}

function go(hash) {
  if (location.hash === hash) route();
  else location.hash = hash;
}

async function route() {
  const r = parse();
  Workout.stopTimer();
  if (r.view === "portal") return renderPortalView(r.code);
  if (!Store.db) { try { await Store.init(); } catch (e) { console.error(e); } }
  if (r.view === "settings") return renderSettings();
  if (!(await gateOk())) return;
  if (r.view === "list") return renderList(r.zone);
  if (r.view === "today") return renderToday();
  if (r.view === "ai") return renderAiView(r.memberId);
  const member = Store.get(r.id);
  if (!member) { toast("회원을 찾을 수 없습니다"); return go("#/"); }
  if (r.view === "member") return renderMemberView(member, r.tab, r.exercise);
  if (r.view === "bodyForm") return renderBodyView(member, r.logId);
  if (r.view === "session") return renderSessionView(member, r);
  if (r.view === "routineForm") return renderRoutineView(member, r.routineId);
  return renderList();
}

function renderInto(html) {
  $("#app").innerHTML = `<div id="view">${html}</div>`;
  window.scrollTo(0, 0);
}

/* ---------------- PIN / 클라우드 잠금 ---------------- */
async function gateOk() {
  if (gateUnlocked) return true;
  const needCloud = Cloud.configured && Store.mode === "cloud" && !Store.lastSync;
  const needLocal = !!Pin.get() && !Pin.deviceOk();
  if (!needCloud && !needLocal) { gateUnlocked = true; return true; }
  return showGate(needCloud);
}

function showGate(isCloud) {
  renderInto(`${topBar({ title: "PT Member Log", sub: isCloud ? "클라우드 연결" : "트레이너 모드" })}
    <div class="page" style="padding-top:46px">
      <div class="center"><img src="./img/wooni-workout.png" alt="" style="width:104px;height:104px;object-fit:contain;margin:0 auto"></div>
      <div class="center mt10"><div style="font-size:20px;font-weight:900">${isCloud ? "트레이너 PIN" : "PIN 입력"}</div>
      <div class="small muted mt6">${isCloud ? "supabase-schema.sql 에 설정한 trainer_pin" : "이 기기에 저장된 PIN"}</div></div>
      <input class="input mt18" id="pinInput" inputmode="numeric" type="password" maxlength="12" placeholder="••••" style="font-size:24px;letter-spacing:10px;text-align:center">
      <button class="btn block primary mt10" data-pin>열기</button>
      <button class="btn block ghost mt10" data-forgot>PIN을 잊었나요?</button>
      ${isCloud ? `<p class="hint center mt14">PIN은 SQL에서 바꿀 수 있습니다.<br><code>update app_settings set value='새PIN' where key='trainer_pin';</code></p>` : ""}
    </div>`);
  return new Promise((resolve) => {
    const attempt = async () => {
      const v = $("#pinInput").value.trim();
      if (!v) return;
      const btn = $("[data-pin]");
      btn.disabled = true; btn.textContent = "확인 중…";
      try {
        if (isCloud) {
          const ok = await Store.cloudLoad(v);
          if (!ok) {
            btn.disabled = false; btn.textContent = "열기";
            toast("PIN이 맞지 않습니다"); $("#pinInput").value = ""; return;
          }
          Pin.set(v);
        } else if (v !== Pin.get()) {
          btn.disabled = false; btn.textContent = "열기";
          toast("PIN이 맞지 않습니다"); $("#pinInput").value = ""; return;
        }
        Pin.remember(true);
        gateUnlocked = true;
        resolve(true);
        startSyncOnce();
        route();
      } catch (e) {
        // 스키마가 아직 없으면 로컬 모드로 계속 쓴다
        const msg = e.message || "";
        if (/SQL|스키마/.test(msg)) {
          Store.mode = "local";
          Store.cloudError = msg;
          toast("Supabase SQL을 먼저 실행해 주세요");
        } else {
          toast(msg);
        }
        gateUnlocked = true;
        resolve(true);
        startSyncOnce();
        route();
      }
    };
    $("[data-pin]").onclick = attempt;
    $("#pinInput").addEventListener("keydown", (e) => { if (e.key === "Enter") attempt(); });
    $("[data-forgot]").onclick = () => openSheet(`<h3>PIN 재설정</h3>
      <p class="sub">${isCloud ? "클라우드 PIN은 Supabase SQL Editor에서 바꿀 수 있습니다." : "이 기기에 저장된 PIN을 지웁니다. 기록은 그대로입니다."}</p>
      ${isCloud ? `<div class="code-box">update app_settings set value='새PIN' where key='trainer_pin';</div>` : `<div class="btn-row"><button class="btn" data-cancel>취소</button><button class="btn danger" data-reset>PIN 지우기</button></div>`}`, {
      onMount(sheet) {
        sheet.querySelector("[data-cancel]")?.addEventListener("click", closeSheet);
        const reset = sheet.querySelector("[data-reset]");
        if (reset) reset.onclick = () => { Pin.set(""); Pin.remember(true); closeSheet(); gateUnlocked = true; route(); };
      }
    });
  });
}

/* ---------------- 홈: 오늘 수업 · 전체 회원 · 재등록 임박 · 만료 ---------------- */
const HOME_ZONES = [
  { id: "today", label: "오늘 수업" },
  { id: "all", label: "전체 회원" },
  { id: "soon", label: "재등록" },
  { id: "expired", label: "만료" }
];

const lastSessionDate = (m) =>
  [...(m.sessions || [])].sort((a, b) => String(a.date).localeCompare(String(b.date))).pop()?.date || "";

function homeCounts() {
  const members = Store.members();
  const expired = expiredList(Store.allMembers());
  return {
    today: Store.scheduleItems(todayISO()).length,
    all: members.length,
    soon: renewalSoonList(members).length,
    expired: expired.length
  };
}

function segTabs(zone, counts) {
  return `<div class="seg-tabs">${HOME_ZONES.map((z) => `<button class="seg-tab${z.id === zone ? " on" : ""}" data-zone="${z.id}" aria-pressed="${z.id === zone}">${esc(z.label)} <b>${counts[z.id] ?? 0}</b></button>`).join("")}</div>`;
}

function renderList(zone) {
  const z = HOME_ZONES.some((x) => x.id === zone) ? zone : (HOME_ZONES.some((x) => x.id === lastZone) ? lastZone : "today");
  lastZone = z;
  const all = Store.allMembers();
  document.title = "PT Member Log";
  renderInto(`${topBar({
    title: "PT Member Log",
    sub: `${all.filter((m) => !m.archived).length}명 · 이번 주 수업 ${weekSessions(all)}회`,
    actions: `${secretBtn()}<button class="icon-btn accent" data-act="add-member" aria-label="회원 추가">＋</button>
              <button class="icon-btn" data-go="#/settings" aria-label="설정">⚙️</button>`
  })}
  <div class="page">
    ${Store.mode === "local" ? `<div class="notice mb10"><span class="ic">💾</span><div>${Store.cloudError ? `클라우드 준비가 필요합니다. <b style="color:var(--text2)">supabase-schema.sql</b>을 Supabase SQL Editor에서 실행한 뒤 새로고침하세요.` : `지금은 <b style="color:var(--text2)">내 폰 저장 모드</b>입니다. 회원 링크로 실시간 공유하려면 설정에서 클라우드를 연결하세요.`}</div></div>` : ""}
    ${Store.mode === "cloud" && all.length === 0 ? `<div class="notice warn mb10"><span class="ic">📥</span><div>클라우드가 비어 있습니다. 설정 → <b>시트 회원 6명·기록 클라우드에 넣기</b>로 채우거나, 백업 JSON을 불러온 뒤 올려 주세요.</div></div>` : ""}
    ${segTabs(z, homeCounts())}
    <div id="zone">${zoneBody(z)}</div>
  </div>
  ${nav("list")}`);

  $$("[data-zone]").forEach((b) => b.addEventListener("click", () => {
    const id = b.dataset.zone;
    if (id === z) return;
    go(id === "today" ? "#/" : `#/?zone=${id}`);
  }));

  if (z === "all") {
    const q = $("#q");
    if (q) q.addEventListener("input", () => { listQuery = q.value; paintAllList(); });
    paintAllList();
  }
  if (z === "soon") {
    $$("[data-renewal-filter]").forEach((b) => b.addEventListener("click", () => {
      renewalFilter = b.dataset.renewalFilter || "all";
      $$("[data-renewal-filter]").forEach((x) => x.classList.toggle("on", x.dataset.renewalFilter === renewalFilter));
      const el = $("#renewalZone");
      if (el) el.innerHTML = renewalBody();
    }));
  }
  $$("[data-act='add-member']").forEach((b) => {
    if (b.dataset.bound) return;
    b.dataset.bound = "1";
    b.addEventListener("click", addMemberSheet);
  });
}

function zoneBody(zone) {
  if (zone === "all") return homeAll();
  if (zone === "soon") return homeSoon();
  if (zone === "expired") return homeExpired();
  return homeToday();
}

/* ① 오늘 수업 — 기본 진입 구역, 시간순 */
function homeToday() {
  const today = todayISO();
  const items = Store.scheduleItems(today);
  const doneCount = items.filter((it) => it.done).length;
  const d = new Date(today + "T00:00:00");
  const label = `${d.getMonth() + 1}/${d.getDate()} (${["일", "월", "화", "수", "목", "금", "토"][d.getDay()]})`;
  const upd = String(Store.db?.schedule?.updatedAt || "").slice(0, 10);
  const stale = !!upd && upd !== today;
  const updText = upd ? fmtDate(upd, true) : "";
  return `
    <div class="section-title">오늘 수업 <span class="tiny dim">${label}${items.length ? ` · ${items.length}건${doneCount ? ` · 완료 ${doneCount}` : ""}` : ""}</span></div>
    ${items.length
      ? `<div class="sched-list">${items.map(scheduleCard).join("")}</div>`
      : emptyState({ em: "☀️", title: "오늘 수업 없음", desc: upd ? `시간표가 ${updText} 기준입니다` : "등록된 시간표가 없습니다", action: `<button class="btn sm" data-go="#/?zone=all">전체 회원 보기</button>` })}
    ${items.length && stale ? `<div class="home-hint">시간표 갱신 ${esc(updText)}</div>` : ""}
    ${notesBox()}
  `;
}

/* ② 전체 회원 — 기존 목록·검색 그대로 (보관 회원 제외) */
function homeAll() {
  const all = Store.allMembers();
  const members = Store.members();
  const totalSessions = all.reduce((a, m) => a + (m.sessions || []).length, 0);
  const due = renewalSoonList(members);
  const expired = expiredList(all);
  return `
    <div class="searchbar"><span>🔍</span><input id="q" value="${esc(listQuery)}" placeholder="회원 이름 검색" autocomplete="off"></div>
    <div id="list"></div>
    <div class="section-title">요약</div>
    <div class="card">
      <div class="kv"><span class="k">전체 회원</span><span class="v">${members.length}명</span></div>
      <div class="kv"><span class="k">이번 주 수업</span><span class="v">${weekSessions(all)}회</span></div>
      <div class="kv"><span class="k">누적 수업 기록</span><span class="v">${totalSessions}회</span></div>
      <div class="kv" data-zone="soon" style="cursor:pointer"><span class="k">재등록 임박 <span class="tiny dim">잔여 30% 이하</span></span><span class="v">${due.length}명 ›</span></div>
      <div class="kv" data-zone="expired" style="cursor:pointer"><span class="k">만료 <span class="tiny dim">회차 완료</span></span><span class="v">${expired.length}명 ›</span></div>
      <div class="kv"><span class="k">저장 위치</span><span class="v">${Store.mode === "cloud" ? "☁️ Supabase" : "💾 이 기기"}</span></div>
    </div>
    <div style="height:10px"></div>
  `;
}

function paintAllList() {
  const el = $("#list");
  if (!el) return;
  const v = (listQuery || "").trim();
  let list = Store.members();
  if (v) list = list.filter((m) => m.name.includes(v) || (m.tag || "").includes(v));
  if (!list.length) {
    el.innerHTML = v
      ? `<div class="empty"><b>'${esc(v)}' 검색 결과가 없습니다</b></div>`
      : emptyState({ em: "👥", title: "회원이 없습니다", desc: "회원을 추가해 주세요", action: `<button class="btn sm primary" data-act="add-member">회원 추가</button>` });
    el.querySelectorAll("[data-act='add-member']").forEach((b) => {
      if (b.dataset.bound) return;
      b.dataset.bound = "1";
      b.addEventListener("click", addMemberSheet);
    });
    return;
  }
  el.innerHTML = list.map(memberCard).join("");
}

/* ③ 재등록 — 재등록·결제 요약 + 잔여 30% 이하·완료 회원 */
function homeSoon() {
  const all = renewalList(Store.members());
  const low = all.filter((x) => !x.info.expired && x.info.remain <= 5);
  const done = all.filter((x) => x.info.expired);
  const stats = Store.paymentStats(Store.members());
  const chip = (key, label, n, cls = "") =>
    `<button class="filter-chip${cls ? ` ${cls}` : ""}${renewalFilter === key ? " on" : ""}" data-renewal-filter="${key}">${label} <b>${n}</b></button>`;
  return `
    <div class="pay-sum">
      <div class="pay-sum-grid">
        <div class="pay-sum-cell">
          <div class="k">총 잔여 세션</div>
          <div class="v">${fmtNum(stats.totalRemain, 0)}<span class="u">회</span></div>
        </div>
        <div class="pay-sum-cell">
          <div class="k">총결제금액</div>
          <div class="v" data-secret-money>${Secret.money(stats.totalPaid)}</div>
        </div>
      </div>
      <div class="pay-sum-foot">재등록 누적 <b>${stats.renewCount}건</b> · 시트 총합산액 기준 · 회원 ${stats.members}명</div>
    </div>
    <div class="filter-bar">
      ${chip("all", "전체", all.length)}
      ${chip("low", "5회 이하", low.length, "due")}
      ${chip("done", "완료", done.length)}
    </div>
    <div id="renewalZone">${renewalBody(all)}</div>
    <div style="height:10px"></div>`;
}

function renewalBody(all) {
  let list = all || renewalList(Store.members());
  if (renewalFilter === "low") list = list.filter((x) => !x.info.expired && x.info.remain <= 5);
  else if (renewalFilter === "done") list = list.filter((x) => x.info.expired);
  if (!list.length) {
    const label = renewalFilter === "low" ? "5회 이하인 회원이 없습니다" : renewalFilter === "done" ? "회차를 다 쓴 회원이 없습니다" : "재등록 대상 회원이 없습니다";
    return emptyState({ em: "✅", title: label, desc: renewalFilter === "all" ? "잔여 30% 이하·회차 완료 회원이 이곳에 모입니다" : "다른 필터를 눌러 보세요" });
  }
  return `<div class="renewal-hint"><span>${renewalFilter === "low" ? "5회 이하 · 급한 순" : renewalFilter === "done" ? "회차 완료 · 최근 수업 순" : "재등록 대상 · 급한 순"}</span><span>${list.length}명</span></div>
    ${list.map(soonCard).join("")}`;
}

/* 회원 카드용 한 줄 — 누적 결제 · 재등록 횟수 (금액은 시크릿 모드에서 가려짐) */
function payLine(m) {
  const p = Store.payInfo(m);
  if (!p.count) return `<div class="member-meta pay-line"><span style="color:var(--dim)">결제 이력 없음</span></div>`;
  return `<div class="member-meta pay-line"><span>누적 결제 <b style="color:var(--text2)">${Secret.money(p.totalPaid)}</b> · 재등록 ${p.renewCount}회</span></div>`;
}

function soonCard({ m, info }) {
  const partners = Store.sharedPartners(m);
  const last = lastSessionDate(m);
  return `<div class="member-card" data-go="#/m/${m.id}">
    ${avatar(m)}
    <div class="grow">
      <div class="member-name">${esc(m.name)} ${m.tag ? `<span class="tag">${esc(m.tag)}</span>` : ""}
        ${partners.length ? `<span class="tag share">🔗 ${esc(partners.map((p) => p.name).join("·"))}</span>` : ""}</div>
      <div class="member-meta">
        <span class="tag danger">🔔 ${esc(renewalLabel(info))}</span>
        <span>${last ? `마지막 수업 ${esc(fmtDate(last, true))}` : "수업 기록 없음"}</span>
      </div>
      ${payLine(m)}
    </div>
    <div class="member-right">
      <span class="rounds"><b>${info.done}</b>/${info.total}</span>
      <div class="progress" style="width:54px"><i style="width:${info.donePct}%"></i></div>
    </div>
  </div>`;
}

/* ④ 만료 — 회차를 다 쓴 회원 (보관된 회원도 보이게 하되 '보관' 표시) */
function homeExpired() {
  const expired = expiredList(Store.allMembers());
  if (!expired.length) {
    return emptyState({ em: "🎫", title: "만료 회원이 없습니다", desc: "회차를 다 쓴 회원이 이 구역에 모입니다" });
  }
  const archived = expired.filter((x) => x.m.archived).length;
  return `<div class="renewal-hint"><span>회차 완료 · 최근 수업 순</span><span>${expired.length}명${archived ? ` · 보관 ${archived}` : ""}</span></div>
    ${expired.map(expiredCard).join("")}
    <div style="height:10px"></div>`;
}

function expiredCard({ m, info }) {
  const last = lastSessionDate(m);
  return `<div class="member-card" data-go="#/m/${m.id}">
    ${avatar(m)}
    <div class="grow">
      <div class="member-name">${esc(m.name)} ${m.tag ? `<span class="tag">${esc(m.tag)}</span>` : ""}
        ${m.archived ? `<span class="tag">보관</span>` : ""}</div>
      <div class="member-meta">
        <span class="tag">만료</span>
        <span>총 ${info.total}회 완료</span>
        <span>${last ? `마지막 수업 ${esc(fmtDate(last, true))}` : "수업 기록 없음"}</span>
      </div>
    </div>
    <div class="member-right">
      <span class="rounds"><b>${info.done}</b>/${info.total}</span>
      <div class="progress" style="width:54px"><i style="width:100%"></i></div>
    </div>
  </div>`;
}

/* ---------------- 오늘 특이사항 (날짜별 회원 체크리스트) ---------------- */
function notesBox() {
  const today = todayISO();
  const list = Store.notesForDate(today);
  const upcoming = Store.upcomingNotes(21).slice(0, 5);
  const openCount = list.filter((n) => !n.done).length;
  return `<div class="note-box">
    <div class="row between">
      <div class="note-title">📌 오늘 특이사항 <span class="tiny dim" style="font-weight:700">${esc(fmtDate(today, true))}</span> ${list.length ? `<span class="tiny dim">· ${openCount ? `${openCount}건 남음` : "모두 완료"}</span>` : ""}</div>
      <button class="btn sm" data-note-add>＋ 추가</button>
    </div>
    ${list.length ? `<div class="note-list mt8">${list.map((n) => noteRow(n, { showMember: true })).join("")}</div>`
      : `<div class="tiny muted mt8">오늘 챙길 특이사항이 없습니다. 인바디·재측정·전달사항을 적어 두세요.</div>`}
    ${upcoming.length ? `<div class="note-upcoming">
      <button class="row between" style="width:100%" data-notes-open>
        <span class="tiny" style="color:var(--text2);font-weight:800">다음 특이사항 ${upcoming.length}건</span><span class="tiny dim">전체 보기 ›</span>
      </button>
      ${upcoming.map((n) => `<div class="tiny muted" style="margin-top:3px">${esc(n.date.slice(5).replace("-", "/"))} · ${esc(n.memberName || "회원")} · ${esc(n.content)}</div>`).join("")}
    </div>` : `<div class="mt8"><button class="tiny" style="color:var(--accent2);font-weight:800" data-notes-open>날짜별 특이사항 관리 ›</button></div>`}
  </div>`;
}

function openNotesSheet(date, prefill = {}) {
  let editId = prefill.editId || "";
  openSheet(`<h3>📌 회원 특이사항</h3><p class="sub">날짜별로 챙길 것을 적어 두면 아침에 앱을 열었을 때 바로 보입니다.</p>
    <div class="field"><label>날짜</label><input class="input" type="date" id="ntDate" value="${esc(date || todayISO())}"></div>
    <div id="ntList" class="note-list"></div>
    <div class="field"><label>회원 (선택)</label><select class="input" id="ntMember">
      <option value="">회원 선택 안 함</option>
      ${Store.members().map((m) => `<option value="${esc(m.id)}"${prefill.memberId === m.id ? " selected" : ""}>${esc(m.name)}</option>`).join("")}
    </select></div>
    <div class="field"><label>내용</label><input class="input" id="ntContent" placeholder="예) 인바디 측정" value="${esc(prefill.content || "")}"></div>
    <div class="btn-row mt10"><button class="btn" data-cancel>닫기</button><button class="btn primary" data-save>${editId ? "수정" : "추가"}</button></div>`, {
    onMount(sheet) {
      const listEl = sheet.querySelector("#ntList");
      const dateEl = sheet.querySelector("#ntDate");
      const saveBtn = sheet.querySelector("[data-save]");
      const paint = () => {
        const items = Store.notesForDate(dateEl.value || todayISO());
        listEl.innerHTML = items.length
          ? items.map((n) => noteRow(n, { showMember: true, link: false })).join("")
          : `<div class="tiny muted" style="padding:6px 0">이 날짜에는 특이사항이 없습니다.</div>`;
      };
      paint();
      dateEl.addEventListener("change", paint);
      sheet.querySelector("[data-cancel]").onclick = () => { closeSheet(); route(); };
      saveBtn.onclick = async () => {
        const content = sheet.querySelector("#ntContent").value.trim();
        const memberId = sheet.querySelector("#ntMember").value;
        const d = dateEl.value || todayISO();
        if (!content) return toast("내용을 입력하세요");
        const member = memberId ? Store.get(memberId) : null;
        try {
          saveBtn.disabled = true;
          if (editId) await Store.updateNote(editId, { date: d, content, memberId, memberName: member?.name || "" });
          else await Store.addNote({ date: d, content, memberId, memberName: member?.name || "" });
          editId = "";
          sheet.querySelector("#ntContent").value = "";
          saveBtn.textContent = "추가";
          saveBtn.disabled = false;
          paint();
          toast("저장했습니다");
        } catch (e) { saveBtn.disabled = false; toast(e.message); }
      };
      // 시트 안의 특이사항 토글·수정·삭제
      sheet.addEventListener("click", async (e) => {
        const doneBtn = e.target.closest("[data-note-done]");
        if (doneBtn) {
          e.preventDefault(); e.stopPropagation();
          try { await Store.toggleNoteDone(doneBtn.dataset.noteDone); paint(); } catch (err) { toast(err.message); }
          return;
        }
        const editBtn = e.target.closest("[data-note-edit]");
        if (editBtn) {
          e.preventDefault(); e.stopPropagation();
          const n = Store.notes().find((x) => x.id === editBtn.dataset.noteEdit);
          if (!n) return;
          editId = n.id;
          sheet.querySelector("#ntContent").value = n.content;
          sheet.querySelector("#ntMember").value = n.memberId || "";
          dateEl.value = n.date;
          saveBtn.textContent = "수정";
          paint();
          return;
        }
        const delBtn = e.target.closest("[data-note-del]");
        if (delBtn) {
          e.preventDefault(); e.stopPropagation();
          const d = dateEl.value || todayISO();
          const id = delBtn.dataset.noteDel;
          const ok = await confirmSheet({ title: "특이사항 삭제", body: "이 항목을 지울까요?", ok: "삭제", danger: true });
          try { if (ok) await Store.deleteNote(id); } catch (err) { toast(err.message); }
          openNotesSheet(d);
        }
      });
    }
  });
}

function notesSection() {
  return notesBox();
}

/* ---------------- 오늘 수업 (캘린더 → 앱) ---------------- */
const nowHM = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };

function scheduleSection() {
  const today = todayISO();
  const items = Store.scheduleItems(today);
  const d = new Date(today + "T00:00:00");
  const label = `${d.getMonth() + 1}/${d.getDate()} (${["일", "월", "화", "수", "목", "금", "토"][d.getDay()]})`;
  if (!items.length) {
    return `<div class="section-title">오늘 수업 <span class="tiny dim">${label}</span></div>
      <div class="card"><div class="tiny muted">오늘 등록된 수업 시간표가 없습니다.</div></div>`;
  }
  const doneCount = items.filter((it) => it.done).length;
  return `<div class="section-title">오늘 수업
      <span class="tiny dim">${label} · ${items.length}건${doneCount ? ` · 완료 ${doneCount}` : ""}</span>
    </div>
    <div class="sched-list">${items.map(scheduleCard).join("")}</div>`;
}

function scheduleCard(item) {
  const m = item.memberId ? Store.get(item.memberId) : null;
  const name = m?.name || item.name || "회원";
  const partners = m ? Store.sharedPartners(m) : [];
  const total = m ? Number(m.roundsTotal) || 0 : 0;
  const done = m ? Number(m.roundsDone) || 0 : 0;
  const past = !item.done && item.date === todayISO() && String(item.time) < nowHM();
  const go = m ? `#/m/${m.id}` : "#/";
  const checkAttr = `${esc(item.date)}|${esc(item.time)}|${esc(item.memberId || "")}`;
  const pinfo = m ? periodInfo(m) : null;
  const pbadge = pinfo ? `<span class="tag ${pinfo.phase.tone}">${esc(shortBadge(pinfo))}</span>` : "";
  return `<div class="sched-card${item.done ? " done" : ""}${past ? " past" : ""}" data-go="${go}">
    <span class="sched-time">${esc(item.time)}</span>
    <div class="grow" style="min-width:0">
      <div class="sched-name">${esc(name)}
        ${partners.length ? `<span class="tag share">🔗 ${esc(partners.map((p) => p.name).join("·"))}</span>` : ""}
        ${m ? `<span class="tag">${esc(m.tag || "PT")}</span>` : ""}
        ${pbadge}
      </div>
      <div class="sched-meta">
        ${item.focus ? `<span>${esc(item.focus)}</span> · ` : ""}${m ? `<b>${done}/${total || "–"}</b>회` : "회원 연결 없음"}${item.rounds ? ` · 캘린더 #${esc(item.rounds)}` : ""}
      </div>
    </div>
    <button class="sched-done${item.done ? " on" : ""}" data-sched-done="${checkAttr}" aria-label="수업 완료 표시">✓</button>
  </div>`;
}

function memberCard(m) {
  const sessions = [...(m.sessions || [])].sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const last = sessions[sessions.length - 1];
  const logs = [...(m.bodyLogs || [])].sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const firstW = logs.find((l) => l.weight != null)?.weight;
  const lastW = [...logs].reverse().find((l) => l.weight != null)?.weight;
  const delta = firstW != null && lastW != null ? Math.round((lastW - firstW) * 10) / 10 : null;
  const total = Number(m.roundsTotal) || 0, done = Number(m.roundsDone) || 0;
  const rn = renewalInfo(m);
  const pct = rn.donePct;
  const partners = Store.sharedPartners(m);
  return `<div class="member-card" data-go="#/m/${m.id}">
    ${avatar(m)}
    <div class="grow">
      <div class="member-name">${esc(m.name)} ${m.tag ? `<span class="tag">${esc(m.tag)}</span>` : ""}
        ${partners.length ? `<span class="tag share">🔗 ${esc(partners.map((p) => p.name).join("·"))}</span>` : ""}
        ${(() => { const pi2 = periodInfo(m); return pi2 ? `<span class="tag ${pi2.phase.tone}">${esc(shortBadge(pi2))}</span>` : ""; })()}</div>
      <div class="member-meta">
        ${last ? `<span>최근 수업 <b style="color:var(--text2)">${esc(fmtDate(last.date, true))}</b> · ${esc(Workout.focus(last.exercises))}${last.rounds ? ` · #${esc(last.rounds)}` : ""}</span>`
          : `<span style="color:var(--dim)">수업 기록 없음</span>`}
      </div>
      <div class="member-meta" style="margin-top:4px">
        ${lastW != null ? `<span>${fmt1(lastW)}kg ${delta !== null ? deltaChip(delta, "weight") : ""}</span>` : `<span style="color:var(--dim)">체중 기록 없음</span>`}
        ${rn.due ? `<span class="tag danger">🔔 ${renewalLabel(rn)}</span>` : ""}
      </div>
      ${payLine(m)}
    </div>
    <div class="member-right">
      <span class="rounds"><b>${done}</b>/${total || "–"}</span>
      <div class="progress" style="width:54px"><i style="width:${pct}%"></i></div>
    </div>
  </div>`;
}

function weekSessions(all) {
  const now = new Date(); const day = (now.getDay() + 6) % 7;
  const start = new Date(now); start.setDate(now.getDate() - day); start.setHours(0, 0, 0, 0);
  return all.reduce((a, m) => a + (m.sessions || []).filter((s) => new Date(s.date) >= start).length, 0);
}

function addMemberSheet() {
  const others = Store.allMembers().filter((x) => !x.archived);
  openSheet(`<h3>새 회원</h3><p class="sub">이름만 넣어도 바로 시작할 수 있습니다.</p>
    <div class="field"><label>이름</label><input class="input" id="nm" placeholder="예) 김회원" autocomplete="off"></div>
    <div class="grid2">
      <div class="field"><label>태그</label><input class="input" id="tg" placeholder="다이어트·재활·벌크업"></div>
      <div class="field"><label>총 회차</label><input class="input" id="rt" type="number" value="30"></div>
    </div>
    <div class="field"><label>목표</label><input class="input" id="gl" placeholder="예) 체지방 -5kg"></div>
    ${others.length ? `<div class="field"><label>공유 회차권 (선택)</label>
      <select class="input" id="sgPartner">
        <option value="">공유 안 함</option>
        ${others.map((x) => `<option value="${esc(x.id)}">${esc(x.name)}${x.sharedGroup ? " (공유 중)" : ""}</option>`).join("")}
      </select>
      <p class="hint">부부·가족처럼 같은 회차권을 함께 쓰면 회차만 같이 움직이고, 운동·몸 기록은 각자 따로 남습니다.</p>
    </div>` : ""}
    <div class="btn-row mt10"><button class="btn" data-cancel>취소</button><button class="btn primary" data-ok>추가</button></div>`, {
    onMount(sheet) {
      setTimeout(() => sheet.querySelector("#nm").focus(), 120);
      sheet.querySelector("[data-cancel]").onclick = closeSheet;
      sheet.querySelector("[data-ok]").onclick = async () => {
        const name = sheet.querySelector("#nm").value.trim();
        if (!name) return toast("이름을 입력하세요");
        try {
          const m = await Store.addMember({
            name, tag: sheet.querySelector("#tg").value.trim(),
            goal: sheet.querySelector("#gl").value.trim(),
            roundsTotal: Number(sheet.querySelector("#rt").value) || 30, roundsDone: 0
          });
          const partner = sheet.querySelector("#sgPartner")?.value;
          if (partner) await Store.setSharedGroup(m.id, partner);
          closeSheet(); toast("회원을 추가했습니다");
          go(`#/m/${m.id}`);
        } catch (e) { toast(e.message); }
      };
    }
  });
}

/* ---------------- 오늘 ---------------- */
function renderToday() {
  const all = Store.allMembers();
  const today = todayISO();
  const todaySessions = [];
  all.forEach((m) => (m.sessions || []).filter((s) => s.date === today).forEach((s) => todaySessions.push({ m, s })));
  const todayLogs = [];
  all.forEach((m) => (m.bodyLogs || []).filter((l) => l.date === today).forEach((l) => todayLogs.push({ m, l })));
  const due = renewalList(all.filter((m) => !m.archived));
  const cut = new Date(); cut.setDate(cut.getDate() - 14);
  const stale = all.filter((m) => {
    const last = [...(m.sessions || [])].sort((a, b) => String(a.date).localeCompare(String(b.date))).pop();
    return !last || new Date(last.date) < cut;
  });
  document.title = "오늘 · PT Member Log";
  renderInto(`${topBar({ title: "오늘", sub: fmtDate(today, true) })}
  <div class="page">
    ${notesSection()}
    ${scheduleSection()}
    <div class="section-title" style="margin-top:4px">오늘 기록 <span class="tiny dim">${todaySessions.length}건</span></div>
    ${todaySessions.length ? todaySessions.map(({ m, s }) => `<div class="card mb6" data-go="#/m/${m.id}/session/${s.id}">
      <div class="row between"><span class="bold">${esc(m.name)}</span><span class="tag accent">${s.rounds ? `#${esc(s.rounds)}` : "수업"}</span></div>
      <div class="tiny muted mt6">${esc(Workout.focus(s.exercises))} · ${(s.exercises || []).length}종목 · 볼륨 ${fmtNum(s.volume ?? 0, 0)}kg</div>
    </div>`).join("") : `<div class="card"><div class="tiny muted">아직 오늘 수업 기록이 없습니다. 회원을 눌러 수업을 시작하세요.</div></div>`}

    ${todayLogs.length ? `<div class="section-title">오늘 올라온 몸 기록</div>${todayLogs.map(({ m, l }) => `<div class="card mb6" data-go="#/m/${m.id}?tab=body">
      <div class="row between"><span class="bold">${esc(m.name)}</span><span class="tag ok">${l.weight != null ? `${fmtNum(l.weight)}kg` : "사진"}</span></div>
      ${l.memo ? `<div class="tiny muted mt6">${esc(l.memo)}</div>` : ""}
    </div>`).join("")}` : ""}

    <div class="section-title">재등록 임박 <span class="tiny dim">잔여 30% 이하 · ${due.length}명</span><button class="link" data-open-renewal>모아보기 ›</button></div>
    ${due.length ? due.map(({ m, info }) => {
      const partners = Store.sharedPartners(m);
      return `<div class="member-card" data-go="#/m/${m.id}">
      ${avatar(m)}
      <div class="grow"><div class="member-name">${esc(m.name)} ${partners.length ? `<span class="tag share">🔗 ${esc(partners.map((p) => p.name).join("·"))}</span>` : ""}</div>
      <div class="member-meta"><span>${m.roundsDone}/${m.roundsTotal}회 · <b class="bad">${renewalLabel(info)}</b></span></div></div>
      <span class="btn sm soft">상담</span>
    </div>`; }).join("") : `<div class="card"><div class="tiny muted">재등록 임박 회원이 없습니다.</div></div>`}

    <div class="section-title">최근 2주 수업 없음</div>
    ${stale.length ? stale.map((m) => `<div class="member-card" data-go="#/m/${m.id}">
      ${avatar(m)}
      <div class="grow"><div class="member-name">${esc(m.name)}</div>
      <div class="member-meta"><span>${(m.sessions || []).length ? `마지막 수업 ${esc(fmtDate([...(m.sessions || [])].sort((a, b) => String(a.date).localeCompare(String(b.date))).pop().date, true))}` : "수업 기록 없음"}</span></div></div>
    </div>`).join("") : `<div class="card"><div class="tiny muted">모두 최근에 수업했습니다.</div></div>`}
    <div style="height:10px"></div>
  </div>
  ${nav("today")}`);
}

/* ---------------- AI 비서 ---------------- */
function renderAiView(memberId) {
  document.title = "AI 비서 · PT Member Log";
  renderInto(renderAI(memberId) + nav("ai"));
  mountAI(memberId, () => renderAiView(memberId));
}

/* ---------------- member views ---------------- */
function renderMemberView(member, tab, exercise) {
  renderInto(renderMemberDetail(member, tab, { flowExercise: exercise }));
  mountMemberDetail(member, tab, () => renderMemberView(Store.get(member.id) || member, tab, exercise));
}

function renderBodyView(member, logId) {
  renderInto(renderBodyForm(member, logId));
  mountBodyForm(member, logId, () => renderBodyView(Store.get(member.id) || member, logId));
}

function renderRoutineView(member, routineId) {
  renderInto(renderRoutineForm(member, routineId));
  mountRoutineForm(member, routineId, () => renderRoutineView(member, routineId));
}

function renderSessionView(member, r) {
  const existing = r.sid && r.sid !== "new" ? (member.sessions || []).find((s) => s.id === r.sid) : null;
  if (r.sid && r.sid !== "new" && !existing) { toast("수업 기록을 찾을 수 없습니다"); return go(`#/m/${member.id}?tab=sessions`); }
  const draft = Workout.start(member, existing);
  const routineId = r.query?.get("routine");
  // 초안을 불러온 경우에는 루틴 쿼리로 덮어쓰지 않는다
  if (!existing && routineId && !Workout.restored) {
    const rt = (member.routines || []).find((x) => x.id === routineId);
    if (rt) {
      draft.exercises = (rt.exercises || []).map((e) => Workout.emptyExercise({
        name: e.name, part: e.part, goal: e.goal, rest: e.rest, rir: e.rir,
        sets: Array.from({ length: Number(e.sets) || 3 }, () => ({ w: "", r: "", done: false }))
      }));
      draft.routineName = rt.name;
    }
  }
  if (!existing && !draft.rounds) draft.rounds = (Number(member.roundsDone) || 0) + 1;

  Workout.saveHandler = async (payload) => {
    const saved = await Store.saveSession(member.id, payload);
    const rd = Number(payload.rounds);
    if (Number.isFinite(rd) && rd > (Number(member.roundsDone) || 0)) {
      await Store.updateMember(member.id, { roundsDone: rd });
    }
    return saved;
  };
  Workout.deleteHandler = async (id2) => Store.deleteSession(member.id, id2);
  Workout.restoreHandler = async (draft2) => Store.saveSession(member.id, draft2);

  const rerender = () => {
    const y = window.scrollY;
    const fresh = Store.get(member.id) || member;
    Workout.draftSave(); // 종목·세트 구조가 바뀌는 동작도 즉시 임시저장
    renderInto(Workout.render(fresh));
    Workout.mount(fresh, rerender);
    window.scrollTo(0, y);
  };
  renderInto(Workout.render(member));
  Workout.mount(member, rerender);
  window.scrollTo(0, 0);
}

/* ---------------- portal ---------------- */
async function renderPortalView(code) {
  document.title = "운동 기록";
  renderInto(`<div class="boot"><div class="boot-logo sm"><img src="./img/wooni-workout.png" alt=""></div><div class="boot-text">기록을 불러오는 중…</div></div>`);
  let member = null, loadErr = null;
  try { member = await Store.portalLoad(code); } catch (e) { loadErr = e.message || String(e); console.warn(e); }
  if (!member) {
    renderInto(`<div class="page" style="padding-top:64px">
      <div class="center"><img src="./img/wooni-workout.png" style="width:112px;margin:0 auto" alt=""></div>
      <div class="center mt14"><div style="font-size:19px;font-weight:900">${loadErr ? "잠시 후 다시 열어 주세요" : "링크를 찾을 수 없습니다"}</div>
      <div class="small muted mt6">${loadErr ? esc(loadErr) : "코드가 바뀌었거나 만료되었습니다.<br>트레이너에게 새 링크를 요청해 주세요."}</div></div>
    </div>`);
    return;
  }
  resetPortalExpand();
  renderInto(renderPortal(member, code));
  mountPortal(member, code, () => renderPortalView(code));

  if (Cloud.configured) {
    let last = JSON.stringify(member.bodyLogs) + JSON.stringify(member.sessions);
    const tick = async () => {
      if (document.hidden) return;
      const fresh = await Store.portalLoad(code).catch(() => null);
      if (!fresh) return;
      const sig = JSON.stringify(fresh.bodyLogs) + JSON.stringify(fresh.sessions);
      if (sig !== last) { last = sig; renderPortalView(code); }
    };
    clearInterval(window.__portalTimer);
    window.__portalTimer = setInterval(tick, 20000);
  }
}

/* ---------------- 설정 ---------------- */
function renderSettings() {
  const cloud = Store.mode === "cloud";
  document.title = "설정 · PT Member Log";
  renderInto(`${topBar({ title: "설정", sub: "PT Member Log v" + VERSION, back: "#/" })}
  <div class="page">
    <div class="card">
      <div class="row between">
        <div>
          <div class="bold">${cloud ? "☁️ 클라우드 연결됨" : "💾 이 기기 저장 모드"}</div>
          <div class="tiny muted mt6">${cloud ? "회원 링크로 실시간 공유됩니다" : "회원 링크 공유는 클라우드 연결 후"}</div>
        </div>
        <span class="tag ${cloud ? "ok" : ""}">${cloud ? "ONLINE" : "LOCAL"}</span>
      </div>
      ${Store.cloudError ? `<div class="notice warn mt10"><span class="ic">⚠️</span><div>${esc(Store.cloudError)}</div></div>` : ""}
      ${cloud ? `<div class="tiny dim mt10">마지막 동기화 ${Store.lastSync ? new Date(Store.lastSync).toLocaleTimeString("ko-KR") : "–"} · 15초마다 자동 확인</div>` : ""}
    </div>

    <div class="section-title">클라우드 (Supabase)</div>
    <div class="card">
      <div class="field"><label>Project URL</label><input class="input" id="cUrl" value="${esc(Cloud.url)}" placeholder="https://xxx.supabase.co" autocomplete="off"></div>
      <div class="field"><label>Anon / Publishable key</label><input class="input" id="cKey" value="${esc(Cloud.key)}" placeholder="sb_publishable_…" autocomplete="off"></div>
      <div class="btn-row"><button class="btn" data-act="save-cloud">저장 후 새로 열기</button><button class="btn primary" data-act="reconnect">${cloud ? "지금 동기화" : "연결"}</button></div>
      <p class="hint">테이블은 RLS로 막혀 있고, 트레이너 기능은 PIN을 서버가 확인합니다.</p>
    </div>

    ${cloud ? `<div class="section-title">트레이너 PIN (서버)</div>
    <div class="card">
      <div class="tiny muted">PIN을 바꾸면 이 기기에도 새 PIN을 저장합니다.</div>
      <div class="field mt10"><label>현재 PIN</label><input class="input" id="oldPin" type="password" inputmode="numeric"></div>
      <div class="field"><label>새 PIN</label><input class="input" id="newPin" type="password" inputmode="numeric"></div>
      <button class="btn block" data-act="change-pin">PIN 변경</button>
    </div>` : ""}

    <div class="section-title">데이터</div>
    <div class="card">
      <div class="kv"><span class="k">회원</span><span class="v">${Store.allMembers().length}명</span></div>
      <div class="kv"><span class="k">몸 기록</span><span class="v">${Store.allMembers().reduce((a, m) => a + m.bodyLogs.length, 0)}건</span></div>
      <div class="kv"><span class="k">수업 기록</span><span class="v">${Store.allMembers().reduce((a, m) => a + m.sessions.length, 0)}건</span></div>
      ${cloud ? `<button class="btn block soft mt10" data-act="seed-cloud">이 기기의 회원·기록 클라우드로 올리기</button>` : ""}
      <button class="btn block ghost mt10" data-act="export">백업 파일로 내보내기 (JSON)</button>
      <label class="btn block ghost mt10" style="text-align:center">백업 파일 불러오기<input type="file" accept="application/json,.json" hidden id="importFile"></label>
    </div>

    <div class="section-title">기기 잠금</div>
    <div class="card">
      <div class="row between">
        <div><div class="bold">${Pin.get() ? "PIN 사용 중" : "PIN 없음"}</div><div class="tiny muted mt6">트레이너 화면을 열 때 확인</div></div>
        <button class="btn sm" data-act="set-pin">${Pin.get() ? "변경" : "설정"}</button>
      </div>
      ${Pin.get() ? `<button class="btn block ghost mt10" data-act="clear-pin" style="color:var(--muted)">PIN 사용 안 함</button>` : ""}
    </div>

    <div class="section-title">앱</div>
    <div class="card">
      <div class="kv"><span class="k">버전</span><span class="v">v${VERSION}</span></div>
      <div class="kv"><span class="k">설치</span><span class="v">브라우저 메뉴 → 홈 화면에 추가</span></div>
      <div class="kv"><span class="k">회원 공유</span><span class="v">회원 상세 → 🔗</span></div>
    </div>

    <div class="notice mt14" style="margin-bottom:20px"><span class="ic">🐣</span><div>아이콘은 우니. 만든이 상운님의 Pickle.</div></div>
  </div>
  ${nav("settings")}`);

  $("[data-act='save-cloud']").onclick = () => {
    Cloud.save($("#cUrl").value.trim(), $("#cKey").value.trim());
    toast("저장했습니다. 새로 엽니다…");
    setTimeout(() => location.reload(), 500);
  };
  $("[data-act='reconnect']").onclick = async () => {
    if (Store.mode === "local") {
      openSheet(`<h3>클라우드 연결</h3><p class="sub">supabase-schema.sql 에 설정한 trainer_pin 을 입력하세요.</p>
        <input class="input center" id="cp" type="password" inputmode="numeric" placeholder="trainer PIN" style="letter-spacing:6px">
        <div class="btn-row mt10"><button class="btn" data-cancel>취소</button><button class="btn primary" data-ok>연결</button></div>`, {
        onMount(sheet) {
          sheet.querySelector("[data-cancel]").onclick = closeSheet;
          sheet.querySelector("[data-ok]").onclick = async () => {
            const pin = sheet.querySelector("#cp").value.trim();
            if (!pin) return toast("PIN을 입력하세요");
            try {
              const ok = await Store.cloudLoad(pin);
              if (!ok) return toast("PIN이 맞지 않습니다");
              Pin.set(pin); Pin.remember(true); gateUnlocked = true;
              closeSheet(); toast("클라우드에 연결했습니다"); startSyncOnce(); route();
            } catch (e) { toast(e.message); }
          };
        }
      });
      return;
    }
    try { await Store.cloudLoad(Pin.get()); toast("동기화했습니다"); route(); }
    catch (e) { toast(e.message); }
  };
  $("[data-act='change-pin']")?.addEventListener("click", async () => {
    const oldPin = $("#oldPin").value.trim(), newPin = $("#newPin").value.trim();
    if (!oldPin || !newPin) return toast("현재/새 PIN을 입력하세요");
    try {
      const ok = await Store.changePin(oldPin, newPin);
      if (!ok) return toast("현재 PIN이 맞지 않습니다");
      Pin.set(newPin);
      toast("PIN을 바꿨습니다");
    } catch (e) { toast(e.message || "PIN 변경 실패"); }
  });
  $("[data-act='seed-cloud']")?.addEventListener("click", async () => {
    const ok = await confirmSheet({ title: "시트 데이터 넣기", body: "이미 있는 회원(공유 코드 기준)은 건너뜁니다. 기록은 날짜 기준으로 덮어씁니다.", ok: "넣기" });
    if (!ok) return;
    try { await Store.seedCloud(); toast("클라우드에 넣었습니다"); renderSettings(); }
    catch (e) { toast(e.message); }
  });
  $("[data-act='export']").onclick = () => {
    const blob = new Blob([Store.exportJSON()], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `ptlog-backup-${todayISO()}.json`;
    a.click();
  };
  $("#importFile")?.addEventListener("change", async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const ok = await confirmSheet({ title: "백업 불러오기", body: "지금 데이터를 백업 파일로 교체합니다. (클라우드에는 올라가지 않습니다)", ok: "불러오기", danger: true });
    if (!ok) { e.target.value = ""; return; }
    try {
      Store.importJSON(await f.text());
      toast("불러왔습니다");
      if (Store.mode === "cloud") {
        const up = await confirmSheet({ title: "클라우드에 올리기", body: "불러온 회원·기록을 클라우드에도 올릴까요? (공유 코드 기준 중복 건너뜀)", ok: "올리기" });
        if (up) { const n = await Store.seedCloud(); toast(`${n}명을 클라우드에 올렸습니다`); }
      }
      renderList();
    }
    catch (err) { toast(err.message); }
  });
  $("[data-act='set-pin']").onclick = () => openSheet(`<h3>기기 PIN 설정</h3><p class="sub">4~8자리 숫자. 이 폰에서 트레이너 화면을 열 때 사용합니다.</p>
    <input class="input center" id="np" inputmode="numeric" type="password" maxlength="8" placeholder="••••" style="font-size:22px;letter-spacing:8px">
    <div class="btn-row mt10"><button class="btn" data-cancel>취소</button><button class="btn primary" data-ok>저장</button></div>`, {
    onMount(sheet) {
      sheet.querySelector("[data-cancel]").onclick = closeSheet;
      sheet.querySelector("[data-ok]").onclick = () => {
        const v = sheet.querySelector("#np").value.trim();
        if (!/^\d{4,8}$/.test(v)) return toast("숫자 4~8자리로 입력하세요");
        if (Cloud.configured && Store.mode === "cloud") {
          toast("클라우드에서는 위 '트레이너 PIN(서버)'을 사용합니다");
          return;
        }
        Pin.set(v); Pin.remember(true); closeSheet(); toast("PIN을 저장했습니다"); renderSettings();
      };
    }
  });
  $("[data-act='clear-pin']").onclick = async () => {
    const ok = await confirmSheet({ title: "PIN 해제", body: "누구나 트레이너 화면을 열 수 있게 됩니다.", ok: "해제", danger: true });
    if (!ok) return;
    Pin.set(""); Pin.remember(true); toast("PIN을 해제했습니다"); renderSettings();
  };
}

/* ---------------- nav ---------------- */
function nav(active) {
  return `<nav class="bottom"><div class="nav-inner" style="grid-template-columns:repeat(4,1fr)">
    <button class="nav-item ${active === "list" ? "active" : ""}" data-go="#/"><span class="ic">👥</span>회원</button>
    <button class="nav-item ${active === "today" ? "active" : ""}" data-go="#/today"><span class="ic">📅</span>오늘</button>
    <button class="nav-item ${active === "ai" ? "active" : ""}" data-go="#/ai"><span class="ic">🤖</span>AI</button>
    <button class="nav-item ${active === "settings" ? "active" : ""}" data-go="#/settings"><span class="ic">⚙️</span>설정</button>
  </div></nav>`;
}

/* data-sched-done / data-note-* / data-go 위임 (한 번만) */
document.addEventListener("click", async (e) => {
  /* 💳 시크릿(금액 숨김) 토글 — 홈·회원 상세 헤더의 눈 버튼 */
  const secretBtnEl = e.target.closest("[data-act='secret-toggle']");
  if (secretBtnEl) {
    e.preventDefault();
    e.stopPropagation();
    const on = Secret.toggle();
    toast(on ? "금액을 가렸습니다" : "금액을 표시합니다");
    route();
    return;
  }

  const openRenewal = e.target.closest("[data-open-renewal]");
  if (openRenewal) {
    e.preventDefault();
    e.stopPropagation();
    listQuery = "";
    go("#/?zone=soon");
    return;
  }

  const doneBtn = e.target.closest("[data-sched-done]");
  if (doneBtn) {
    e.preventDefault();
    e.stopPropagation();
    const [date, time, memberId] = String(doneBtn.dataset.schedDone || "").split("|");
    doneBtn.classList.toggle("on");
    doneBtn.closest(".sched-card")?.classList.toggle("done");
    try {
      await Store.toggleScheduleDone(date, time, memberId);
    } catch (err) {
      doneBtn.classList.toggle("on");
      doneBtn.closest(".sched-card")?.classList.toggle("done");
      toast(err.message || "완료 표시 저장 실패");
    }
    return;
  }

  const noteDone = e.target.closest("[data-note-done]");
  if (noteDone && !noteDone.closest(".sheet")) {
    e.preventDefault(); e.stopPropagation();
    try { await Store.toggleNoteDone(noteDone.dataset.noteDone); route(); } catch (err) { toast(err.message); }
    return;
  }
  const noteAdd = e.target.closest("[data-note-add]");
  if (noteAdd) { e.preventDefault(); e.stopPropagation(); return openNotesSheet(todayISO()); }
  const noteAddMember = e.target.closest("[data-note-add-member]");
  if (noteAddMember) {
    e.preventDefault(); e.stopPropagation();
    const m = Store.get(noteAddMember.dataset.noteAddMember);
    return openNotesSheet(todayISO(), { memberId: m?.id || "", content: "" });
  }
  const notesOpen = e.target.closest("[data-notes-open]");
  if (notesOpen) { e.preventDefault(); e.stopPropagation(); return openNotesSheet(todayISO()); }
  const noteEdit = e.target.closest("[data-note-edit]");
  if (noteEdit && !noteEdit.closest(".sheet")) {
    e.preventDefault(); e.stopPropagation();
    const n = Store.notes().find((x) => x.id === noteEdit.dataset.noteEdit);
    if (n) openNotesSheet(n.date, { editId: n.id, memberId: n.memberId, content: n.content });
    return;
  }
  const noteDel = e.target.closest("[data-note-del]");
  if (noteDel && !noteDel.closest(".sheet")) {
    e.preventDefault(); e.stopPropagation();
    const ok = await confirmSheet({ title: "특이사항 삭제", body: "이 항목을 지울까요?", ok: "삭제", danger: true });
    if (!ok) return;
    try { await Store.deleteNote(noteDel.dataset.noteDel); route(); } catch (err) { toast(err.message); }
    return;
  }

  const el = e.target.closest("[data-go]");
  if (!el) return;
  const h = el.dataset.go;
  if (!h) return;
  e.preventDefault();
  go(h);
});

window.addEventListener("hashchange", () => { if (Store.db) route(); });

function startSyncOnce() {
  if (syncStop) return;
  syncStop = Store.startSync(async () => {
    const r = parse();
    if (r.view === "portal" || r.view === "session" || r.view === "bodyForm" || r.view === "ai") return;
    if (r.view === "member" && r.tab === "ai") return; // 회원 AI 탭에서 대화 중 재렌더 방지
    // 바디맵·목표를 고치는 중이거나 창이 떠 있으면 동기화가 화면을 갈아엎지 않게 한다
    if (document.querySelector(".sheet-back")) return;
    if (r.view === "member" && document.querySelector("#painEditor:not(.hide)")) return;
    route();
  });
}

/* ---------------- boot ---------------- */
// 이전 버전의 서비스워커가 예전 JS를 물고 있는 경우를 정리한다.
// (기록은 localStorage/Supabase에 있어 오프라인 캐시 없이도 안전하다)
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.getRegistrations()
    .then((rs) => rs.forEach((r) => r.unregister()))
    .catch(() => {});
}
(async function boot() {
  try { await Store.init(); } catch (e) { console.error(e); }
  if (Cloud.configured && Store.mode === "cloud" && !Store.lastSync) {
    await route(); // PIN 게이트
    return;
  }
  startSyncOnce();
  route();
})();

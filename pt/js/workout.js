/* workout.js — PT 수업 운동 기록 (직전 수업 배너·말로 채우기·세트 증감·순서·타이머·요약 복사) */
import { $, $$, esc, toast, openSheet, closeSheet, confirmSheet, vibrate, beep, copyText, todayISO, fmtDate, parseWeight, fmtNum, fmtVolume, fmtDelta, parseISO } from "./util.js";
import { parseSession, qpNorm, qpGuessPart } from "./quick-parse.js?v=149";
import { Cloud, Pin } from "./store.js";
import { bodyMapHTML, painLabel, painLabels } from "./bodymap.js?v=161";
import { periodInfo } from "./period.js?v=161";

/* 🎯🩺 회차 체크 — 이번 수업의 목표·통증 상태 */
function checkSummary(check) {
  const parts = check?.painParts || [];
  const pain = parts.length ? painLabels(parts).join("·") : "특이 통증 없음";
  const goal = check?.goalNote ? ` · 목표: ${String(check.goalNote).slice(0, 20)}` : "";
  return `${pain}${goal}`;
}

function checkTagsHTML(parts) {
  if (!parts || !parts.length) return `<span class="tiny muted">아픈 부위 없음</span>`;
  return painLabels(parts).map((lb) => `<span class="pm-tag">${esc(lb)}</span>`).join("");
}

/* 🎙️ 말로 오늘 수업 내용 정리 상태 — 화면을 다시 그려도 입력·미리보기가 살아 있게 모듈에 둔다 */
const QI = { text: "", items: null, notes: "", parts: [], ai: false, busy: false, rec: null, listening: false };
function qiReset() { QI.text = ""; QI.items = null; QI.notes = ""; QI.parts = []; QI.ai = false; }
function qiStopRec() { try { QI.rec && QI.rec.stop(); } catch { /* ignore */ } }

/* 💾 수업 기록 자동 임시저장 — 이 기기(localStorage)에 회원·수업별 초안을 남긴다
 *   key: ptlog_workout_draft_v1:{memberId}:{sessionId|new}
 *   [수업 저장]을 마치거나 삭제하면 지운다. 14일이 지난 초안은 버린다. */
const DRAFT_PREFIX = "ptlog_workout_draft_v1";
const DRAFT_TTL = 14 * 24 * 60 * 60 * 1000;
function draftStorageKey(memberId, sessionId) { return `${DRAFT_PREFIX}:${memberId}:${sessionId || "new"}`; }
function draftRemove(key) { try { localStorage.removeItem(key); } catch { /* ignore */ } }
function draftRead(key) {
  let raw;
  try { raw = localStorage.getItem(key); } catch { return null; }
  if (!raw) return null;
  let data;
  try { data = JSON.parse(raw); } catch { draftRemove(key); return null; }
  if (!data || data.v !== 1) { draftRemove(key); return null; }
  const t = Date.parse(data.savedAt || "");
  if (Number.isFinite(t) && Date.now() - t > DRAFT_TTL) { draftRemove(key); return null; }
  return data;
}
function draftWrite(key, data) {
  try { localStorage.setItem(key, JSON.stringify(data)); return true; }
  catch { return false; }
}

export const PARTS = [
  { key: "가슴", group: "상체 밀기" },
  { key: "어깨", group: "상체 밀기" },
  { key: "삼두", group: "상체 밀기" },
  { key: "등", group: "상체 당기기" },
  { key: "이두", group: "상체 당기기" },
  { key: "하체", group: "하체" },
  { key: "코어", group: "코어" },
  { key: "전신", group: "전신" }
];
export const partGroup = (p) => PARTS.find((x) => x.key === p)?.group || "기타";

export const Workout = {
  draft: null,
  member: null,
  prev: null,
  timer: { secs: 90, left: 90, running: false, id: null },
  scrollY: 0,
  draftKey: "",
  draftBase: null,
  restored: false,
  dirty: false,
  draftSavedAt: null,

  /* ---------- draft ---------- */
  emptyExercise(p = {}) {
    return {
      key: p.key || `k${Math.random().toString(36).slice(2, 8)}`,
      name: p.name || "", part: p.part || "하체", goal: p.goal || "",
      rest: p.rest || 90, rir: p.rir ?? "2", memo: p.memo || "",
      sets: p.sets || [{ w: "", r: "", done: false }, { w: "", r: "", done: false }, { w: "", r: "", done: false }]
    };
  },

  fromSession(s) {
    return {
      id: s.id || null,
      date: s.date || todayISO(),
      routineName: s.routineName || "",
      rounds: s.rounds ?? "",
      memo: s.memo || "",
      exercises: (s.exercises || []).map((e) => this.emptyExercise({
        name: e.name, part: e.part, goal: e.goal, rest: e.rest, rir: e.rir, memo: e.memo,
        sets: (e.sets || []).map((x) => ({ w: x.w ?? "", r: x.r ?? "", done: !!x.done }))
      }))
    };
  },

  start(member, session) {
    this.member = member;
    qiReset();
    qiStopRec();
    this.timer = { secs: 90, left: 90, running: false, id: null };
    let base;
    if (session) {
      base = this.fromSession(session);
    } else {
      const last = this.lastSession(member);
      base = {
        id: null, date: todayISO(), routineName: last?.routineName || "", rounds: "",
        memo: "", exercises: []
      };
    }
    /* 🎯🩺 이번 회차 체크 — 직전 상태(회원의 현재 통증 · 같은 회차 기록)를 기본으로 불러온다 */
    const sameRound = (member?.roundHistory || []).slice().reverse().find((h) =>
      base.rounds != null && base.rounds !== "" ? Number(h.round) === Number(base.rounds) : h.date === base.date
    );
    const prevRound = (member?.roundHistory || []).slice().reverse()[0];
    base.check = {
      painParts: (sameRound?.painParts || member?.painParts || []).slice(),
      painMemo: sameRound?.painMemo ?? member?.painMemo ?? "",
      goalNote: sameRound?.goalNote || "",
      goalDone: !!sameRound?.goalDone,
      intensity: sameRound?.intensity ?? null,
      dirty: false,
      from: sameRound ? `#${sameRound.round ?? "-"} 기록에서` : prevRound ? "직전 회차에서 그대로" : "회원 현재 상태에서"
    };
    this.draft = base;
    this.prev = this.previousSession(member, base);
    this.draftKey = draftStorageKey(member.id, session?.id || "new");
    this.draftBase = JSON.parse(JSON.stringify(base));
    this.restored = false;
    this.dirty = false;
    this.draftSavedAt = null;
    // 작성 중이던 초안이 있으면 그대로 불러온다(새로고침·뒤로가기·앱 재실행 모두)
    const saved = draftRead(this.draftKey);
    if (saved) {
      this.applyDraft(base, saved);
      this.restored = true;
      this.dirty = true;
      this.draftSavedAt = saved.savedAt || null;
      this.prev = this.previousSession(member, base);
    }
    return this.draft;
  },

  /* ---------- 💾 초안 ---------- */
  applyDraft(d, saved) {
    if (saved.date) d.date = saved.date;
    if (saved.rounds != null) d.rounds = saved.rounds;
    if (saved.routineName) d.routineName = saved.routineName;
    if (saved.memo != null) d.memo = saved.memo;
    if (saved.check && typeof saved.check === "object") {
      d.check = {
        painParts: Array.isArray(saved.check.painParts) ? saved.check.painParts.map(String) : [],
        painMemo: saved.check.painMemo || "",
        goalNote: saved.check.goalNote || "",
        goalDone: !!saved.check.goalDone,
        intensity: saved.check.intensity ?? null,
        dirty: !!saved.check.dirty,
        from: "임시저장에서"
      };
    }
    if (Array.isArray(saved.exercises)) {
      d.exercises = saved.exercises.map((e) => this.emptyExercise({
        key: e.key, name: e.name, part: e.part, goal: e.goal, rest: e.rest, rir: e.rir, memo: e.memo,
        sets: (e.sets || []).map((s) => ({ w: s.w ?? "", r: s.r ?? "", done: !!s.done }))
      }));
    }
    if (saved.qi) {
      QI.text = saved.qi.text || "";
      QI.notes = saved.qi.notes || "";
      QI.items = null;
    }
  },

  /* 실제로 적은 내용이 있는지 — 종목 이름만 불러온 상태로는 초안을 만들지 않는다 */
  hasContent() {
    const d = this.draft;
    if (!d) return false;
    if (String(d.memo || "").trim()) return true;
    if (String(QI.text || "").trim()) return true;
    if (String(QI.notes || "").trim()) return true;
    return (d.exercises || []).some((e) =>
      String(e.memo || "").trim() ||
      (e.sets || []).some((s) => String(s.w ?? "").trim() || String(s.r ?? "").trim() || s.done));
  },

  draftSave() {
    if (this.draftSuppress || !this.draftKey || !this.draft) return;
    if (!this.hasContent()) {
      draftRemove(this.draftKey);
      this.dirty = false;
      this.updateDraftUI();
      return;
    }
    const d = this.draft;
    const data = {
      v: 1,
      savedAt: new Date().toISOString(),
      date: d.date,
      rounds: d.rounds ?? "",
      routineName: d.routineName || "",
      memo: d.memo || "",
      check: {
        painParts: (d.check?.painParts || []).slice(),
        painMemo: d.check?.painMemo || "",
        goalNote: d.check?.goalNote || "",
        goalDone: !!d.check?.goalDone,
        intensity: d.check?.intensity ?? null,
        dirty: !!d.check?.dirty
      },
      exercises: (d.exercises || []).map((e) => ({
        key: e.key, name: e.name, part: e.part, goal: e.goal, rest: e.rest, rir: e.rir, memo: e.memo,
        sets: (e.sets || []).map((s) => ({ w: s.w ?? "", r: s.r ?? "", done: !!s.done }))
      })),
      qi: { text: QI.text || "", notes: QI.notes || "" }
    };
    if (draftWrite(this.draftKey, data)) {
      this.draftSavedAt = data.savedAt;
      this.dirty = true;
    }
    this.updateDraftUI();
  },

  draftClear() {
    if (this.draftKey) draftRemove(this.draftKey);
    this.restored = false;
    this.dirty = false;
    this.draftSavedAt = null;
    this.updateDraftUI();
  },

  draftDiscard() {
    if (this.draftKey) draftRemove(this.draftKey);
    let base = this.draftBase;
    try { base = JSON.parse(JSON.stringify(this.draftBase)); } catch { /* ignore */ }
    if (base) this.draft = base;
    QI.text = ""; QI.items = null; QI.notes = "";
    this.restored = false;
    this.dirty = false;
    this.draftSavedAt = null;
    this.prev = this.previousSession(this.member, this.draft);
    this.draftSuppress = true; // 비운 뒤 다시 그리면서 초안을 되살리지 않는다
    this.rerender();
    this.draftSuppress = false;
    toast("임시 기록을 비웠습니다");
  },

  draftSavedLabel() {
    const dt = this.draftSavedAt ? new Date(this.draftSavedAt) : null;
    if (!dt || isNaN(dt.getTime())) return "이 기기에 자동 저장";
    const hh = String(dt.getHours()).padStart(2, "0"), mm = String(dt.getMinutes()).padStart(2, "0");
    const now = new Date();
    if (dt.toDateString() === now.toDateString()) return `오늘 ${hh}:${mm} 자동 저장`;
    return `${dt.getMonth() + 1}월 ${dt.getDate()}일 ${hh}:${mm} 자동 저장`;
  },

  updateDraftUI() {
    const pill = document.getElementById("draftPill");
    if (pill) pill.hidden = !this.dirty;
    document.querySelectorAll('[data-act="save"]').forEach((b) => b.classList.toggle("needs-save", !!this.dirty));
  },

  sortedSessions(member) {
    return [...(member?.sessions || [])].sort((a, b) => String(a.date).localeCompare(String(b.date)));
  },

  lastSession(member, excludeId) {
    const list = this.sortedSessions(member).filter((s) => s.id !== excludeId);
    return list.length ? list[list.length - 1] : null;
  },

  previousSession(member, draft) {
    const list = this.sortedSessions(member).filter((s) => s.id !== draft?.id && String(s.date) <= String(draft?.date || todayISO()));
    return list.length ? list[list.length - 1] : null;
  },

  lastSetsFor(name, beforeDate) {
    const list = this.sortedSessions(this.member).filter((s) => String(s.date) <= String(beforeDate || "9999"));
    for (let i = list.length - 1; i >= 0; i--) {
      const ex = (list[i].exercises || []).find((e) => e.name === name && sHasData(e));
      if (ex) return { sets: ex.sets, date: list[i].date, rounds: list[i].rounds };
    }
    return null;
  },

  volume(exercises, onlyDone = false) {
    let total = 0, any = false;
    (exercises || []).forEach((ex) => {
      (ex.sets || []).forEach((s) => {
        if (onlyDone && !s.done) return;
        const { num, pin } = parseWeight(s.w);
        const r = parseInt(String(s.r).replace(/[^0-9]/g, ""), 10);
        if (num !== null && !pin && Number.isFinite(r)) { total += num * r; any = true; }
      });
    });
    return any ? Math.round(total) : 0;
  },

  setCount(exercises) {
    return (exercises || []).reduce((a, ex) => a + (ex.sets || []).filter((s) => s.done).length, 0);
  },

  focus(exercises) {
    const counts = {};
    (exercises || []).forEach((ex) => {
      const g = partGroup(ex.part);
      counts[g] = (counts[g] || 0) + 1;
    });
    const top = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    if (!top.length) return "–";
    const max = top[0][1];
    return top.filter(([, n]) => n === max).map(([g]) => g.replace("상체 ", "")).join("·");
  },

  summaryText(member, draft, prev) {
    const vol = this.volume(draft.exercises);
    const prevVol = prev ? this.volume(prev.exercises) : null;
    const lines = [];
    lines.push(`[${fmtDate(draft.date, true)} 수업 기록]`);
    lines.push(`${member.name}${draft.rounds ? ` · ${draft.rounds}회차` : ""}${draft.routineName ? ` · ${draft.routineName}` : ""}`);
    lines.push("");
    (draft.exercises || []).forEach((ex, i) => {
      const done = (ex.sets || []).filter((s) => s.w || s.r);
      if (!done.length) return;
      const sets = done.map((s) => `${s.w || "-"}${/[핀kg]/.test(String(s.w)) ? "" : "kg"}×${s.r || "-"}`).join(" / ");
      lines.push(`${i + 1}. ${ex.name} ${sets}${ex.rir ? ` (RIR ${ex.rir})` : ""}`);
    });
    if (vol) lines.push("", `총 볼륨 ${fmtVolume(vol)}kg${prevVol ? ` (직전 ${fmtVolume(prevVol)}kg, ${fmtDelta(vol - prevVol, 0, "kg")})` : ""}`);
    if (draft.memo) lines.push(`메모: ${draft.memo}`);
    return lines.join("\n");
  },

  /* ---------- render ---------- */
  render(member) {
    this.member = member;
    const d = this.draft;
    a11yTitle(`수업 기록 · ${member.name}`);
    const prev = this.prev;
    const vol = this.volume(d.exercises);
    const prevVol = prev ? this.volume(prev.exercises) : null;
    const doneSets = this.setCount(d.exercises);
    const totalSets = d.exercises.reduce((a, e) => a + e.sets.length, 0);

    return `
    <header class="top">
      <div class="top-row">
        <div class="brand">
          <button class="icon-btn" data-act="back">‹</button>
          <div>
            <div class="brand-name">${esc(member.name)} 수업</div>
            <div class="brand-sub">${esc(fmtDate(d.date, true))}${d.rounds ? ` · ${esc(d.rounds)}회차` : ""}</div>
          </div>
        </div>
        <div class="top-actions">
          <span class="draft-pill" id="draftPill"${this.dirty ? "" : " hidden"} title="기기에 임시저장됨 — [수업 저장]을 눌러야 정식 저장됩니다">● 미저장</span>
          <button class="btn sm primary" data-act="save">저장</button>
        </div>
      </div>
    </header>
    <div class="page" id="workout-root">
      ${this.restored ? `<div class="card draft-card mb10">
        <div class="row between">
          <div class="grow">
            <div class="draft-title">💾 작성 중이던 임시 기록을 불러왔어요</div>
            <div class="tiny muted mt6">${esc(this.draftSavedLabel())} · 이 화면을 나가도 지워지지 않아요. [수업 저장]을 누르면 정식으로 저장됩니다.</div>
          </div>
          <button class="btn sm soft" data-act="draft-clear" style="flex-shrink:0">초안 비우기</button>
        </div>
      </div>` : ""}
      ${prev ? lastSessionBanner(prev, this.volume(prev.exercises), this.focus(prev.exercises)) : `
        <div class="notice mb10"><span class="ic">💡</span><div>첫 수업 기록입니다. 루틴을 불러오거나 종목을 추가해 시작하세요.</div></div>`}

      <div class="card mb10">
        <div class="grid3">
          <div class="field" style="margin:0">
            <label>날짜</label>
            <input class="input" type="date" value="${esc(d.date)}" data-field="date">
          </div>
          <div class="field" style="margin:0">
            <label>회차</label>
            <input class="input" type="number" inputmode="numeric" placeholder="${member.roundsDone ? member.roundsDone + 1 : 1}" value="${d.rounds ?? ""}" data-field="rounds">
          </div>
          <div class="field" style="margin:0">
            <label>총 세트</label>
            <div class="input" style="display:flex;align-items:center;justify-content:center;color:var(--muted);font-weight:800">${doneSets}/${totalSets}</div>
          </div>
        </div>
        <div class="field mt10" style="margin-bottom:0">
          <label>루틴</label>
          <div class="row" style="gap:6px">
            <select class="input" data-field="routine" style="flex:1">
              <option value="">루틴 선택…</option>
              ${(member.routines || []).map((r) => `<option value="${esc(r.id)}"${r.name === d.routineName ? " selected" : ""}>${esc(r.name)} · ${(r.exercises || []).length}종목</option>`).join("")}
            </select>
            <button class="btn sm" data-act="load-routine" style="flex-shrink:0">불러오기</button>
          </div>
        </div>
      </div>

      <div class="card mb10" id="roundCheckCard">
        <div class="row between">
          <div style="min-width:0">
            <div class="tiny muted">🎯 목표 · 🩺 통증</div>
            <div class="bold mt6">이번 회차 체크</div>
          </div>
          <button class="btn sm soft" data-act="round-check">기록</button>
        </div>
        <div class="tiny muted mt6" id="roundCheckLine">${esc(checkSummary(d.check))}</div>
        ${d.check?.goalDone ? `<div class="mt6"><span class="tag ok">목표 단계 달성 ✓</span></div>` : ""}
        ${d.check?.dirty ? `<div class="tiny dim mt6">${esc(d.check.from || "이번 회차 직접 기록")}</div>` : `<div class="tiny dim mt6">${esc(d.check?.from || "통증 없음")} · 바뀐 부위만 눌러 저장하세요</div>`}
      </div>

      <div class="qi-card mb10" id="qiCard">
        <div class="qi-head">
          <div class="qi-title">🎙️ 말로 오늘 수업 내용 정리</div>
          <span class="qi-ver">AI 정리 · 종목 + 메모</span>
        </div>
        <div class="qi-row">
          <textarea class="qi-input" id="qiInput" rows="3" enterkeyhint="enter"
            placeholder="수업 끝나고 편하게 말하세요. 예) 오늘 무릎 뻐근하다 해서 숏푯 먼저 하고 레그프레스 20키로 10개 3세트, 왼쪽 골반 빠지는 거 교정함"
            aria-label="오늘 수업 내용 말하기">${esc(QI.text)}</textarea>
          <button class="qi-mic" id="qiMic" type="button" data-act="qi-mic" aria-label="음성으로 입력" title="음성으로 입력">🎙️</button>
        </div>
        <div class="qi-actions">
          <button class="qi-fill" type="button" data-act="qi-parse">AI로 수업 정리</button>
          <button class="qi-clear" type="button" data-act="qi-clear">지우기</button>
        </div>
        <div class="qi-status" id="qiStatus"></div>
        <div class="qi-pv" id="qiPreview"></div>
      </div>

      <div class="section-title">종목 <span class="muted small" style="font-weight:600">총 ${d.exercises.length}개</span></div>
      <div id="ex-list">
        ${d.exercises.length ? d.exercises.map((ex, i) => exerciseCard(ex, i, this.lastSetsFor(ex.name, d.date))).join("") : `
          <div class="empty"><span class="em">🏋️</span><b>종목이 없습니다</b>직전 수업 불러오기 또는 종목 추가로 시작하세요</div>`}
      </div>
      <button class="btn block ghost mt10" data-act="add-ex">＋ 종목 추가</button>

      <div class="card mt14">
        <div class="row between">
          <div>
            <div class="tiny muted">총 볼륨</div>
            <div style="font-size:24px;font-weight:900;letter-spacing:-.6px;font-variant-numeric:tabular-nums">${fmtVolume(vol)}<span style="font-size:12px;color:var(--muted);font-weight:700"> kg</span></div>
          </div>
          <div style="text-align:right">
            <div class="tiny muted">직전 수업</div>
            <div class="bold">${prevVol ? fmtVolume(prevVol) + "kg" : "–"}</div>
            ${prevVol && vol ? `<span class="delta ${vol - prevVol >= 0 ? "good" : "warn"}">${fmtDelta(vol - prevVol, 0, "kg")}</span>` : ""}
          </div>
        </div>
        <div class="field mt14" style="margin-bottom:0">
          <label>다음 수업 참고 메모</label>
          <textarea class="input" rows="2" placeholder="예) 다음엔 스쿼트 5kg 증량, 왼쪽 무릎 체크" data-field="memo">${esc(d.memo)}</textarea>
        </div>
      </div>

      <div class="btn-row mt10">
        <button class="btn" data-act="copy-summary">카톡 요약 복사</button>
        <button class="btn primary" data-act="save">수업 저장</button>
      </div>
      ${d.id ? `<button class="btn block ghost danger mt10" data-act="del-session" style="color:#f87171">이 수업 기록 삭제</button>` : ""}
      <div style="height:110px"></div>
    </div>
    ${timerDockHTML(this.timer)}`;
  },

  mount(member, rerender) {
    this.member = member;
    this.rerender = rerender;
    const root = $("#view");
    if (!root) return;
    const d = this.draft;

    // structural buttons
    root.addEventListener("click", async (e) => {
      const btn = e.target.closest("[data-act]");
      if (!btn) return;
      const act = btn.dataset.act;
      const card = btn.closest("[data-ex]");
      const idx = card ? Number(card.dataset.ex) : -1;

      if (act === "back") {
        // 자동 임시저장이 이미 되어 있으니 나가기를 막지 않고, 안내만 짧게 띄운다
        this.draftSave();
        if (this.hasContent()) toast("임시저장했어요 · 나중에 들어와서 [수업 저장]을 누르면 됩니다", { duration: 2800 });
        return history.back();
      }
      if (act === "save") return this.save();
      if (act === "round-check") return this.openRoundCheck();
      if (act === "draft-clear") return this.draftDiscard();
      if (act === "copy-summary") {
        const ok = await copyText(this.summaryText(member, d, this.prev));
        toast(ok ? "수업 요약을 복사했습니다" : "복사 실패 — 길게 눌러 복사해 주세요");
        return;
      }
      if (act === "load-last") return this.loadLast();
      if (act === "load-routine") return this.loadRoutine();
      if (act === "add-ex") return this.addExerciseSheet();
      if (act === "del-session") return this.deleteSession();
      if (act === "del-ex") {
        const [removed] = d.exercises.splice(idx, 1);
        this.rerender();
        return toast(`${removed.name || "종목"} 삭제`, {
          undo: () => { d.exercises.splice(Math.min(idx, d.exercises.length), 0, removed); this.rerender(); }
        });
      }
      if (act === "up" || act === "down") {
        const to = act === "up" ? idx - 1 : idx + 1;
        if (to < 0 || to >= d.exercises.length) return;
        [d.exercises[idx], d.exercises[to]] = [d.exercises[to], d.exercises[idx]];
        return this.rerender();
      }
      if (act === "edit-ex") return this.editExerciseSheet(idx);
      if (act === "add-set") {
        const ex = d.exercises[idx];
        if (ex.sets.length >= 12) return toast("세트는 최대 12개까지입니다");
        const lastSet = ex.sets[ex.sets.length - 1];
        ex.sets.push({ w: lastSet?.w || "", r: lastSet?.r || "", done: false });
        return this.rerender();
      }
      if (act === "del-set") {
        const ex = d.exercises[idx];
        if (ex.sets.length <= 1) return;
        const [removed] = ex.sets.splice(ex.sets.length - 1, 1);
        this.rerender();
        return toast("마지막 세트 삭제", {
          undo: () => { ex.sets.push(removed); this.rerender(); }
        });
      }
      if (act === "fill-prev") {
        const ex = d.exercises[idx];
        const p = this.lastSetsFor(ex.name, d.date);
        if (!p) return toast("이전 기록이 없습니다");
        ex.sets = p.sets.map((s) => ({ w: s.w, r: s.r, done: false }));
        return this.rerender();
      }
      if (act === "toggle-done") {
        const ex = d.exercises[idx];
        const si = Number(btn.closest("[data-set]").dataset.set);
        const set = ex.sets[si];
        set.done = !set.done;
        if (set.done && !set.w) {
          const p = this.lastSetsFor(ex.name, d.date);
          if (p?.sets?.[si]) { set.w = p.sets[si].w; set.r = p.sets[si].r; }
        }
        btn.closest(".set-row").classList.toggle("done", set.done);
        this.startTimer(ex.rest);
        updateVolumeBox(member, d, this);
        this.draftSave();
        return;
      }
      if (act === "qi-parse") return qiSummarize();
      if (act === "qi-mic") return qiMic();
      if (act === "qi-clear") { qiClear(); this.draftSave(); return; }
      if (act === "qi-drop") return qiDrop(Number(btn.dataset.qi));
      if (act === "qi-cancel") return qiCancelPreview();
      if (act === "qi-append") return qiApply("append");
      if (act === "qi-replace") return qiApply("replace");
      if (act === "chip") {
        const ex = d.exercises[idx];
        const si = Number(btn.dataset.si);
        const p = this.lastSetsFor(ex.name, d.date);
        if (!p) return;
        const src = p.sets[si] || p.sets[0];
        if (!ex.sets[si]) ex.sets[si] = { w: "", r: "", done: false };
        ex.sets[si].w = src.w; ex.sets[si].r = src.r;
        return this.rerender();
      }
    });

    // inputs
    root.addEventListener("input", (e) => {
      const t = e.target;
      if (t.dataset.field === "date") d.date = t.value;
      else if (t.dataset.field === "rounds") d.rounds = t.value;
      else if (t.dataset.field === "memo") d.memo = t.value;
      const card = t.closest("[data-ex]");
      const ex = card ? d.exercises[Number(card.dataset.ex)] : null;
      if (ex && t.dataset.set !== undefined) {
        const si = Number(t.dataset.set);
        if (t.dataset.k === "w") ex.sets[si].w = t.value;
        if (t.dataset.k === "r") ex.sets[si].r = t.value;
        updateVolumeBox(member, d, this);
      } else if (ex && t.dataset.k === "exmemo") {
        ex.memo = t.value;
      }
      this.draftSave();
    });
    root.addEventListener("change", (e) => {
      const t = e.target;
      if (t.dataset.field === "routine") {
        const r = (member.routines || []).find((x) => x.id === t.value);
        if (r) d.routineName = r.name;
      }
      const card = t.closest("[data-ex]");
      if (card && t.dataset.k === "rir") {
        d.exercises[Number(card.dataset.ex)].rir = t.value;
      }
      this.draftSave();
    });

    // 🎙️ 입력창 — 글자는 모듈 상태에 남겨 다시 그려도 유지, 엔터로 바로 채우기
    const qiIn = $("#qiInput");
    qiIn?.addEventListener("input", () => { QI.text = qiIn.value; this.draftSave(); });
    qiIn?.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); qiSummarize(); }
    });
    if (QI.listening) qiMicState(true);
    if (QI.items && (QI.items.length || QI.notes)) qiRenderPreview();

    this.updateDraftUI();
    mountTimer(this);
  },

  /* ---------- actions ---------- */
  async loadLast() {
    const prev = this.prev;
    if (!prev) return toast("직전 수업이 없습니다");
    const hasData = this.draft.exercises.some((e) => e.sets.some((s) => s.w || s.r));
    if (hasData) {
      const ok = await confirmSheet({ title: "직전 수업 그대로 불러오기", body: "지금 입력한 종목·무게가 직전 수업 내용으로 바뀝니다.", ok: "불러오기" });
      if (!ok) return;
    }
    this.draft.exercises = (prev.exercises || []).map((e) => this.emptyExercise({
      name: e.name, part: e.part, goal: e.goal, rest: e.rest, rir: e.rir, memo: e.memo,
      sets: (e.sets || []).map((s) => ({ w: s.w ?? "", r: s.r ?? "", done: false }))
    }));
    this.draft.routineName = prev.routineName || this.draft.routineName;
    if (!this.draft.rounds) this.draft.rounds = (Number(prev.rounds) || this.member.roundsDone || 0) + 1;
    this.rerender();
    toast("직전 수업을 그대로 불러왔습니다");
  },

  async loadRoutine() {
    const sel = $('[data-field="routine"]');
    const id = sel?.value;
    if (!id) return toast("먼저 루틴을 선택하세요");
    const r = (this.member.routines || []).find((x) => x.id === id);
    if (!r) return;
    const hasData = this.draft.exercises.some((e) => e.sets.some((s) => s.w || s.r));
    if (hasData) {
      const ok = await confirmSheet({ title: `'${r.name}' 불러오기`, body: "지금 입력한 종목이 루틴 내용으로 바뀝니다.", ok: "불러오기" });
      if (!ok) return;
    }
    this.draft.exercises = (r.exercises || []).map((e) => this.emptyExercise({
      name: e.name, part: e.part, goal: e.goal, rest: e.rest, rir: e.rir,
      sets: Array.from({ length: Number(e.sets) || 3 }, () => ({ w: "", r: "", done: false }))
    }));
    this.draft.routineName = r.name;
    this.rerender();
    toast(`'${r.name}' 루틴을 불러왔습니다`);
  },

  addExerciseSheet() {
    const html = `<h3>종목 추가</h3>
      <p class="sub">종목명과 부위를 입력하면 직전 기록을 자동으로 찾아 드립니다.</p>
      <div class="field"><label>종목명</label><input class="input" id="exName" placeholder="예) 레그프레스" autocomplete="off"></div>
      <div class="grid2">
        <div class="field"><label>부위</label><select class="input" id="exPart">${PARTS.map((p) => `<option value="${p.key}">${p.key} (${p.group})</option>`).join("")}</select></div>
        <div class="field"><label>세트 수</label><input class="input" id="exSets" type="number" min="1" max="12" value="3"></div>
      </div>
      <div class="grid2">
        <div class="field"><label>목표</label><input class="input" id="exGoal" placeholder="3 x 10~12"></div>
        <div class="field"><label>휴식(초)</label><input class="input" id="exRest" type="number" value="90"></div>
      </div>
      <div class="btn-row mt10"><button class="btn" data-cancel>취소</button><button class="btn primary" data-ok>추가</button></div>`;
    openSheet(html, {
      onMount(sheet) {
        setTimeout(() => sheet.querySelector("#exName")?.focus(), 120);
        const rng = sheet.querySelector("#rcIntensity");
        const touched = document.createElement("input");
        touched.type = "hidden"; touched.id = "rcIntTouched";
        touched.value = d.check?.intensity == null ? "0" : "1";
        sheet.appendChild(touched);
        rng?.addEventListener("input", () => {
          touched.value = "1";
          sheet.querySelector("#rcIntVal").textContent = `${rng.value}/10`;
        });
        sheet.querySelector("[data-cancel]").onclick = closeSheet;
        sheet.querySelector("[data-ok]").onclick = () => {
          const name = sheet.querySelector("#exName").value.trim();
          if (!name) return toast("종목명을 입력하세요");
          const n = Math.max(1, Math.min(12, Number(sheet.querySelector("#exSets").value) || 3));
          const sets = Array.from({ length: n }, () => ({ w: "", r: "", done: false }));
          const p = Workout.lastSetsFor(name, Workout.draft.date);
          if (p) p.sets.slice(0, n).forEach((s, i) => { if (sets[i]) { sets[i].w = s.w; sets[i].r = s.r; } });
          Workout.draft.exercises.push(Workout.emptyExercise({
            name, part: sheet.querySelector("#exPart").value,
            goal: sheet.querySelector("#exGoal").value.trim(),
            rest: Number(sheet.querySelector("#exRest").value) || 90,
            sets
          }));
          closeSheet();
          Workout.rerender();
          toast(p ? "직전 기록을 채워 넣었습니다" : "종목을 추가했습니다");
        };
      }
    });
  },

  editExerciseSheet(idx) {
    const ex = this.draft.exercises[idx];
    openSheet(`<h3>종목 변경</h3><p class="sub">이름·부위·목표를 고칩니다.</p>
      <div class="field"><label>종목명</label><input class="input" id="exName" value="${esc(ex.name)}"></div>
      <div class="grid2">
        <div class="field"><label>부위</label><select class="input" id="exPart">${PARTS.map((p) => `<option value="${p.key}"${p.key === ex.part ? " selected" : ""}>${p.key} (${p.group})</option>`).join("")}</select></div>
        <div class="field"><label>휴식(초)</label><input class="input" id="exRest" type="number" value="${ex.rest}"></div>
      </div>
      <div class="field"><label>목표</label><input class="input" id="exGoal" value="${esc(ex.goal || "")}" placeholder="3 x 10~12"></div>
      <div class="btn-row mt10"><button class="btn" data-cancel>취소</button><button class="btn primary" data-ok>저장</button></div>`, {
      onMount(sheet) {
        const rng = sheet.querySelector("#rcIntensity");
        const touched = document.createElement("input");
        touched.type = "hidden"; touched.id = "rcIntTouched";
        touched.value = d.check?.intensity == null ? "0" : "1";
        sheet.appendChild(touched);
        rng?.addEventListener("input", () => {
          touched.value = "1";
          sheet.querySelector("#rcIntVal").textContent = `${rng.value}/10`;
        });
        sheet.querySelector("[data-cancel]").onclick = closeSheet;
        sheet.querySelector("[data-ok]").onclick = () => {
          const name = sheet.querySelector("#exName").value.trim();
          if (!name) return toast("종목명을 입력하세요");
          ex.name = name;
          ex.part = sheet.querySelector("#exPart").value;
          ex.rest = Number(sheet.querySelector("#exRest").value) || 90;
          ex.goal = sheet.querySelector("#exGoal").value.trim();
          closeSheet(); Workout.rerender();
        };
      }
    });
  },

  /* 🎯🩺 이번 회차 체크 시트 — 직전 상태에서 바뀐 부위만 터치 */
  openRoundCheck() {
    const d = this.draft;
    if (!d) return;
    const sel = new Set(d.check?.painParts || []);
    openSheet(`<h3>🎯🩺 이번 회차 체크</h3>
      <p class="sub">이번 수업 기준으로 저장되고, 회원 상세의 회차별 변화에 그대로 쌓입니다.</p>
      <div id="rcMap">${bodyMapHTML([...sel], {})}</div>
      <div class="pm-tags mt8" id="rcTags">${checkTagsHTML([...sel])}</div>
      <div class="field mt10"><label>통증 메모</label>
        <textarea class="input" id="rcPainMemo" rows="2" placeholder="예) 레그프레스 후 왼쪽 무뤼 시큰함">${esc(d.check?.painMemo || "")}</textarea>
      </div>
      <div class="field"><label>통증 강도 <b id="rcIntVal" style="color:var(--accent2)">${d.check?.intensity == null ? "기록 안 함" : `${d.check.intensity}/10`}</b></label>
        <input type="range" id="rcIntensity" min="0" max="10" step="1" value="${d.check?.intensity ?? 5}" class="rc-range">
        <div class="tiny dim">0 = 통증 없음 · 10 = 참기 힘들 정도 (건드리지 않으면 강도는 기록하지 않습니다)</div>
      </div>
      <div class="field"><label>목표 진행 메모</label>
        <input class="input" id="rcGoalNote" value="${esc(d.check?.goalNote || "")}" placeholder="예) 스우트 50kg 성공, 체중 -1kg">
      </div>
      <label class="rc-done"><input type="checkbox" id="rcGoalDone"${d.check?.goalDone ? " checked" : ""}> 이번 회차에 목표 단계 달성</label>
      <p class="hint">좌·우는 회원 신체 기준입니다(정면 그림의 좌는 화면 오른쪽).</p>
      <div class="btn-row mt10"><button class="btn" data-cancel>취소</button><button class="btn primary" data-ok>저장</button></div>`, {
      onMount: (sheet) => {
        const map = sheet.querySelector("#rcMap");
        map.addEventListener("click", (e) => {
          const g = e.target.closest("[data-part]");
          if (!g) return;
          const id = g.dataset.part;
          if (sel.has(id)) sel.delete(id); else sel.add(id);
          map.querySelectorAll("[data-part]").forEach((x) => x.classList.toggle("on", sel.has(x.dataset.part)));
          sheet.querySelector("#rcTags").innerHTML = checkTagsHTML([...sel]);
        });
        const rng = sheet.querySelector("#rcIntensity");
        const touched = document.createElement("input");
        touched.type = "hidden"; touched.id = "rcIntTouched";
        touched.value = d.check?.intensity == null ? "0" : "1";
        sheet.appendChild(touched);
        rng?.addEventListener("input", () => {
          touched.value = "1";
          sheet.querySelector("#rcIntVal").textContent = `${rng.value}/10`;
        });
        sheet.querySelector("[data-cancel]").onclick = closeSheet;
        sheet.querySelector("[data-ok]").onclick = () => {
          d.check = {
            painParts: [...sel],
            painMemo: sheet.querySelector("#rcPainMemo").value.trim(),
            goalNote: sheet.querySelector("#rcGoalNote").value.trim(),
            goalDone: sheet.querySelector("#rcGoalDone").checked,
            intensity: sheet.querySelector("#rcIntTouched")?.value === "1" ? Number(sheet.querySelector("#rcIntensity").value) : null,
            dirty: true,
            from: "이번 회차 직접 기록"
          };
          closeSheet();
          this.draftSave();
          this.dirty = true;
          this.updateDraftUI();
          const line = document.getElementById("roundCheckLine");
          if (line) line.textContent = checkSummary(d.check);
          toast("이번 회차 체크를 담았습니다");
        };
      }
    });
  },

  async save() {
    const d = this.draft;
    if (!d.exercises.length) return toast("종목을 1개 이상 넣어 주세요");
    const hasAny = d.exercises.some((e) => e.sets.some((s) => s.w || s.r));
    if (!hasAny) {
      const ok = await confirmSheet({ title: "기록이 비어 있습니다", body: "무게·횟수 없이 저장할까요?", ok: "저장" });
      if (!ok) return;
    }
    const payload = {
      id: d.id || undefined,
      date: d.date,
      routineName: d.routineName,
      rounds: d.rounds,
      memo: d.memo,
      exercises: d.exercises.map((e) => ({
        name: e.name, part: e.part, goal: e.goal, rest: e.rest, rir: e.rir, memo: e.memo,
        sets: e.sets.map((s) => ({ w: s.w, r: s.r, done: !!s.done }))
      })),
      volume: this.volume(d.exercises),
      prevVolume: this.prev ? this.volume(this.prev.exercises) : null,
      check: d.check ? {
        painParts: (d.check.painParts || []).slice(),
        painMemo: d.check.painMemo || "",
        goalNote: d.check.goalNote || "",
        goalDone: !!d.check.goalDone,
        intensity: d.check.intensity ?? null
      } : null
    };
    try {
      const saved = await this.saveHandler(payload);
      d.id = saved.id;
      this.draftClear();
      toast("수업 기록을 저장했습니다");
      location.hash = `#/m/${this.member.id}?tab=sessions`;
    } catch (err) {
      toast(err.message || "저장에 실패했습니다");
    }
  },

  async deleteSession() {
    const ok = await confirmSheet({ title: "수업 기록 삭제", body: "이 수업 기록을 지웁니다. 되돌릴 수 있습니다(토스트).", ok: "삭제", danger: true });
    if (!ok) return;
    const id = this.draft.id;
    try {
      await this.deleteHandler(id);
      this.draftClear();
      toast("수업 기록 삭제", { undo: async () => { await this.restoreHandler(this.draft); } });
      location.hash = `#/m/${this.member.id}?tab=sessions`;
    } catch (e) { toast(e.message); }
  },

  /* ---------- timer ---------- */
  setPreset(secs) {
    this.timer.secs = secs; this.timer.left = secs; this.timer.running = false;
    clearInterval(this.timer.id);
    renderTimerDisplay(this.timer);
  },
  startTimer(secs) {
    if (secs) { this.timer.secs = secs; }
    this.timer.left = this.timer.secs;
    this.timer.running = true;
    clearInterval(this.timer.id);
    this.timer.id = setInterval(() => {
      this.timer.left -= 1;
      if (this.timer.left <= 0) {
        clearInterval(this.timer.id);
        this.timer.running = false;
        this.timer.left = 0;
        vibrate([200, 80, 200, 80, 300]);
        beep(3);
      }
      renderTimerDisplay(this.timer);
    }, 1000);
    renderTimerDisplay(this.timer);
  },
  stopTimer() { clearInterval(this.timer.id); this.timer.running = false; renderTimerDisplay(this.timer); }
};

/* ---------- HTML pieces ---------- */
function a11yTitle(t) { document.title = t; }

function sHasData(ex) {
  return (ex.sets || []).some((s) => (s.w && String(s.w).trim()) || (s.r && String(s.r).trim()));
}

function setText(s) {
  const w = s.w ? `${s.w}${/[핀kg]|lb/i.test(String(s.w)) ? "" : "kg"}` : "-";
  return `${w}×${s.r || "-"}`;
}

function lastSessionBanner(prev, vol, focus) {
  const topEx = (prev.exercises || []).filter(sHasData).slice(0, 4);
  return `<div class="card last-banner mb10" style="border-color:rgba(249,115,22,.4);background:linear-gradient(160deg,rgba(249,115,22,.10),rgba(26,27,31,.9))">
    <div class="row between">
      <div class="grow">
        <div class="tiny" style="color:var(--accent);font-weight:900;letter-spacing:.06em">직전 수업</div>
        <div style="font-weight:850;font-size:15.5px;margin-top:2px">${esc(fmtDate(prev.date, true))}${prev.rounds ? ` · #${esc(prev.rounds)}` : ""} · ${esc(focus)}</div>
        <div class="tiny muted mt6">총 볼륨 ${fmtVolume(vol)}kg · ${(prev.exercises || []).length}종목</div>
      </div>
      <button class="btn sm soft" data-act="load-last" style="flex-shrink:0">그대로<br>불러오기</button>
    </div>
    <div class="mt10" style="display:flex;flex-direction:column;gap:5px">
      ${topEx.map((ex) => `<div class="row" style="gap:8px;align-items:baseline">
        <span style="font-size:12px;font-weight:800;min-width:82px;overflow-wrap:anywhere">${esc(ex.name)}</span>
        <span class="tiny muted" style="font-variant-numeric:tabular-nums">${(ex.sets || []).filter(sHasData).map(setText).join(" / ")}</span>
      </div>`).join("")}
    </div>
    ${prev.memo ? `<div class="memo feedback mt10" style="margin-top:10px"><div class="who">지난 수업 메모</div>${esc(prev.memo)}</div>` : ""}
  </div>`;
}

function exerciseCard(ex, i, prev, total = 99) {
  const chips = prev && (prev.sets || []).some(sHasData) ? `
    <div class="prev-chips">
      <span class="tiny dim" style="align-self:center">직전 ${esc(fmtDate(prev.date))}</span>
      ${(prev.sets || []).filter(sHasData).map((s, si) => `<button class="chip" data-act="chip" data-si="${si}"><b>${si + 1}</b>${esc(setText(s))}</button>`).join("")}
    </div>` : "";

  return `<div class="ex-card" data-ex="${i}">
    <div class="ex-head">
      <span class="ex-idx">${i + 1}</span>
      <div class="grow">
        <div class="ex-name">${esc(ex.name || "종목")}</div>
        <div class="ex-goal">${esc(ex.part)}${ex.goal ? ` · ${esc(ex.goal)}` : ""}</div>
      </div>
      <div class="ex-tools">
        <button class="mini" data-act="up" ${i === 0 ? "disabled" : ""} aria-label="위로">▲</button>
        <button class="mini" data-act="down" ${i === total - 1 ? "disabled" : ""} aria-label="아래로">▼</button>
        <button class="mini" data-act="edit-ex" aria-label="변경">✎</button>
        <button class="mini" data-act="del-ex" aria-label="삭제">✕</button>
      </div>
    </div>
    ${chips}
    <div class="sets-grid">
      ${ex.sets.map((s, si) => `<div class="set-row ${s.done ? "done" : ""}" data-set="${si}">
        <span class="set-no">${si + 1}</span>
        <input class="set-inp" data-set="${si}" data-k="w" value="${esc(s.w ?? "")}" placeholder="무게" inputmode="decimal" autocomplete="off">
        <span class="set-unit">kg</span>
        <span class="set-x">×</span>
        <input class="set-inp reps" data-set="${si}" data-k="r" value="${esc(s.r ?? "")}" placeholder="횟수" inputmode="numeric" autocomplete="off">
        <button class="check" data-act="toggle-done" aria-label="세트 완료">✓</button>
      </div>`).join("")}
    </div>
    <div class="set-addbar">
      <button class="btn sm" data-act="add-set">＋ 세트</button>
      <button class="btn sm ghost" data-act="del-set">－ 세트</button>
      ${prev ? `<button class="btn sm ghost" data-act="fill-prev" style="flex:1.4">직전 기록 채우기</button>` : ""}
    </div>
    <div class="row mt6" style="gap:6px">
      <select class="input" data-k="rir" style="min-height:34px;padding:4px 10px;font-size:12px;width:auto;flex-shrink:0">
        ${["0", "1", "2", "3", "4"].map((v) => `<option value="${v}"${String(ex.rir) === v ? " selected" : ""}>RIR ${v}</option>`).join("")}
      </select>
      <input class="ex-memo" data-k="exmemo" value="${esc(ex.memo || "")}" placeholder="세트 메모 (예: 왼쪽 무릎 각도)" style="margin-top:0">
    </div>
  </div>`;
}

function timerDockHTML(t) {
  return `<div class="timer-dock">
    <div class="timer-inner">
      <div class="timer-time ${t.running ? "" : "idle"}" id="timerTime">${t.running || t.left < t.secs ? fmtClock(t.left) : "휴식"}</div>
      <div class="timer-presets">
        ${[90, 60, 120].map((s) => `<button data-timer="${s}" class="${t.secs === s ? "on" : ""}">${s}초</button>`).join("")}
        <button data-timer="start" style="flex:.8">${t.running ? "⏸" : "▶"}</button>
      </div>
    </div>
  </div>`;
}

function fmtClock(sec) {
  const s = Math.max(0, Math.round(sec));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

function renderTimerDisplay(t) {
  const el = document.getElementById("timerTime");
  if (!el) return;
  el.textContent = t.running || t.left < t.secs ? fmtClock(t.left) : "휴식";
  el.classList.toggle("done", t.left === 0);
  el.classList.toggle("idle", !t.running && t.left >= t.secs);
}

function mountTimer(w) {
  document.querySelectorAll("[data-timer]").forEach((b) => {
    if (b.dataset.ready) return;
    b.dataset.ready = "1";
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      const v = b.dataset.timer;
      if (v === "start") {
        if (w.timer.running) w.stopTimer();
        else w.startTimer();
      } else {
        w.setPreset(Number(v));
        document.querySelectorAll("[data-timer]").forEach((x) => x.classList.toggle("on", x.dataset.timer === String(v)));
      }
      renderTimerDisplay(w.timer);
    });
  });
}

function updateVolumeBox() { /* 요약 카드 갱신은 structural rerender에서 처리 */ }

/* ================= 🎙️ 말로 수업 채우기 ================= */
// 한 줄 문장이나 음성을 quick-parse.js 로 종목·세트 + 수업 메모로 나누고,
// 미리보기를 확인한 뒤 [이어 붙이기] / [새로 덮어쓰기]로 draft 에 반영한다.

function qiEl(id) { return document.getElementById(id); }

function qiStatus(msg) {
  const el = qiEl("qiStatus");
  if (el) el.textContent = msg || "";
}

// 회원이 예전에 쓴 종목(루틴 포함) — 이름과 부위를 그대로 맞추는 데 쓴다
function qiCatalog(member) {
  const out = [];
  const seen = new Set();
  const add = (name, part) => {
    const n = qpNorm(name);
    if (!n || seen.has(n)) return;
    seen.add(n);
    out.push({ name, part: part || "" });
  };
  (member?.routines || []).forEach((r) => (r.exercises || []).forEach((e) => add(e.name, e.part)));
  (member?.sessions || []).forEach((s) => (s.exercises || []).forEach((e) => add(e.name, e.part)));
  return out;
}

function qiWeightStr(st) {
  if (st.w == null || !Number.isFinite(Number(st.w))) return "";
  const n = Math.round(Number(st.w) * 10) / 10;
  return st.unit === "핀" ? `${n}핀` : String(n);
}

// 말하지 않은 횟수·무게는 이 회원의 직전 기록으로 메운다
function qiResolve(item, date) {
  const prev = Workout.lastSetsFor(item.name, date);
  (item.setList || []).forEach((st, i) => {
    if (st.time) return; // 초·분으로 말한 시간 기록은 무게로 메우지 않는다
    const p = prev?.sets?.[i] || prev?.sets?.[0];
    if (!p) return;
    if (st.r == null) {
      const n = parseInt(String(p.r ?? "").replace(/[^0-9]/g, ""), 10);
      if (Number.isFinite(n)) st.r = n;
    }
    if (st.w == null && !st.bwExplicit) {
      const pw = String(p.w ?? "").trim();
      const num = parseFloat(pw.replace(/[^0-9.]/g, ""));
      if (Number.isFinite(num)) {
        st.w = num;
        st.unit = /핀/.test(pw) ? "핀" : "kg";
        st.bodyweight = false;
      }
    }
  });
  if (!item.part) item.part = qpGuessPart(item.name) || "하체";
}

function qiSetsText(it) {
  const list = it.setList || [];
  if (!list.length) return "세트 없음";
  const wtxt = (s) => (s.w == null ? "맨몸" : `${Math.round(Number(s.w) * 10) / 10}${s.unit === "핀" ? "핀" : "kg"}`);
  const one = list[0];
  const rt = (s) => (s.time ? `${s.r ?? "–"}${s.time}` : `${s.r ?? "–"}회`);
  const same = list.every((s) => s.w === one.w && s.r === one.r && s.unit === one.unit && s.time === one.time);
  const oneTxt = one.time && one.w == null ? rt(one) : `${wtxt(one)} <b>×</b> ${rt(one)}`;
  if (same) return `${oneTxt} <b>×</b> ${list.length}세트`;
  return list.map((s, i) => `<span class="qi-dim">${i + 1}</span> ${s.time && s.w == null ? rt(s) : `${wtxt(s)}×${rt(s)}`}`).join(" · ");
}

/* ---------- AI로 수업 내용 정리 (pt-ai-assistant Edge Function) ---------- */
function qiAiParts(parsed) {
  const out = Array.isArray(parsed?.parts) ? parsed.parts.map((p) => String(p || "").trim()).filter(Boolean) : [];
  return [...new Set(out)].slice(0, 6);
}

const QI_PART_KEYS = new Set(PARTS.map((p) => p.key));
function qiPartName(v, name) {
  const p = String(v || "").trim();
  if (QI_PART_KEYS.has(p)) return p;
  if (/유산소|유산/.test(p)) return "전신";
  if (/팔$|팔 /.test(p)) return qpGuessPart(name) || "이두";
  return qpGuessPart(name) || "하체";
}

function qiNum(v) {
  if (v == null || v === "") return null;
  const n = Number(String(v).replace(/[^0-9.\-]/g, ""));
  return Number.isFinite(n) ? n : null;
}

// AI JSON { exercises:[{name, part, sets:[{weight, reps}], rir}], notes } → 미리보기 아이템
function qiAiItems(parsed) {
  const list = Array.isArray(parsed?.exercises) ? parsed.exercises : [];
  return list.map((e) => {
    const name = String(e?.name || "").trim();
    if (!name) return null;
    const raw = Array.isArray(e?.sets) ? e.sets : [];
    let setList = raw.map((s) => ({
      w: qiNum(s?.weight ?? s?.w),
      r: qiNum(s?.reps ?? s?.r),
      unit: /핀/.test(String(s?.unit || "")) ? "핀" : "kg",
      time: null,
      bodyweight: false
    })).filter((s) => s.w != null || s.r != null);
    if (!setList.length) setList = [{ w: null, r: null, unit: "kg", time: null, bodyweight: true }];
    return {
      name,
      part: qiPartName(e?.part, name),
      raw: "말로 정리한 종목",
      matched: true,
      rir: e?.rir,
      setList
    };
  }).filter(Boolean);
}

/* 문자열 값 안에 들어간 날것의 줄바꿈·탭을 \n·\t 로 되돌린다(AI가 예쁘게 줄바꿈해 보낸 경우) */
function qiRepairJson(s) {
  let out = "", inStr = false, esc = false;
  for (const ch of String(s || "")) {
    if (esc) { out += ch; esc = false; continue; }
    if (ch === "\\") { out += ch; esc = true; continue; }
    if (ch === '"') { inStr = !inStr; out += ch; continue; }
    if (inStr && (ch === "\n" || ch === "\r" || ch === "\t")) {
      out += ch === "\t" ? "\\t" : "\\n";
      continue;
    }
    out += ch;
  }
  return out;
}

/* {"reply":"..."} 안에 들어온 JSON 문자열을 꺼낸다(코드블록·설명·날줄바꿈이 있어도) */
function qiParseJson(text) {
  let s = String(text || "").trim();
  if (!s) return null;
  s = s.replace(/^```(?:json)?/i, "").replace(/```\s*$/i, "").trim();
  const i = s.indexOf("{");
  const j = s.lastIndexOf("}");
  if (i < 0 || j <= i) return null;
  const body = s.slice(i, j + 1);
  try { return JSON.parse(body); } catch { /* 아래에서 복구 시도 */ }
  const fixed = qiRepairJson(body);
  try { return JSON.parse(fixed); } catch { /* 쉼표 뒤어붙음도 복구 */ }
  try { return JSON.parse(fixed.replace(/,\s*([}\]])/g, "$1")); } catch { return null; }
}

/* 회원·직전 수업 정보 — AI가 종목명·무게를 깔끔하게 맞추는 데 쓰는 최소 컨텍스트 */
function qiContext(member, date) {
  const last = Workout.lastSession(member);
  const names = [...new Set([
    ...(member?.routines || []).flatMap((r) => (r.exercises || []).map((e) => e.name)),
    ...(member?.sessions || []).flatMap((s) => (s.exercises || []).map((e) => e.name))
  ])].filter(Boolean).slice(0, 60);
  return {
    today: date || todayISO(),
    member: {
      name: member?.name || "",
      goal: String(member?.goal || "").slice(0, 80),
      goal_weight: member?.goalWeight ? String(member.goalWeight).slice(0, 8) : "",
      pain: (member?.painParts || []).length ? painLabels(member.painParts) : null,
      period_phase: (() => { const pi = periodInfo(member); return pi ? `${pi.phase.label} ${pi.day}일차` : ""; })(),
      rounds_done: member?.roundsDone ?? 0,
      rounds_total: member?.roundsTotal ?? 0
    },
    last_session: last ? {
      date: last.date,
      rounds: last.rounds ?? null,
      memo: String(last.memo || "").slice(0, 200),
      exercises: (last.exercises || []).slice(0, 12).map((e) => ({
        name: e.name, part: e.part,
        sets: (e.sets || []).filter((s) => s.w || s.r).map((s) => `${s.w || "-"}kg×${s.r || "-"}`).join(" / ")
      }))
    } : null,
    known_exercises: names
  };
}

function qiSummarizePrompt(text, member, strict = false) {
  const strictLine = strict
    ? "\n[중요] 지난번에 JSON 형식이 깨졌다. 이번에는 공백·줄바꿈 없이 완전한 한 줄짜리 유효한 JSON 만 reply 에 넣어라. notes 안에도 실제 줄바꿈 문자 대신 \\n 두 글자만 쓰고, 칸 안에 큰따옴표나 줄바꿈을 직접 넣지 마라."
    : "";
  return `[수업 정리 요청]\n지금은 PT 수업이 끝난 직후다. 트레이너가 방금 말로 읊은 오늘 수업 내용을 앱의 수업 기록으로 정리해 줘.

[정리할 구술]\n"${String(text).slice(0, 3000)}"

[규칙]
- 실제로 말한 종목만 넣는다. 말하지 않은 종목을 만들지 않는다.
- 종목명은 [참고 데이터].known_exercises 또는 표준 헬스장 종목명으로 깔끔하게 쓴다.
- 세트 수만 말하면 같은 무게·횟수 세트를 그 개수만큼 만든다. 무게는 kg 숫자(맨몸이면 null), 핀머신이면 unit 에 "핀".
- 종목마다 part 는 가슴/등/어깨/하체/이두/삼두/코어/전신/유산소 중 하나.
- notes 는 트레이너가 나중에 보기 좋은 "오늘 수업 정리" 메모다. 워밍업·드릴, 자세·정렬 피드백, 통증·컨디션 특이사항, 다음 수업 포인트를 "- " 불릿으로 2~5줄. 말하지 않은 내용은 추측해서 넣지 않는다.
- 회원 이름: ${member?.name || "(없음)"}. 오늘 날짜: ${todayISO()}.

[출력 형식]
reply 필드 안에 아래 JSON 만 문자열로 넣어라(인사·설명·코드블록 없이, 줄바꿈은 \\n 이스케이프).
{"parts":["하체"],"exercises":[{"name":"레그프레스","part":"하체","sets":[{"weight":40,"reps":10}],"rir":"2"}],"notes":"- 숏푯·코어 워밍업으로 시작\n- 왼쪽 골반 빠짐 교정"}${strictLine}`;
}

async function qiAiSummarize(member, text, strict = false) {
  if (!Cloud.configured) throw new Error("AI 연결 없음");
  const pin = String(Pin.get() || "");
  if (!pin) throw new Error("PIN 필요");
  const res = await fetch(`${Cloud.url}/functions/v1/pt-ai-assistant`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: Cloud.key,
      Authorization: `Bearer ${Cloud.key}`
    },
    body: JSON.stringify({
      pin,
      messages: [{ role: "user", text: qiSummarizePrompt(text, member, strict) }],
      context: qiContext(member, Workout.draft?.date)
    }),
    signal: typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(30000) : undefined
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok !== true) throw new Error("AI 정리 실패");
  const parsed = qiParseJson(data.reply);
  if (!parsed) throw new Error("AI 응답 형식 오류");
  return parsed;
}

/* AI 정리 → 실패하면 기존 quick-parse 로 폴백 */
async function qiSummarize() {
  const text = String(QI.text || "").trim();
  if (!text) return qiStatus("수업 끝나고 오늘 한 것을 편하게 말해 주세요. 예) 랫풀다운 25키로 12개 3세트, 오른쪽 어깨 교정함");
  if (QI.busy) return;
  QI.busy = true;
  const btn = document.querySelector('[data-act="qi-parse"]');
  if (btn) { btn.disabled = true; btn.dataset.label = btn.textContent; btn.textContent = "AI 정리 중…"; }
  qiStatus("AI가 오늘 수업 내용을 정리하는 중… (5~10초)");
  try {
    let parsed;
    try {
      parsed = await qiAiSummarize(Workout.member, text);
    } catch (e1) {
      // 형식이 깨졌을 때만 한 번 더 요청한다(PIN·연결 문제는 바로 폴백)
      if (String(e1?.message) !== "AI 응답 형식 오류") throw e1;
      parsed = await qiAiSummarize(Workout.member, text, true);
    }
    const items = qiAiItems(parsed);
    const notes = String(parsed?.notes || "").trim();
    if (!items.length && !notes) throw new Error("AI 정리 결과 없음");
    items.forEach((it) => qiResolve(it, Workout.draft?.date));
    QI.items = items;
    QI.notes = notes;
    QI.parts = qiAiParts(parsed);
    QI.ai = true;
    qiStatus(items.length
      ? `AI가 종목 ${items.length}개를 정리했어요. 확인하고 [이어 붙이기]를 눌러 주세요.`
      : "AI가 메모만 정리했어요. [이어 붙이기]로 넣을 수 있습니다.");
    qiRenderPreview();
    Workout.draftSave();
  } catch (err) {
    qiLocalParse(text, String(err?.message || "AI 연결 실패"));
  } finally {
    QI.busy = false;
    if (btn) { btn.disabled = false; btn.textContent = btn.dataset.label || "AI로 수업 정리"; }
  }
}

function qiLocalParse(text, reason) {
  let parsed;
  try {
    parsed = parseSession(text, qiCatalog(Workout.member));
  } catch (err) {
    return qiStatus("문장을 나누지 못했어요. 새로고침 후 다시 시도해 주세요.");
  }
  parsed.items.forEach((it) => qiResolve(it, Workout.draft?.date));
  QI.items = parsed.items;
  QI.notes = parsed.notes.join(", ");
  QI.parts = [];
  QI.ai = false;
  if (!QI.items.length && !QI.notes) {
    QI.items = null;
    qiRenderPreview();
    return qiStatus(`${reason} · 종목과 무게·횟수를 못 찾았어요. 예) "레그프레스 40 10회 3셋"`);
  }
  const prefix = reason ? `${reason} · 기존 방식으로 정리했어요. ` : "";
  qiStatus(prefix + (QI.items.length ? "" : "종목은 못 찾았고 메모 문장만 있어요."));
  qiRenderPreview();
}

function qiRenderPreview() {
  const box = qiEl("qiPreview");
  if (!box) return;
  const items = QI.items || [];
  const notes = QI.notes || "";
  if (!items.length && !notes) {
    box.classList.remove("open");
    box.innerHTML = "";
    return;
  }
  const inDraft = new Set((Workout.draft?.exercises || []).map((e) => qpNorm(e.name)));
  const setCount = items.reduce((a, it) => a + (it.setList || []).length, 0);
  box.innerHTML = `
    ${items.length || QI.parts?.length ? `<div class="qi-pv-head">
      ${QI.ai ? `<span class="qi-ai-tag">AI 정리</span>` : ""}
      ${QI.parts?.length ? `<span class="qi-parts">${esc(QI.parts.join("·"))}</span>` : ""}
      ${items.length ? `종목 <b>${items.length}</b>개 · 세트 <b>${setCount}</b>개` : ""}
    </div>` : ""}
    ${items.map((it, i) => {
      const dup = inDraft.has(qpNorm(it.name));
      return `<div class="qi-item">
      <div class="qi-item-top">
        <span class="qi-item-name">${i + 1}. ${esc(it.name)}</span>
        <span class="qi-tag ${dup ? "old" : "new"}">${dup ? "이미 있는 종목" : "새 종목"}</span>
        <button class="qi-x" type="button" data-act="qi-drop" data-qi="${i}" aria-label="이 종목 빼기">✕</button>
      </div>
      <div class="qi-sets">${qiSetsText(it)}</div>
      <div class="qi-item-foot">
        <span class="qi-raw">${esc(it.part || "부위?")} · “${esc(it.raw)}”${it.matched ? "" : " · 사전에 없는 이름"}</span>
      </div>
    </div>`;
    }).join("")}
    <div class="qi-note">
      <label for="qiNotes">오늘 수업 정리 메모</label>
      <textarea class="qi-notes" id="qiNotes" rows="3" placeholder="워밍업·통증·자세 코칭·다음 수업 포인트">${esc(notes)}</textarea>
    </div>
    <div class="qi-foot">
      <button class="qi-apply" type="button" data-act="qi-append">이어 붙이기</button>
      <button class="qi-replace" type="button" data-act="qi-replace">새로 덮어쓰기</button>
      <button class="qi-cancel" type="button" data-act="qi-cancel">취소</button>
    </div>`;
  box.classList.add("open");
  const notesEl = qiEl("qiNotes");
  notesEl?.addEventListener("input", () => { QI.notes = notesEl.value; Workout.draftSave(); });
  setTimeout(() => {
    const btn = box.querySelector(".qi-apply");
    const r = btn?.getBoundingClientRect?.();
    if (r && r.bottom > (window.innerHeight || 800) - 120) {
      window.scrollBy({ top: r.bottom - (window.innerHeight || 800) + 150, behavior: "smooth" });
    }
  }, 60);
}

function qiDrop(i) {
  if (!QI.items) return;
  QI.items.splice(i, 1);
  if (!QI.items.length && !QI.notes) { qiCancelPreview(); return; }
  qiStatus(QI.items.length ? "" : "메모 문장만 남았습니다.");
  qiRenderPreview();
}

function qiCancelPreview() {
  QI.items = null;
  QI.notes = "";
  QI.parts = [];
  QI.ai = false;
  const box = qiEl("qiPreview");
  if (box) { box.classList.remove("open"); box.innerHTML = ""; }
  qiStatus("");
}

function qiClear() {
  QI.text = "";
  const input = qiEl("qiInput");
  if (input) input.value = "";
  qiCancelPreview();
  qiStopRec();
  Workout.draftSave();
}

async function qiApply(mode) {
  const d = Workout.draft;
  if (!d) return;
  const items = QI.items || [];
  const notesEl = qiEl("qiNotes");
  const notes = String(notesEl ? notesEl.value : QI.notes || "").trim();
  if (!items.length && !notes) return toast("채울 내용이 없습니다");

  if (mode === "replace" && items.length) {
    const hasData = d.exercises.some((e) => (e.sets || []).some((s) => String(s.w ?? "").trim() || String(s.r ?? "").trim()));
    if (hasData || d.exercises.length) {
      const ok = await confirmSheet({
        title: "새로 덮어쓰기",
        body: `지금 종목 ${d.exercises.length}개를 지우고 방금 말한 ${items.length}개로 바꿉니다.`,
        ok: "덮어쓰기"
      });
      if (!ok) return;
    }
  }

  const snap = JSON.parse(JSON.stringify({ exercises: d.exercises, memo: d.memo }));
  const mkSets = (it) => (it.setList || [])
    .filter((s) => s.r != null || s.w != null)
    .map((s) => ({ w: qiWeightStr(s), r: s.r == null ? "" : String(Math.round(Number(s.r))), done: false }));

  let filled = 0, added = 0, merged = 0;

  if (mode === "replace") {
    const list = [];
    items.forEach((it) => {
      const sets = mkSets(it);
      if (!sets.length) return;
      list.push(Workout.emptyExercise({ name: it.name, part: it.part || qpGuessPart(it.name) || "하체", sets }));
      filled += sets.length;
      added++;
    });
    if (list.length) d.exercises = list;
    if (notes) d.memo = notes;
  } else {
    items.forEach((it) => {
      const sets = mkSets(it);
      if (!sets.length) return;
      let ex = d.exercises.find((e) => qpNorm(e.name) === qpNorm(it.name));
      if (!ex) {
        ex = Workout.emptyExercise({ name: it.name, part: it.part || qpGuessPart(it.name) || "하체", sets: [] });
        d.exercises.push(ex);
        added++;
      } else merged++;
      let start = ex.sets.findIndex((s) => !String(s.w ?? "").trim() && !String(s.r ?? "").trim());
      if (start < 0) start = ex.sets.length;
      sets.forEach((s, i) => {
        const k = start + i;
        if (k >= 12) return;
        while (ex.sets.length <= k) ex.sets.push({ w: "", r: "", done: false });
        ex.sets[k] = s;
        filled++;
      });
    });
    if (notes) d.memo = String(d.memo || "").trim() ? `${String(d.memo).trim()} · ${notes}` : notes;
  }

  qiReset();
  Workout.rerender();
  toast(mode === "replace"
    ? `방금 말한 종목 ${added}개로 채웠습니다`
    : `${filled}세트 채움${added ? ` · 새 종목 ${added}개` : ""}${merged ? ` · 기존 ${merged}개에 이어 붙임` : ""}`, {
    duration: 6000,
    undo: () => { d.exercises = snap.exercises; d.memo = snap.memo; Workout.rerender(); }
  });
}

/* ---------- 🎙️ 음성 입력 (Web Speech API) ---------- */
function qiMicState(on) {
  const b = qiEl("qiMic");
  if (!b) return;
  b.classList.toggle("on", !!on);
  b.setAttribute("aria-pressed", on ? "true" : "false");
  b.textContent = on ? "●" : "🎙️";
}

function qiMic() {
  if (QI.listening) {
    qiStopRec();
    return;
  }
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const input = qiEl("qiInput");
  if (!input) return;
  if (!SR) {
    qiMicState(false);
    return qiStatus("이 브라우저는 음성 인식을 지원하지 않아요. 키보드 마이크(🎙️)로 말씀하시면 똑같이 됩니다.");
  }

  let base = (input.value || "").trim();
  if (base && !/[\s,]$/.test(base)) base += " ";
  let got = false;

  try { QI.rec = new SR(); } catch {
    return qiStatus("음성 인식을 시작하지 못했어요. 키보드 마이크(🎙️)로 말씀해 주세요.");
  }
  const rec = QI.rec;
  rec.lang = "ko-KR";
  rec.continuous = true;
  rec.interimResults = true;
  rec.maxAlternatives = 1;

  rec.onstart = () => {
    QI.listening = true;
    qiMicState(true);
    qiStatus("듣는 중… 다 말하면 자동으로 정리해요");
  };
  rec.onresult = (ev) => {
    got = true;
    let fin = "", tmp = "";
    for (let i = ev.resultIndex; i < ev.results.length; i++) {
      const r = ev.results[i];
      const t = (r && r[0] && r[0].transcript) ? r[0].transcript : "";
      if (r.isFinal) fin += t; else tmp += t;
    }
    if (fin) base = (base + fin).replace(/\s+/g, " ").replace(/\s*,\s*/g, ", ");
    input.value = (base + tmp).replace(/\s+/g, " ");
    QI.text = input.value;
    if (tmp) qiStatus("듣는 중… " + tmp);
  };
  rec.onerror = (ev) => {
    const err = (ev && ev.error) || "";
    if (err === "aborted") return;
    if (err === "no-speech") qiStatus("소리가 안 들렸어요. 🎙️를 다시 눌러 주세요.");
    else if (err === "not-allowed" || err === "service-not-allowed") qiStatus("마이크 권한이 막혀 있어요. 주소창의 🔒 → 마이크 '허용' 후 다시 눌러 주세요. 키보드 마이크(🎙️)도 됩니다.");
    else if (err === "network") qiStatus("음성 인식 서버에 연결하지 못했어요. 키보드 마이크(🎙️)로 말씀해 주세요.");
    else if (err === "audio-capture") qiStatus("마이크를 찾지 못했어요. 키보드 마이크(🎙️)로 말씀해 주세요.");
    else qiStatus("음성 인식이 안 됐어요(" + err + "). 키보드 마이크(🎙️)로 말씀해 주세요.");
  };
  rec.onend = () => {
    QI.listening = false;
    qiMicState(false);
    const v = (input.value || "").trim();
    if (v && got) { qiStatus("음성 인식 완료 · AI가 수업 내용을 정리합니다"); qiSummarize(); }
    else if (!v) qiStatus("아무 말도 안 들렸어요. 🎙️를 다시 눌러 주세요.");
  };

  try {
    rec.start();
  } catch {
    QI.listening = false;
    qiMicState(false);
    qiStatus("음성 인식을 시작하지 못했어요. 키보드 마이크(🎙️)로 말씀해 주세요.");
  }
}

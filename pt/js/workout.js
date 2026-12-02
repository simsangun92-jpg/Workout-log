/* workout.js — PT 수업 운동 기록 (직전 수업 배너·자동 채움·세트 증감·순서·타이머·요약 복사) */
import { $, $$, esc, toast, openSheet, closeSheet, confirmSheet, vibrate, beep, copyText, todayISO, fmtDate, parseWeight, fmtNum, fmtVolume, fmtDelta, parseISO } from "./util.js";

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
    this.timer = { secs: 90, left: 90, running: false, id: null };
    if (session) {
      this.draft = this.fromSession(session);
    } else {
      const last = this.lastSession(member);
      this.draft = {
        id: null, date: todayISO(), routineName: last?.routineName || "", rounds: "",
        memo: "", exercises: []
      };
    }
    this.prev = this.previousSession(member, this.draft);
    if (!this.draft.exercises.length && !session && member.routines?.length) {
      // 루틴 기본값은 자동 적용하지 않고 버튼으로 (직전 수업 우선)
    }
    return this.draft;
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
          <button class="btn sm primary" data-act="save">저장</button>
        </div>
      </div>
    </header>
    <div class="page" id="workout-root">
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

      if (act === "back") return history.back();
      if (act === "save") return this.save();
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
        return;
      }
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
      if (!card) return;
      const ex = d.exercises[Number(card.dataset.ex)];
      if (!ex) return;
      if (t.dataset.set !== undefined) {
        const si = Number(t.dataset.set);
        if (t.dataset.k === "w") ex.sets[si].w = t.value;
        if (t.dataset.k === "r") ex.sets[si].r = t.value;
        updateVolumeBox(member, d, this);
      } else if (t.dataset.k === "exmemo") {
        ex.memo = t.value;
      }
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
    });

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
      prevVolume: this.prev ? this.volume(this.prev.exercises) : null
    };
    try {
      const saved = await this.saveHandler(payload);
      d.id = saved.id;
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

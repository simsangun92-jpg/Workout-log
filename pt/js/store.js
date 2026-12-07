/* store.js — 데이터 계층
 *  · 클라우드: Supabase RPC(trainer_* / member_*) + Storage.
 *    - 브라우저에는 anon(publishable) 키만 있고 테이블 직접 접근은 RLS로 전부 막혀 있다.
 *    - 트레이너 기능은 PIN을 서버 함수가 검증한다(익명 로그인 토글 불필요).
 *  · 로컬: localStorage 폴백(키가 없거나 스키마가 아직 없을 때)
 */
import { uid, makeShareCode, todayISO, fmtDate } from "./util.js?v=174";
import { SEED_MEMBERS } from "./seed.js?v=174";

const LS_DB = "ptlog_db_v1";
const LS_CLOUD = "ptlog_cloud_v1";
const LS_PIN = "ptlog_pin_v1";

function readJSON(key, fallback) {
  try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : fallback; }
  catch { return fallback; }
}
function writeJSON(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); }
  catch (e) { throw new Error("폰 저장 공간이 가득 찼습니다. 사진 수를 줄이거나 백업 후 정리해 주세요."); }
}
const clone = (o) => JSON.parse(JSON.stringify(o));

/* 키 순서에 흔들리지 않는 비교용 문자열(서버 jsonb 는 키 순서를 바꿔 돌려준다) */
function canon(v) {
  if (Array.isArray(v)) return v.map(canon);
  if (v && typeof v === "object") {
    const out = {};
    Object.keys(v).sort().forEach((k) => { out[k] = canon(v[k]); });
    return out;
  }
  return v;
}

export function defaultMemberFields(m = {}) {
  return {
    id: m.id || uid("m"),
    name: m.name || "",
    tag: m.tag || "",
    goal: m.goal || "",
    roundsTotal: m.roundsTotal ?? 30,
    roundsDone: m.roundsDone ?? 0,
    sharedGroup: m.sharedGroup || "",
    shareCode: m.shareCode || makeShareCode(8),
    note: m.note || "",
    archived: !!m.archived,
    createdAt: m.createdAt || new Date().toISOString(),
    /* 🎯 목표 · 🩺 통증 (서버 app_settings.member_extras 에 회원별로 저장) */
    goalWeight: m.goalWeight || "",
    goalDue: m.goalDue || "",
    goalMemo: m.goalMemo || "",
    painParts: Array.isArray(m.painParts) ? m.painParts.slice() : [],
    painMemo: m.painMemo || "",
    painUpdated: m.painUpdated || "",
    roundHistory: Array.isArray(m.roundHistory) ? m.roundHistory.slice() : [],
    /* 💳 재등록·결제 이력 (서버 app_settings.member_extras 에 회원별로 저장) */
    registrations: Array.isArray(m.registrations) ? m.registrations.map(rowToRegistration).filter(Boolean) : [],
    unitPrice: Number(m.unitPrice) || 0,
    period: m.period && typeof m.period === "object" ? { ...m.period } : { on: false, start: "", cycle: 28, len: 5, symptoms: [] },
    bodyLogs: m.bodyLogs || [],
    sessions: m.sessions || [],
    routines: m.routines || []
  };
}

/* ---------------- Supabase ---------------- */
let sb = null;
let sbLoading = null;

export const Cloud = {
  get url() { return (readJSON(LS_CLOUD, {}) || {}).url || (window.PTLOG_CONFIG?.SUPABASE_URL || ""); },
  get key() { return (readJSON(LS_CLOUD, {}) || {}).key || (window.PTLOG_CONFIG?.SUPABASE_ANON_KEY || ""); },
  get configured() { return !!(this.url && this.key); },
  save(url, key) {
    if (!url && !key) localStorage.removeItem(LS_CLOUD);
    else writeJSON(LS_CLOUD, { url: String(url).trim().replace(/\/$/, ""), key: String(key).trim() });
    sb = null; sbLoading = null;
  }
};

async function client() {
  if (sb) return sb;
  if (sbLoading) return sbLoading;
  sbLoading = (async () => {
    const { createClient } = await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm");
    sb = createClient(Cloud.url, Cloud.key, { auth: { persistSession: false, autoRefreshToken: false } });
    return sb;
  })();
  return sbLoading;
}

function friendly(error, where) {
  const msg = String(error?.message || error || "");
  if (/Could not find the function|schema cache/i.test(msg)) {
    return new Error("Supabase에 아직 SQL(supabase-schema.sql)이 적용되지 않았습니다. SQL Editor에서 실행한 뒤 새로고침해 주세요.");
  }
  if (/JWT|apikey|Invalid API key/i.test(msg)) return new Error("Supabase 키가 올바르지 않습니다. 설정에서 다시 확인해 주세요.");
  return new Error(`${where} 실패: ${msg}`);
}

const rowToMember = (r) => ({
  id: r.id, name: r.name, tag: r.tag || "", goal: r.goal || "",
  roundsTotal: r.rounds_total ?? 30, roundsDone: r.rounds_done ?? 0,
  sharedGroup: r.shared_group || "",
  shareCode: r.share_code, note: r.note || "", archived: !!r.archived,
  createdAt: r.created_at, bodyLogs: [], sessions: [], routines: []
});
const rowToLog = (r) => ({
  id: r.id, date: r.log_date, weight: numOrNull(r.weight), smm: numOrNull(r.smm),
  fatPct: numOrNull(r.fat_pct), fatKg: numOrNull(r.fat_kg), bmi: numOrNull(r.bmi),
  visceral: numOrNull(r.visceral), memo: r.memo || "", feedback: r.feedback || "",
  photos: r.photos || {}, updatedAt: r.updated_at
});
const rowToSession = (r) => ({
  id: r.id, date: r.session_date, routineName: r.routine_name || "",
  rounds: r.rounds, exercises: r.exercises || [], volume: numOrNull(r.volume),
  prevVolume: numOrNull(r.prev_volume), memo: r.memo || "", createdAt: r.created_at
});
const rowToRoutine = (r) => ({ id: r.id, memberId: r.member_id, name: r.name, exercises: r.exercises || [] });

/* 오늘 수업(캘린더) 스케줄 — 서버 app_settings.today_schedule
 *  실명·시간표는 코드에 넣지 않고 PIN 확인 후 trainer_load 로만 받아 온다. */
/* 날짜별 회원 특이사항 — 서버 app_settings.member_notes
 *  { id, date, member_id, member_name, content, done } */
function rowToNotes(raw) {
  if (!raw) return { items: [] };
  let obj = raw;
  if (typeof obj === "string") { try { obj = JSON.parse(obj); } catch { obj = {}; } }
  const items = Array.isArray(obj) ? obj : Array.isArray(obj.items) ? obj.items : [];
  return {
    updatedAt: obj.updated_at || "",
    items: items.map((it) => ({
      id: it.id || "nt_" + Math.random().toString(36).slice(2, 10),
      date: it.date || "",
      memberId: it.member_id || it.memberId || "",
      memberName: it.member_name || it.memberName || "",
      content: it.content || "",
      done: !!it.done
    })).filter((it) => it.date && it.content)
  };
}

/* 목표·통증·회차 스냅샷 — 서버 app_settings.member_extras (회원 id 별)
 *  { updated_at, members: { [id]: {
 *      goal_weight, goal_due, goal_memo,
 *      pain_parts: [], pain_memo, pain_updated,
 *      history: [{ round, date, pain_parts, pain_memo, goal_note, goal_done }] } } } */
function rowToExtras(raw) {
  let obj = raw;
  if (typeof obj === "string") { try { obj = JSON.parse(obj); } catch { obj = {}; } }
  if (!obj || typeof obj !== "object") return { updatedAt: "", members: {} };
  return {
    updatedAt: obj.updated_at || "",
    members: obj.members && typeof obj.members === "object" ? obj.members : {}
  };
}

function rowToRound(h) {
  return {
    round: h?.round === null || h?.round === undefined || h?.round === "" ? null : Number(h.round),
    date: String(h?.date || ""),
    painParts: Array.isArray(h?.pain_parts) ? h.pain_parts.map(String) : [],
    painMemo: String(h?.pain_memo || ""),
    intensity: h?.intensity === null || h?.intensity === undefined || h?.intensity === "" ? null : Number(h.intensity),
    goalNote: String(h?.goal_note || ""),
    goalDone: !!h?.goal_done
  };
}

/* 💳 재등록·결제 한 건 — { id, date, kind, sessions, amount, memo, share }
 *  share: 같은 회차권을 함께 쓰는 회원(부부·가족)에게 금액을 나눠 넣은 경우 공유 출처 표시.
 *         재등록 건수를 셀 때 같은 share 는 한 번만 센다. */
function rowToRegistration(r) {
  if (!r || typeof r !== "object") return null;
  const sessions = r.sessions === null || r.sessions === undefined || r.sessions === "" ? 0 : Number(String(r.sessions).replace(/[^0-9.\-]/g, ""));
  const amount = r.amount === null || r.amount === undefined || r.amount === "" ? 0 : Number(String(r.amount).replace(/[^0-9.\-]/g, ""));
  const kind = r.kind === "신규" ? "신규" : "재등록";
  const date = String(r.date || "").slice(0, 10);
  if (!Number.isFinite(sessions) && !Number.isFinite(amount) && !date) return null;
  return {
    id: String(r.id || "rg_" + Math.random().toString(36).slice(2, 10)),
    date,
    kind,
    sessions: Number.isFinite(sessions) ? sessions : 0,
    amount: Number.isFinite(amount) ? amount : 0,
    memo: String(r.memo || ""),
    share: String(r.share || "")
  };
}

/* 날짜 내림차순(최근 먼저). 날짜가 비어 있는 건은 뒤로. */
function registrationSort(a, b) {
  const da = String(a.date || ""), db = String(b.date || "");
  if (da && db && da !== db) return db.localeCompare(da);
  if (da !== db) return da ? -1 : 1;
  return String(b.id).localeCompare(String(a.id));
}

function rowToPeriod(p) {
  if (!p || typeof p !== "object") return { on: false, start: "", cycle: 28, len: 5, symptoms: [] };
  return {
    on: !!p.on,
    start: String(p.start || ""),
    cycle: Number(p.cycle) || 28,
    len: Number(p.len) || 5,
    symptoms: Array.isArray(p.symptoms) ? p.symptoms.map(String) : []
  };
}

function applyExtras(m, e) {
  m.goalWeight = String(e?.goal_weight || "");
  m.goalDue = String(e?.goal_due || "");
  m.goalMemo = String(e?.goal_memo || "");
  m.painParts = Array.isArray(e?.pain_parts) ? e.pain_parts.map(String) : [];
  m.painMemo = String(e?.pain_memo || "");
  m.painUpdated = String(e?.pain_updated || "");
  m.roundHistory = (Array.isArray(e?.history) ? e.history : []).map(rowToRound).filter((h) => h.date || h.round !== null);
  m.period = rowToPeriod(e?.period);
  m.registrations = (Array.isArray(e?.registrations) ? e.registrations : []).map(rowToRegistration).filter(Boolean);
  m.unitPrice = Number(String(e?.unit_price ?? e?.unitPrice ?? 0).replace(/[^0-9]/g, "")) || 0;
  return m;
}

function extrasWire(m) {
  return {
    goal_weight: String(m.goalWeight || ""),
    goal_due: String(m.goalDue || ""),
    goal_memo: String(m.goalMemo || ""),
    pain_parts: Array.isArray(m.painParts) ? m.painParts.map(String) : [],
    pain_memo: String(m.painMemo || ""),
    pain_updated: String(m.painUpdated || ""),
    period: {
      on: !!m.period?.on,
      start: String(m.period?.start || ""),
      cycle: Number(m.period?.cycle) || 28,
      len: Number(m.period?.len) || 5,
      symptoms: Array.isArray(m.period?.symptoms) ? m.period.symptoms.map(String) : []
    },
    unit_price: Number(m.unitPrice) || 0,
    registrations: (Array.isArray(m.registrations) ? m.registrations : []).map((r) => ({
      id: String(r.id || ""),
      date: String(r.date || ""),
      kind: r.kind === "신규" ? "신규" : "재등록",
      sessions: Number(r.sessions) || 0,
      amount: Number(r.amount) || 0,
      memo: String(r.memo || ""),
      share: String(r.share || "")
    })),
    history: (Array.isArray(m.roundHistory) ? m.roundHistory : []).slice(-80).map((h) => ({
      round: h.round === null || h.round === undefined || h.round === "" ? null : Number(h.round),
      date: String(h.date || ""),
      pain_parts: Array.isArray(h.painParts) ? h.painParts.map(String) : [],
      pain_memo: String(h.painMemo || ""),
      intensity: h.intensity === null || h.intensity === undefined || h.intensity === "" ? null : Number(h.intensity),
      goal_note: String(h.goalNote || ""),
      goal_done: !!h.goalDone
    }))
  };
}

function roundSort(a, b) {
  const ra = a.round ?? Infinity, rb = b.round ?? Infinity;
  if (ra !== rb) return ra - rb;
  return String(a.date || "").localeCompare(String(b.date || ""));
}

function rowToSchedule(raw) {
  if (!raw) return { items: [] };
  let obj = raw;
  if (typeof obj === "string") { try { obj = JSON.parse(obj); } catch { obj = {}; } }
  const items = Array.isArray(obj) ? obj : Array.isArray(obj.items) ? obj.items : [];
  return {
    updatedAt: obj.updated_at || "",
    items: items.map((it) => ({
      date: it.date || "",
      time: it.time || "",
      memberId: it.member_id || it.memberId || "",
      name: it.name || "",
      focus: it.focus || it.memo || "",
      rounds: it.rounds ?? null,
      done: !!it.done
    })).filter((it) => it.date && it.time)
  };
}

function numOrNull(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = parseFloat(String(v).replace(/[^0-9.\-]/g, ""));
  return Number.isFinite(n) ? n : null;
}
function mergePhotos(prev = {}, next = {}) {
  const out = {};
  new Set([...Object.keys(prev || {}), ...Object.keys(next || {})]).forEach((k) => {
    const a = Array.isArray(prev?.[k]) ? prev[k] : prev?.[k] ? [prev[k]] : [];
    const b = Array.isArray(next?.[k]) ? next[k] : next?.[k] ? [next[k]] : [];
    out[k] = [...new Set([...a, ...b])];
  });
  return out;
}

/* ---------------- PIN (기기 잠금 + 클라우드 자격) ---------------- */
export const Pin = {
  get() { return localStorage.getItem(LS_PIN) || ""; },
  set(pin) { pin ? localStorage.setItem(LS_PIN, String(pin)) : localStorage.removeItem(LS_PIN); },
  deviceOk() { return localStorage.getItem("ptlog_device_v1") === "1"; },
  remember(ok) { localStorage.setItem("ptlog_device_v1", ok ? "1" : "0"); }
};

/* ---------------- Store ---------------- */
export const Store = {
  mode: "local",
  db: null,
  cloudError: "",
  lastSync: null,

  async init() {
    // 항상 로컬 데이터를 먼저 준비(오프라인/폴백)
    this.db = readJSON(LS_DB, null);
    if (!this.db || !Array.isArray(this.db.members)) {
      this.db = {
        version: 1, seeded: true,
        members: SEED_MEMBERS.map(defaultMemberFields),
        schedule: { items: [] },
        notes: { items: [] },
        trainer: { name: "심상운", gym: "그라운드피트니스" }
      };
      writeJSON(LS_DB, this.db);
    }
    if (Cloud.configured) {
      const pin = Pin.get();
      if (pin) {
        const ok = await this.cloudLoad(pin).catch((e) => { this.cloudError = e.message; return false; });
        if (!ok && !this.cloudError) this.cloudError = "PIN 확인이 필요합니다";
      } else {
        // 스키마가 준비됐는지 먼저 확인한다(없으면 PIN을 묻지 않고 로컬 모드로 안내)
        try {
          await this.probeCloud();
          this.mode = "cloud";
        } catch (e) {
          this.mode = "local";
          this.cloudError = e.message;
        }
      }
    }
  },

  saveLocal() {
    if (!this.db) return;
    writeJSON(LS_DB, this.db);
  },

  /* ---- cloud: load ---- */
  async cloudLoad(pin) {
    const c = await client();
    const { data, error } = await c.rpc("trainer_load", { p_pin: String(pin) });
    if (error) throw friendly(error, "클라우드 불러오기");
    if (!data || data.ok !== true) {
      if (data?.error === "bad_pin") { this.mode = "cloud"; return false; }
      throw new Error(data?.error || "클라우드 응답을 읽지 못했습니다");
    }
    // 클라우드로 넘어가기 전, 이 기기의 기록을 백업해 둔다(빈 클라우드에 덮여 사라지지 않도록)
    if ((this.db?.members || []).length) {
      try { localStorage.setItem("ptlog_precloud_v1", JSON.stringify(this.db)); } catch {}
    }
    const list = (data.members || []).map((row) => {
      const m = rowToMember(row);
      m.bodyLogs = (row.body_logs || []).map(rowToLog);
      m.sessions = (row.sessions || []).map(rowToSession);
      m.routines = (row.routines || []).map(rowToRoutine);
      return m;
    });
    // 오늘 수업·특이사항은 별도 설정값에서 읽는다(PIN 확인 후).
    let schedule = data.today_schedule ?? null, notes = null, extrasRaw = null;
    try {
      const [s, n, x] = await Promise.all([
        c.rpc("trainer_setting", { p_pin: String(pin), p_key: "today_schedule" }),
        c.rpc("trainer_setting", { p_pin: String(pin), p_key: "member_notes" }),
        c.rpc("trainer_setting", { p_pin: String(pin), p_key: "member_extras" })
      ]);
      if (s?.data && s.data.ok) schedule = s.data.value;
      if (n?.data && n.data.ok) notes = n.data.value;
      if (x?.data && x.data.ok) extrasRaw = x.data.value;
    } catch { /* trainer_setting 이 아직 없으면 시간표·특이사항만 비운다 */ }
    const extras = rowToExtras(extrasRaw);
    list.forEach((mem) => applyExtras(mem, extras.members[mem.id]));
    this.db = {
      version: 1, members: list,
      schedule: rowToSchedule(schedule),
      notes: rowToNotes(notes),
      extras,
      trainer: data.trainer || { name: "심상운", gym: "그라운드피트니스" }
    };
    this.mode = "cloud";
    this.cloudError = "";
    this.lastSync = new Date().toISOString();
    this.saveLocal();
    return true;
  },

  async probeCloud() {
    const c = await client();
    const { data, error } = await c.rpc("trainer_load", { p_pin: "__probe__" });
    if (error) throw friendly(error, "클라우드 확인");
    if (!data) throw new Error("Supabase 응답이 비어 있습니다. supabase-schema.sql 을 실행했는지 확인해 주세요.");
    return true;
  },

  async cloudCall(fn, params, where) {
    if (this.mode !== "cloud") throw new Error("클라우드 모드가 아닙니다");
    const c = await client();
    const { data, error } = await c.rpc(fn, { p_pin: Pin.get(), ...params });
    if (error) throw friendly(error, where);
    if (data && data.ok === false) {
      if (data.error === "bad_pin") { Pin.remember(false); throw new Error("PIN이 만료되었습니다. 다시 열어 주세요."); }
      throw new Error(data.error || `${where} 실패`);
    }
    return data;
  },

  /* ---- members ---- */
  members() {
    return (this.db?.members || []).filter((m) => !m.archived).sort((a, b) => {
      const sa = [...(a.sessions || [])].sort((x, y) => String(x.date).localeCompare(String(y.date))).pop();
      const sb = [...(b.sessions || [])].sort((x, y) => String(x.date).localeCompare(String(y.date))).pop();
      if (sa?.date || sb?.date) return String(sb?.date || "").localeCompare(String(sa?.date || ""));
      return a.name.localeCompare(b.name, "ko");
    });
  },
  allMembers() { return this.db?.members || []; },
  get(id) { return (this.db?.members || []).find((m) => m.id === id) || null; },
  byCode(code) {
    const c = String(code || "").toUpperCase();
    return (this.db?.members || []).find((m) => String(m.shareCode).toUpperCase() === c) || null;
  },

  async addMember(data) {
    const m = defaultMemberFields({ ...data, bodyLogs: [], sessions: [], routines: [] });
    if (this.mode === "cloud") {
      const res = await this.cloudCall("trainer_save_member", {
        p_member: {
          name: m.name, tag: m.tag, goal: m.goal, rounds_total: m.roundsTotal,
          rounds_done: m.roundsDone, share_code: m.shareCode, note: m.note
        }
      }, "회원 추가");
      if (res.member) { Object.assign(m, rowToMember(res.member)); m.bodyLogs = []; m.sessions = []; m.routines = []; }
    }
    this.db.members.push(m);
    this.saveLocal();
    return m;
  },

  async updateMember(id, patch) {
    const m = this.get(id);
    if (!m) return null;
    Object.assign(m, patch);
    if (this.mode === "cloud") {
      await this.cloudCall("trainer_save_member", {
        p_member: {
          id: m.id, name: m.name, tag: m.tag, goal: m.goal,
          rounds_total: m.roundsTotal, rounds_done: m.roundsDone,
          share_code: m.shareCode, note: m.note, archived: m.archived,
          shared_group: m.sharedGroup || ""
        }
      }, "회원 수정");
    }
    // 공유 회차권: 서버 트리거가 같은 그룹 회차를 맞춰 주지만,
    // 화면은 다음 동기화(15초)를 기다리지 않도록 이 기기에서도 바로 반영한다.
    if (m.sharedGroup) {
      this.sharedPartners(m).forEach((p) => { p.roundsDone = m.roundsDone; p.roundsTotal = m.roundsTotal; });
    }
    this.saveLocal();
    return m;
  },

  /* ---- 🎯 목표 · 🩺 통증 · 회차 스냅샷 (기기 간 동기화) ---- */
  roundHistory(memberOrId) {
    const m = typeof memberOrId === "string" ? this.get(memberOrId) : memberOrId;
    return [...(m?.roundHistory || [])].sort(roundSort);
  },

  /* 서버 저장 후 성공한 경우에만 이 기기 상태를 바꾼다 */
  async _writeExtrasMap(members, where = "목표·통증 저장") {
    const payload = { updated_at: new Date().toISOString(), members };
    if (this.mode === "cloud") {
      await this.cloudCall("trainer_setting", { p_key: "member_extras", p_value: payload }, where);
    }
    this.db.extras = { updatedAt: payload.updated_at, members };
    this.saveLocal();
  },

  async _writeExtras(id, next) {
    const members = { ...(this.db.extras?.members || {}) };
    members[id] = extrasWire(next);
    await this._writeExtrasMap(members);
  },

  async saveExtras(id, patch = {}) {
    const m = this.get(id);
    if (!m) throw new Error("회원을 찾을 수 없습니다");
    const next = {
      goalWeight: patch.goalWeight ?? m.goalWeight ?? "",
      goalDue: patch.goalDue ?? m.goalDue ?? "",
      goalMemo: patch.goalMemo ?? m.goalMemo ?? "",
      painParts: patch.painParts ? patch.painParts.slice() : (m.painParts || []).slice(),
      painMemo: patch.painMemo ?? m.painMemo ?? "",
      painUpdated: patch.painUpdated ?? m.painUpdated ?? "",
      roundHistory: patch.roundHistory ? patch.roundHistory.slice() : (m.roundHistory || []).slice(),
      period: patch.period ? { ...patch.period } : (m.period ? { ...m.period } : { on: false, start: "", cycle: 28, len: 5, symptoms: [] }),
      /* 다른 항목을 저장할 때도 결제 이력이 지워지지 않도록 항상 함께 보낸다 */
      registrations: patch.registrations ? patch.registrations.map(rowToRegistration).filter(Boolean) : (m.registrations || []).slice(),
      unitPrice: patch.unitPrice !== undefined ? (Number(patch.unitPrice) || 0) : (Number(m.unitPrice) || 0)
    };
    await this._writeExtras(id, next);
    Object.assign(m, next);
    return m;
  },

  /* 한 회차(수업)의 목표·통증 상태를 남긴다. 같은 회차를 다시 저장하면 생신한다. */
  async saveRound(id, entry = {}) {
    const m = this.get(id);
    if (!m) throw new Error("회원을 찾을 수 없습니다");
    const round = entry.round === null || entry.round === undefined || entry.round === "" ? null : Number(entry.round);
    const date = entry.date || todayISO();
    const painParts = Array.isArray(entry.painParts) ? entry.painParts.slice() : (m.painParts || []).slice();
    const painMemo = entry.painMemo ?? m.painMemo ?? "";
    const goalNote = entry.goalNote ?? "";
    const goalDone = !!entry.goalDone;
    const intensity = entry.intensity === null || entry.intensity === undefined || entry.intensity === "" ? null : Number(entry.intensity);
    const keep = (m.roundHistory || []).filter((h) => !(round !== null ? h.round === round : h.round === null && h.date === date));
    keep.push({ round, date, painParts, painMemo, intensity, goalNote, goalDone });
    keep.sort(roundSort);
    return this.saveExtras(id, {
      roundHistory: keep.slice(-80),
      painParts, painMemo,
      painUpdated: `${date}T00:00:00`
    });
  },

  async deleteRound(id, round, date) {
    const m = this.get(id);
    if (!m) return null;
    const keep = (m.roundHistory || []).filter((h) => !(round !== null && round !== undefined ? h.round === Number(round) : h.round === null && h.date === date));
    return this.saveExtras(id, { roundHistory: keep });
  },

  /* 회차별 변화 — 직전 회차 대비 호전/해소/유지/악화 */
  painTrend(history, index) {
    const h = history[index];
    if (!h) return null;
    const prev = history[index - 1];
    const now = new Set(h.painParts || []);
    if (!prev) return now.size ? { key: "start", label: "기록 시작" } : { key: "none", label: "특이 없음" };
    const before = new Set(prev.painParts || []);
    const added = [...now].filter((x) => !before.has(x));
    const gone = [...before].filter((x) => !now.has(x));
    if (!now.size && before.size) return { key: "clear", label: "해소" };
    if (added.length && gone.length) return { key: "mix", label: `신규 ${added.length}·호전 ${gone.length}` };
    if (added.length) return { key: "worse", label: `신규 ${added.length}` };
    if (gone.length) return { key: "better", label: `호전 ${gone.length}` };
    return now.size ? { key: "same", label: "유지" } : { key: "none", label: "특이 없음" };
  },

  /* ---- 💳 재등록 · 결제 이력 ---- */
  registrations(memberOrId) {
    const m = typeof memberOrId === "string" ? this.get(memberOrId) : memberOrId;
    return [...(m?.registrations || [])].sort(registrationSort);
  },

  /* 한 회원의 결제 요약 — 잔여 세션·진행 회차·누적 결제·재등록 횟수 */
  payInfo(memberOrId) {
    const m = typeof memberOrId === "string" ? this.get(memberOrId) : memberOrId;
    const regs = this.registrations(m);
    const total = Number(m?.roundsTotal) || 0;
    const done = Number(m?.roundsDone) || 0;
    const totalPaid = regs.reduce((a, r) => a + (Number(r.amount) || 0), 0);
    const renewCount = regs.filter((r) => r.kind === "재등록").length;
    const last = regs.find((r) => r.date);
    return {
      total, done, remain: Math.max(0, total - done), donePct: total ? Math.min(100, Math.round((done / total) * 100)) : 0,
      count: regs.length, renewCount, totalPaid,
      lastDate: last?.date || "", lastAmount: last?.amount || 0,
      unitPrice: Number(m?.unitPrice) || 0
    };
  },

  /* 여러 회원 합계 — 홈 `재등록` 탭 요약 카드
   *  · 총결제금액: 공유 회차권은 절반씩 나눠 들어 있어 그대로 더하면 원래 금액이 된다.
   *  · 재등록 건수: 같은 공유 행(share)은 한 번만 센다. */
  paymentStats(members) {
    const list = members || this.members();
    let totalPaid = 0, totalRemain = 0, renewCount = 0, withPay = 0;
    const seen = new Set();
    list.forEach((m) => {
      const info = this.payInfo(m);
      totalPaid += info.totalPaid;
      totalRemain += info.remain;
      if (info.count) withPay += 1;
      (m.registrations || []).forEach((r) => {
        if (r.kind !== "재등록") return;
        const key = r.share ? `share:${r.share}:${r.id}` : `m:${m.id}:${r.id}`;
        if (seen.has(key)) return;
        seen.add(key);
        renewCount += 1;
      });
    });
    return { totalPaid, totalRemain, renewCount, members: list.length, withPay };
  },

  async saveRegistrations(id, registrations) {
    const m = this.get(id);
    if (!m) throw new Error("회원을 찾을 수 없습니다");
    const clean = (registrations || []).map(rowToRegistration).filter(Boolean);
    await this.saveExtras(id, { registrations: clean });
    return clean;
  },

  /* 결제 한 건 추가. addToRounds면 총 회차(rounds_total)도 함께 늘린다. */
  async addRegistration(id, entry = {}) {
    const m = this.get(id);
    if (!m) throw new Error("회원을 찾을 수 없습니다");
    const reg = rowToRegistration({
      ...entry,
      id: entry.id || uid("rg"),
      date: entry.date || todayISO()
    });
    if (!reg) throw new Error("내용을 확인해 주세요");
    const next = [...(m.registrations || []), reg];
    await this.saveRegistrations(id, next);
    if (entry.addToRounds) {
      await this.updateMember(id, { roundsTotal: (Number(m.roundsTotal) || 0) + (Number(reg.sessions) || 0) });
    }
    return reg;
  },

  /* 결제 한 건 수정. addToRounds면 회차 차이만큼 총 회차를 맞춘다. */
  async updateRegistration(id, regId, entry = {}) {
    const m = this.get(id);
    if (!m) throw new Error("회원을 찾을 수 없습니다");
    const prev = (m.registrations || []).find((r) => r.id === regId);
    if (!prev) throw new Error("결제 이력을 찾을 수 없습니다");
    const reg = rowToRegistration({ ...prev, ...entry, id: regId });
    const next = (m.registrations || []).map((r) => (r.id === regId ? reg : r));
    await this.saveRegistrations(id, next);
    if (entry.addToRounds) {
      const diff = (Number(reg.sessions) || 0) - (Number(prev.sessions) || 0);
      if (diff) await this.updateMember(id, { roundsTotal: Math.max(0, (Number(m.roundsTotal) || 0) + diff) });
    }
    return reg;
  },

  async deleteRegistration(id, regId, { removeFromRounds = false } = {}) {
    const m = this.get(id);
    if (!m) throw new Error("회원을 찾을 수 없습니다");
    const prev = (m.registrations || []).find((r) => r.id === regId);
    if (!prev) return null;
    await this.saveRegistrations(id, (m.registrations || []).filter((r) => r.id !== regId));
    if (removeFromRounds && Number(prev.sessions)) {
      await this.updateMember(id, { roundsTotal: Math.max(0, (Number(m.roundsTotal) || 0) - Number(prev.sessions)) });
    }
    return prev;
  },

  /* ---- 날짜별 회원 특이사항 ---- */
  notes() { return (this.db?.notes?.items || []).slice(); },

  notesForDate(date) {
    const d = date || todayISO();
    return this.notes()
      .filter((n) => n.date === d)
      .sort((a, b) => Number(a.done) - Number(b.done) || String(a.content).localeCompare(String(b.content), "ko"));
  },

  notesForMember(memberId) {
    return this.notes().filter((n) => n.memberId === memberId).sort((a, b) => String(a.date).localeCompare(String(b.date)));
  },

  upcomingNotes(days = 21) {
    const t = todayISO();
    const end = new Date(t + "T00:00:00"); end.setDate(end.getDate() + days);
    const endISO = end.toISOString().slice(0, 10);
    return this.notes()
      .filter((n) => n.date > t && n.date <= endISO)
      .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  },

  async saveNotes(items) {
    const payload = { updated_at: new Date().toISOString(), items };
    if (this.mode === "cloud") {
      await this.cloudCall("trainer_setting", { p_key: "member_notes", p_value: payload }, "특이사항 저장");
    }
    this.db.notes = rowToNotes(payload);
    this.saveLocal();
    return this.db.notes;
  },

  _notesWire(items) {
    return items.map((n) => ({
      id: n.id, date: n.date, member_id: n.memberId || "", member_name: n.memberName || "",
      content: n.content, done: !!n.done
    }));
  },

  async addNote({ date, memberId = "", memberName = "", content }) {
    const note = {
      id: "nt_" + Math.random().toString(36).slice(2, 10),
      date: date || todayISO(), memberId, memberName: memberName || this.get(memberId)?.name || "",
      content: String(content || "").trim(), done: false
    };
    if (!note.content) throw new Error("내용을 입력하세요");
    return this.saveNotes(this._notesWire([...this.notes(), note]));
  },

  async updateNote(id, patch) {
    const items = this.notes().map((n) => (n.id === id ? { ...n, ...patch } : n));
    return this.saveNotes(this._notesWire(items));
  },

  async toggleNoteDone(id) {
    const cur = this.notes().find((n) => n.id === id);
    if (!cur) return null;
    return this.updateNote(id, { done: !cur.done });
  },

  async deleteNote(id) {
    return this.saveNotes(this._notesWire(this.notes().filter((n) => n.id !== id)));
  },

  /* ---- 오늘 수업(캘린더 스케줄) ---- */
  scheduleItems(date) {
    const d = date || todayISO();
    const items = this.db?.schedule?.items || [];
    return items.filter((it) => it.date === d).sort((a, b) => String(a.time).localeCompare(String(b.time)));
  },

  async saveSchedule(items) {
    const payload = { updated_at: new Date().toISOString(), items };
    if (this.mode === "cloud") {
      await this.cloudCall("trainer_setting", { p_key: "today_schedule", p_value: payload }, "오늘 수업 저장");
    }
    this.db.schedule = rowToSchedule(payload);
    this.saveLocal();
    return this.db.schedule;
  },

  async toggleScheduleDone(date, time, memberId) {
    const all = (this.db?.schedule?.items || []).map((it) => {
      const same = it.date === date && it.time === time && String(it.memberId || "") === String(memberId || "");
      return same ? { ...it, done: !it.done } : it;
    });
    if (!all.length) return null;
    const items = all.map((it) => ({
      date: it.date, time: it.time, member_id: it.memberId, name: it.name,
      focus: it.focus, rounds: it.rounds, done: !!it.done
    }));
    return this.saveSchedule(items);
  },

  /* ---- 공유 회차권(부부·가족) ---- */
  sharedPartners(member) {
    const g = member?.sharedGroup;
    if (!g) return [];
    return this.allMembers().filter((x) => x.id !== member.id && x.sharedGroup === g);
  },

  async setSharedGroup(id, partnerId) {
    const m = this.get(id), p = this.get(partnerId);
    if (!m || !p || id === partnerId) throw new Error("공유할 회원을 선택해 주세요");
    if (this.mode === "cloud") {
      const res = await this.cloudCall("trainer_set_shared_group", { p_id: id, p_partner: partnerId }, "공유 회차권 연동");
      await this.cloudLoad(Pin.get());
      return res;
    }
    const g = p.sharedGroup || m.sharedGroup || ("sg_" + Math.random().toString(36).slice(2, 10));
    const base = [m, p].sort((a, b) => (Number(b.roundsDone) || 0) - (Number(a.roundsDone) || 0))[0];
    const done = Number(base.roundsDone) || 0;
    const total = Number(base.roundsTotal) || 0;
    [m, p].forEach((x) => {
      x.sharedGroup = g;
      x.roundsDone = done;
      if (total) x.roundsTotal = total;
    });
    this.saveLocal();
    return { ok: true, group: g };
  },

  async clearSharedGroup(id) {
    const m = this.get(id);
    if (!m) return;
    if (this.mode === "cloud") {
      await this.cloudCall("trainer_clear_shared_group", { p_id: id }, "공유 회차권 해제");
      await this.cloudLoad(Pin.get());
      return;
    }
    const g = m.sharedGroup;
    m.sharedGroup = "";
    if (g) {
      const left = this.allMembers().filter((x) => x.id !== id && x.sharedGroup === g);
      if (left.length <= 1) left.forEach((x) => { x.sharedGroup = ""; });
    }
    this.saveLocal();
  },

  async deleteMember(id) {
    const i = this.db.members.findIndex((m) => m.id === id);
    if (i < 0) return;
    const [m] = this.db.members.splice(i, 1);
    if (this.mode === "cloud") await this.cloudCall("trainer_delete_member", { p_id: id }, "회원 삭제");
    // 회원을 지우면 목표·통증 기록도 함께 정리한다
    const members = { ...(this.db.extras?.members || {}) };
    if (members[id]) {
      delete members[id];
      try { await this._writeExtrasMap(members, "목표·통증 정리"); } catch { /* 지우기는 이미 끝났다 */ }
    }
    this.saveLocal();
    return m;
  },
  restoreMember(m) { this.db.members.push(m); this.saveLocal(); },

  /* ---- body logs ---- */
  /* log.replace === true : 수정 화면에서 저장. 넘어온 사진·메모·피드백을 그대로 덮어쓴다
     (사진을 지우거나 바꾸는 수정이 예전 사진에 덮여 되살아나지 않도록).
     replace 없이 날짜가 겹치는 저장(빠른 기록·회원 링크 업로드)은 예전처럼 사진을 합친다. */
  async saveBodyLog(memberId, log) {
    const m = this.get(memberId);
    if (!m) throw new Error("회원을 찾을 수 없습니다");
    const replace = log.replace === true;
    const item = {
      id: log.id || uid("b"), date: log.date || todayISO(),
      weight: numOrNull(log.weight), smm: numOrNull(log.smm), fatPct: numOrNull(log.fatPct),
      fatKg: numOrNull(log.fatKg), bmi: numOrNull(log.bmi), visceral: numOrNull(log.visceral),
      memo: log.memo || "", feedback: log.feedback || "", photos: log.photos || {}
    };
    const idx = m.bodyLogs.findIndex((b) => b.id === item.id || (item.date && String(b.date) === String(item.date)));
    if (idx >= 0) {
      const prev = m.bodyLogs[idx];
      item.id = prev.id;
      if (replace) {
        item.photos = { ...(log.photos || {}) };
        item.memo = log.memo || "";
        item.feedback = log.feedback || "";
      } else {
        item.photos = mergePhotos(prev.photos, item.photos);
        if (!item.memo) item.memo = prev.memo;
        if (!item.feedback) item.feedback = prev.feedback;
      }
      m.bodyLogs[idx] = item;
    } else m.bodyLogs.push(item);
    m.bodyLogs.sort((a, b) => String(a.date).localeCompare(String(b.date)));

    if (this.mode === "cloud") {
      const res = await this.cloudCall("trainer_save_body_log", {
        p_member_id: memberId,
        p_log: {
          id: item.id, log_date: item.date, weight: item.weight, smm: item.smm,
          fat_pct: item.fatPct, fat_kg: item.fatKg, bmi: item.bmi, visceral: item.visceral,
          memo: item.memo, feedback: item.feedback, photos: item.photos
        }
      }, "몸 기록 저장");
      if (res.log?.id) item.id = res.log.id;
    }
    this.saveLocal();
    return item;
  },

  async deleteBodyLog(memberId, logId) {
    const m = this.get(memberId);
    if (!m) return null;
    const i = m.bodyLogs.findIndex((b) => b.id === logId);
    if (i < 0) return null;
    const [removed] = m.bodyLogs.splice(i, 1);
    if (this.mode === "cloud") await this.cloudCall("trainer_delete_body_log", { p_id: logId }, "몸 기록 삭제");
    this.saveLocal();
    return removed;
  },
  restoreBodyLog(memberId, log) {
    const m = this.get(memberId); if (!m) return;
    m.bodyLogs.push(log);
    m.bodyLogs.sort((a, b) => String(a.date).localeCompare(String(b.date)));
    this.saveLocal();
  },

  /* ---- sessions ---- */
  async saveSession(memberId, session) {
    const m = this.get(memberId);
    if (!m) throw new Error("회원을 찾을 수 없습니다");
    const item = {
      id: session.id || uid("s"), date: session.date || todayISO(),
      routineName: session.routineName || "",
      rounds: session.rounds === "" || session.rounds == null ? null : Number(session.rounds),
      exercises: session.exercises || [],
      volume: Number.isFinite(Number(session.volume)) ? Number(session.volume) : null,
      prevVolume: Number.isFinite(Number(session.prevVolume)) ? Number(session.prevVolume) : null,
      memo: session.memo || "", createdAt: new Date().toISOString()
    };
    const i = m.sessions.findIndex((s) => s.id === item.id);
    if (i >= 0) m.sessions[i] = { ...m.sessions[i], ...item };
    else m.sessions.push(item);
    m.sessions.sort((a, b) => String(a.date).localeCompare(String(b.date)));

    if (this.mode === "cloud") {
      const res = await this.cloudCall("trainer_save_session", {
        p_member_id: memberId,
        p_session: {
          id: item.id, session_date: item.date, routine_name: item.routineName,
          rounds: item.rounds, exercises: item.exercises, volume: item.volume,
          prev_volume: item.prevVolume, memo: item.memo
        }
      }, "수업 기록 저장");
      if (res.session?.id) item.id = res.session.id;
    }
    this.saveLocal();
    // 🎯🩺 이번 회차의 목표·통증 상태를 스냅샷으로 남긴다(실패해도 수업 저장은 유지)
    try {
      await this.saveRound(memberId, {
        round: item.rounds,
        date: item.date,
        painParts: session.check?.painParts,
        painMemo: session.check?.painMemo,
        goalNote: session.check?.goalNote,
        goalDone: session.check?.goalDone,
        intensity: session.check?.intensity
      });
    } catch (e) { console.warn("회차 목표·통증 스냅샷 저장 실패", e); }
    return item;
  },

  async deleteSession(memberId, sessionId) {
    const m = this.get(memberId);
    if (!m) return null;
    const i = m.sessions.findIndex((s) => s.id === sessionId);
    if (i < 0) return null;
    const [removed] = m.sessions.splice(i, 1);
    if (this.mode === "cloud") await this.cloudCall("trainer_delete_session", { p_id: sessionId }, "수업 기록 삭제");
    this.saveLocal();
    return removed;
  },

  /* ---- routines ---- */
  async saveRoutine(memberId, routine) {
    const m = this.get(memberId);
    if (!m) throw new Error("회원을 찾을 수 없습니다");
    const item = {
      id: routine.id || uid("r"), name: routine.name || "새 루틴",
      exercises: (routine.exercises || []).map((e) => ({
        name: e.name, part: e.part || "하체", goal: e.goal || "",
        sets: Number(e.sets) || 3, rest: Number(e.rest) || 90, rir: e.rir ?? "2"
      }))
    };
    const i = m.routines.findIndex((r) => r.id === item.id);
    if (i >= 0) m.routines[i] = item; else m.routines.push(item);
    if (this.mode === "cloud") {
      const res = await this.cloudCall("trainer_save_routine", {
        p_member_id: memberId,
        p_routine: { id: item.id, name: item.name, exercises: item.exercises }
      }, "루틴 저장");
      if (res.routine?.id) item.id = res.routine.id;
    }
    this.saveLocal();
    return item;
  },

  async deleteRoutine(memberId, routineId) {
    const m = this.get(memberId);
    if (!m) return null;
    const i = m.routines.findIndex((r) => r.id === routineId);
    if (i < 0) return null;
    const [removed] = m.routines.splice(i, 1);
    if (this.mode === "cloud") await this.cloudCall("trainer_delete_routine", { p_id: routineId }, "루틴 삭제");
    this.saveLocal();
    return removed;
  },

  async changePin(oldPin, newPin) {
    const c = await client();
    const { data, error } = await c.rpc("trainer_set_pin", { p_old: String(oldPin), p_new: String(newPin) });
    if (error) throw friendly(error, "PIN 변경");
    return !!data?.ok;
  },

  /* ---- photos ---- */
  async uploadPhoto(dataUrl, member) {
    if (this.mode !== "cloud") return dataUrl;
    const c = await client();
    const blob = await (await fetch(dataUrl)).blob();
    const ext = blob.type.includes("png") ? "png" : "jpg";
    const folder = String(member?.shareCode || "misc").toUpperCase();
    const path = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`;
    const { error } = await c.storage.from("member-photos").upload(path, blob, { contentType: blob.type, upsert: false });
    if (error) throw friendly(error, "사진 업로드");
    return c.storage.from("member-photos").getPublicUrl(path).data.publicUrl;
  },

  /* ---- 실시간에 가까운 동기화(15초 폴링 + 화면 복귀 시) ---- */
  startSync(onChange) {
    if (this.mode !== "cloud") {
      const h = (e) => { if (e.key === LS_DB) { this.db = readJSON(LS_DB, this.db); onChange(); } };
      window.addEventListener("storage", h);
      return () => window.removeEventListener("storage", h);
    }
    let busy = false;
    const tick = async () => {
      if (document.hidden || busy) return;
      busy = true;
      const sig = () => canon({
        members: this.db?.members || [], schedule: this.db?.schedule || {},
        notes: this.db?.notes || {}, extras: this.db?.extras || {}
      });
      const before = sig();
      try {
        await this.cloudLoad(Pin.get());
        if (JSON.stringify(sig()) !== JSON.stringify(before)) onChange();
      } catch {}
      busy = false;
    };
    const iv = setInterval(tick, 15000);
    const vis = () => { if (!document.hidden) tick(); };
    document.addEventListener("visibilitychange", vis);
    return () => { clearInterval(iv); document.removeEventListener("visibilitychange", vis); };
  },

  /* ---- member portal ---- */
  async portalLoad(code) {
    const up = String(code).toUpperCase();
    if (this.mode === "cloud" || (Cloud.configured && this.mode !== "local")) {
      const c = await client();
      const { data, error } = await c.rpc("member_view", { p_code: up });
      if (error) throw friendly(error, "회원 화면 불러오기");
      if (!data || !data.member) return null;
      const m = rowToMember(data.member);
      m.bodyLogs = (data.body_logs || []).map(rowToLog);
      m.sessions = (data.sessions || []).map(rowToSession);
      return m;
    }
    const m = this.byCode(up);
    return m ? clone(m) : null;
  },

  async portalSaveBody(code, payload) {
    const up = String(code).toUpperCase();
    if (this.mode === "cloud" || (Cloud.configured && this.mode !== "local")) {
      const c = await client();
      const photos = payload.photos || {};
      for (const f of payload.photoFiles || []) {
        const blob = await (await fetch(f.dataUrl)).blob();
        const ext = blob.type.includes("png") ? "png" : "jpg";
        const path = `${up}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}.${ext}`;
        const { error } = await c.storage.from("member-photos").upload(path, blob, { contentType: blob.type });
        if (error) throw friendly(error, "사진 업로드");
        const url = c.storage.from("member-photos").getPublicUrl(path).data.publicUrl;
        photos[f.kind || "body"] = [...(photos[f.kind || "body"] || []), url];
      }
      const { data, error } = await c.rpc("member_save_body_log", {
        p_code: up,
        p_payload: { log_date: payload.date || todayISO(), weight: payload.weight ?? null, memo: payload.memo || "", photos }
      });
      if (error) throw friendly(error, "기록 저장");
      if (data && data.ok === false) throw new Error("공유 코드가 만료되었습니다. 트레이너에게 새 링크를 요청하세요.");
      return data;
    }
    const m = this.byCode(up);
    if (!m) throw new Error("회원을 찾을 수 없습니다");
    const photos = payload.photos || {};
    (payload.photoFiles || []).forEach((f) => {
      const k = f.kind || "body";
      photos[k] = [...(photos[k] || []), f.dataUrl];
    });
    await this.saveBodyLog(m.id, { date: payload.date, weight: payload.weight, memo: payload.memo, photos });
    return { ok: true };
  },

  /* ---- 시드(로컬 → 클라우드) ---- */
  localBackup() { return readJSON("ptlog_precloud_v1", null); },

  /** 이 기기의 회원·기록을 클라우드로 올린다(공유 코드 기준으로 중복 건너뜀). */
  async seedCloud() {
    if (this.mode !== "cloud") throw new Error("먼저 클라우드에 연결해 주세요");
    const backup = this.localBackup();
    const merged = new Map();
    [...(backup?.members || []), ...(this.db?.members || [])].forEach((m) => merged.set(String(m.shareCode).toUpperCase(), m));
    const source = [...merged.values()];
    if (!source.length) throw new Error("올릴 기록이 없습니다. [백업 파일 불러오기]로 시드 JSON을 먼저 넣어 주세요.");

    for (const m of source) {
      const existing = this.byCode(m.shareCode);
      let id = existing?.id;
      if (!id) {
        const res = await this.cloudCall("trainer_save_member", {
          p_member: {
            name: m.name, tag: m.tag || "", goal: m.goal || "",
            rounds_total: m.roundsTotal ?? 30, rounds_done: m.roundsDone ?? 0,
            share_code: m.shareCode, note: m.note || "",
            shared_group: m.sharedGroup || ""
          }
        }, `${m.name} 추가`);
        id = res.member?.id;
      }
      if (!id) continue;
      for (const log of m.bodyLogs || []) {
        await this.cloudCall("trainer_save_body_log", {
          p_member_id: id,
          p_log: {
            log_date: log.date, weight: log.weight ?? null, smm: log.smm ?? null,
            fat_pct: log.fatPct ?? null, fat_kg: log.fatKg ?? null,
            memo: log.memo || "", feedback: log.feedback || "", photos: log.photos || {}
          }
        }, `${m.name} 몸 기록`);
      }
      for (const s2 of m.sessions || []) {
        await this.cloudCall("trainer_save_session", {
          p_member_id: id,
          p_session: {
            session_date: s2.date, routine_name: s2.routineName || "",
            rounds: s2.rounds ?? null, exercises: s2.exercises || [],
            volume: s2.volume ?? null, prev_volume: s2.prevVolume ?? null, memo: s2.memo || ""
          }
        }, `${m.name} 수업 기록`);
      }
      for (const r of m.routines || []) {
        await this.cloudCall("trainer_save_routine", {
          p_member_id: id, p_routine: { name: r.name, exercises: r.exercises || [] }
        }, `${m.name} 루틴`);
      }
    }
    await this.cloudLoad(Pin.get());
    return source.length;
  },

  exportJSON() { return JSON.stringify(this.db, null, 2); },
  importJSON(text) {
    const parsed = JSON.parse(text);
    if (!parsed || !Array.isArray(parsed.members)) throw new Error("형식이 맞지 않습니다");
    this.db = {
      version: 1, members: parsed.members.map(defaultMemberFields),
      schedule: rowToSchedule(parsed.schedule || null),
      notes: rowToNotes(parsed.notes || null),
      trainer: parsed.trainer || {}
    };
    this.saveLocal();
  }
};

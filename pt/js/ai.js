/* ai.js — 🤖 AI 비서 (트레이너 전용)
 *  · 현재 앱에 로드된 오늘 수업·특이사항·회원 요약·선택 회원 기록을 컨텍스트로 보낸다.
 *  · 서버(Supabase Edge Function pt-ai-assistant)가 PIN을 확인하고 Gemini를 호출한다.
 *  · API 키는 브라우저에 없다(Edge Function Secret).
 */
import { esc, toast, todayISO, fmtDate, fmtNum, fmt1 } from "./util.js?v=174";
import { Store, Cloud, Pin } from "./store.js?v=174";
import { Workout } from "./workout.js?v=174";
import { topBar } from "./ui.js?v=174";
import { renewalInfo, renewalLabel } from "./renewal.js?v=174";
import { painLabels } from "./bodymap.js?v=174";
import { periodInfo, symptomLabels } from "./period.js?v=174";

function goalPainBrief(m) {
  return {
    goal_weight: m.goalWeight ? String(m.goalWeight).slice(0, 8) : "",
    goal_due: m.goalDue || "",
    goal_memo: clip(m.goalMemo, 80),
    pain: (m.painParts || []).length
      ? { parts: painLabels(m.painParts), memo: clip(m.painMemo, 80) }
      : null,
    period: (() => {
      const pi = periodInfo(m);
      if (!pi) return null;
      return {
        phase: pi.phase.label, day: pi.day, cycle: pi.cycle,
        guide: pi.phase.move, symptoms: symptomLabels(pi.symptoms),
        next_start: pi.nextStart
      };
    })()
  };
}
import { WEIGHT_CHIP, isWeightChip, weightDietContext, latestWeightDate, cacheGet as weightCacheGet, askWeightFeedback } from "./weight-ai.js?v=174";

/* 대화 저장 키 — 전체 AI 탭과 회원별 AI 탭을 분리한다 */
const SS_GLOBAL = "ptlog_ai_chat_global";
const SS_LEGACY = "ptlog_ai_chat_v1"; // v1.3 이전 전체 탭 키(이어받기용)
const ssMember = (id) => `ptlog_ai_chat_member_${id}`;
const KEEP = 40;

const CHIPS = [
  WEIGHT_CHIP,
  "오늘 남은 수업이랑 특이사항 정리해줘",
  "이 회원 다음 루틴 추천해줘",
  "체중·인바디 변화 분석해줘",
  "재등록 임박 회원 정리해줘",
];

/* 회원 상세 안 🤖 AI 탭 전용 — 그 회원 중심 질문 */
const MEMBER_CHIPS = [
  WEIGHT_CHIP,
  "다음 루틴 추천해줘",
  "체중·인바디 변화 요약해줘",
  "최근 수업·볼륨 정리해줘",
  "특이사항으로 남길 점 제안해줘",
];

const RENEWAL_POLICY = "재등록 임박 = 총 회차(rounds_total)의 잔여가 30% 이하(remain/total ≤ 0.30). 10회권 3회·30회권 9회·50회권 15회·100회권 30회 이하. 잔여 0(완료)도 재등록 대상이며 '완료'로 구분. rounds_total이 0이면 제외.";

function loadChat(key) {
  try {
    let raw = sessionStorage.getItem(key);
    if (!raw && key === SS_GLOBAL) raw = sessionStorage.getItem(SS_LEGACY);
    const j = raw ? JSON.parse(raw) : null;
    if (j && Array.isArray(j.messages)) return j;
  } catch { /* ignore */ }
  return { messages: [] };
}
function saveChat(key, chat) {
  if (chat.messages.length > KEEP) chat.messages = chat.messages.slice(-KEEP);
  try { sessionStorage.setItem(key, JSON.stringify(chat)); } catch { /* ignore */ }
}
const clip = (s, n) => String(s || "").replace(/\s+/g, " ").trim().slice(0, n);

function plusDays(iso, n) {
  const d = new Date(iso + "T00:00:00");
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
}

/* ---------------- 컨텍스트 ---------------- */
function memberBrief(m) {
  const logs = [...(m.bodyLogs || [])].sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const wl = logs.filter((l) => l.weight != null);
  const first = wl[0], last = wl[wl.length - 1];
  const sessions = [...(m.sessions || [])].sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const lastS = sessions[sessions.length - 1];
  const total = Number(m.roundsTotal) || 0, done = Number(m.roundsDone) || 0;
  const rn = renewalInfo(m);
  return {
    name: m.name,
    tag: m.tag || "",
    goal: clip(m.goal, 60),
    ...goalPainBrief(m),
    rounds: total ? `${done}/${total}` : `${done}`,
    remain: total ? total - done : null,
    renewal: rn.total ? { due: rn.due, label: renewalLabel(rn), remain: rn.remain, remain_pct: rn.remainPct, expired: rn.expired } : null,
    shared_with: Store.sharedPartners(m).map((p) => p.name),
    last_session: lastS ? { date: lastS.date, focus: Workout.focus(lastS.exercises), rounds: lastS.rounds ?? null } : null,
    weight: last ? {
      latest: last.weight,
      latest_date: last.date,
      first: first ? first.weight : null,
      delta: first && last !== first ? Math.round((last.weight - first.weight) * 10) / 10 : null,
    } : null,
    records: { body_logs: logs.length, sessions: sessions.length },
  };
}

function memberDetail(m) {
  const logs = [...(m.bodyLogs || [])].sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const sessions = [...(m.sessions || [])].sort((a, b) => String(a.date).localeCompare(String(b.date)));
  return {
    name: m.name,
    tag: m.tag || "",
    goal: m.goal || "",
    ...goalPainBrief(m),
    pain_history: (m.roundHistory || []).slice(-6).map((h) => ({
      round: h.round, date: h.date, pain: painLabels(h.painParts || []), goal_note: clip(h.goalNote, 60), goal_done: !!h.goalDone
    })),
    note: clip(m.note, 200),
    rounds_done: Number(m.roundsDone) || 0,
    rounds_total: Number(m.roundsTotal) || 0,
    renewal: renewalInfo(m).total ? {
      due: renewalInfo(m).due, label: renewalLabel(renewalInfo(m)),
      remain: renewalInfo(m).remain, remain_pct: renewalInfo(m).remainPct, expired: renewalInfo(m).expired,
    } : null,
    shared_with: Store.sharedPartners(m).map((p) => p.name),
    notes: Store.notes().filter((n) => n.memberId === m.id).slice(-8).map((n) => ({ date: n.date, content: n.content, done: !!n.done })),
    body_logs: logs.slice(-14).map((l) => ({
      date: l.date,
      weight: l.weight, smm: l.smm, fat_pct: l.fatPct, fat_kg: l.fatKg, bmi: l.bmi,
      memo: clip(l.memo, 100), feedback: clip(l.feedback, 160),
    })),
    sessions: sessions.slice(-10).map((s) => ({
      date: s.date,
      rounds: s.rounds ?? null,
      focus: Workout.focus(s.exercises),
      volume: s.volume ?? null,
      memo: clip(s.memo, 120),
      exercises: (s.exercises || []).map((e) => ({
        name: e.name,
        sets: (e.sets || []).filter((x) => x && (x.done || x.w || x.r))
          .map((x) => `${x.w || "-"}kg×${x.r || "-"}`).join(" / "),
      })),
    })),
    routines: (m.routines || []).map((r) => ({
      name: r.name,
      exercises: (r.exercises || []).map((e) => `${e.name} ${e.sets}세트 휴식${e.rest}초 RIR${e.rir}`),
    })),
  };
}

export function buildContext(member) {
  const today = todayISO();
  const until = plusDays(today, 7);
  const scheduleAt = (iso) => Store.scheduleItems(iso).map((it) => {
    const m = it.memberId ? Store.get(it.memberId) : null;
    return {
      date: it.date, time: it.time,
      member: m?.name || it.name || "",
      tag: m?.tag || "",
      focus: it.focus || "",
      calendar_rounds: it.rounds ?? null,
      done: !!it.done,
      rounds: m ? `${Number(m.roundsDone) || 0}/${Number(m.roundsTotal) || 0}` : "",
    };
  });
  const notes = Store.notes()
    .filter((n) => n.date >= today && n.date <= until)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)))
    .map((n) => ({ date: n.date, member: n.memberName || "", content: n.content, done: !!n.done }));
  const upcoming = [];
  for (let i = 1; i <= 7; i++) {
    const iso = plusDays(today, i);
    const items = scheduleAt(iso);
    if (items.length) upcoming.push(...items);
  }
  return {
    today,
    weekday: ["일", "월", "화", "수", "목", "금", "토"][new Date(today + "T00:00:00").getDay()],
    trainer: Store.db?.trainer || {},
    renewal_policy: RENEWAL_POLICY,
    focus_member: member?.name || null,
    renewal_due_count: Store.members().filter((m) => renewalInfo(m).due).length,
    renewal_due_members: Store.members().filter((m) => renewalInfo(m).due).map((m) => {
      const i = renewalInfo(m);
      return {
        name: m.name, tag: m.tag || "", rounds: `${i.done}/${i.total}`,
        label: renewalLabel(i), shared_with: Store.sharedPartners(m).map((p) => p.name),
      };
    }),
    today_schedule: scheduleAt(today),
    upcoming_schedule: upcoming.slice(0, 30),
    notes,
    members: Store.members().map(memberBrief),
    selected_member: member ? memberDetail(member) : null,
  };
}

/* ---------------- 화면 ---------------- */
function bubble(m, locked) {
  const me = m.role === "user";
  const text = esc(m.text || "").replace(/\n/g, "<br>");
  const acts = (m.actions || []).map((a, i) => {
    const payload = encodeURIComponent(JSON.stringify(a));
    return `<button class="ai-act" data-ai-note="${payload}">＋ 특이사항에 추가<span class="ai-act-t">${esc(clip(a.content, 40))}</span></button>`;
  }).join("");
  return `<div class="ai-msg ${me ? "me" : "ai"}${m.error ? " err" : ""}">
    ${me ? "" : `<div class="ai-ava">🤖</div>`}
    <div class="ai-col">
      <div class="ai-bubble">${text}</div>
      ${acts ? `<div class="ai-acts"><div class="ai-acts-hint">버튼을 눌러야 저장됩니다</div>${acts}</div>` : ""}
      ${!me && m.model ? `<div class="ai-meta">${esc(m.model)}</div>` : ""}
    </div>
  </div>`;
}

function messagesHtml(chat, typing, locked) {
  if (!chat.messages.length && !typing) {
    return `<div class="ai-empty">
      <div class="ai-empty-em">🤖</div>
      <div class="ai-empty-t">${locked ? `${esc(locked.name)} 회원 전용 AI` : "무엇이든 물어보세요"}</div>
      <div class="ai-empty-d">${locked ? "이 회원의 몸 기록·수업·루틴·특이사항을 함께 읽고 답합니다." : "오늘 수업·특이사항·회원 기록을 함께 읽고 답합니다."}<br>아래 빠른 질문을 눌러도 됩니다.</div>
    </div>`;
  }
  return chat.messages.map((m) => bubble(m, locked)).join("") +
    (typing ? `<div class="ai-msg ai"><div class="ai-ava">🤖</div><div class="ai-col"><div class="ai-bubble typing"><i></i><i></i><i></i></div></div></div>` : "");
}

function errorText(data, status) {
  const code = data?.error || "";
  if (status === 401 || code === "bad_pin") return "PIN이 맞지 않습니다. 앱을 다시 열어 주세요.";
  if (code === "missing_gemini_key") return "서버에 Gemini 키가 없습니다. (관리자 설정 필요)";
  if (/gemini_429/.test(code)) return "무료 사용량이 잠시 찼습니다. 1분 뒤 다시 시도해 주세요.";
  if (/gemini_503/.test(code)) return "Gemini가 잠시 혼잡합니다. 다시 시도해 주세요.";
  if (code === "gemini_failed") return "Gemini 응답을 받지 못했습니다. 잠시 후 다시 시도해 주세요.";
  return `요청 실패${status ? ` (${status})` : ""}: ${data?.detail || data?.error || "알 수 없는 오류"}`;
}

export function renderAI(selId, opts = {}) {
  const locked = opts.member || null;
  const embed = !!opts.embed || !!locked;
  const chat = loadChat(locked ? ssMember(locked.id) : SS_GLOBAL);
  const members = Store.members();
  const sel = selId ? Store.get(selId) : null;
  const chips = locked ? MEMBER_CHIPS : CHIPS;
  const rn = locked ? renewalInfo(locked) : null;
  const partners = locked ? Store.sharedPartners(locked) : [];
  const top = embed ? "" : topBar({ title: "🤖 AI 비서", sub: "Gemini · 수업 보조" });
  return `${top}
  <div class="${embed ? "ai-page ai-embed" : "page ai-page"}">
    <div class="ai-context">
      ${locked ? `
      <div class="ai-ctx-row">
        <span class="ai-ctx-ic">👤</span>
        <span class="grow"><b style="color:var(--text2)">${esc(locked.name)}</b> 회원 · ${Number(locked.roundsDone) || 0}/${Number(locked.roundsTotal) || 0}회${rn && rn.due ? ` · <span class="bad" style="font-weight:800">🔔 ${renewalLabel(rn)}</span>` : ""}${locked.tag ? ` · ${esc(locked.tag)}` : ""}</span>
      </div>
      ${partners.length ? `<div class="ai-ctx-row"><span class="ai-ctx-ic">🔗</span><span class="grow">${esc(partners.map((p) => p.name).join("·"))} 님과 회차 공유 중</span></div>` : ""}
      <div class="ai-ctx-row"><span class="ai-ctx-ic">📎</span><span class="grow">이 회원의 몸·수업·루틴·특이사항을 함께 읽습니다</span></div>` : `
      <div class="ai-ctx-row">
        <span class="ai-ctx-ic">📎</span>
        <span class="grow">오늘 수업 ${Store.scheduleItems(todayISO()).length}건 · 특이사항 ${Store.notes().filter((n) => n.date === todayISO()).length}건 · 회원 ${members.length}명</span>
      </div>
      <div class="ai-ctx-row">
        <span class="ai-ctx-ic">👤</span>
        <select class="ai-sel" id="aiMember">
          <option value="">회원 선택 안 함</option>
          ${members.map((m) => `<option value="${esc(m.id)}"${sel && sel.id === m.id ? " selected" : ""}>${esc(m.name)}${m.tag ? ` · ${esc(m.tag)}` : ""}</option>`).join("")}
        </select>
      </div>`}
    </div>
    <div class="ai-chips" id="aiChips">
      ${chips.map((c) => `<button class="ai-chip" data-chip="${esc(c)}">${esc(c)}</button>`).join("")}
    </div>
    <div class="ai-msgs" id="aiMsgs">${messagesHtml(chat, false, locked)}</div>
    <div class="ai-compose">
      <textarea id="aiInput" rows="1" placeholder="${locked ? "예) 다음 루틴 추천해줘" : "예) 오늘 남은 수업이랑 특이사항 정리해줘"}" autocomplete="off"></textarea>
      <button class="ai-send" id="aiSend" aria-label="보내기">↑</button>
    </div>
    <div class="ai-foot">무료 Gemini API로 답합니다. ${locked ? "이 회원의" : "회원"} 기록 일부가 Google로 전송됩니다.</div>
  </div>`;
}

export function mountAI(selId, rerender, opts = {}) {
  const locked = opts.member || null;
  const key = locked ? ssMember(locked.id) : SS_GLOBAL;
  const msgsEl = document.getElementById("aiMsgs");
  const input = document.getElementById("aiInput");
  const sendBtn = document.getElementById("aiSend");
  const selEl = document.getElementById("aiMember");
  let typing = false;

  const scrollBottom = () => {
    const m = document.getElementById("aiMsgs");
    if (m) m.scrollTop = m.scrollHeight;
  };
  const paint = () => {
    const chat = loadChat(key);
    if (msgsEl) msgsEl.innerHTML = messagesHtml(chat, typing, locked);
    scrollBottom();
    bind();
  };

  const setBusy = (b) => {
    typing = b;
    if (sendBtn) sendBtn.disabled = b;
    if (input) input.disabled = b;
  };

  async function send(text) {
    const t = String(text || "").trim();
    if (!t || typing) return;
    const member = locked ? (Store.get(locked.id) || locked) : (selEl?.value ? Store.get(selEl.value) : null);
    const wantWeight = isWeightChip(t);
    if (wantWeight && !member) {
      toast("먼저 위에서 회원을 선택해 주세요");
      selEl?.focus();
      return;
    }
    if (wantWeight && !weightDietContext(member)) {
      toast("이 회원은 비교할 체중 기록이 2건 이상 필요합니다");
      return;
    }
    const chat = loadChat(key);
    chat.messages.push({ role: "user", text: t });
    saveChat(key, chat);
    if (input) { input.value = ""; input.style.height = "auto"; }
    typing = true;
    paint();
    try {
      if (!Cloud.configured) throw new Error("클라우드 연결이 없습니다. 설정에서 Supabase를 연결해 주세요.");
      if (wantWeight) {
        // 몸 기록 탭의 🤖 체중·식단 AI 피드백과 같은 분석·저장 결과를 쓴다(같은 질문에 두 가지 답이 생기지 않게).
        const date = latestWeightDate(member);
        let card = date ? weightCacheGet(member.id, date) : null;
        if (!card && date) {
          await askWeightFeedback(member, date, "", null);
          card = weightCacheGet(member.id, date);
        }
        chat.messages.push({
          role: "assistant",
          text: card?.text || "체중·식단 비교 기록이 부족해 분석하지 못했습니다.",
          model: card?.model || "",
          error: !card,
        });
      } else {
        const context = buildContext(member);
        const msgs = chat.messages.map((m) => ({ role: m.role, text: m.text }));
        const res = await fetch(`${Cloud.url}/functions/v1/pt-ai-assistant`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            apikey: Cloud.key,
            Authorization: `Bearer ${Cloud.key}`,
          },
          body: JSON.stringify({
            pin: Pin.get(),
            messages: msgs,
            context,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data.ok !== true) throw new Error(errorText(data, res.status));
        chat.messages.push({
          role: "assistant",
          text: data.reply || "(빈 응답)",
          actions: Array.isArray(data.actions) ? data.actions : [],
          model: data.model || "",
        });
      }
    } catch (e) {
      chat.messages.push({ role: "assistant", text: e.message || "요청에 실패했습니다", error: true });
    }
    typing = false;
    saveChat(key, chat);
    paint();
    if (sendBtn) sendBtn.disabled = false;
    if (input) input.disabled = false;
  }

  function bind() {
    msgsEl?.querySelectorAll("[data-ai-note]").forEach((btn) => {
      if (btn.dataset.bound) return;
      btn.dataset.bound = "1";
      btn.addEventListener("click", async () => {
        let a = {};
        try { a = JSON.parse(decodeURIComponent(btn.dataset.aiNote || "%7B%7D")); } catch { return; }
        if (!a.content) return;
        const m = a.member_name ? Store.members().find((x) => x.name === a.member_name) : locked;
        btn.disabled = true;
        try {
          await Store.addNote({
            date: a.date || todayISO(),
            memberId: m?.id || "",
            memberName: m?.name || a.member_name || "",
            content: a.content,
          });
          btn.classList.add("done");
          btn.textContent = "✓ 특이사항에 추가됨";
          toast("특이사항에 추가했습니다");
        } catch (e) {
          btn.disabled = false;
          toast(e.message || "저장 실패");
        }
      });
    });
  }

  document.getElementById("aiChips")?.addEventListener("click", (e) => {
    const chip = e.target.closest("[data-chip]");
    if (!chip) return;
    let q = chip.dataset.chip || "";
    if (q.startsWith("이 회원") && !selEl?.value) {
      toast("먼저 위에서 회원을 선택해 주세요");
      selEl?.focus();
      return;
    }
    send(q);
  });

  if (selEl) {
    selEl.addEventListener("change", () => {
      const id = selEl.value;
      history.replaceState(null, "", id ? `#/ai?m=${encodeURIComponent(id)}` : "#/ai");
    });
  }

  if (input) {
    input.addEventListener("input", () => {
      input.style.height = "auto";
      input.style.height = Math.min(120, input.scrollHeight) + "px";
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(input.value); }
    });
    input.addEventListener("focus", () => setTimeout(scrollBottom, 250));
  }
  if (sendBtn) sendBtn.addEventListener("click", () => send(input?.value));

  bind();
  scrollBottom();
}

export function clearChat(memberId) {
  try { sessionStorage.removeItem(memberId ? ssMember(memberId) : SS_GLOBAL); } catch { /* ignore */ }
}

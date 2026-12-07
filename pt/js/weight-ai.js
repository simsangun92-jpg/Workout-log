/* weight-ai.js — 🤖 체중·식단 AI 피드백
 *  · 회원의 몸 기록에서 "기준일"과 "직전 체중 기록일"을 비교해
 *    전날 먹은 음식이 오늘 체중에 준 영향을 Gemini(pt-ai-assistant)에게 묻는다.
 *  · 결과는 localStorage 에 날짜별로 저장(새로고침 후에도 유지)하고,
 *    「📋 카톡 복사」·「💾 몸 기록에 저장」을 제공한다.
 *  · 전날 식단 사진이 있으면 URL 을 images 로 함께 보낸다(Edge Function 이 사진을 읽는 경우).
 */
import { esc, toast, fmtDate, fmt1, copyText, openSheet, closeSheet, compressImage, todayISO } from "./util.js?v=175";
import { photoList, pickPhotoSource } from "./photo.js?v=175";
import { Store, Cloud, Pin } from "./store.js?v=175";
import { painLabels } from "./bodymap.js?v=175";
import { periodInfo, symptomLabels } from "./period.js?v=175";

export const WEIGHT_CHIP = "전날 식단·오늘 체중 비교 피드백";

const LS_KEY = "ptlog_weight_ai_v1";
const LOADING = new Set();
const keyOf = (memberId, date) => `${memberId}|${date}`;

const num = (v) => (v === null || v === undefined || v === "" ? null : Number(v));
const r1 = (v) => (v === null || !Number.isFinite(v) ? null : Math.round(v * 10) / 10);

/* ---------------- 저장(localStorage) ---------------- */
let CACHE_MEM = null;
function cacheAll() {
  if (CACHE_MEM) return CACHE_MEM;
  try { CACHE_MEM = JSON.parse(localStorage.getItem(LS_KEY) || "{}") || {}; } catch { CACHE_MEM = {}; }
  return CACHE_MEM;
}
export function cacheGet(memberId, date) {
  return cacheAll()[keyOf(memberId, date)] || null;
}
function cacheSet(memberId, date, val) {
  const all = cacheAll();
  all[keyOf(memberId, date)] = val;
  try { localStorage.setItem(LS_KEY, JSON.stringify(all)); } catch { /* 용량 초과 무시 */ }
}
function cacheDel(memberId, date) {
  const all = cacheAll();
  delete all[keyOf(memberId, date)];
  try { localStorage.setItem(LS_KEY, JSON.stringify(all)); } catch { /* ignore */ }
}
export function isWeightLoading(memberId, date) {
  return LOADING.has(keyOf(memberId, date));
}

/* ---------------- 비교 데이터 ---------------- */
/** 날짜 오름차순, 체중이 있는 기록만 */
function weightLogs(member) {
  return (member?.bodyLogs || [])
    .filter((l) => num(l.weight) !== null)
    .slice()
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
}

function daysBetween(a, b) {
  const da = new Date(String(a) + "T00:00:00"), db = new Date(String(b) + "T00:00:00");
  return Math.round((db - da) / 86400000);
}

/** 기준일 기록과 그 직전 체중 기록을 찾는다. 직전이 없으면 null */
export function comparePair(member, date) {
  const logs = weightLogs(member);
  const i = logs.findIndex((l) => String(l.date) === String(date));
  if (i <= 0) return null;
  return { base: logs[i], prev: logs[i - 1], days: daysBetween(logs[i - 1].date, logs[i].date) };
}

/** 기준일 이전 1~3일 사이의 식단 흔적(메모·식단 사진) */
function recentFood(member, baseDate, maxDays = 3) {
  return (member?.bodyLogs || [])
    .filter((l) => String(l.date) < String(baseDate) && daysBetween(l.date, baseDate) <= maxDays)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))
    .map((l) => ({
      date: l.date,
      memo: String(l.memo || "").slice(0, 300),
      diet_photos: photoList(l, "diet").length,
    }))
    .filter((x) => x.memo || x.diet_photos);
}

function deltas(base, prev) {
  const d = {};
  for (const k of ["weight", "smm", "fatKg", "fatPct"]) {
    const a = num(base[k]), b = num(prev[k]);
    if (a !== null && b !== null) d[k] = r1(a - b);
  }
  return d;
}

/** Edge Function context 에 넣을 weight_diet 블록 */
export function weightDietContext(member, date, foodNote = "", opts = {}) {
  const pair = date ? comparePair(member, date) : comparePair(member, latestWeightDate(member));
  if (!pair) return null;
  const { base, prev, days } = pair;
  const logs = weightLogs(member);
  const idx = logs.findIndex((l) => String(l.date) === String(base.date));
  // 트레이너가 이 창에서 방금 올린 사진이 있으면 가장 최근 식단이므로 앞에 둔다.
  const extra = (Array.isArray(opts.extraImages) ? opts.extraImages : []).filter((u) => typeof u === "string" && u);
  const images = [...extra];
  for (const u of photoList(prev, "diet")) if (u && !images.includes(u)) images.push(u);
  for (const l of (member?.bodyLogs || [])) {
    if (images.length >= 3) break;
    if (String(l.date) >= String(base.date)) continue;
    if (daysBetween(l.date, base.date) > 3) continue;
    for (const u of photoList(l, "diet")) if (u && !images.includes(u)) images.push(u);
  }
  return {
    member: {
      name: member.name,
      tag: member.tag || "",
      goal: String(member.goal || "").slice(0, 120),
      goal_weight: member.goalWeight ? String(member.goalWeight).slice(0, 8) : "",
      goal_due: member.goalDue || "",
      pain: (member.painParts || []).length ? painLabels(member.painParts) : null,
      period: (() => {
        const pi = periodInfo(member);
        return pi ? { phase: pi.phase.label, day: pi.day, water_retention: ["luteal", "menstrual"].includes(pi.phase.key), symptoms: symptomLabels(pi.symptoms) } : null;
      })(),
      rounds: `${Number(member.roundsDone) || 0}/${Number(member.roundsTotal) || 0}`,
      note: String(member.note || "").slice(0, 300),
    },
    base: {
      date: base.date,
      weight: num(base.weight),
      smm: num(base.smm),
      fat_kg: num(base.fatKg),
      fat_pct: num(base.fatPct),
      bmi: num(base.bmi),
      memo: String(base.memo || "").slice(0, 300),
      diet_photos: photoList(base, "diet").length,
    },
    prev: {
      date: prev.date,
      weight: num(prev.weight),
      smm: num(prev.smm),
      fat_kg: num(prev.fatKg),
      fat_pct: num(prev.fatPct),
      memo: String(prev.memo || "").slice(0, 300),
      diet_photos: photoList(prev, "diet").length,
    },
    days_between: days,
    delta: deltas(base, prev),
    recent_weights: logs.slice(Math.max(0, idx - 6), idx + 1).map((l) => ({ date: l.date, weight: num(l.weight) })),
    recent_food: recentFood(member, base.date),
    trainer_food_note: String(foodNote || "").trim().slice(0, 300),
    trainer_photo_count: extra.length,
    diet_photo_urls: images.slice(0, 3),
    image_note: extra.length
      ? `트레이너가 방금 올린 식단 사진 ${extra.length}장이 images 앞쪽에 온다. 사진 속 음식을 직접 읽어 분석에 반영하고, 못 읽으면 그렇다고 밝힌다.`
      : images.length
        ? "식단 사진이 images 로 함께 전송된다. 사진이 모델에 보이면 음식을 읽고, 보이지 않으면 '사진 내용은 확인할 수 없다'고 밝힌다."
        : "식단 사진 없음",
    today: todayISO(),
  };
}

export function latestWeightDate(member) {
  const logs = weightLogs(member);
  return logs.length ? logs[logs.length - 1].date : null;
}

export function isWeightChip(text) {
  return String(text || "").trim() === WEIGHT_CHIP;
}

/** ①②③ 앞에 줄바꿈을 넣고 앞머리 불릿(- )을 다듬는다(모델이 한 줄로 붙여 답해도 읽기 쉽게). */
export function prettyWeightReply(text) {
  let s = String(text || "");
  s = s.replace(/[ \t]*[①②③]/g, (m) => `\n${m.trim()}`);
  s = s.replace(/^\s*-\s*/gm, "");
  s = s.replace(/\n{3,}/g, "\n\n").replace(/^\n+/, "").trim();
  return s;
}

/** AI 탭 칩 → 실제로 보낼 요청문 */
export function weightDietPrompt(member, date, foodNote = "", opts = {}) {
  const ctx = weightDietContext(member, date, foodNote, opts);
  if (!ctx) return "";
  const { base, prev, delta, days } = ctx;
  const dtxt = [
    delta.weight != null ? `체중 ${delta.weight > 0 ? "+" : ""}${fmt1(delta.weight)}kg` : "",
    delta.smm != null ? `골격근 ${delta.smm > 0 ? "+" : ""}${fmt1(delta.smm)}kg` : "",
    delta.fatKg != null ? `체지방 ${delta.fatKg > 0 ? "+" : ""}${fmt1(delta.fatKg)}kg` : "",
  ].filter(Boolean).join(" · ");
  const food = [];
  if (ctx.trainer_photo_count) food.push(`트레이너가 방금 올린 식단 사진 ${ctx.trainer_photo_count}장(첨부 · 가장 최근 식단)`);
  if (ctx.prev.memo) food.push(`직전 기록 메모: "${ctx.prev.memo}"`);
  if (ctx.prev.diet_photos) food.push(`직전 기록 식단 사진 ${ctx.prev.diet_photos}장(첨부)`);
  for (const f of ctx.recent_food) if (f.date !== prev.date) food.push(`${fmtDate(f.date)} 메모: "${f.memo}"${f.diet_photos ? ` (식단 사진 ${f.diet_photos}장)` : ""}`);
  if (foodNote) food.push(`트레이너가 적은 음식: "${foodNote}"`);
  if (!food.length) food.push(ctx.diet_photo_urls?.length ? `식단 사진 ${ctx.diet_photo_urls.length}장(첨부)` : "식단 기록 없음");
  return `[전날 식단 → 오늘 체중 AI 피드백]
회원: ${member.name} · ${member.tag || "PT"} · 목표: ${String(member.goal || "기록 없음").slice(0, 120)}
오늘 기록: ${fmtDate(base.date)} 체중 ${fmt1(base.weight)}kg${base.smm != null ? ` / 골격근 ${fmt1(base.smm)}kg` : ""}${base.fatKg != null ? ` / 체지방 ${fmt1(base.fatKg)}kg` : ""}
직전 체중 기록: ${fmtDate(prev.date)} ${fmt1(prev.weight)}kg (${days}일 전)
변화: ${dtxt || "체중만 비교"}
전날 식단: ${food.join(" / ")}
최근 체중: ${ctx.recent_weights.map((w) => `${String(w.date).slice(5)} ${fmt1(w.weight)}`).join(", ")}
요청: 정확히 3줄로만 답해. 첫 줄은 '① 변화 요약 — ', 둘째 줄은 '② 원인 분석 — ', 셋째 줄은 '③ 오늘 코칭 팁 — ' 로 시작해. 인사말·맺음말·다른 줄은 넣지 마.
②에는 전날 음식의 탄수화물·나트륨·수분·열량·식사 시간 중 데이터에서 짚을 수 있는 것만 써. 사진이 첨부되어 있으면 사진에서 실제로 보이는 음식만 읽어 "사진 속 …"처럼 근거를 밝혀 반영하고, 못 읽었으면 읽지 못했다고 밝혀라. 식단 정보가 전혀 없으면 "식단 기록이 없어 추정"이라고 밝혀라. 하루 체중은 수분·염분·글리코겐으로 0.5~1.5kg 흔들린다는 점을 감안해 단정하지 마.
③은 트레이너가 회원에게 카톡으로 그대로 보낼 수 있는 존댓말 2~3문장.
특이사항 제안(actions)은 비워 둬.`;
}

/* ---------------- 화면 조각 ---------------- */
function timeLabel(iso) {
  try {
    const d = new Date(iso);
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`;
  } catch { return ""; }
}

function bodyHtml(text) {
  return esc(text || "").replace(/\n/g, "<br>");
}

/** 몸 기록 카드 아래에 붙는 버튼/결과 */
export function weightAiHtml(member, log, isLatest) {
  const pair = comparePair(member, log.date);
  if (!pair) {
    return isLatest ? `<div class="wai-bar"><span class="tiny dim">직전 체중 기록이 없어 비교할 수 없습니다</span></div>` : "";
  }
  const k = keyOf(member.id, log.date);
  const saved = cacheGet(member.id, log.date);
  const busy = LOADING.has(k);
  const btn = `<button class="btn ${isLatest ? "primary" : "soft"} sm wai-btn" data-act="wai-open" data-date="${esc(log.date)}">🤖 체중·식단 AI 피드백</button>`;
  const head = `<div class="wai-bar">
      ${btn}
      <span class="tiny dim">${esc(fmtDate(pair.prev.date))} ${fmt1(pair.prev.weight)}kg → ${fmt1(pair.base.weight)}kg</span>
    </div>`;
  if (busy) {
    return `${head}<div class="wai-card"><div class="wai-head"><span>🤖 AI 피드백</span><span class="tiny dim">분석 중…</span></div>
      <div class="wai-body"><span class="typing-dots"><i></i><i></i><i></i></span></div></div>`;
  }
  if (!saved) return head;
  const delta = pair.base.weight != null && pair.prev.weight != null ? r1(pair.base.weight - pair.prev.weight) : null;
  return `${head}
    <div class="wai-card">
      <div class="wai-head">
        <span>🤖 체중·식단 AI 피드백</span>
        <span class="tiny dim">${esc(timeLabel(saved.at))}${saved.saved ? " · 기록 저장됨" : ""}</span>
      </div>
      <div class="wai-body">${bodyHtml(prettyWeightReply(saved.text))}</div>
      <div class="wai-acts">
        <button class="btn sm" data-act="wai-copy" data-date="${esc(log.date)}">📋 카톡 복사</button>
        <button class="btn sm soft" data-act="wai-save" data-date="${esc(log.date)}"${saved.saved ? " disabled" : ""}>${saved.saved ? "✓ 저장됨" : "💾 기록에 저장"}</button>
        <button class="btn sm ghost" data-act="wai-open" data-date="${esc(log.date)}">↻ 다시 분석</button>
      </div>
      ${delta != null ? `<div class="wai-foot">${esc(fmtDate(pair.prev.date, true))} ${fmt1(pair.prev.weight)}kg → ${esc(fmtDate(pair.base.date, true))} ${fmt1(pair.base.weight)}kg (${delta > 0 ? "+" : ""}${fmt1(delta)}kg)</div>` : ""}
    </div>`;
}

/* ---------------- 실행 ---------------- */
export async function askWeightFeedback(member, date, foodNote = "", rerender, extraImages = []) {
  const m = Store.get(member.id) || member;
  const pair = comparePair(m, date);
  if (!pair) return toast("직전 체중 기록이 없어 비교할 수 없습니다");
  const k = keyOf(member.id, date);
  if (LOADING.has(k)) return;
  const photos = (Array.isArray(extraImages) ? extraImages : []).filter(Boolean).slice(0, 3);
  LOADING.add(k);
  rerender?.();
  try {
    if (!Cloud.configured) throw new Error("클라우드 연결이 없습니다. 설정에서 Supabase를 연결해 주세요.");
    const opts = { extraImages: photos };
    const wd = weightDietContext(m, date, foodNote, opts);
    const context = {
      today: todayISO(),
      focus_member: m.name,
      weights: {
        base: { date: pair.base.date, weight: num(pair.base.weight), smm: num(pair.base.smm), fat_kg: num(pair.base.fatKg), memo: String(pair.base.memo || "").slice(0, 200) },
        prev: { date: pair.prev.date, weight: num(pair.prev.weight), smm: num(pair.prev.smm), fat_kg: num(pair.prev.fatKg), memo: String(pair.prev.memo || "").slice(0, 200) },
      },
      weight_diet: wd,
    };
    const prompt = weightDietPrompt(m, date, foodNote, opts);
    const images = (wd?.diet_photo_urls || []);
    const res = await fetch(`${Cloud.url}/functions/v1/pt-ai-assistant`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: Cloud.key,
        Authorization: `Bearer ${Cloud.key}`,
      },
      body: JSON.stringify({
        pin: Pin.get(),
        messages: [{ role: "user", text: prompt }],
        context,
        images,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok !== true) throw new Error(errorText(data, res.status));
    cacheSet(m.id, date, {
      text: prettyWeightReply(data.reply) || "(빈 응답)",
      model: data.model || "",
      at: new Date().toISOString(),
      prevDate: pair.prev.date,
      prevWeight: num(pair.prev.weight),
      baseWeight: num(pair.base.weight),
      food: foodNote || "",
      photos: photos.length,
      saved: false,
    });
    toast("AI 피드백을 받았습니다");
  } catch (e) {
    toast(e.message || "AI 피드백을 받지 못했습니다", { duration: 3200 });
  }
  LOADING.delete(k);
  rerender?.();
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

/** 버튼 클릭 → 사진·한 줄 입력 시트 → 분석 */
export function openWeightFeedback(member, date, rerender) {
  const m = Store.get(member.id) || member;
  const pair = comparePair(m, date);
  if (!pair) return toast("직전 체중 기록이 없어 비교할 수 없습니다");
  const saved = cacheGet(m.id, date);
  return openFoodSheet(m, date, rerender, saved?.food || "");
}

function sheetCmp(member, date) {
  const pair = comparePair(member, date);
  if (!pair) return "";
  const { base, prev, days } = pair;
  const d = r1(num(base.weight) - num(prev.weight));
  const dTxt = d == null ? "" : `${d > 0 ? "+" : ""}${fmt1(d)}kg`;
  const rows = [
    `<div class="wai-row"><span>${esc(fmtDate(prev.date, true))}</span><b>${fmt1(prev.weight)}kg</b></div>`,
    `<div class="wai-row"><span>${esc(fmtDate(base.date, true))}</span><b>${fmt1(base.weight)}kg</b></div>`,
  ];
  if (num(base.smm) != null || num(base.fatKg) != null) {
    rows.push(`<div class="wai-row"><span>오늘 골격근 / 체지방</span><b>${base.smm != null ? fmt1(base.smm) + "kg" : "–"} / ${base.fatKg != null ? fmt1(base.fatKg) + "kg" : "–"}</b></div>`);
  }
  return `<div class="wai-sheet-cmp">
      ${rows.join("")}
      <div class="wai-row"><span>변화</span><b class="${d != null && d < 0 ? "blue" : d != null && d > 0 ? "warn" : ""}">${dTxt || "–"}${days > 1 ? ` · ${days}일 간격` : ""}</b></div>
    </div>`;
}

function openFoodSheet(member, date, rerender, prefill = "") {
  const pair = comparePair(member, date);
  if (!pair) return;
  // 전날 기록에 이미 있는 식단 사진(최대 3장)은 미리보기로 보여 주고 함께 보낸다.
  const existing = [];
  for (const u of [...photoList(pair.prev, "diet"), ...photoList(pair.base, "diet")]) {
    if (u && !existing.includes(u)) existing.push(u);
  }
  const shown = existing.slice(0, 3);
  const picked = [];
  openSheet(`<h3>🤖 체중·식단 AI 피드백</h3>
    <p class="sub">전날 체중과 비교해 식단이 오늘 체중에 준 영향을 분석합니다. 사진만 넣고 눌러도 됩니다.</p>
    ${sheetCmp(member, date)}
    <div class="field mt10">
      <label>식단 사진 <span class="tiny dim">최대 3장</span></label>
      <div class="photo-row" id="waiPhotos">
        ${shown.map((u) => `<div class="photo-thumb"><img src="${esc(u)}" alt=""><span class="photo-cap">전날 기록</span></div>`).join("")}
        <button type="button" class="photo-add" id="waiAdd"><span>＋</span>사진 추가</button>
      </div>
      <input type="file" accept="image/*" capture="environment" hidden id="waiCam">
      <input type="file" accept="image/*" multiple hidden id="waiGal">
      <p class="hint">＋ 사진 추가 → 카메라로 찍거나 갤러리에서 고르면 AI가 음식을 직접 읽습니다.${shown.length ? ` 전날 기록 사진 ${shown.length}장도 함께 보냅니다.` : ""}</p>
    </div>
    <div class="field mt10"><label>전날 먹은 음식 한 줄 (선택)</label>
      <textarea class="input" id="waiFood" rows="3" placeholder="예) 저녁 떡볶이 + 아메리카노 2잔, 밤 11시 라면">${esc(prefill)}</textarea>
    </div>
    <div class="btn-row mt10">
      <button class="btn" data-cancel>취소</button>
      <button class="btn primary" data-run>AI 피드백 받기</button>
    </div>`, {
    onMount(sheet) {
      const input = sheet.querySelector("#waiFood");
      const row = sheet.querySelector("#waiPhotos");
      const add = sheet.querySelector("#waiAdd");
      const cam = sheet.querySelector("#waiCam");
      const gal = sheet.querySelector("#waiGal");
      const run = sheet.querySelector("[data-run]");
      const paint = () => {
        row.querySelectorAll(".photo-thumb.new").forEach((n) => n.remove());
        const frag = document.createDocumentFragment();
        picked.forEach((u, i) => {
          const d = document.createElement("div");
          d.className = "photo-thumb new";
          d.innerHTML = `<img src="${esc(u)}" alt=""><button type="button" class="photo-del" data-wai-del="${i}" aria-label="사진 빼기">×</button>`;
          frag.appendChild(d);
        });
        row.insertBefore(frag, add);
        add.style.display = picked.length >= 3 ? "none" : "";
      };
      row.addEventListener("click", (e) => {
        const b = e.target.closest("[data-wai-del]");
        if (!b) return;
        e.stopPropagation();
        picked.splice(Number(b.dataset.waiDel), 1);
        paint();
      });
      add.onclick = (e) => {
        e.preventDefault();
        pickPhotoSource("식단 사진 추가", (src) => (src === "camera" ? cam : gal).click());
      };
      const onFiles = async (inp) => {
        const files = [...(inp.files || [])];
        inp.value = "";
        for (const file of files) {
          if (picked.length >= 3) { toast("사진은 최대 3장까지 넣을 수 있습니다"); break; }
          try { picked.push(await compressImage(file, { max: 1400, quality: 0.8 })); }
          catch (err) { toast(err.message || "사진을 읽지 못했습니다"); }
        }
        paint();
      };
      cam.onchange = () => onFiles(cam);
      gal.onchange = () => onFiles(gal);
      run.onclick = () => {
        const v = input?.value || "";
        closeSheet();
        askWeightFeedback(member, date, v, rerender, [...picked]);
      };
      sheet.querySelector("[data-cancel]").onclick = () => closeSheet();
    },
  });
}

/* ---------------- 카톡 복사 · 기록 저장 ---------------- */
export function copyWeightFeedback(member, date) {
  const saved = cacheGet(member.id, date);
  if (!saved) return toast("AI 피드백이 없습니다");
  const pair = comparePair(member, date);
  const d = pair ? r1(num(pair.base.weight) - num(pair.prev.weight)) : null;
  const head = pair
    ? `[${fmtDate(date)} 체중 피드백] ${fmt1(pair.base.weight)}kg (전날 ${fmt1(pair.prev.weight)}kg${d != null ? `, ${d > 0 ? "+" : ""}${fmt1(d)}kg` : ""})`
    : `[${fmtDate(date)} 체중 피드백]`;
  copyText(`${head}\n\n${saved.text}`).then((ok) => toast(ok ? "카톡에 붙여넣을 수 있게 복사했습니다" : "복사 실패"));
}

export async function saveWeightFeedback(member, date, rerender) {
  const m = Store.get(member.id) || member;
  const saved = cacheGet(m.id, date);
  if (!saved) return toast("AI 피드백이 없습니다");
  const log = (m.bodyLogs || []).find((l) => String(l.date) === String(date));
  if (!log) return toast("몸 기록을 찾을 수 없습니다");
  const prevFb = String(log.feedback || "");
  if (prevFb && prevFb !== saved.text) {
    const ok = await confirmOverwrite(prevFb);
    if (!ok) return;
  }
  try {
    await Store.saveBodyLog(m.id, { ...log, feedback: saved.text });
    saved.saved = true;
    cacheSet(m.id, date, saved);
    toast("몸 기록 피드백에 저장했습니다");
    rerender?.();
  } catch (e) {
    toast(e.message || "저장 실패");
  }
}

function confirmOverwrite(prev) {
  return new Promise((resolve) => {
    openSheet(`<h3>기존 트레이너 피드백이 있습니다</h3>
      <p class="sub">이 날짜의 피드백을 AI 피드백으로 바꿀까요? 기존 내용은 지워집니다.</p>
      <div class="memo feedback">${esc(prev).replace(/\n/g, "<br>")}</div>
      <div class="btn-row mt10">
        <button class="btn" data-cancel>취소</button>
        <button class="btn primary" data-ok>바꾸기</button>
      </div>`, {
      onMount(sheet) {
        sheet.querySelector("[data-cancel]").onclick = () => { closeSheet(); resolve(false); };
        sheet.querySelector("[data-ok]").onclick = () => { closeSheet(); resolve(true); };
      },
    });
  });
}

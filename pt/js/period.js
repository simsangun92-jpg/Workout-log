/* period.js — 🌸 생리 주기 케어 계산
 *  · 회원별 설정(마지막 시작일·평균 주기·월경 기간·증상)으로 오늘의 단계를 계산한다.
 *  · 민감 정보이므로 트레이너 화면과 AI 컨텍스트에서만 쓴다(공유 링크·홍보 카드에는 넣지 않는다).
 */
import { todayISO } from "./util.js?v=174";

export const DEFAULT_PERIOD = { on: false, start: "", cycle: 28, len: 5, symptoms: [] };

export const SYMPTOMS = [
  ["cramp", "생리통"],
  ["back", "허리 뻐근함"],
  ["bloat", "부종"],
  ["appetite", "식욕 증가"],
  ["fatigue", "피로감"],
  ["headache", "두통"],
  ["breast", "가슴 통증"],
  ["digest", "변비·설사"],
  ["sleep", "수면 부족"]
];

export function symptomLabel(id) {
  const hit = SYMPTOMS.find(([k]) => k === id);
  return hit ? hit[1] : id;
}

export function symptomLabels(ids = []) {
  const set = new Set(ids);
  return SYMPTOMS.filter(([id]) => set.has(id)).map(([, label]) => label);
}

export const PHASES = {
  menstrual: {
    key: "menstrual", label: "월경기", tone: "danger", move: "강도 조절",
    workout: [
      "고중량·복압 강한 동작(스쿼트·데드리프트)은 무게 -10~20%",
      "스트레칭·폼롤러·가벼운 유산소로 컨디션 유지",
      "어지럽거나 통증이 심하면 세트 수를 줄이고 휴식"
    ],
    diet: [
      "철분(붉은 살코기·시금치·두부) + 비타민C",
      "수분 1.5~2L, 카페인·짠 음식은 줄이기",
      "생리통이 심하면 마그네슘·따뜻한 차"
    ]
  },
  follicular: {
    key: "follicular", label: "난포기", tone: "ok", move: "증량 추천",
    workout: [
      "컨디션이 가장 좋은 시기 — 증량·새 동작 도전 OK",
      "주 3~4회 근력, 세트 간 휴식은 그대로",
      "PR(최고 기록) 시도는 이 구간에 배치"
    ],
    diet: [
      "단백질 위주로 근성장 준비(몸무게 1kg당 1.5~2g)",
      "탄수화물을 충분히 넣어 수행력 확보",
      "수분·전해질 균형 유지"
    ]
  },
  ovulation: {
    key: "ovulation", label: "배란기", tone: "blue", move: "최고 퍼포먼스",
    workout: [
      "힘·집중력이 좋은 구간 — 기록 도전 적기",
      "인대가 이완될 수 있어 자세·정렬에 신경",
      "고강도 후 충분한 쿨다운"
    ],
    diet: [
      "수분·전해질 보충, 가벼운 단백질",
      "채소·베리 같은 항산화 식품으로 회복",
      "술·과한 카페인은 줄이기"
    ]
  },
  luteal: {
    key: "luteal", label: "황체기", tone: "accent", move: "붓기 주의",
    workout: [
      "체중이 1~2kg 늘어 보일 수 있음 — 수분 정체",
      "강도는 유지하되 컨디션 나쁘면 볼륨 -10~20%",
      "유산소·코어로 순환 돕고 수면 우선"
    ],
    diet: [
      "염분·당 줄이기(붓기·식욕 증가 대비)",
      "마그네슘·칼륨(바나나·견과·아보카도)",
      "단백질·식이섬유로 포만감 유지"
    ]
  }
};

const DAY = 86400000;

function parseDay(iso) {
  const d = new Date(`${iso}T00:00:00`);
  return isNaN(d.getTime()) ? null : d;
}
function clampNum(v, min, max, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}
export function normalizePeriod(p) {
  const src = p || {};
  return {
    on: !!src.on,
    start: String(src.start || ""),
    cycle: clampNum(src.cycle, 20, 45, 28),
    len: clampNum(src.len, 2, 8, 5),
    symptoms: Array.isArray(src.symptoms) ? src.symptoms.map(String) : []
  };
}

/* 그 날짜가 주기의 몇 일차인지(1부터). 시작일보다 이전이면 null */
export function cycleDayOf(period, dateISO) {
  const p = normalizePeriod(period);
  const start = parseDay(p.start);
  const d = parseDay(dateISO);
  if (!start || !d) return null;
  const diff = Math.round((d - start) / DAY);
  if (diff < 0) return null;
  return { day: (diff % p.cycle) + 1, diff, cycle: p.cycle, len: p.len };
}

export function phaseOf(day, cycle) {
  const len = normalizePeriod({ cycle }).len;
  const ov = Math.round(cycle / 2) + 1;
  if (day <= len) return PHASES.menstrual;
  if (day >= ov - 1 && day <= ov + 1) return PHASES.ovulation;
  if (day < ov - 1) return PHASES.follicular;
  return PHASES.luteal;
}

/* 오늘 기준 주기 정보. 켜져 있지 않으면 null */
export function periodInfo(member, today = todayISO()) {
  const p = normalizePeriod(member?.period);
  if (!p.on || !p.start) return null;
  const c = cycleDayOf(p, today);
  if (!c) return null;
  const phase = phaseOf(c.day, p.cycle);
  const startD = parseDay(p.start);
  const next = new Date(startD.getTime() + (Math.floor(c.diff / p.cycle) + 1) * p.cycle * DAY);
  const dday = Math.round((next - parseDay(today)) / DAY);
  return {
    ...p,
    day: c.day,
    phase,
    nextStart: next.toISOString().slice(0, 10),
    dday,
    badge: badgeText(phase, c.day),
    symptoms: p.symptoms,
    symptomText: symptomLabels(p.symptoms)
  };
}

export function badgeText(phase, day) {
  const p = phase || PHASES.luteal;
  if (p.key === "menstrual") return `🌸 ${p.label} ${day}일차 · ${p.move}`;
  if (p.key === "follicular") return `🌸 ${p.label} · ${p.move}`;
  if (p.key === "ovulation") return `🌸 ${p.label} · ${p.move}`;
  return `🌸 ${p.label} · ${p.move}`;
}

/* 짧은 배지 — 오늘 수업 카드·목록용 */
export function shortBadge(info) {
  if (!info) return "";
  const p = info.phase;
  if (p.key === "menstrual") return `🌸 월경 ${info.day}일차`;
  return `🌸 ${p.label}`;
}

/* 몸 기록 배지 — 황체기 말(생리 전)과 월경기 기록 구분 */
export function weightMark(period, dateISO) {
  const p = normalizePeriod(period);
  if (!p.on || !p.start) return null;
  const c = cycleDayOf(p, dateISO);
  if (!c) return null;
  if (c.day <= p.len) return { key: "period", label: "월경기" };
  if (c.day >= p.cycle - 4) return { key: "pre", label: "생리 전" };
  return null;
}

/* 회원에게 바로 보낼 케어 카톡 한 줄 */
export function careMessage(member, info) {
  const name = member?.name || "회원";
  if (!info) return "";
  const p = info.phase;
  const syn = info.symptomText || [];
  const tail = syn.length ? ` 요즘 ${syn.slice(0, 2).join("·")} 있다고 하셨으니 무리하지 마세요.` : "";
  if (p.key === "menstrual") {
    return `${name}님, 오늘은 월경기 ${info.day}일차예요 🌸 무게는 조금 가볍게, 스트레칭 위주로 진행할게요. 철분·수분 챙기시고 힘드시면 말씀 주세요.${tail}`;
  }
  if (p.key === "follicular") {
    return `${name}님, 지금은 난포기라 컨디션이 가장 좋은 시기예요 💪 오늘은 조금씩 증량해서 가 볼게요.${tail}`;
  }
  if (p.key === "ovulation") {
    return `${name}님, 배란기라 힘·집중력이 좋은 때예요 🌸 기록 도전해 볼까요? 몸이 이완되기 쉬우니 자세만 신경 써 주세요.${tail}`;
  }
  return `${name}님, 지금은 황체기라 붓기 때문에 체중이 1~2kg 늘어 보일 수 있어요 🌸 오늘 체중은 그대로 봐 주시고, 염분 줄이고 수분 챙겨 주세요.${tail}`;
}

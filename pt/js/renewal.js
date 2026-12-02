/* renewal.js — 재등록 임박 판정
 *  기준: 총 회차의 잔여가 30% 이하 (remain / total <= 0.30)
 *   · 10회권 3회 이하 · 30회권 9회 이하 · 50회권 15회 이하 · 100회권 30회 이하
 *   · 잔여 0(완료/만료)도 재등록 대상에 포함하고 '완료'로 구분한다.
 *   · rounds_total 이 0이면 회차권이 없으므로 제외한다.
 */
export const RENEWAL_RATIO = 0.30;

export function renewalInfo(m) {
  const total = Number(m?.roundsTotal) || 0;
  const done = Number(m?.roundsDone) || 0;
  if (!total) return { total: 0, done, remain: null, remainPct: null, donePct: 0, expired: false, due: false };
  const remain = Math.max(0, total - done);
  const ratio = remain / total;
  const expired = remain <= 0;
  return {
    total,
    done,
    remain,
    remainPct: Math.round(ratio * 1000) / 10, // 16.7 처럼 소수 한 자리
    donePct: Math.min(100, Math.round((done / total) * 100)),
    expired,
    due: expired || ratio <= RENEWAL_RATIO + 1e-9,
  };
}

export function pctText(p) {
  if (p == null || !Number.isFinite(Number(p))) return "";
  return String(Math.round(Number(p) * 10) / 10).replace(/\.0$/, "");
}

/* 카드·배지용 짧은 문구: "3회 남음 · 30%" / "완료 · 재등록" / "" */
export function renewalLabel(info) {
  if (!info || !info.total) return "";
  if (info.expired) return "완료 · 재등록";
  return `${info.remain}회 남음 · ${pctText(info.remainPct)}%`;
}

/* 재등록 임박 회원만, 급한 순(잔여 비율 적은 순 → 남은 회차 적은 순 → 이름) */
export function renewalList(list) {
  return (list || [])
    .map((m) => ({ m, info: renewalInfo(m) }))
    .filter((x) => x.info.due)
    .sort((a, b) =>
      (a.info.remainPct - b.info.remainPct) ||
      (a.info.remain - b.info.remain) ||
      String(a.m.name).localeCompare(String(b.m.name), "ko")
    );
}

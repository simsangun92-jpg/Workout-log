// ===== 🎙️ PT 수업 한 줄/음성 파서 (API 없이 기기에서 즉시) =====
// "레그프레스 40 10회 3셋, 랫풀다운 30 12 3셋, 무릎 통증 없이 잘 진행함"
//  → 종목·무게·횟수·세트는 종목 목록으로, 나머지 문장은 수업 메모로 나눈다.
// 루트 앱(Workout-log)의 quick-parse.js 를 PT 회원 수업용으로 옮긴 것.

/* [표준 이름, 별칭, 부위] — 부위는 PT 앱 PARTS 기준 */
const QP_DICT = [
  ["벤치프레스", "벤치프레스|벤치|벤치 프레스|벤치프레스 머신|벤치 머신", "가슴"],
  ["인클라인 벤치프레스", "인클라인벤치프레스|인클라인 벤치|인클라인벤치|인클 벤치", "가슴"],
  ["인클라인 덤벨 프레스", "인클라인덤벨프레스|인클라인 덤벨|인클라인덤벨|인클 덤벨|인클라인 덤벨프레스", "가슴"],
  ["덤벨 프레스", "덤벨프레스|덤벨 프레스", "가슴"],
  ["체스트프레스 머신", "체스트프레스|체스트 프레스|체프|체스트프레스머신", "가슴"],
  ["케이블 크로스오버", "케이블크로스오버|케이블 크로스오버|크로스오버", "가슴"],
  ["펙덱 플라이", "펙덱플라이|펙덱 플라이|펙덱|플라이", "가슴"],
  ["푸시업", "푸시업|푸쉬업|팔굽혀펴기|팔굽혀 펴기", "가슴"],
  ["딥스", "딥스|딥스머신|어시스트 딥스|어시스트딥스", "가슴"],
  ["숄더프레스 머신", "숄더프레스|숄더 프레스|숄프|숄더프레스머신", "어깨"],
  ["오버헤드 프레스", "오버헤드프레스|오버헤드|오버헤드 프레스|밀프|밀리터리프레스|밀리터리 프레스|ohp", "어깨"],
  ["덤벨 숄더 프레스", "덤벨숄더프레스|덤벨 숄더 프레스|덤벨숄더|덤벨 숄더", "어깨"],
  ["사이드 레터럴 레이즈", "사이드레터럴레이즈|사이드 레터럴 레이즈|사레레|사이드레터럴|레터럴레이즈|사이드 레이즈", "어깨"],
  ["프론트 레이즈", "프론트레이즈|프론트 레이즈|프론레이즈", "어깨"],
  ["업라이트 로우", "업라이트로우|업라이트 로우", "어깨"],
  ["리버스 펙덱", "리버스펙덱|리버스 펙덱|리어델트|리어 델트", "어깨"],
  ["페이스 풀", "페이스풀|페이스 풀", "어깨"],
  ["랫풀다운", "랫풀다운|랫 풀다운|랫풀|랫풀다운머신", "등"],
  ["와이드 로터리 풀다운", "와이드로터리풀다운|와이드 로터리 풀다운|로터리 풀다운|로터리풀다운|와이드 로터리|로터리", "등"],
  ["풀업", "풀업|턱걸이|풀 업", "등"],
  ["친업", "친업|친 업", "등"],
  ["바벨 로우", "바벨로우|바벨 로우", "등"],
  ["T바 로우", "t바로우|t바 로우|티바로우|티바 로우", "등"],
  ["시티드 로우", "시티드로우|시티드 로우|케이블로우|케이블 로우|시티드로우머신", "등"],
  ["원암 케이블 로우", "원암케이블로우|원암 케이블 로우|원암로우|원암 로우", "등"],
  ["원암 덤벨 로우", "원암덤벨로우|원암 덤벨 로우|덤벨로우|덤벨 로우", "등"],
  ["풀오버", "풀오버|덤벨풀오버|덤벨 풀오버", "등"],
  ["데드리프트", "데드리프트|데드|바벨데드|바벨 데드", "등"],
  ["루마니안 데드리프트", "루마니안데드리프트|루마니안 데드리프트|루마니안|루마니안데드|루데드|rdl", "하체"],
  ["스쿼트", "스쿼트|스퀏|바벨스쿼트|바벨 스쿼트", "하체"],
  ["숏풋 스쿼트", "숏풋스쿼트|숏풋 스쿼트|숏풋", "하체"],
  ["스미스 스쿼트", "스미스스쿼트|스미스 스쿼트|스미스|스미스머신", "하체"],
  ["프론트 스쿼트", "프론트스쿼트|프론트 스쿼트", "하체"],
  ["불가리안 스플릿 스쿼트", "불가리안|불가리안 스쿼트|불가리안 스플릿|스플릿 스쿼트", "하체"],
  ["레그프레스", "레그프레스|레그 프레스|레그프", "하체"],
  ["레그 컬", "레그컬|레그 컬|레그컬머신", "하체"],
  ["레그 익스텐션", "레그익스텐션|레그 익스텐션|레그익", "하체"],
  ["런지", "런지|원암런지|원암 런지|런지스", "하체"],
  ["힙 쓰러스트", "힙쓰러스트|힙 쓰러스트|힙쓰러|힙쓰러스트머신", "하체"],
  ["힙 어브덕션", "힙어브덕션|힙 어브덕션|어브덕션|힙어브덕터", "하체"],
  ["힙 브릿지", "힙브릿지|힙 브릿지|브릿지|브리지", "하체"],
  ["힙 힌지", "힙힌지|힙 힌지|힙힌징", "하체"],
  ["케이블 풀스루", "케이블풀스루|케이블 풀스루|풀스루", "하체"],
  ["클램쉘", "클램쉘|크램쉘", "하체"],
  ["몬스터 워크", "몬스터워크|몬스터 워크|밴드워크|밴드 워크", "하체"],
  ["월싯", "월싯|월씻", "하체"],
  ["글루트 킥백", "글루트킥백|글루트 킥백|킥백", "하체"],
  ["카프 레이즈", "카프레이즈|카프 레이즈|카프|카프레이즈머신", "하체"],
  ["스텝업", "스텝업|스텝 업", "하체"],
  ["케이블 컬", "케이블컬|케이블 컬", "이두"],
  ["덤벨 컬", "덤벨컬|덤벨 컬", "이두"],
  ["바벨 컬", "바벨컬|바벨 컬", "이두"],
  ["해머 컬", "해머컬|해머 컬", "이두"],
  ["프리처 컬", "프리처컬|프리처 컬", "이두"],
  ["케이블 푸시다운", "케이블푸시다운|케이블 푸시다운|푸시다운|트라이셉스푸시다운|트라이셉스 푸시다운", "삼두"],
  ["트라이셉스 익스텐션", "트라이셉스익스텐션|트라이셉스|오버헤드익스텐션|오버헤드 익스텐션", "삼두"],
  ["행잉 레그레이즈", "행잉레그레이즈|행잉 레그레이즈|레그레이즈|레그 레이즈|행잉", "코어"],
  ["크런치", "크런치|케이블크런치|케이블 크런치", "코어"],
  ["플랭크", "플랭크", "코어"],
  ["사이드 플랭크", "사이드플랭크|사이드 플랭크", "코어"],
  ["버드독", "버드독|버드 도그|버드도그", "코어"],
  ["데드버그", "데드버그|데드 버그", "코어"],
  ["케이블 우드찹", "케이블우드찹|케이블 우드찹|우드찹", "코어"],
  ["사이드 벤드", "사이드벤드|사이드 벤드", "코어"],
  ["케틀벨 스윙", "케틀벨스윙|케틀벨 스윙|스윙", "전신"],
  ["로잉머신", "로잉머신|로잉 머신|로잉", "전신"],
  ["사이클", "사이클|바이크|실내자전거|자전거", "전신"],
  ["트레드밀", "트레드밀|러닝머신|런닝머신|걷기|워킹", "전신"]
];

const QP_SINO = { 영: 0, 공: 0, 일: 1, 이: 2, 삼: 3, 사: 4, 오: 5, 육: 6, 칠: 7, 팔: 8, 구: 9, 십: 10, 백: 100, 천: 1000 };
const QP_NATIVE = {
  하나: 1, 한: 1, 둘: 2, 두: 2, 셋: 3, 세: 3, 넷: 4, 네: 4, 다섯: 5,
  여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9, 열: 10, 스물: 20, 스무: 20, 서른: 30,
  마흔: 40, 쉰: 50, 예순: 60, 일흔: 70, 여든: 80, 아흔: 90
};
const QP_UNITS_KR = "킬로그램|킬로그람|킬로|키로|회|개|셋|세트|핀|번|분";
const QP_UNITS_EN = "kg|kilo|sets|set|reps|rep|r|s|pin";
const QP_UNIT_AHEAD = "(?:(?:" + QP_UNITS_KR + ")(?![가-힣])|(?:" + QP_UNITS_EN + ")(?![a-z]))";

function qpNum(v) {
  const n = parseFloat(String(v == null ? "" : v).replace(",", "."));
  return isFinite(n) ? n : null;
}

function qpSinoToNum(run) {
  let total = 0, cur = 0, any = false;
  for (const ch of String(run)) {
    const v = QP_SINO[ch];
    if (v === undefined) return null;
    any = true;
    if (v >= 10) { total += (cur || 1) * v; cur = 0; }
    else cur = cur * 10 + v;
  }
  if (!any) return null;
  return total + cur;
}

function qpWordToNum(word) {
  const w = String(word || "");
  if (QP_NATIVE[w] !== undefined) return QP_NATIVE[w];
  return qpSinoToNum(w);
}

// 열다섯·스물한·서른다섯 같은 합성 수사
const QP_SMALL = { 하나: 1, 한: 1, 둘: 2, 두: 2, 셋: 3, 세: 3, 넷: 4, 네: 4, 다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9 };

const QP_NUM_WORDS = Object.keys(QP_NATIVE).sort((a, b) => b.length - a.length).join("|") + "|[영공일이삼사오육칠팔구십백천]{1,6}";
const QP_NUM_RE = new RegExp("(" + QP_NUM_WORDS + ")\\s*(?=" + QP_UNIT_AHEAD + ")", "g");

function qpRepNumeral(text) {
  let s = String(text == null ? "" : text);
  // 0) 합성 수사 "열다섯" → 15 (앞이 한글이면 낱말 중간이므로 건드리지 않는다)
  s = s.replace(/(열|스물|서른|마흔|쉰|예순|일흔|여든|아흔)\s*(하나|한|둘|두|셋|세|넷|네|다섯|여섯|일곱|여덟|아홉)/g, (m, tens, small, off, whole) => {
    const prev = off > 0 ? whole[off - 1] : "";
    if (/[가-힣0-9]/.test(prev)) return m;
    return String(QP_NATIVE[tens] + QP_SMALL[small]) + " ";
  });
  s = s.replace(QP_NUM_RE, (m, word, off, whole) => {
    const prev = off > 0 ? whole[off - 1] : "";
    if (/[가-힣]/.test(prev) && /[가-힣]$/.test(word) && word.length > 1) return m;
    if (/[가-힣]/.test(prev) && word.length === 1) return m;
    const n = qpWordToNum(word);
    return n == null ? m : String(n) + " ";
  });
  s = s.replace(/(마흔|예순|일흔|여든|아흔|서른|스물|스무|쉰)/g, (m, word, off, whole) => {
    const prev = off > 0 ? whole[off - 1] : "";
    const next = whole[off + m.length] || "";
    if (/[가-힣]/.test(prev) || /[가-힣]/.test(next)) return m;
    return String(QP_NATIVE[word]);
  });
  s = s.replace(/[영공일이삼사오육칠팔구십백천]{2,6}/g, (m, off, whole) => {
    const prev = off > 0 ? whole[off - 1] : "";
    const next = whole[off + m.length] || "";
    if (/[가-힣]/.test(prev) || /[가-힣]/.test(next) || /\d/.test(prev) || /\d/.test(next)) return m;
    const n = qpSinoToNum(m);
    return n == null ? m : String(n);
  });
  return s;
}

export function qpNorm(s) {
  return String(s == null ? "" : s)
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^0-9a-z가-힣]+/g, "");
}

const QP_FILLER = /^(오늘|오늘은|그리고|그다음|또|이제|자|음|어|로|으로|으로는|로는|씩|정도|쯤|약|약간|좀|그냥|무게|중량|완료|했어|했음|했습니다|기록|운동|자세|해줘|해봤어|끝|개|회|세트|셋|세트당|세트씩|매세트|한세트|전부|모두|총|진행|함|했고|하고|하고요)$/;

function qpNameCands(raw) {
  const toks = String(raw == null ? "" : raw).replace(/[,，]/g, " ").replace(/\s+/g, " ").trim().split(" ");
  const base = toks.filter((tk) => tk && !QP_FILLER.test(tk))
    .join(" ")
    .replace(/^(한쪽|양쪽|한발|한팔|한손|각)\s+/, "")
    .trim();
  if (!base) return [];
  const out = [base];
  const stripped = base.replace(/(으로|에서|에게|한테|까지|부터|처럼|보다|로|은|는|이|가|을|를|도|만|와|과|랑|에|씩)$/g, "");
  if (stripped && stripped !== base) out.push(stripped);
  return out.filter(Boolean).map(qpNorm).filter(Boolean);
}

/* 이름 → 회원이 쓰던 종목(있으면 그 이름·부위) 또는 사전 표준 이름 */
function qpMatch(rawName, catalog) {
  const cands = qpNameCands(rawName);
  if (!cands.length) return null;
  const cat = (catalog || []).map((ex) => ({ name: ex.name, part: ex.part || "", n: qpNorm(ex.name) })).filter((x) => x.n);
  const catHit = (canon) => {
    const cn = qpNorm(canon);
    return cat.filter((x) => x.n === cn || x.n.indexOf(cn) === 0 || cn.indexOf(x.n) === 0)[0] || null;
  };

  // 1) 회원이 쓰던 종목 이름과 정확히 일치
  for (const c of cands) {
    const hit = cat.filter((x) => x.n === c)[0];
    if (hit) return { name: hit.name, part: hit.part, matched: true, by: "existing" };
  }

  // 2) 사전(별칭) 매칭 — 긴 키 우선, 정확 > 앞에서 시작 > 포함
  let best = null;
  for (const [canon, keys, part] of QP_DICT) {
    for (const k of String(keys).split("|")) {
      const kn = qpNorm(k);
      if (!kn) continue;
      for (const c of cands) {
        let score = 0;
        if (c === kn) score = 1000 + kn.length;
        else if (c.indexOf(kn) === 0) score = 800 + kn.length;
        else if (c.indexOf(kn) > 0) score = 600 + kn.length;
        else if (kn.indexOf(c) === 0 && c.length >= 2) score = 300 + c.length;
        if (score && (!best || score > best.score)) best = { score, canon, part, cn: qpNorm(canon) };
      }
    }
  }
  if (best) {
    const hit = catHit(best.cn);
    if (hit) return { name: hit.name, part: hit.part || best.part, matched: true, by: "dict" };
    return { name: best.canon, part: best.part, matched: false, by: "dict" };
  }

  // 3) 회원 종목 이름이 문장 안에 들어 있는 경우
  let hit3 = null;
  cat.forEach((x) => {
    cands.forEach((c) => {
      if (x.n.length >= 2 && (c.indexOf(x.n) >= 0 || (c.length >= 2 && x.n.indexOf(c) >= 0))) {
        if (!hit3 || x.n.length > hit3.n.length) hit3 = x;
      }
    });
  });
  if (hit3) return { name: hit3.name, part: hit3.part, matched: true, by: "existing" };

  return { name: String(rawName || "").replace(/\s+/g, " ").trim(), part: "", matched: false, by: "new" };
}

// 부위를 못 찾았을 때 이름으로 짐작
const QP_PART_HINT = [
  ["가슴", /프레스|플라이|푸시업|푸쉬업|크로스오버|딥스|체스트/],
  ["등", /풀다운|풀업|친업|로우|풀오버|데드|로터리/],
  ["어깨", /레이즈|레터럴|숄더|오버헤드|업라이트|델트|페이스/],
  ["이두", /컬(?!\s*업)/],
  ["삼두", /푸시다운|익스텐션|트라이셉|딥스/],
  ["코어", /플랭크|크런치|레그레이즈|레그 레이즈|버드독|데드버그|우드찹|벤드|코어/],
  ["하체", /스쿼트|레그|런지|힙|브릿지|브리지|카프|클램쉘|스텝업|킥백|힌지|풀스루|월싯|워크/]
];
export function qpGuessPart(name) {
  const s = String(name || "");
  for (const [part, re] of QP_PART_HINT) if (re.test(s)) return part;
  return "";
}

// 문장 자르기: 쉼표·줄바꿈·+·/·"그리고"·"하고"·"후"
function qpSplit(text) {
  return String(text == null ? "" : text)
    .replace(/[·•|;；。]/g, ",")
    .replace(/\s*(그리고|그다음|그 다음|다음에|이어서|이후에|하고서|하고요|하고|한 다음|한다음)\s*/g, ",")
    .replace(/\s+(?:후|뒤|후에|뒤에)\s+/g, ",")
    .replace(/[\r\n]+/g, ",")
    .split(/[,、+／/]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

// 한 덩어리("레그프레스 40 10회 3셋") → { name, setList:[{w,r,unit}], ... }
function qpParseSegment(seg) {
  let s = " " + String(seg == null ? "" : seg).replace(/[,，]/g, " ") + " ";
  s = qpRepNumeral(s);

  let bodyweight = false, bwExplicit = false, prefix = "";
  if (/(맨몸|체중|몸무게|바디웨이트|bw)/i.test(s)) {
    bodyweight = true; bwExplicit = true;
    s = s.replace(/맨몸|체중|몸무게|바디웨이트|bw/gi, " ");
  }
  const pm = /(한쪽|양쪽|한발|한팔|한손|각)\s*/.exec(s);
  if (pm) { prefix = pm[1] + " "; s = s.replace(pm[0], " "); }

  let weight = null, unit = "kg", reps = null, sets = null, timeUnit = "";
  let weightExplicit = false, repsExplicit = false, setsExplicit = false;
  let m;

  // 세트 수: 4셋 / 4세트 / 4set / 4s / 4번
  m = /(\d+(?:[.,]\d+)?)\s*(?:개\s*)?(?:세트|셋|sets?(?![a-z])|s(?![a-z])|번)/i.exec(s);
  if (m) { sets = qpNum(m[1]); setsExplicit = true; s = s.replace(m[0], " "); }

  // 횟수: 10회 / 10개 / 10reps / 10r
  m = /(\d+(?:[.,]\d+)?)\s*(?:회|개|reps?(?![a-z])|r(?![a-z]))/i.exec(s);
  if (m) { reps = qpNum(m[1]); repsExplicit = true; s = s.replace(m[0], " "); }

  // NxM 표기: 10x4 → 10회 4세트, 80x10 → 80kg 10회
  m = /(\d+(?:[.,]\d+)?)\s*[x×*]\s*(\d+(?:[.,]\d+)?)/i.exec(s);
  if (m) {
    const a = qpNum(m[1]), b = qpNum(m[2]);
    if (a > 15 && b <= 30) { if (weight === null) weight = a; if (reps === null) reps = b; }
    else { if (reps === null) reps = a; if (sets === null) sets = b; }
    s = s.replace(m[0], " ");
  }

  // 시간: 30초 / 3분 → 횟수 자리에 담는다 (플랭크·유산소·인터벌)
  m = /(\d+(?:[.,]\d+)?)\s*(초|분)(?![가-힣])/.exec(s);
  if (m && reps === null) { reps = qpNum(m[1]); repsExplicit = true; timeUnit = m[2]; s = s.replace(m[0], " "); }

  // 무게(단위 있음): 80kg / 80키로
  m = /(\d+(?:[.,]\d+)?)\s*(?:kg|킬로그램|킬로그람|킬로|키로|kilo|k(?![a-z]))/i.exec(s);
  if (m) { weight = qpNum(m[1]); unit = "kg"; weightExplicit = true; s = s.replace(m[0], " "); }

  // 핀 무게: 7핀
  m = /(\d+(?:[.,]\d+)?)\s*(?:핀|pin)/i.exec(s);
  if (m && weight === null) { weight = qpNum(m[1]); unit = "핀"; weightExplicit = true; s = s.replace(m[0], " "); }

  // 남은 맨숫자
  const bare = [];
  s = s.replace(/\d+(?:[.,]\d+)?/g, (mm) => { bare.push(qpNum(mm)); return " "; });

  const bare0 = bare.slice();
  const setList = [];
  let setsSpecified = sets != null;

  // "사레레 15 15 15" — 같은 숫자 셋은 (무게·횟수) 한 세트 × 3세트
  if (bare.length === 3 && bare[0] === bare[1] && bare[1] === bare[2] && reps === null && sets === null) {
    weight = bare[0]; reps = bare[0]; sets = 3; setsSpecified = true;
    bare.length = 0;
  }

  if (bare.length >= 3 && reps === null && sets === null && bare.slice(1).every((v) => v === bare[1])) {
    // "사레레 5 15 15 15" → 5kg × 15회 × 3세트
    weight = bare[0]; reps = bare[1]; sets = bare.length - 1; setsSpecified = true;
  } else if (bare.length >= 4 && bare.length % 2 === 0 && reps === null && sets === null) {
    for (let i = 0; i < bare.length; i += 2) setList.push({ w: bare[i], r: bare[i + 1] });
    sets = setList.length; setsSpecified = true;
  } else if (reps !== null && sets !== null && bare.length === sets) {
    bare.forEach((w) => setList.push({ w, r: reps }));
  } else {
    let bi = 0;
    if (weight === null && bi < bare.length) weight = bare[bi++];
    if (reps === null && bi < bare.length) reps = bare[bi++];
    if (sets === null && bi < bare.length && bare[bi] <= 12) { sets = bare[bi++]; setsSpecified = true; }
    let rest = bare.slice(bi);
    if (rest.length && reps !== null && sets === null) {
      setList.length = 0;
      for (let i = 0; i + 1 < rest.length && setList.length < 12; i += 2) setList.push({ w: rest[i], r: rest[i + 1] });
      if (!setList.length) setList.push({ w: weight, r: reps });
      sets = setList.length; setsSpecified = true;
    }
  }

  if (!setList.length) {
    const cnt = (sets && sets > 0 && sets <= 12) ? Math.round(sets) : 1;
    for (let i = 0; i < cnt; i++) setList.push({ w: weight, r: reps });
  }

  if (weight === null && !bodyweight) bodyweight = true;
  if (!bare0.length && weight === null && reps === null && sets === null) setList.length = 0;
  setList.forEach((st) => { st.unit = unit; st.bodyweight = bodyweight; st.bwExplicit = bwExplicit; st.prefix = prefix; st.time = timeUnit; });

  const name = String(s).replace(/\s+/g, " ").trim();
  return { raw: String(seg || "").trim(), name, weight, unit, reps, sets, setsSpecified, setList, bodyweight,
    bare: bare0, weightExplicit, repsExplicit, setsExplicit, bwExplicit };
}

// 맨몸 종목 — 무게를 안 말하면 숫자를 횟수로 읽는다
const QP_BW = ["풀업", "친업", "딥스", "푸시업", "크런치", "플랭크", "사이드 플랭크", "행잉 레그레이즈", "사이드 벤드", "버드독", "데드버그", "클램쉘", "몬스터 워크", "월싯"];

// 수업 메모로 보낼 말 — 종목·숫자가 없거나, 세트/횟수 없이 이런 말이 있으면 메모
const QP_NOTE_RE = /(워밍업|준비운동|쿨다운|마무리|스트레칭|통증|아프|아팠|아픈|아퍼|주의|조심|컨디션|피로|힘들|무리|잘\s*됨|잘\s*진행|잘했|좋았|괜찮|문제|불편|자세|코칭|큐|느낌|호흡|체크|측정|인바디|체중|석회|뻐근|결림|당김|붓기|소리|각도|좌우|교정|연습|설명|피드백)/;

export function isNotePhrase(seg) {
  const t = String(seg || "").trim();
  if (!t) return false;
  return QP_NOTE_RE.test(t);
}

/**
 * 수업 한 줄/음성 문장 → { items:[{name,part,setList,raw,matched}], notes:[문장] }
 * catalog: 회원이 예전에 쓴 종목 [{name, part}] — 있으면 이름·부위를 그대로 맞춘다.
 */
export function parseSession(text, catalog) {
  const segs = qpSplit(text);
  const items = [];
  const notes = [];
  const pushNote = (t) => {
    const v = String(t || "").replace(/\s+/g, " ").trim();
    if (!v || v.length < 2) return;
    const norm = qpNorm(v);
    if (!norm || notes.some((n) => qpNorm(n) === norm)) return;
    notes.push(v);
  };

  segs.forEach((seg) => {
    const p = qpParseSegment(seg);
    const hasNumber = !!(p.bare.length || p.weightExplicit || p.repsExplicit || p.setsExplicit);
    const nameText = p.name;

    // 1) 숫자가 없으면 통째로 메모 문장
    if (!p.setList.length || !hasNumber) { pushNote(seg); return; }

    // 2) 이름 없이 숫자만 이어짐 → 바로 앞 종목에 세트 추가
    if (!nameText) {
      const prev = items[items.length - 1];
      if (prev) {
        prev.setList = prev.setList.concat(p.setList);
        prev.sets = prev.setList.length;
        prev.raw += " + " + p.raw;
      } else pushNote(seg);
      return;
    }

    const hit = qpMatch(nameText, catalog);
    if (!hit) { pushNote(seg); return; }

    // 3) 종목으로 못 알아봤고, 워밍업·통증·자세 같은 말이면 메모로 (세트/횟수 단위가 없을 때만)
    if (!hit.matched && isNotePhrase(seg) && !p.setsExplicit && !p.repsExplicit) { pushNote(seg); return; }

    let setList = p.setList;
    // 맨몸 종목인데 무게를 말하지 않았다면 앞 숫자는 횟수로 ("풀업 10 3")
    if (QP_BW.indexOf(hit.name) >= 0 && !p.weightExplicit && p.bare.length && p.bare.length <= 2 && !p.repsExplicit && !p.setsExplicit) {
      const reps = p.bare[0];
      const cnt = p.bare.length > 1 ? p.bare[1] : 1;
      setList = [];
      for (let i = 0; i < Math.min(Math.max(cnt, 1), 12); i++) {
        setList.push({ w: null, r: reps, unit: "kg", bodyweight: true, bwExplicit: p.bwExplicit, prefix: p.prefix || "" });
      }
    }

    items.push({
      raw: p.raw,
      name: hit.name,
      part: hit.part || qpGuessPart(hit.name),
      matched: hit.matched,
      by: hit.by,
      setList,
      sets: setList.length,
      setsSpecified: p.setsSpecified,
      reps: p.reps,
      weight: p.weight,
      unit: p.unit,
      bodyweight: p.bodyweight
    });
  });

  return { items, notes };
}

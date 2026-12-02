// ===== 🎙️ 한 줄/음성 입력 — 로컬 스마트 파서 (API 없이 즉시 동작) =====
// "벤치 80 10회 4셋, 인클라인 덤벨 24 12 3셋" 같은 한국어 문장을 종목·무게·횟수·세트로 나눈다.

const QP_DICT = [
  ["벤치프레스", "벤치프레스|벤치|벤치 프레스|벤치프레스 머신|벤치 머신"],
  ["인클라인 벤치프레스", "인클라인벤치프레스|인클라인 벤치|인클라인벤치|인클 벤치"],
  ["인클라인 덤벨 프레스", "인클라인덤벨프레스|인클라인 덤벨|인클라인덤벨|인클 덤벨|인클라인 덤벨프레스"],
  ["덤벨 프레스", "덤벨프레스|덤벨 프레스"],
  ["체스트프레스 머신", "체스트프레스|체스트 프레스|체프|체스트프레스머신"],
  ["케이블 크로스오버", "케이블크로스오버|케이블 크로스오버|크로스오버"],
  ["펙덱 플라이", "펙덱플라이|펙덱 플라이|펙덱|플라이"],
  ["푸시업", "푸시업|푸쉬업|팔굽혀펴기|팔굽혀 펴기"],
  ["딥스", "딥스|딥스머신|어시스트 딥스|어시스트딥스"],
  ["숄더프레스 머신", "숄더프레스|숄더 프레스|숄프|숄더프레스머신"],
  ["오버헤드 프레스", "오버헤드프레스|오버헤드|오버헤드 프레스|밀프|밀리터리프레스|밀리터리 프레스|ohp"],
  ["덤벨 숄더 프레스", "덤벨숄더프레스|덤벨 숄더 프레스|덤벨숄더|덤벨 숄더"],
  ["사이드 레터럴 레이즈", "사이드레터럴레이즈|사이드 레터럴 레이즈|사레레|사이드레터럴|레터럴레이즈"],
  ["프론트 레이즈", "프론트레이즈|프론트 레이즈|프론레이즈"],
  ["업라이트 로우", "업라이트로우|업라이트 로우"],
  ["리버스 펙덱", "리버스펙덱|리버스 펙덱|리어델트|리어 델트"],
  ["랫풀다운", "랫풀다운|랫 풀다운|랫풀|랫풀다운머신"],
  ["풀업", "풀업|턱걸이|풀 업"],
  ["친업", "친업|친 업"],
  ["바벨 로우", "바벨로우|바벨 로우"],
  ["T바 로우", "t바로우|t바 로우|티바로우|티바 로우"],
  ["시티드 로우", "시티드로우|시티드 로우|케이블로우|케이블 로우|시티드로우머신"],
  ["원암 케이블 로우", "원암케이블로우|원암 케이블 로우|원암로우|원암 로우"],
  ["원암 덤벨 로우", "원암덤벨로우|원암 덤벨 로우|덤벨로우|덤벨 로우"],
  ["페이스 풀", "페이스풀|페이스 풀"],
  ["풀오버", "풀오버|덤벨풀오버|덤벨 풀오버"],
  ["데드리프트", "데드리프트|데드|바벨데드|바벨 데드"],
  ["루마니안 데드리프트", "루마니안데드리프트|루마니안 데드리프트|루마니안|루마니안데드|루데드|rdl"],
  ["스쿼트", "스쿼트|스퀏|바벨스쿼트|바벨 스쿼트"],
  ["스미스 스쿼트", "스미스스쿼트|스미스 스쿼트|스미스|스미스머신"],
  ["프론트 스쿼트", "프론트스쿼트|프론트 스쿼트"],
  ["레그프레스", "레그프레스|레그 프레스|레그프"],
  ["레그 컬", "레그컬|레그 컬|레그컬머신"],
  ["레그 익스텐션", "레그익스텐션|레그 익스텐션|레그익"],
  ["런지", "런지|원암런지|원암 런지|런지스"],
  ["힙 쓰러스트", "힙쓰러스트|힙 쓰러스트|힙쓰러|힙쓰러스트머신"],
  ["힙 어브덕션", "힙어브덕션|힙 어브덕션|어브덕션|힙어브덕터"],
  ["카프 레이즈", "카프레이즈|카프 레이즈|카프|카프레이즈머신"],
  ["케이블 컬", "케이블컬|케이블 컬"],
  ["덤벨 컬", "덤벨컬|덤벨 컬"],
  ["바벨 컬", "바벨컬|바벨 컬"],
  ["해머 컬", "해머컬|해머 컬"],
  ["프리처 컬", "프리처컬|프리처 컬"],
  ["케이블 푸시다운", "케이블푸시다운|케이블 푸시다운|푸시다운|트라이셉스푸시다운|트라이셉스 푸시다운"],
  ["트라이셉스 익스텐션", "트라이셉스익스텐션|트라이셉스|오버헤드익스텐션|오버헤드 익스텐션"],
  ["행잉 레그레이즈", "행잉레그레이즈|행잉 레그레이즈|레그레이즈|레그 레이즈|행잉"],
  ["크런치", "크런치|케이블크런치|케이블 크런치"],
  ["플랭크", "플랭크"],
  ["케이블 우드찹", "케이블우드찹|케이블 우드찹|우드찹"],
  ["사이드 벤드", "사이드벤드|사이드 벤드"],
  ["스텝업", "스텝업|스텝 업"],
  ["글루트 킥백", "글루트킥백|글루트 킥백|킥백"]
];

const QP_SINO = { 영: 0, 공: 0, 일: 1, 이: 2, 삼: 3, 사: 4, 오: 5, 육: 6, 칠: 7, 팔: 8, 구: 9, 십: 10, 백: 100, 천: 1000 };
const QP_NATIVE = {
  하나: 1, 한: 1, 둘: 2, 두: 2, 셋: 3, 세: 3, 넷: 4, 네: 4, 다섯: 5,
  여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9, 열: 10, 스물: 20, 스무: 20, 서른: 30,
  마흔: 40, 쉰: 50, 예순: 60, 일흔: 70, 여든: 80, 아흔: 90
};
// 단위 — 한글 단위 뒤에는 '\b'가 안 먹으므로(한글은 낱말 문자로 안 쳐준다) 뒤 글자 검사로 막는다
const QP_UNITS_KR = "킬로그램|킬로그람|킬로|키로|회|개|셋|세트|핀|번";
const QP_UNITS_EN = "kg|kilo|sets|set|reps|rep|r|s|pin";
const QP_UNIT_AHEAD = "(?:(?:" + QP_UNITS_KR + ")(?![가-힣])|(?:" + QP_UNITS_EN + ")(?![a-z]))";

function qpNum(v) {
  const n = parseFloat(String(v == null ? "" : v).replace(",", "."));
  return isFinite(n) ? n : null;
}

// 한글 수사 → 숫자 ("팔십" → 80, "백이십" → 120, "이십사" → 24, "삼팔" → 38)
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

// 말로 받아쓴 수사를 숫자로 바꾼다. ("팔십 킬로", "세 세트", "이십사개")
const QP_NUM_WORDS = Object.keys(QP_NATIVE).sort((a, b) => b.length - a.length).join("|") + "|[영공일이삼사오육칠팔구십백천]{1,6}";
const QP_NUM_RE = new RegExp("(" + QP_NUM_WORDS + ")\\s*(?=" + QP_UNIT_AHEAD + ")", "g");

function qpRepNumeral(text) {
  let s = String(text == null ? "" : text);
  // 1) 수사 + 단위 (붙여 쓴 경우 포함)
  s = s.replace(QP_NUM_RE, (m, word, off, whole) => {
    const prev = off > 0 ? whole[off - 1] : "";
    if (/[가-힣]/.test(prev) && /[가-힣]$/.test(word) && word.length > 1) return m;
    if (/[가-힣]/.test(prev) && word.length === 1) return m;      // "이두", "삼두" 같은 단어 중간
    const n = qpWordToNum(word);
    return n == null ? m : String(n) + " ";
  });
  // 2) 단독으로 쓰인 열단위 토박이 수사 ("예순 12회") — 앞뒤가 한글이면 건드리지 않는다
  s = s.replace(/(마흔|예순|일흔|여든|아흔|서른|스물|스무|쉰)/g, (m, word, off, whole) => {
    const prev = off > 0 ? whole[off - 1] : "";
    const next = whole[off + m.length] || "";
    if (/[가-힣]/.test(prev) || /[가-힣]/.test(next)) return m;
    return String(QP_NATIVE[word]);
  });
  // 3) 단독으로 쓰인 두 글자 이상 한자 수사 ("팔십", "백이십") — 앞뒤가 한글이면 건드리지 않는다
  s = s.replace(/[영공일이삼사오육칠팔구십백천]{2,6}/g, (m, off, whole) => {
    const prev = off > 0 ? whole[off - 1] : "";
    const next = whole[off + m.length] || "";
    if (/[가-힣]/.test(prev) || /[가-힣]/.test(next) || /\d/.test(prev) || /\d/.test(next)) return m;
    const n = qpSinoToNum(m);
    return n == null ? m : String(n);
  });
  return s;
}

function qpNorm(s) {
  return String(s == null ? "" : s)
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^0-9a-z가-힣]+/g, "");
}

// 조사·군더더기 떼기 — 이름 후보를 여러 개 만들어 매칭에 쓴다
const QP_FILLER = /^(오늘|오늘은|그리고|그다음|또|이제|자|음|어|로|으로|으로는|로는|씩|정도|쯤|약|약간|좀|그냥|무게|중량|완료|했어|했음|했습니다|기록|운동|자세|해줘|해봤어|끝|개|회|세트|셋|세트당|세트씩|매세트|한세트|전부|모두)$/;
function qpNameCands(raw) {
  const toks = String(raw == null ? "" : raw).replace(/[,，]/g, " ").replace(/\s+/g, " ").trim().split(" ");
  const base = toks.filter(tk => tk && !QP_FILLER.test(tk))
    .join(" ")
    .replace(/^(한쪽|양쪽|한발|한팔|한손|각)\s+/, "")
    .trim();
  if (!base) return [];
  const out = [base];
  const stripped = base.replace(/(으로|에서|에게|한테|까지|부터|처럼|보다|로|은|는|이|가|을|를|도|만|와|과|랑|에|씩)$/g, "");
  if (stripped && stripped !== base) out.push(stripped);
  return out.filter(Boolean).map(qpNorm).filter(Boolean);
}

// 이름 → 오늘 종목(exercise id) 또는 사전 표준 이름
function qpMatch(rawName, catalog) {
  const cands = qpNameCands(rawName);
  if (!cands.length) return null;
  const cat = (catalog || []).map(ex => ({ id: ex.id, name: ex.name, n: qpNorm(ex.name) })).filter(x => x.n);

  // 1) 오늘 종목 이름과 정확히 일치
  for (const c of cands) {
    const hit = cat.filter(x => x.n === c)[0];
    if (hit) return { id: hit.id, name: hit.name, matched: true, by: "existing" };
  }

  // 2) 사전(별칭) 매칭 — 정확 > 앞에서 시작 > 포함, 긴 키 우선
  let best = null;
  QP_DICT.forEach(([canon]) => {});
  for (const [canon, keys] of QP_DICT) {
    for (const k of String(keys).split("|")) {
      const kn = qpNorm(k);
      if (!kn) continue;
      for (const c of cands) {
        let score = 0;
        if (c === kn) score = 1000 + kn.length;
        else if (c.indexOf(kn) === 0) score = 800 + kn.length;
        else if (c.indexOf(kn) > 0) score = 600 + kn.length;
        else if (kn.indexOf(c) === 0 && c.length >= 2) score = 300 + c.length;
        if (score && (!best || score > best.score)) best = { score, canon, cn: qpNorm(canon) };
      }
    }
  }
  if (best) {
    const hit = cat.filter(x => x.n === best.cn || x.n.indexOf(best.cn) === 0 || best.cn.indexOf(x.n) === 0)[0];
    if (hit) return { id: hit.id, name: hit.name, matched: true, by: "dict" };
    return { id: null, name: best.canon, matched: false, by: "dict" };
  }

  // 3) 오늘 종목 이름이 문장 안에 들어 있는 경우 ("레그컬머신" → "레그 컬")
  let hit3 = null;
  cat.forEach(x => {
    cands.forEach(c => {
      if (x.n.length >= 2 && (c.indexOf(x.n) >= 0 || (c.length >= 2 && x.n.indexOf(c) >= 0))) {
        if (!hit3 || x.n.length > hit3.n.length) hit3 = x;
      }
    });
  });
  if (hit3) return { id: hit3.id, name: hit3.name, matched: true, by: "existing" };

  return { id: null, name: String(rawName || "").replace(/\s+/g, " ").trim(), matched: false, by: "new" };
}

// 문장 자르기: 쉼표·줄바꿈·+·/·"그리고"
function qpSplit(text) {
  return String(text == null ? "" : text)
    .replace(/[·•|;；。]/g, ",")
    .replace(/\s*(그리고|그다음|그 다음|다음에|이어서|이후에|하고|하고요)\s*/g, ",")
    .replace(/[\r\n]+/g, ",")
    .split(/[,、+／/]/)
    .map(s => s.trim())
    .filter(Boolean);
}

// 한 덩어리("벤치 80 10회 4셋") → { name, sets:[{w,r,unit,prefix}], ... }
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

  let weight = null, unit = "kg", reps = null, sets = null;
  let weightExplicit = false, repsExplicit = false, setsExplicit = false;
  let m;

  // 1) 세트 수: 4셋 / 4세트 / 4set / 4s / 4번
  m = /(\d+(?:[.,]\d+)?)\s*(?:개\s*)?(?:세트|셋|sets?(?![a-z])|s(?![a-z])|번)/i.exec(s);
  if (m) { sets = qpNum(m[1]); setsExplicit = true; s = s.replace(m[0], " "); }

  // 2) 횟수: 10회 / 10개 / 10reps / 10r
  m = /(\d+(?:[.,]\d+)?)\s*(?:회|개|reps?(?![a-z])|r(?![a-z]))/i.exec(s);
  if (m) { reps = qpNum(m[1]); repsExplicit = true; s = s.replace(m[0], " "); }

  // 3) NxM 표기: 10x4 → 10회 4세트, 80x10 → 80kg 10회, 5x5 → 5회 5세트
  m = /(\d+(?:[.,]\d+)?)\s*[x×*]\s*(\d+(?:[.,]\d+)?)/i.exec(s);
  if (m) {
    const a = qpNum(m[1]), b = qpNum(m[2]);
    if (a > 15 && b <= 30) { if (weight === null) weight = a; if (reps === null) reps = b; }
    else { if (reps === null) reps = a; if (sets === null) sets = b; }
    s = s.replace(m[0], " ");
  }

  // 4) 무게(단위 있음): 80kg / 80키로 / 80킬로
  m = /(\d+(?:[.,]\d+)?)\s*(?:kg|킬로그램|킬로그람|킬로|키로|kilo|k(?![a-z]))/i.exec(s);
  if (m) { weight = qpNum(m[1]); unit = "kg"; weightExplicit = true; s = s.replace(m[0], " "); }

  // 5) 핀 무게: 7핀
  m = /(\d+(?:[.,]\d+)?)\s*(?:핀|pin)/i.exec(s);
  if (m && weight === null) { weight = qpNum(m[1]); unit = "핀"; weightExplicit = true; s = s.replace(m[0], " "); }

  // 6) 남은 맨숫자
  const bare = [];
  s = s.replace(/\d+(?:[.,]\d+)?/g, (mm) => { bare.push(qpNum(mm)); return " "; });

  const bare0 = bare.slice();
  const setList = [];
  let setsSpecified = sets != null;

  // "사레레 15 15 15" — 같은 숫자 셋은 (무게·횟수) 한 세트 × 3세트로 본다
  if (bare.length === 3 && bare[0] === bare[1] && bare[1] === bare[2] && reps === null && sets === null) {
    weight = bare[0]; reps = bare[0]; sets = 3; setsSpecified = true;
    bare.length = 0;
  }

  if (bare.length >= 4 && bare.length % 2 === 0 && reps === null && sets === null) {
    // (무게, 횟수) 쌍 — 세트마다 무게가 다를 때: "스쿼트 100 5 110 5 120 3"
    for (let i = 0; i < bare.length; i += 2) setList.push({ w: bare[i], r: bare[i + 1] });
    sets = setList.length;
    setsSpecified = true;
  } else if (reps !== null && sets !== null && bare.length === sets) {
    // 무게만 나열: "레그프레스 100 110 120 10회 3셋"
    bare.forEach(w => setList.push({ w, r: reps }));
  } else {
    let bi = 0;
    if (weight === null && bi < bare.length) weight = bare[bi++];
    if (reps === null && bi < bare.length) reps = bare[bi++];
    if (sets === null && bi < bare.length && bare[bi] <= 12) { sets = bare[bi++]; setsSpecified = true; }
    const rest = bare.slice(bi);
    if (rest.length && reps !== null && sets === null) {
      // ("벤치 80 8 90 8" 같은 나머지) — (무게,횟수) 쌍으로
      setList.length = 0;
      for (let i = 0; i + 1 < rest.length && setList.length < 12; i += 2) setList.push({ w: rest[i], r: rest[i + 1] });
      if (!setList.length) setList.push({ w: weight, r: reps });
      sets = setList.length;
      setsSpecified = true;
    }
  }

  if (!setList.length) {
    const cnt = (sets && sets > 0 && sets <= 12) ? Math.round(sets) : 1;
    for (let i = 0; i < cnt; i++) setList.push({ w: weight, r: reps });
  }

  if (weight === null && !bodyweight) bodyweight = true;   // 무게를 안 말했으면 맨몸/이전 무게로
  if (!bare0.length && weight === null && reps === null && sets === null) setList.length = 0; // 숫자가 아예 없으면 채울 게 없다
  setList.forEach(st => { st.unit = unit; st.bodyweight = bodyweight; st.bwExplicit = bwExplicit; st.prefix = prefix; });

  const name = String(s).replace(/\s+/g, " ").trim();
  return { raw: String(seg || "").trim(), name, weight, unit, reps, sets, setsSpecified, setList, bodyweight,
           bare: bare0, weightExplicit, repsExplicit, setsExplicit, bwExplicit };
}

// 맨몸 종목 — 무게를 안 말하면 숫자를 횟수로 읽는다
const QP_BW = ["풀업", "친업", "딥스", "푸시업", "크런치", "플랭크", "행잉 레그레이즈", "사이드 벤드"];

// 전체 문장 → 항목 목록
// catalog: 오늘 화면에 있는 종목 [{id,name}]
function quickParse(text, catalog) {
  const segs = qpSplit(text);
  const items = [];
  segs.forEach(seg => {
    const p = qpParseSegment(seg);
    if (!p.setList.length) return;
    const nameText = p.name;
    if (!nameText && items.length) {
      // 이름 없이 숫자만 이어진 경우 → 바로 앞 종목에 세트를 덧붙인다
      const prev = items[items.length - 1];
      prev.setList = prev.setList.concat(p.setList);
      prev.sets = prev.setList.length;
      prev.setsSpecified = true;
      prev.raw += " + " + p.raw;
      return;
    }
    if (!nameText) return;
    const hit = qpMatch(nameText, catalog);
    if (!hit) return;
    // 맨몸 종목(풀업·딥스 등)인데 무게를 말하지 않았다면, 앞 숫자는 횟수로 읽는다 ("풀업 10 3")
    let setList = p.setList;
    if (QP_BW.indexOf(hit.name) >= 0 && !p.weightExplicit && p.bare.length && p.bare.length <= 2 && !p.repsExplicit && !p.setsExplicit) {
      const reps = p.bare[0];
      const sets = p.bare.length > 1 ? p.bare[1] : 1;
      setList = [];
      for (let i = 0; i < Math.min(Math.max(sets, 1), 12); i++) {
        setList.push({ w: null, r: reps, unit: "kg", bodyweight: true, bwExplicit: p.bwExplicit, prefix: p.prefix || "" });
      }
    }
    items.push({
      raw: p.raw,
      name: hit.name,
      exId: hit.id,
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
  return items;
}

if (typeof module !== "undefined") module.exports = { quickParse, qpParseSegment, qpRepNumeral, qpMatch, qpSplit, qpNorm };

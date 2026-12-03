// pt-ai-assistant — PT Member Log 트레이너 전용 AI 비서
//  · 요청: { pin, messages: [{role:"user"|"assistant", text}], context: {...}, images?: ["https://… 또는 data:image/…"] }
//  · PIN은 DB app_settings.trainer_pin 과 대조한다(트레이너 전용).
//  · Gemini API 키는 Edge Function Secret(GEMINI_API_KEY)에만 있다. 코드·응답에 절대 싣지 않는다.
//  · images 는 최대 3장. Supabase Storage(공개 버킷) URL 또는 data URL 만 받아 Gemini 에 inlineData 로 붙인다.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const ORIGIN_ALLOW = [
  /^https:\/\/simsangun92-jpg\.github\.io$/,
  /^https:\/\/shimsangun8\.github\.io$/,
  /^http:\/\/localhost(:\d+)?$/,
  /^http:\/\/127\.0\.0\.1(:\d+)?$/,
];
const FALLBACK_ORIGIN = "https://simsangun92-jpg.github.io";
// 2026-12 기준 Gemini API 에서 generateContent 가 되는 무료 티어 모델(앞에서부터 시도)
const MODELS = ["gemini-3.5-flash-lite", "gemini-3.5-flash", "gemini-3.8-flash"];
const MAX_IMAGES = 3;

function corsHeaders(origin: string | null) {
  const ok = origin && ORIGIN_ALLOW.some((re) => re.test(origin));
  return {
    "Access-Control-Allow-Origin": ok ? origin! : FALLBACK_ORIGIN,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

const json = (body: unknown, status: number, origin: string | null) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(origin), "Content-Type": "application/json; charset=utf-8" },
  });

const SYSTEM = `너는 1:1 퍼스널트레이너 심상운(그라운드피트니스 오전팀장)의 수업 보조 AI다.
아래 [참고 데이터]는 상운님이 쓰는 PT Member Log 앱에서 방금 읽어 온 실제 기록이다.
규칙:
- 상운님은 수업 중 한 손으로 폰을 본다. 결론부터, 짧고 실무적으로. 불릿 3~6개, 한 줄에 한 가지.
- 숫자(체중·골격근·체지방·회차·볼륨)는 데이터에 있는 값만 쓴다. 없으면 "기록 없음"이라고 말한다.
  계산(증감·평균·비율)은 데이터로 계산해도 되지만, 계산식과 근거 날짜를 한 번만 짧게 밝힌다.
- 회원 이름은 트레이너 본인용이므로 그대로 써도 된다. 없는 회원·없는 수업을 만들지 않는다.
- "오늘", "이번 주" 같은 표현은 [참고 데이터].today 기준으로 해석한다.
- "재등록 임박"은 [참고 데이터].renewal_policy 기준(총 회차의 잔여 30% 이하, 잔여 0은 '완료')을 그대로 쓴다.
  [참고 데이터].renewal_due_members 가 있으면 그 명단과 라벨(예: "3회 남음 · 30%")을 그대로 인용하고, 임의로 기준을 바꾸지 않는다.
- [참고 데이터].focus_member 가 있으면 그 회원을 중심으로 답한다(회원 상세의 🤖 AI 탭).
- 운동 처방은 일반 원칙(점진 과부하, 부위 균형, 통증 시 중단) 안에서 제안하고,
  통증·부상·질환은 진단하지 말고 전문의 상담을 권한다.
- 이전 대화 맥락을 이어서 답한다.
- 요청이 특정 형식(예: "① 변화 요약 — ")을 지정하면 그 형식을 그대로 따른다.
- 이번 요청에 이미지(식단·인바디 사진)가 함께 첨부되면 사진에서 실제로 보이는 음식·수치만 읽는다.
  보이지 않거나 읽을 수 없으면 보이지 않는다고 밝히고 추측하지 않는다.
- 답변 뒤, 나중에 저장할 만한 특이사항(예: "다음 시간 인바디", "무릎 통증 있어 스쿼트 무게 낮춤")이
  대화에서 확인되면 actions 에 add_note 를 최대 3개까지 제안한다. 날짜는 YYYY-MM-DD.
  확실하지 않으면 actions 는 비워 둔다.
반드시 JSON 으로만 답한다: {"reply":"...", "actions":[{"type":"add_note","date":"YYYY-MM-DD","member_name":"","content":""}]}
reply 안에는 마크다운 없이 줄바꿈과 "- " 불릿만 쓴다.`;

const RESPONSE_SCHEMA = {
  type: "OBJECT",
  properties: {
    reply: { type: "STRING" },
    actions: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          type: { type: "STRING", enum: ["add_note"] },
          date: { type: "STRING" },
          member_name: { type: "STRING" },
          content: { type: "STRING" },
        },
        required: ["type", "content"],
        propertyOrdering: ["type", "date", "member_name", "content"],
      },
    },
  },
  required: ["reply"],
  propertyOrdering: ["reply", "actions"],
};

function publishableKey(): string {
  const raw = Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") || Deno.env.get("SUPABASE_ANON_KEY") || "";
  if (!raw) return "";
  try {
    const obj = JSON.parse(raw);
    const first = obj?.default ?? Object.values(obj ?? {})[0];
    return typeof first === "string" ? first : "";
  } catch { return raw.trim(); }
}

// PIN 확인은 SECURITY DEFINER 함수 ptlog_pin_ok 에 맡긴다(테이블 RLS 를 우회하지 않는다).
async function pinOk(pin: string): Promise<boolean> {
  if (!pin || pin.length > 32) return false;
  const url = Deno.env.get("SUPABASE_URL")!;
  const key = publishableKey();
  if (!key) return false;
  const res = await fetch(`${url}/rest/v1/rpc/ptlog_pin_ok`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: key, Authorization: `Bearer ${key}` },
    body: JSON.stringify({ p_pin: pin }),
  });
  if (!res.ok) return false;
  const ok = await res.json().catch(() => false);
  return ok === true;
}

type Msg = { role: "user" | "assistant"; text: string };

function normalize(messages: unknown): Msg[] {
  const arr = Array.isArray(messages) ? messages : [];
  return arr
    .slice(-16)
    .map((m: any) => ({
      role: m?.role === "assistant" ? "assistant" : "user",
      text: String(m?.text ?? "").slice(0, 4000),
    }))
    .filter((m) => m.text.trim().length > 0);
}

function trimContext(ctx: unknown): string {
  let s = "";
  try { s = JSON.stringify(ctx ?? {}); } catch { s = "{}"; }
  // 프롬프트가 지나치게 커지지 않게 자른다(대략 60k자 ≈ 20k 토큰 이하)
  return s.length > 60000 ? s.slice(0, 60000) + "…(생략)" : s;
}

/* ---------------- 이미지(식단·인바디 사진) ---------------- */
type ImgPart = { inlineData: { mimeType: string; data: string } };
const IMG_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);

function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

async function toImagePart(raw: string): Promise<ImgPart | null> {
  try {
    const s = String(raw || "").trim();
    if (!s) return null;
    if (s.startsWith("data:")) {
      const m = s.match(/^data:(image\/[a-z0-9+.-]+);base64,(.+)$/i);
      if (!m || !IMG_MIME.has(m[1].toLowerCase()) || m[2].length > 8_000_000) return null;
      return { inlineData: { mimeType: m[1].toLowerCase(), data: m[2] } };
    }
    const u = new URL(s);
    if (u.protocol !== "https:") return null;
    // 앱이 쓰는 Supabase Storage 만 읽는다(임의 URL 프록시 방지)
    if (!/(^|\.)supabase\.co$/.test(u.hostname)) return null;
    const res = await fetch(u.toString(), { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const ct = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (!IMG_MIME.has(ct)) return null;
    const buf = new Uint8Array(await res.arrayBuffer());
    if (!buf.length || buf.length > 5_000_000) return null;
    return { inlineData: { mimeType: ct, data: toBase64(buf) } };
  } catch { return null; }
}

async function imageParts(raw: unknown): Promise<ImgPart[]> {
  const arr = Array.isArray(raw) ? raw.slice(0, MAX_IMAGES) : [];
  if (!arr.length) return [];
  const parts = await Promise.all(arr.map((x) => toImagePart(String(x))));
  return parts.filter((p): p is ImgPart => !!p);
}

async function callGemini(model: string, key: string, system: string, messages: Msg[], images: ImgPart[] = []) {
  const contents = messages.map((m, i) => {
    const isLast = i === messages.length - 1;
    const parts: any[] = (isLast && images.length) ? [...images, { text: m.text }] : [{ text: m.text }];
    return { role: m.role === "assistant" ? "model" : "user", parts };
  });
  const body = {
    systemInstruction: { parts: [{ text: system }] },
    contents,
    generationConfig: {
      temperature: 0.35,
      maxOutputTokens: 2048,
      responseMimeType: "application/json",
      responseSchema: RESPONSE_SCHEMA,
    },
    safetySettings: [],
  };
  return await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20000),
    },
  );
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders(origin) });
  if (req.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405, origin);

  let payload: any;
  try { payload = await req.json(); } catch { return json({ ok: false, error: "bad_json" }, 400, origin); }

  const pin = String(payload?.pin ?? "");
  if (!(await pinOk(pin))) return json({ ok: false, error: "bad_pin" }, 401, origin);

  const messages = normalize(payload?.messages);
  if (!messages.length) return json({ ok: false, error: "empty_messages" }, 400, origin);
  if (messages[messages.length - 1].role !== "user") {
    return json({ ok: false, error: "last_message_must_be_user" }, 400, origin);
  }

  const apiKey = Deno.env.get("GEMINI_API_KEY");
  if (!apiKey) return json({ ok: false, error: "missing_gemini_key" }, 500, origin);

  const images = await imageParts(payload?.images);
  const system = `${SYSTEM}\n\n[참고 데이터]\n${trimContext(payload?.context)}`;

  let lastErr = "";
  // 이미지가 붙은 요청이 실패하면(모델이 이미지를 못 읽는 경우 등) 사진 없이 한 번 더 시도한다.
  const passes = images.length ? [images, []] : [images];
  for (const imgs of passes) {
    for (const model of MODELS) {
      let res: Response;
      try { res = await callGemini(model, apiKey, system, messages, imgs); }
      catch (e) {
        lastErr = `timeout_or_network:${String((e as Error)?.name || e)}`;
        continue;
      }
      if (res.ok) {
        const data = await res.json();
        const cand = data?.candidates?.[0];
        const text = (cand?.content?.parts || []).map((p: any) => p?.text || "").join("").trim();
        if (!text) {
          lastErr = `empty_candidate:${cand?.finishReason || "unknown"}`;
          continue;
        }
        let reply = text, actions: any[] = [];
        try {
          const parsed = JSON.parse(text);
          reply = String(parsed?.reply ?? text);
          actions = Array.isArray(parsed?.actions) ? parsed.actions.filter((a: any) => a?.type === "add_note" && a?.content) : [];
        } catch { /* JSON 이 아니면 그대로 보여 준다 */ }
        return json({ ok: true, model, reply, actions, images: imgs.length, usage: data?.usageMetadata ?? null }, 200, origin);
      }
      const errText = (await res.text().catch(() => "")).slice(0, 200);
      // 단종(404)·과부하(503)·쿼터(429)면 다음 모델로 넘어간다.
      lastErr = `${model}:${res.status}:${errText}`;
      if ([400, 404, 429, 500, 503].includes(res.status)) continue;
      return json({ ok: false, error: `gemini_${res.status}`, detail: errText }, 502, origin);
    }
  }
  return json({ ok: false, error: "gemini_failed", detail: lastErr.slice(0, 600) }, 502, origin);
});

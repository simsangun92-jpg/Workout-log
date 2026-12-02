-- =====================================================================
--  Workout-log 기기 간 동기화 — Supabase schema
--  Supabase Dashboard → SQL Editor → New query 에 붙여 넣고 RUN 하세요.
--  (여러 번 실행해도 안전합니다. 기존 데이터는 지우지 않습니다.)
--
--  구조
--   · 표 wl_state : 동기화 코드(code) 하나에 운동 기록 JSON 한 덩어리(state)
--   · 앱은 RPC wl_load / wl_save 만 씁니다. 표는 RLS를 켜고 정책을 만들지 않아
--     anon 키로 직접 읽기/쓰기가 불가능합니다(코드를 모르면 기록을 볼 수 없음).
--   · 브라우저에 들어가는 것은 Supabase publishable(anon) 키뿐입니다.
--     그 키만으로는 wl_state 를 조회할 수 없고, 16자 이상의 동기화 코드를
--     정확히 아는 경우에만 그 코드의 기록을 읽고 쓸 수 있습니다.
--   · 코드는 앱이 기기에서 무작위로 만들어 이 폰/PC 의 localStorage 에만 둡니다.
--     (공개 저장소 소스에는 어떤 코드도 들어가지 않습니다.)
-- =====================================================================

-- ---------------------------------------------------------------- 테이블
create table if not exists wl_state (
  code       text primary key,
  state      jsonb not null,
  updated_at timestamptz not null default now()
);

alter table wl_state enable row level security;
-- 정책을 만들지 않는다 = anon 키로 select/insert/update/delete 모두 거부.
-- 아래 SECURITY DEFINER 함수만 통과합니다.

-- ---------------------------------------------------------------- 불러오기
-- wl_load(p_code) → { ok:true, state:{...}|null, updated_at }
--   서버가 비어 있으면 state 는 null 이고, 앱이 이 기기의 기록을 올립니다.
create or replace function wl_load(p_code text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v jsonb;
begin
  if p_code is null or length(btrim(p_code)) < 16 then
    return jsonb_build_object('ok', false, 'error', 'bad_code');
  end if;

  select jsonb_build_object('ok', true, 'state', s.state, 'updated_at', s.updated_at)
    into v
    from wl_state s
   where s.code = btrim(p_code);

  return coalesce(v, jsonb_build_object('ok', true, 'state', null));
end;
$$;

-- ---------------------------------------------------------------- 저장하기
-- wl_save(p_code, p_state) → { ok:true, updated_at }
--   코드가 없으면 새로 만들고(insert), 있으면 덮어씁니다(update).
--   p_client_ts 는 앱이 보낸 기기 시각(참고용, 응답에 그대로 돌려줍니다).
create or replace function wl_save(p_code text, p_state jsonb, p_client_ts timestamptz default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_updated timestamptz;
begin
  if p_code is null or length(btrim(p_code)) < 16 then
    return jsonb_build_object('ok', false, 'error', 'bad_code');
  end if;
  if p_state is null or jsonb_typeof(p_state) <> 'object' then
    return jsonb_build_object('ok', false, 'error', 'bad_state');
  end if;
  -- 한 기기의 기록 전체가 들어오므로 넉넉히 4MB 까지만 받는다.
  if length(p_state::text) > 4000000 then
    return jsonb_build_object('ok', false, 'error', 'too_large');
  end if;

  insert into wl_state (code, state, updated_at)
  values (btrim(p_code), p_state, now())
  on conflict (code) do update
     set state = excluded.state,
         updated_at = now()
  returning updated_at into v_updated;

  return jsonb_build_object('ok', true, 'updated_at', v_updated, 'client_ts', p_client_ts);
end;
$$;

-- ---------------------------------------------------------------- 실행 권한
grant execute on function wl_load(text)                              to anon, authenticated;
grant execute on function wl_save(text, jsonb, timestamptz)           to anon, authenticated;

-- 스키마 캐시 새로고침
notify pgrst, 'reload schema';

-- 확인: 표가 만들어졌는지 (행은 0개일 수 있습니다)
select count(*) as wl_state_rows from wl_state;

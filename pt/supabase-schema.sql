-- =====================================================================
--  PT Member Log — Supabase schema
--  Supabase Dashboard → SQL Editor → New query 에 붙여 넣고 RUN 하세요.
--  (여러 번 실행해도 안전합니다. 기존 데이터는 지우지 않습니다.)
--
--  보안 구조
--   · 테이블은 RLS를 켜고 정책을 만들지 않습니다 → anon 키로는 직접 읽기/쓰기 불가.
--   · 트레이너 기능은 아래 SECURITY DEFINER 함수만 사용하며, 모든 함수가 trainer_pin 을 확인합니다.
--   · 회원(공유 링크)은 share_code 로 자기 기록만 조회/추가합니다.
--   · 사진은 공개 버킷 member-photos 에 {share_code}/파일명 으로 올립니다(주소를 아는 사람만 열람).
--
--  실행 후 할 일
--   1) 아래 PIN을 원하는 값으로 바꾸세요:
--        update app_settings set value = '내PIN' where key = 'trainer_pin';
--   2) (선택) supabase-seed.sql 을 실행하면 시트 회원 6명과 체중 기록이 들어갑니다.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- 설정
create table if not exists app_settings (
  key   text primary key,
  value text not null
);
insert into app_settings (key, value) values ('trainer_pin',  '1234')                on conflict (key) do nothing;
insert into app_settings (key, value) values ('trainer_name', '심상운')               on conflict (key) do nothing;
insert into app_settings (key, value) values ('gym_name',     '그라운드피트니스')      on conflict (key) do nothing;

-- ---------------------------------------------------------------- 테이블
create table if not exists members (
  id           uuid primary key default gen_random_uuid(),
  name         text not null,
  tag          text default '',
  goal         text default '',
  rounds_total int  default 30,
  rounds_done  int  default 0,
  share_code   text unique not null default upper(encode(gen_random_bytes(4), 'hex')),
  note         text default '',
  archived     boolean default false,
  created_at   timestamptz default now()
);

-- 공유 회차권(부부·가족): 같은 shared_group 끼리 회차만 함께 움직인다.
-- 이미 만들어진 DB에도 안전하게 추가된다.
alter table members add column if not exists shared_group text default '';

create table if not exists body_logs (
  id         uuid primary key default gen_random_uuid(),
  member_id  uuid not null references members(id) on delete cascade,
  log_date   date not null,
  weight     numeric(6,2),
  smm        numeric(6,2),
  fat_pct    numeric(5,2),
  fat_kg     numeric(6,2),
  bmi        numeric(5,2),
  visceral   numeric(5,2),
  memo       text default '',
  feedback   text default '',
  photos     jsonb not null default '{}'::jsonb,   -- {"body":["url"],"inbody":["url"],"diet":["url"]}
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  unique (member_id, log_date)
);

create table if not exists workout_sessions (
  id           uuid primary key default gen_random_uuid(),
  member_id    uuid not null references members(id) on delete cascade,
  session_date date not null,
  routine_name text default '',
  rounds       int,
  exercises    jsonb not null default '[]'::jsonb,
  volume       numeric,
  prev_volume  numeric,
  memo         text default '',
  created_at   timestamptz default now()
);

create table if not exists routines (
  id         uuid primary key default gen_random_uuid(),
  member_id  uuid not null references members(id) on delete cascade,
  name       text not null,
  exercises  jsonb not null default '[]'::jsonb,
  created_at timestamptz default now()
);

create index if not exists body_logs_member_date_idx on body_logs (member_id, log_date);
create index if not exists sessions_member_date_idx on workout_sessions (member_id, session_date);
create index if not exists routines_member_idx on routines (member_id);

-- ---------------------------------------------------------------- RLS (직접 접근 전면 차단)
alter table members           enable row level security;
alter table body_logs         enable row level security;
alter table workout_sessions  enable row level security;
alter table routines          enable row level security;
alter table app_settings      enable row level security;
-- 정책을 만들지 않는다 = select/insert/update/delete 모두 거부, 함수(SECURITY DEFINER)만 통과.

-- ---------------------------------------------------------------- 내부 헬퍼
create or replace function ptlog_pin_ok(p_pin text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from app_settings where key = 'trainer_pin' and value = p_pin);
$$;

create or replace function ptlog_member_code_exists(p_code text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from members where upper(share_code) = upper(p_code));
$$;

grant execute on function ptlog_pin_ok(text) to anon, authenticated;
grant execute on function ptlog_member_code_exists(text) to anon, authenticated;

-- ---------------------------------------------------------------- 트레이너: 전체 불러오기
create or replace function trainer_load(p_pin text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_members jsonb;
begin
  if not ptlog_pin_ok(p_pin) then
    return jsonb_build_object('ok', false, 'error', 'bad_pin');
  end if;

  select coalesce(jsonb_agg(m_row order by m_created), '[]'::jsonb)
    into v_members
  from (
    select m.created_at as m_created,
           jsonb_build_object(
             'id', m.id, 'name', m.name, 'tag', m.tag, 'goal', m.goal,
             'rounds_total', m.rounds_total, 'rounds_done', m.rounds_done,
             'share_code', m.share_code, 'note', m.note, 'archived', m.archived,
             'shared_group', coalesce(m.shared_group, ''),
             'created_at', m.created_at,
             'body_logs', coalesce((select jsonb_agg(to_jsonb(b) order by b.log_date)
                                      from body_logs b where b.member_id = m.id), '[]'::jsonb),
             'sessions',  coalesce((select jsonb_agg(to_jsonb(s) order by s.session_date)
                                      from workout_sessions s where s.member_id = m.id), '[]'::jsonb),
             'routines',  coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at)
                                      from routines r where r.member_id = m.id), '[]'::jsonb)
           ) as m_row
    from members m
  ) t;

  return jsonb_build_object(
    'ok', true,
    'trainer', jsonb_build_object(
      'name', coalesce((select value from app_settings where key = 'trainer_name'), '심상운'),
      'gym',  coalesce((select value from app_settings where key = 'gym_name'), '그라운드피트니스')
    ),
    'members', v_members
  );
end;
$$;

-- ---------------------------------------------------------------- 트레이너: 설정값 읽기/쓰기
-- 오늘 수업 시간표(today_schedule)·날짜별 회원 특이사항(member_notes)을 PIN 확인 후에만 주고받는다.
-- 회원 실명·시간표는 앱 코드(공개 저장소)가 아니라 이 설정값(DB)에만 둔다.
--   p_value 를 주면 저장, 주지 않으면 읽기.
create or replace function trainer_setting(p_pin text, p_key text, p_value jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not ptlog_pin_ok(p_pin) then
    return jsonb_build_object('ok', false, 'error', 'bad_pin');
  end if;
  if p_value is null then
    return jsonb_build_object(
      'ok', true,
      'value', coalesce((select value::jsonb from app_settings where key = p_key), 'null'::jsonb)
    );
  end if;
  insert into app_settings (key, value) values (p_key, p_value::text)
  on conflict (key) do update set value = excluded.value;
  return jsonb_build_object('ok', true);
end;
$$;

-- ---------------------------------------------------------------- 트레이너: 회원 저장/삭제
create or replace function trainer_save_member(p_pin text, p_member jsonb)
returns jsonb
language plpgsql
security definer
-- pgcrypto 는 Supabase 기본 'extensions' 스키마에 있어 search_path 에 넣어야
-- 새 회원 INSERT 시 gen_random_bytes(4) 를 찾을 수 있습니다.
set search_path = public, extensions
as $$
declare
  m members;
  v_id uuid := case when coalesce(p_member->>'id','') ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
                  then (p_member->>'id')::uuid else null end;
begin
  if not ptlog_pin_ok(p_pin) then
    return jsonb_build_object('ok', false, 'error', 'bad_pin');
  end if;

  if v_id is not null and exists (select 1 from members where id = v_id) then
    update members set
      name         = coalesce(nullif(p_member->>'name', ''), name),
      tag          = coalesce(p_member->>'tag', tag),
      goal         = coalesce(p_member->>'goal', goal),
      rounds_total = coalesce((p_member->>'rounds_total')::int, rounds_total),
      rounds_done  = coalesce((p_member->>'rounds_done')::int, rounds_done),
      share_code   = coalesce(nullif(p_member->>'share_code', ''), share_code),
      note         = coalesce(p_member->>'note', note),
      archived     = coalesce((p_member->>'archived')::boolean, archived),
      shared_group = coalesce(nullif(p_member->>'shared_group', ''), coalesce(shared_group, ''))
    where id = v_id
    returning * into m;
  else
    insert into members (name, tag, goal, rounds_total, rounds_done, share_code, note, shared_group)
    values (
      coalesce(nullif(p_member->>'name', ''), '새 회원'),
      coalesce(p_member->>'tag', ''),
      coalesce(p_member->>'goal', ''),
      coalesce((p_member->>'rounds_total')::int, 30),
      coalesce((p_member->>'rounds_done')::int, 0),
      coalesce(nullif(p_member->>'share_code', ''), upper(encode(gen_random_bytes(4), 'hex'))),
      coalesce(p_member->>'note', ''),
      coalesce(p_member->>'shared_group', '')
    )
    returning * into m;
  end if;

  return jsonb_build_object('ok', true, 'member', to_jsonb(m));
exception when unique_violation then
  return jsonb_build_object('ok', false, 'error', '공유 코드가 이미 사용 중입니다. 새 코드로 다시 시도해 주세요.');
end;
$$;

-- ---------------------------------------------------------------- 공유 회차권(부부·가족)
-- 같은 shared_group 을 가진 회원끼리 진행 회차·총 회차만 함께 움직입니다.
-- 운동 기록·몸 기록·공유 코드는 각자 그대로 남습니다.
create or replace function ptlog_sync_shared_rounds()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- 같은 그룹의 다른 회원에게 회차만 복사한다(기록은 건드리지 않는다).
  -- pg_trigger_depth() = 1 가드로 연쇄 트리거를 막는다.
  if coalesce(new.shared_group, '') <> '' and pg_trigger_depth() = 1 then
    update members
       set rounds_done  = new.rounds_done,
           rounds_total = new.rounds_total
     where shared_group = new.shared_group
       and id <> new.id
       and (rounds_done is distinct from new.rounds_done
            or rounds_total is distinct from new.rounds_total);
  end if;
  return new;
end;
$$;

drop trigger if exists members_sync_shared_rounds on members;
create trigger members_sync_shared_rounds
after update of rounds_done, rounds_total, shared_group on members
for each row
when (coalesce(new.shared_group, '') <> '')
execute function ptlog_sync_shared_rounds();

-- 두 회원을 공유 그룹으로 묶는다. (이미 그룹이 있으면 그 그룹에 합류)
-- 두 사람 중 진행 회차가 많은 쪽의 회차·총 회차로 맞춘다.
create or replace function trainer_set_shared_group(p_pin text, p_id uuid, p_partner uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  m members;
  p members;
  g text;
  v_base text;
  v_done int;
  v_total int;
  v_members jsonb;
begin
  if not ptlog_pin_ok(p_pin) then return jsonb_build_object('ok', false, 'error', 'bad_pin'); end if;
  if p_id = p_partner then return jsonb_build_object('ok', false, 'error', '같은 회원끼리는 공유할 수 없습니다.'); end if;

  select * into m from members where id = p_id;
  if m.id is null then return jsonb_build_object('ok', false, 'error', '회원을 찾을 수 없습니다.'); end if;
  select * into p from members where id = p_partner;
  if p.id is null then return jsonb_build_object('ok', false, 'error', '공유할 회원을 찾을 수 없습니다.'); end if;

  -- 상대가 이미 그룹이 있으면 그 그룹으로, 없으면 내 그룹으로, 둘 다 없으면 새 그룹.
  g := coalesce(nullif(p.shared_group, ''), nullif(m.shared_group, ''), 'sg_' || encode(gen_random_bytes(4), 'hex'));

  -- 합쳐질 그룹에서 가장 많이 나간 회차를 기준으로 삼는다(업데이트 전에 계산).
  v_base := coalesce(nullif(p.shared_group, ''), nullif(m.shared_group, ''));
  select rounds_done, rounds_total into v_done, v_total
    from members
   where id in (p_id, p_partner)
      or (coalesce(v_base, '') <> '' and shared_group = v_base)
   order by rounds_done desc nulls last, rounds_total desc nulls last
   limit 1;

  update members
     set shared_group = g,
         rounds_done  = coalesce(v_done, rounds_done),
         rounds_total = coalesce(v_total, rounds_total)
   where id in (p_id, p_partner);

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', id, 'name', name,
           'rounds_done', rounds_done, 'rounds_total', rounds_total
         ) order by created_at), '[]'::jsonb)
    into v_members
    from members where shared_group = g;

  return jsonb_build_object('ok', true, 'group', g, 'members', v_members);
exception when unique_violation then
  return jsonb_build_object('ok', false, 'error', '공유 그룹을 만들지 못했습니다. 다시 시도해 주세요.');
end;
$$;

-- 공유를 해제한다. 남은 사람이 없으면 그 사람의 그룹 표시도 지운다.
create or replace function trainer_clear_shared_group(p_pin text, p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  m members;
  g text;
begin
  if not ptlog_pin_ok(p_pin) then return jsonb_build_object('ok', false, 'error', 'bad_pin'); end if;
  select * into m from members where id = p_id;
  if m.id is null then return jsonb_build_object('ok', false, 'error', '회원을 찾을 수 없습니다.'); end if;

  g := m.shared_group;
  update members set shared_group = '' where id = p_id;

  if coalesce(g, '') <> '' and (select count(*) from members where shared_group = g) <= 1 then
    update members set shared_group = '' where shared_group = g;
  end if;

  return jsonb_build_object('ok', true);
end;
$$;

create or replace function trainer_delete_member(p_pin text, p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not ptlog_pin_ok(p_pin) then return jsonb_build_object('ok', false, 'error', 'bad_pin'); end if;
  delete from members where id = p_id;
  return jsonb_build_object('ok', true);
end;
$$;

-- ---------------------------------------------------------------- 트레이너: 몸 기록
create or replace function trainer_save_body_log(p_pin text, p_member_id uuid, p_log jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  b body_logs;
begin
  if not ptlog_pin_ok(p_pin) then return jsonb_build_object('ok', false, 'error', 'bad_pin'); end if;

  insert into body_logs (member_id, log_date, weight, smm, fat_pct, fat_kg, bmi, visceral, memo, feedback, photos)
  values (
    p_member_id,
    coalesce(nullif(p_log->>'log_date', '')::date, current_date),
    nullif(p_log->>'weight', '')::numeric,
    nullif(p_log->>'smm', '')::numeric,
    nullif(p_log->>'fat_pct', '')::numeric,
    nullif(p_log->>'fat_kg', '')::numeric,
    nullif(p_log->>'bmi', '')::numeric,
    nullif(p_log->>'visceral', '')::numeric,
    coalesce(p_log->>'memo', ''),
    coalesce(p_log->>'feedback', ''),
    coalesce(p_log->'photos', '{}'::jsonb)
  )
  on conflict (member_id, log_date) do update set
    weight    = coalesce(excluded.weight, body_logs.weight),
    smm       = coalesce(excluded.smm, body_logs.smm),
    fat_pct   = coalesce(excluded.fat_pct, body_logs.fat_pct),
    fat_kg    = coalesce(excluded.fat_kg, body_logs.fat_kg),
    bmi       = coalesce(excluded.bmi, body_logs.bmi),
    visceral  = coalesce(excluded.visceral, body_logs.visceral),
    memo      = coalesce(nullif(excluded.memo, ''), body_logs.memo),
    feedback  = coalesce(nullif(excluded.feedback, ''), body_logs.feedback),
    photos    = body_logs.photos || excluded.photos,
    updated_at = now()
  returning * into b;

  return jsonb_build_object('ok', true, 'log', to_jsonb(b));
end;
$$;

create or replace function trainer_delete_body_log(p_pin text, p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not ptlog_pin_ok(p_pin) then return jsonb_build_object('ok', false, 'error', 'bad_pin'); end if;
  delete from body_logs where id = p_id;
  return jsonb_build_object('ok', true);
end;
$$;

-- ---------------------------------------------------------------- 트레이너: 수업 기록
create or replace function trainer_save_session(p_pin text, p_member_id uuid, p_session jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  s workout_sessions;
begin
  if not ptlog_pin_ok(p_pin) then return jsonb_build_object('ok', false, 'error', 'bad_pin'); end if;

  insert into workout_sessions (id, member_id, session_date, routine_name, rounds, exercises, volume, prev_volume, memo)
  values (
    case when coalesce(p_session->>'id','') ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
         then (p_session->>'id')::uuid else gen_random_uuid() end,
    p_member_id,
    coalesce(nullif(p_session->>'session_date', '')::date, current_date),
    coalesce(p_session->>'routine_name', ''),
    nullif(p_session->>'rounds', '')::int,
    coalesce(p_session->'exercises', '[]'::jsonb),
    nullif(p_session->>'volume', '')::numeric,
    nullif(p_session->>'prev_volume', '')::numeric,
    coalesce(p_session->>'memo', '')
  )
  on conflict (id) do update set
    session_date = excluded.session_date,
    routine_name = excluded.routine_name,
    rounds       = excluded.rounds,
    exercises    = excluded.exercises,
    volume       = excluded.volume,
    prev_volume  = excluded.prev_volume,
    memo         = excluded.memo
  returning * into s;

  return jsonb_build_object('ok', true, 'session', to_jsonb(s));
end;
$$;

create or replace function trainer_delete_session(p_pin text, p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not ptlog_pin_ok(p_pin) then return jsonb_build_object('ok', false, 'error', 'bad_pin'); end if;
  delete from workout_sessions where id = p_id;
  return jsonb_build_object('ok', true);
end;
$$;

-- ---------------------------------------------------------------- 트레이너: 루틴
create or replace function trainer_save_routine(p_pin text, p_member_id uuid, p_routine jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r routines;
begin
  if not ptlog_pin_ok(p_pin) then return jsonb_build_object('ok', false, 'error', 'bad_pin'); end if;

  insert into routines (id, member_id, name, exercises)
  values (
    case when coalesce(p_routine->>'id','') ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
         then (p_routine->>'id')::uuid else gen_random_uuid() end,
    p_member_id,
    coalesce(nullif(p_routine->>'name', ''), '새 루틴'),
    coalesce(p_routine->'exercises', '[]'::jsonb)
  )
  on conflict (id) do update set
    name = excluded.name,
    exercises = excluded.exercises
  returning * into r;

  return jsonb_build_object('ok', true, 'routine', to_jsonb(r));
end;
$$;

create or replace function trainer_delete_routine(p_pin text, p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not ptlog_pin_ok(p_pin) then return jsonb_build_object('ok', false, 'error', 'bad_pin'); end if;
  delete from routines where id = p_id;
  return jsonb_build_object('ok', true);
end;
$$;

-- ---------------------------------------------------------------- PIN 변경
create or replace function trainer_set_pin(p_old text, p_new text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if not ptlog_pin_ok(p_old) then return jsonb_build_object('ok', false, 'error', 'bad_pin'); end if;
  if length(coalesce(p_new, '')) < 4 then return jsonb_build_object('ok', false, 'error', 'PIN은 4자리 이상'); end if;
  update app_settings set value = p_new where key = 'trainer_pin';
  return jsonb_build_object('ok', true);
end;
$$;

-- ---------------------------------------------------------------- 회원 공유: 조회
create or replace function member_view(p_code text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'member', jsonb_build_object(
      'id', m.id, 'name', m.name, 'tag', m.tag, 'goal', m.goal,
      'rounds_total', m.rounds_total, 'rounds_done', m.rounds_done,
      'share_code', m.share_code, 'shared_group', coalesce(m.shared_group, ''),
      'created_at', m.created_at
    ),
    'body_logs', coalesce((select jsonb_agg(to_jsonb(b) order by b.log_date)
                             from body_logs b where b.member_id = m.id), '[]'::jsonb),
    'sessions',  coalesce((select jsonb_agg(to_jsonb(s) order by s.session_date)
                             from workout_sessions s where s.member_id = m.id), '[]'::jsonb)
  )
  from members m
  where upper(m.share_code) = upper(p_code)
    and coalesce(m.archived, false) = false
  limit 1;
$$;

-- ---------------------------------------------------------------- 회원 공유: 체중·사진 추가
create or replace function member_save_body_log(p_code text, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  m members;
  b body_logs;
begin
  select * into m from members
   where upper(share_code) = upper(p_code) and coalesce(archived, false) = false;

  if m.id is null then
    return jsonb_build_object('ok', false, 'error', 'invalid_code');
  end if;

  insert into body_logs (member_id, log_date, weight, memo, photos)
  values (
    m.id,
    coalesce(nullif(p_payload->>'log_date', '')::date, current_date),
    nullif(p_payload->>'weight', '')::numeric,
    coalesce(p_payload->>'memo', ''),
    coalesce(p_payload->'photos', '{}'::jsonb)
  )
  on conflict (member_id, log_date) do update set
    weight     = coalesce(excluded.weight, body_logs.weight),
    memo       = coalesce(nullif(excluded.memo, ''), body_logs.memo),
    photos     = body_logs.photos || excluded.photos,
    updated_at = now()
  returning * into b;

  return jsonb_build_object('ok', true, 'log', to_jsonb(b));
end;
$$;

-- ---------------------------------------------------------------- 실행 권한
grant execute on function trainer_load(text)                          to anon, authenticated;
grant execute on function trainer_setting(text, text, jsonb)          to anon, authenticated;
grant execute on function trainer_save_member(text, jsonb)            to anon, authenticated;
grant execute on function trainer_set_shared_group(text, uuid, uuid)   to anon, authenticated;
grant execute on function trainer_clear_shared_group(text, uuid)        to anon, authenticated;
grant execute on function trainer_delete_member(text, uuid)           to anon, authenticated;
grant execute on function trainer_save_body_log(text, uuid, jsonb)    to anon, authenticated;
grant execute on function trainer_delete_body_log(text, uuid)         to anon, authenticated;
grant execute on function trainer_save_session(text, uuid, jsonb)     to anon, authenticated;
grant execute on function trainer_delete_session(text, uuid)          to anon, authenticated;
grant execute on function trainer_save_routine(text, uuid, jsonb)     to anon, authenticated;
grant execute on function trainer_delete_routine(text, uuid)          to anon, authenticated;
grant execute on function trainer_set_pin(text, text)                 to anon, authenticated;
grant execute on function member_view(text)                           to anon, authenticated;
grant execute on function member_save_body_log(text, jsonb)           to anon, authenticated;

-- ---------------------------------------------------------------- 사진 저장소
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('member-photos', 'member-photos', true, 10485760, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = true, file_size_limit = 10485760;

-- 공유 코드 폴더로만 업로드 (트레이너·회원 공통). 파일명은 앱이 무작위로 만든다.
drop policy if exists "ptlog member photos upload" on storage.objects;
create policy "ptlog member photos upload"
on storage.objects for insert to anon, authenticated
with check (
  bucket_id = 'member-photos'
  and ptlog_member_code_exists((storage.foldername(name))[1])
);

drop policy if exists "ptlog member photos update" on storage.objects;
create policy "ptlog member photos update"
on storage.objects for update to anon, authenticated
using (bucket_id = 'member-photos' and ptlog_member_code_exists((storage.foldername(name))[1]));

-- 스키마 캐시 새로고침
notify pgrst, 'reload schema';

-- =====================================================================
--  선택: PIN을 지금 바꾸려면 아래 주석을 풀고 값을 바꿔 실행하세요.
-- =====================================================================
-- update app_settings set value = '내PIN' where key = 'trainer_pin';

-- 확인
select key, value from app_settings order by key;

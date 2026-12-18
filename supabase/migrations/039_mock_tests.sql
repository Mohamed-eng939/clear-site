-- 039: Full mock tests (IELTS General Training). One timed sitting: Listening, Reading, Writing (typed), Speaking (recorded).
-- Rules: the answer key never reaches a student (mt_keys is admin-only; the paper is served section by section by mt_state);
-- every clock is kept by the server; a break is allowed only between sections; Listening and Reading are marked by the teacher's screen
-- from the key; Writing and Speaking are marked together with the teacher.

create table if not exists public.mt_tests (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique,
  title       text not null,
  status      text not null default 'draft' check (status in ('draft', 'live')),
  c_listening jsonb,            -- parts, groups, questions (no answers)
  c_reading   jsonb,
  c_writing   jsonb,
  c_speaking  jsonb,
  audio_path  text,             -- listening recording in bucket mock-audio
  audio_secs  numeric,
  cues        jsonb,            -- {"parts":[secs..],"focus":{groupId:secs}}
  limits      jsonb not null default '{"reading":3600,"writing":3600,"listening_check":120}'::jsonb,
  created_at  timestamptz not null default now()
);

create table if not exists public.mt_keys (
  test_id uuid primary key references public.mt_tests (id) on delete cascade,
  key     jsonb not null        -- {"listening":{"1":"a/b"},"reading":{...}}
);

create table if not exists public.mt_access (
  id          uuid primary key default gen_random_uuid(),
  test_id     uuid not null references public.mt_tests (id),
  student_id  uuid not null references public.students (id),
  status      text not null default 'open' check (status in ('open', 'used', 'revoked')),
  expires_at  timestamptz not null,
  note        text,
  created_at  timestamptz not null default now(),
  attempt_id  uuid
);
create unique index if not exists mt_access_one_open on public.mt_access (student_id, test_id) where status = 'open';

create table if not exists public.mt_attempts (
  id          uuid primary key default gen_random_uuid(),
  test_id     uuid not null references public.mt_tests (id),
  student_id  uuid references public.students (id),
  access_id   uuid references public.mt_access (id),
  is_test     boolean not null default false,
  stage       text not null default 'listening' check (stage in ('listening', 'reading', 'writing', 'speaking', 'done')),
  clock       jsonb not null default '{}'::jsonb,       -- {"listening":{"start":ts,"end":ts},...}
  breaks      jsonb not null default '[]'::jsonb,       -- [{"after":"listening","secs":412}]
  answers     jsonb not null default '{}'::jsonb,       -- {"listening":{"1":"x"},"reading":{...}}
  writing     jsonb not null default '{}'::jsonb,       -- {"1":"text","2":"text"}
  agent       text,
  created_at  timestamptz not null default now()
);
create index if not exists mt_attempts_student_idx on public.mt_attempts (student_id);

create table if not exists public.mt_recordings (
  id           uuid primary key default gen_random_uuid(),
  attempt_id   uuid not null references public.mt_attempts (id) on delete cascade,
  part         int  not null,
  q_index      int  not null default 0,
  storage_path text not null,
  mime         text,
  duration_ms  int,
  created_at   timestamptz not null default now(),
  unique (attempt_id, part, q_index)
);

create table if not exists public.mt_events (
  id         uuid primary key default gen_random_uuid(),
  attempt_id uuid not null references public.mt_attempts (id) on delete cascade,
  kind       text not null,
  detail     text,
  at         timestamptz not null default now()
);
create index if not exists mt_events_attempt_idx on public.mt_events (attempt_id);

create table if not exists public.mt_reviews (
  attempt_id  uuid primary key references public.mt_attempts (id) on delete cascade,
  overrides   jsonb not null default '{}'::jsonb,   -- {"listening":{"7":true},"reading":{"3":false}} teacher decisions on single answers
  writing     jsonb not null default '{}'::jsonb,   -- notes per task
  speaking    jsonb not null default '{}'::jsonb,   -- notes per part
  comments    text,
  updated_at  timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['mt_tests','mt_keys','mt_access','mt_attempts','mt_recordings','mt_events','mt_reviews'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_admin', t);
    execute format('create policy %I on public.%I for all to authenticated using (public.is_admin()) with check (public.is_admin())', t || '_admin', t);
  end loop;
end $$;
drop policy if exists mt_access_own on public.mt_access;
create policy mt_access_own on public.mt_access for select to authenticated using (student_id in (select public.my_student_ids()));

-- ---------- helpers ----------
create or replace function public.mt_owns(p_attempt uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.mt_attempts a where a.id = p_attempt
                  and (public.is_admin() or a.student_id in (select public.my_student_ids())))
$$;

create or replace function public.mt_next(s text) returns text language sql immutable as $$
  select case s when 'listening' then 'reading' when 'reading' then 'writing' when 'writing' then 'speaking' else 'done' end
$$;

create or replace function public.mt_prev(s text) returns text language sql immutable as $$
  select case s when 'reading' then 'listening' when 'writing' then 'reading' when 'speaking' then 'writing' else null end
$$;

create or replace function public.mt_limit(p_test uuid, s text) returns int
language sql stable security definer set search_path = public as $$
  select case s
    when 'listening' then ceil(coalesce(t.audio_secs, 0))::int + coalesce((t.limits ->> 'listening_check')::int, 120)
    when 'reading' then coalesce((t.limits ->> 'reading')::int, 3600)
    when 'writing' then coalesce((t.limits ->> 'writing')::int, 3600)
    else null end
  from public.mt_tests t where t.id = p_test
$$;

-- a section whose time has run out closes itself
create or replace function public.mt_tick(p_attempt uuid) returns void
language plpgsql security definer set search_path = public as $$
declare a public.mt_attempts; st timestamptz; lim int;
begin
  select * into a from public.mt_attempts where id = p_attempt for update;
  if not found or a.stage not in ('listening', 'reading', 'writing') then return; end if;
  st := (a.clock -> a.stage ->> 'start')::timestamptz;
  if st is null or (a.clock -> a.stage ->> 'end') is not null then return; end if;
  lim := public.mt_limit(a.test_id, a.stage);
  if now() > st + make_interval(secs => lim) then
    update public.mt_attempts
       set clock = jsonb_set(clock, array[a.stage, 'end'], to_jsonb(st + make_interval(secs => lim))),
           stage = public.mt_next(a.stage)
     where id = p_attempt;
  end if;
end $$;

-- ---------- teacher: open the test for a student, try it ----------
create or replace function public.mt_open(p_test uuid, p_student uuid, p_days int, p_note text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t public.mt_tests; u public.mt_access;
begin
  if not public.is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  select * into t from public.mt_tests where id = p_test;
  if not found then raise exception 'Test not found' using errcode = '22023'; end if;
  if t.status <> 'live' then raise exception 'This test is not live yet.' using errcode = '22023'; end if;
  if not exists (select 1 from public.students where id = p_student) then raise exception 'Student not found' using errcode = '22023'; end if;
  if exists (select 1 from public.mt_access where student_id = p_student and test_id = p_test and status = 'open') then
    raise exception 'This test is already open for this student.' using errcode = '22023'; end if;
  insert into public.mt_access (test_id, student_id, expires_at, note)
  values (p_test, p_student, now() + make_interval(days => greatest(1, least(coalesce(p_days, 3), 60))), nullif(btrim(coalesce(p_note, '')), ''))
  returning * into u;
  return to_jsonb(u);
end $$;

create or replace function public.mt_close(p_access uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  update public.mt_access set status = 'revoked' where id = p_access and status = 'open';
end $$;

create or replace function public.mt_start_test(p_test uuid, p_agent text) returns uuid
language plpgsql security definer set search_path = public as $$
declare a public.mt_attempts;
begin
  if not public.is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  if not exists (select 1 from public.mt_tests where id = p_test) then raise exception 'Test not found' using errcode = '22023'; end if;
  insert into public.mt_attempts (test_id, is_test, agent) values (p_test, true, left(p_agent, 300)) returning * into a;
  return a.id;
end $$;

-- ---------- learner ----------
create or replace function public.mt_my() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x order by x ->> 'at' desc), '[]'::jsonb) from (
    select jsonb_build_object('kind', 'access', 'access_id', u.id, 'test_id', t.id, 'title', t.title, 'expires_at', u.expires_at,
             'at', u.created_at, 'attempt_id', u.attempt_id) as x
      from public.mt_access u join public.mt_tests t on t.id = u.test_id
     where u.student_id in (select public.my_student_ids()) and u.status = 'open' and u.expires_at > now()
    union all
    select jsonb_build_object('kind', 'attempt', 'attempt_id', a.id, 'test_id', t.id, 'title', t.title, 'stage', a.stage, 'at', a.created_at)
      from public.mt_attempts a join public.mt_tests t on t.id = a.test_id
     where a.student_id in (select public.my_student_ids()) and not a.is_test
  ) q
$$;

create or replace function public.mt_begin(p_access uuid, p_agent text) returns uuid
language plpgsql security definer set search_path = public as $$
declare u public.mt_access; a public.mt_attempts;
begin
  select * into u from public.mt_access where id = p_access and student_id in (select public.my_student_ids()) for update;
  if not found then raise exception 'This test is not available.' using errcode = '22023'; end if;
  if u.attempt_id is not null then return u.attempt_id; end if;
  if u.status <> 'open' or u.expires_at <= now() then raise exception 'This test is locked. Please contact your teacher.' using errcode = '22023'; end if;
  if not exists (select 1 from public.mt_tests where id = u.test_id and status = 'live') then raise exception 'This test is not available.' using errcode = '22023'; end if;
  insert into public.mt_attempts (test_id, student_id, access_id, agent) values (u.test_id, u.student_id, u.id, left(p_agent, 300)) returning * into a;
  update public.mt_access set status = 'used', attempt_id = a.id where id = u.id;
  return a.id;
end $$;

create or replace function public.mt_state(p_attempt uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a public.mt_attempts; t public.mt_tests; st timestamptz; lim int; started boolean; content jsonb; recs jsonb; pe timestamptz; prv text;
begin
  if not public.mt_owns(p_attempt) then raise exception 'Attempt not found' using errcode = '22023'; end if;
  perform public.mt_tick(p_attempt);
  select * into a from public.mt_attempts where id = p_attempt;
  select * into t from public.mt_tests where id = a.test_id;
  if a.stage = 'done' then
    return jsonb_build_object('attempt_id', a.id, 'stage', 'done', 'title', t.title, 'now', now(), 'is_test', a.is_test, 'breaks', a.breaks);
  end if;
  st := (a.clock -> a.stage ->> 'start')::timestamptz;
  started := st is not null;
  lim := public.mt_limit(a.test_id, a.stage);
  prv := public.mt_prev(a.stage);
  if prv is not null then pe := (a.clock -> prv ->> 'end')::timestamptz; end if;
  if started then
    content := case a.stage when 'listening' then t.c_listening when 'reading' then t.c_reading when 'writing' then t.c_writing else t.c_speaking end;
  end if;
  if started and a.stage = 'speaking' then
    select coalesce(jsonb_agg(jsonb_build_object('part', part, 'q', q_index)), '[]'::jsonb) into recs from public.mt_recordings where attempt_id = a.id;
  end if;
  return jsonb_build_object(
    'attempt_id', a.id, 'stage', a.stage, 'title', t.title, 'now', now(), 'is_test', a.is_test, 'started', started,
    'limit_secs', lim, 'started_at', st, 'deadline', case when started and lim is not null then st + make_interval(secs => lim) end,
    'prev_end', pe, 'breaks', a.breaks,
    'content', content,
    'answers', case when started and a.stage in ('listening', 'reading') then coalesce(a.answers -> a.stage, '{}'::jsonb) end,
    'writing', case when started and a.stage = 'writing' then a.writing end,
    'audio_path', case when started and a.stage = 'listening' then t.audio_path end,
    'audio_secs', case when a.stage = 'listening' then t.audio_secs end,
    'cues', case when started and a.stage = 'listening' then t.cues end,
    'recorded', coalesce(recs, '[]'::jsonb));
end $$;

create or replace function public.mt_start_section(p_attempt uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a public.mt_attempts; prv text; pe timestamptz;
begin
  if not public.mt_owns(p_attempt) then raise exception 'Attempt not found' using errcode = '22023'; end if;
  perform public.mt_tick(p_attempt);
  select * into a from public.mt_attempts where id = p_attempt for update;
  if a.stage = 'done' then return public.mt_state(p_attempt); end if;
  if (a.clock -> a.stage ->> 'start') is null then
    prv := public.mt_prev(a.stage);
    if prv is not null then
      pe := (a.clock -> prv ->> 'end')::timestamptz;
      if pe is not null then
        a.breaks := a.breaks || jsonb_build_array(jsonb_build_object('after', prv, 'secs', round(extract(epoch from (now() - pe)))));
      end if;
    end if;
    update public.mt_attempts
       set clock = jsonb_set(clock, array[a.stage], jsonb_build_object('start', now()), true), breaks = a.breaks
     where id = p_attempt;
  end if;
  return public.mt_state(p_attempt);
end $$;

create or replace function public.mt_save(p_attempt uuid, p_section text, p_answers jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare a public.mt_attempts; st timestamptz; lim int;
begin
  if not public.mt_owns(p_attempt) then raise exception 'Attempt not found' using errcode = '22023'; end if;
  if p_section not in ('listening', 'reading') then raise exception 'Bad section.' using errcode = '22023'; end if;
  select * into a from public.mt_attempts where id = p_attempt for update;
  st := (a.clock -> p_section ->> 'start')::timestamptz;
  lim := public.mt_limit(a.test_id, p_section);
  if a.stage <> p_section or st is null or now() > st + make_interval(secs => lim + 15) then
    raise exception 'This section is closed.' using errcode = '22023'; end if;
  update public.mt_attempts
     set answers = jsonb_set(answers, array[p_section], coalesce(answers -> p_section, '{}'::jsonb) || coalesce(p_answers, '{}'::jsonb), true)
   where id = p_attempt;
end $$;

create or replace function public.mt_save_writing(p_attempt uuid, p_task int, p_text text) returns void
language plpgsql security definer set search_path = public as $$
declare a public.mt_attempts; st timestamptz; lim int;
begin
  if not public.mt_owns(p_attempt) then raise exception 'Attempt not found' using errcode = '22023'; end if;
  select * into a from public.mt_attempts where id = p_attempt for update;
  st := (a.clock -> 'writing' ->> 'start')::timestamptz;
  lim := public.mt_limit(a.test_id, 'writing');
  if a.stage <> 'writing' or st is null or now() > st + make_interval(secs => lim + 15) then
    raise exception 'The writing section is closed.' using errcode = '22023'; end if;
  if p_task not in (1, 2) then raise exception 'Bad task.' using errcode = '22023'; end if;
  update public.mt_attempts set writing = jsonb_set(writing, array[p_task::text], to_jsonb(left(coalesce(p_text, ''), 20000)), true) where id = p_attempt;
end $$;

-- the learner ends the section (Listening only after the recording has finished)
create or replace function public.mt_finish_section(p_attempt uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a public.mt_attempts; t public.mt_tests; st timestamptz;
begin
  if not public.mt_owns(p_attempt) then raise exception 'Attempt not found' using errcode = '22023'; end if;
  perform public.mt_tick(p_attempt);
  select * into a from public.mt_attempts where id = p_attempt for update;
  if a.stage not in ('listening', 'reading', 'writing', 'speaking') then return public.mt_state(p_attempt); end if;
  st := (a.clock -> a.stage ->> 'start')::timestamptz;
  if st is null then raise exception 'This section has not started.' using errcode = '22023'; end if;
  if a.stage = 'listening' then
    select * into t from public.mt_tests where id = a.test_id;
    if now() < st + make_interval(secs => greatest(coalesce(t.audio_secs, 0) - 2, 0)) then
      raise exception 'The recording has not finished yet.' using errcode = '22023'; end if;
  end if;
  update public.mt_attempts
     set clock = jsonb_set(clock, array[a.stage, 'end'], to_jsonb(now())), stage = public.mt_next(a.stage)
   where id = p_attempt;
  return public.mt_state(p_attempt);
end $$;

create or replace function public.mt_record(p_attempt uuid, p_part int, p_q int, p_path text, p_mime text, p_ms int) returns void
language plpgsql security definer set search_path = public as $$
declare a public.mt_attempts;
begin
  if not public.mt_owns(p_attempt) then raise exception 'Attempt not found' using errcode = '22023'; end if;
  select * into a from public.mt_attempts where id = p_attempt;
  if a.stage <> 'speaking' then raise exception 'The speaking section is not open.' using errcode = '22023'; end if;
  if split_part(p_path, '/', 1) <> p_attempt::text then raise exception 'Bad file path.' using errcode = '22023'; end if;
  insert into public.mt_recordings (attempt_id, part, q_index, storage_path, mime, duration_ms)
  values (p_attempt, p_part, coalesce(p_q, 0), p_path, p_mime, p_ms)
  on conflict (attempt_id, part, q_index) do nothing;
end $$;

create or replace function public.mt_event(p_attempt uuid, p_kind text, p_detail text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.mt_owns(p_attempt) then return; end if;
  insert into public.mt_events (attempt_id, kind, detail) values (p_attempt, left(p_kind, 40), left(p_detail, 200));
end $$;

revoke all on function public.mt_owns(uuid), public.mt_next(text), public.mt_prev(text), public.mt_limit(uuid, text), public.mt_tick(uuid),
  public.mt_open(uuid, uuid, int, text), public.mt_close(uuid), public.mt_start_test(uuid, text), public.mt_my(), public.mt_begin(uuid, text),
  public.mt_state(uuid), public.mt_start_section(uuid), public.mt_save(uuid, text, jsonb), public.mt_save_writing(uuid, int, text),
  public.mt_finish_section(uuid), public.mt_record(uuid, int, int, text, text, int), public.mt_event(uuid, text, text) from public, anon;
grant execute on function public.mt_owns(uuid), public.mt_next(text), public.mt_prev(text), public.mt_limit(uuid, text), public.mt_tick(uuid),
  public.mt_open(uuid, uuid, int, text), public.mt_close(uuid), public.mt_start_test(uuid, text), public.mt_my(), public.mt_begin(uuid, text),
  public.mt_state(uuid), public.mt_start_section(uuid), public.mt_save(uuid, text, jsonb), public.mt_save_writing(uuid, int, text),
  public.mt_finish_section(uuid), public.mt_record(uuid, int, int, text, text, int), public.mt_event(uuid, text, text) to authenticated;

-- ---------- files ----------
create or replace function public.mt_can_hear(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or exists (
    select 1 from public.mt_attempts a
     where a.test_id::text = split_part(p_name, '/', 1) and a.student_id in (select public.my_student_ids()))
$$;
revoke all on function public.mt_can_hear(text) from public, anon;
grant execute on function public.mt_can_hear(text) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('mock-audio', 'mock-audio', false, 52428800, array['audio/mpeg','audio/mp3','audio/mp4','audio/ogg','audio/webm','audio/wav'])
on conflict (id) do nothing;
drop policy if exists mock_audio_read on storage.objects;
create policy mock_audio_read on storage.objects for select to authenticated
  using (bucket_id = 'mock-audio' and public.mt_can_hear(name));
drop policy if exists mock_audio_admin on storage.objects;
create policy mock_audio_admin on storage.objects for all to authenticated
  using (bucket_id = 'mock-audio' and public.is_admin()) with check (bucket_id = 'mock-audio' and public.is_admin());

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('mock-recordings', 'mock-recordings', false, 41943040, array['audio/webm','audio/ogg','audio/mp4','audio/mpeg','video/webm','video/mp4'])
on conflict (id) do nothing;
drop policy if exists mock_rec_insert on storage.objects;
create policy mock_rec_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'mock-recordings' and public.mt_owns(nullif(split_part(name, '/', 1), '')::uuid));
drop policy if exists mock_rec_admin on storage.objects;
create policy mock_rec_admin on storage.objects for all to authenticated
  using (bucket_id = 'mock-recordings' and public.is_admin()) with check (bucket_id = 'mock-recordings' and public.is_admin());

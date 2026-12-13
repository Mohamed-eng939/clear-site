-- 034: Assessment Hub. Level exams for CLEAR General English (written, auto-marked; oral, recorded and marked by the teacher).
-- Rules: the answer key never reaches a student (items are readable by staff only; the paper is served by a function without the key);
-- an exam opens only through an unlock row; one unlock = one attempt; a retake needs a new unlock marked as a retake, with a reason.
-- Nothing is deleted from the app: items and tasks are retired (active = false), reviews keep a version log.

-- ---------- exams, items, oral tasks ----------
create table if not exists public.ax_exams (
  id           uuid primary key default gen_random_uuid(),
  level_code   text not null unique,
  title        text not null,
  status       text not null default 'draft' check (status in ('draft', 'live')),
  vocab_n      int  not null default 25 check (vocab_n between 1 and 100),
  grammar_n    int  not null default 25 check (grammar_n between 1 and 100),
  secs_per_q   int  not null default 30 check (secs_per_q between 10 and 120),
  pass_mark    numeric not null default 65 check (pass_mark between 1 and 100),
  min_sessions int  not null default 7 check (min_sessions between 1 and 8),
  unlock_days  int  not null default 7 check (unlock_days between 1 and 60),
  created_at   timestamptz not null default now()
);

create table if not exists public.ax_items (
  id             uuid primary key default gen_random_uuid(),
  exam_id        uuid not null references public.ax_exams (id),
  code           text not null unique,
  section        text not null check (section in ('vocab', 'grammar')),
  lesson_no      int,
  stem           text not null,
  options        jsonb not null,
  correct_index  int  not null,
  misconceptions jsonb,
  active         boolean not null default true,
  created_at     timestamptz not null default now(),
  check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) between 2 and 4 and correct_index >= 0 and correct_index < jsonb_array_length(options))
);
create index if not exists ax_items_exam_idx on public.ax_items (exam_id, section);

create table if not exists public.ax_tasks (
  id          uuid primary key default gen_random_uuid(),
  exam_id     uuid not null references public.ax_exams (id),
  position    int  not null,
  kind        text not null check (kind in ('image', 'roleplay', 'presentation')),
  title       text not null,
  brief       text not null,            -- what the learner reads before recording
  context     text,                     -- role-play: who, where, why (shown first, with time to read)
  questions   jsonb,                    -- role-play: the other person's questions, one by one
  image_path  text,                     -- picture tasks: file in the public bucket exam-images
  image_brief text,                     -- picture tasks: the picture to make (for the teacher, never shown to learners)
  prep_sec    int  not null default 30,
  max_sec     int  not null default 60,
  active      boolean not null default true,
  unique (exam_id, position)
);

-- ---------- unlocks and attempts ----------
create table if not exists public.ax_unlocks (
  id          uuid primary key default gen_random_uuid(),
  student_id  uuid not null references public.students (id),
  exam_id     uuid not null references public.ax_exams (id),
  status      text not null default 'open' check (status in ('open', 'used', 'revoked')),
  is_retake   boolean not null default false,
  reason      text,
  override_note text,                   -- why a readiness check was overridden
  expires_at  timestamptz not null,
  created_at  timestamptz not null default now(),
  created_by  uuid,
  used_attempt_id uuid
);
create unique index if not exists ax_unlocks_one_open on public.ax_unlocks (student_id, exam_id) where status = 'open';
create index if not exists ax_unlocks_student_idx on public.ax_unlocks (student_id);

create table if not exists public.ax_attempts (
  id                uuid primary key default gen_random_uuid(),
  exam_id           uuid not null references public.ax_exams (id),
  student_id        uuid references public.students (id),
  unlock_id         uuid references public.ax_unlocks (id),
  is_test           boolean not null default false,
  stage             text not null default 'written' check (stage in ('written', 'oral', 'submitted')),
  paper             jsonb not null default '{}'::jsonb,       -- {"vocab":[item ids],"grammar":[item ids]} in the order shown
  started_at        timestamptz not null default now(),
  written_deadline  timestamptz,
  written_submitted_at timestamptz,
  submitted_at      timestamptz,
  vocab_score       int,
  grammar_score     int,
  camera_on         boolean not null default false,
  agent             text
);
create index if not exists ax_attempts_student_idx on public.ax_attempts (student_id);
alter table public.ax_unlocks add constraint ax_unlocks_attempt_fk foreign key (used_attempt_id) references public.ax_attempts (id);

create table if not exists public.ax_responses (
  id           uuid primary key default gen_random_uuid(),
  attempt_id   uuid not null references public.ax_attempts (id),
  item_id      uuid not null references public.ax_items (id),
  chosen_index int,
  correct      boolean not null,
  ms           int,
  answered_at  timestamptz not null default now(),
  unique (attempt_id, item_id)
);

create table if not exists public.ax_recordings (
  id           uuid primary key default gen_random_uuid(),
  attempt_id   uuid not null references public.ax_attempts (id),
  task_id      uuid not null references public.ax_tasks (id),
  q_index      int not null default 0,
  storage_path text not null,
  mime         text,
  has_video    boolean not null default false,
  duration_ms  int,
  created_at   timestamptz not null default now(),
  unique (attempt_id, task_id, q_index)
);

create table if not exists public.ax_events (
  id         uuid primary key default gen_random_uuid(),
  attempt_id uuid not null references public.ax_attempts (id),
  kind       text not null,
  detail     text,
  at         timestamptz not null default now()
);
create index if not exists ax_events_attempt_idx on public.ax_events (attempt_id);

-- ---------- the teacher's notes, scores and result ----------
create table if not exists public.ax_notes (
  id           uuid primary key default gen_random_uuid(),
  attempt_id   uuid not null references public.ax_attempts (id),
  recording_id uuid references public.ax_recordings (id),
  item_id      uuid references public.ax_items (id),
  category     text not null check (category in ('done_well', 'needs_improvement', 'suggestion')),
  body         text not null,
  at_sec       int,
  created_at   timestamptz not null default now()
);
create index if not exists ax_notes_attempt_idx on public.ax_notes (attempt_id);

create table if not exists public.ax_reviews (
  attempt_id     uuid primary key references public.ax_attempts (id),
  status         text not null default 'draft' check (status in ('draft', 'final')),
  fluency        smallint check (fluency between 0 and 10),
  range_score    smallint check (range_score between 0 and 10),
  accuracy       smallint check (accuracy between 0 and 10),
  pronunciation  smallint check (pronunciation between 0 and 10),
  clarity        smallint check (clarity between 0 and 10),
  comments       text,                 -- private to the teacher
  feedback       text,                 -- what the learner reads once released
  outcome        text check (outcome in ('pass', 'needs_practice')),
  override_reason text,
  finalised_at   timestamptz,
  updated_at     timestamptz not null default now()
);

create table if not exists public.ax_review_versions (
  id         uuid primary key default gen_random_uuid(),
  attempt_id uuid not null references public.ax_attempts (id),
  snapshot   jsonb not null,
  saved_at   timestamptz not null default now()
);

alter table public.level_results add column if not exists attempt_id uuid;
create unique index if not exists level_results_attempt_uq on public.level_results (attempt_id) where attempt_id is not null;

-- ---------- row level security ----------
do $$
declare t text;
begin
  foreach t in array array['ax_exams','ax_items','ax_tasks','ax_unlocks','ax_attempts','ax_responses','ax_recordings','ax_events','ax_notes','ax_reviews','ax_review_versions'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_admin', t);
    execute format('create policy %I on public.%I for all to authenticated using (public.is_admin()) with check (public.is_admin())', t || '_admin', t);
  end loop;
end $$;
-- a learner may see that an exam is open for them (nothing else is readable directly; the rest goes through functions)
drop policy if exists ax_unlocks_own on public.ax_unlocks;
create policy ax_unlocks_own on public.ax_unlocks for select to authenticated using (student_id in (select public.my_student_ids()));
drop policy if exists ax_exams_own on public.ax_exams;
create policy ax_exams_own on public.ax_exams for select to authenticated using (status = 'live');
-- the oral tasks carry no answers; a learner can read them only through their own open attempt (served by ax_state)

-- ---------- helpers ----------
create or replace function public.ax_owns(p_attempt uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.ax_attempts a
                  where a.id = p_attempt
                    and (public.is_admin() or a.student_id in (select public.my_student_ids())))
$$;

-- overall figures for one attempt (the same arithmetic for the teacher's screen and the learner's)
create or replace function public.ax_figures(p_attempt uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare a public.ax_attempts; e public.ax_exams; r public.ax_reviews;
  wr numeric; sp int; ov numeric;
begin
  select * into a from public.ax_attempts where id = p_attempt;
  if not found then return null; end if;
  select * into e from public.ax_exams where id = a.exam_id;
  select * into r from public.ax_reviews where attempt_id = p_attempt;
  if a.vocab_score is not null then
    wr := round(((a.vocab_score + a.grammar_score)::numeric / greatest(e.vocab_n + e.grammar_n, 1)) * 50, 1);
  end if;
  if r.attempt_id is not null and r.fluency is not null and r.range_score is not null and r.accuracy is not null
     and r.pronunciation is not null and r.clarity is not null then
    sp := r.fluency + r.range_score + r.accuracy + r.pronunciation + r.clarity;
  end if;
  if wr is not null and sp is not null then ov := wr + sp; end if;
  return jsonb_build_object('vocab', a.vocab_score, 'vocab_of', e.vocab_n, 'grammar', a.grammar_score, 'grammar_of', e.grammar_n,
    'written', wr, 'spoken', sp, 'overall', ov, 'pass_mark', e.pass_mark,
    'auto_outcome', case when ov is null then null when ov >= e.pass_mark then 'pass' else 'needs_practice' end);
end $$;

-- ---------- teacher: unlock and lock ----------
-- Hard rules live here: one open unlock at a time; no unfinished attempt; no earlier attempt on the level unless this is an authorised retake.
create or replace function public.ax_unlock(p_student uuid, p_exam uuid, p_days int, p_retake boolean, p_reason text, p_override text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare e public.ax_exams; u public.ax_unlocks; n int;
begin
  if not public.is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  select * into e from public.ax_exams where id = p_exam;
  if not found then raise exception 'Exam not found' using errcode = '22023'; end if;
  if e.status <> 'live' then raise exception 'This exam is not live yet. Set it live in the Bank tab first.' using errcode = '22023'; end if;
  if not exists (select 1 from public.students where id = p_student) then raise exception 'Student not found' using errcode = '22023'; end if;
  if exists (select 1 from public.ax_unlocks where student_id = p_student and exam_id = p_exam and status = 'open') then
    raise exception 'This exam is already unlocked for this student.' using errcode = '22023'; end if;
  if exists (select 1 from public.ax_attempts a where a.student_id = p_student and a.exam_id = p_exam and not a.is_test and a.stage <> 'submitted') then
    raise exception 'There is an unfinished attempt for this exam.' using errcode = '22023'; end if;
  select count(*) into n from public.ax_attempts a where a.student_id = p_student and a.exam_id = p_exam and not a.is_test;
  if n > 0 and not coalesce(p_retake, false) then
    raise exception 'This student has already taken this exam. A retake needs your authorisation: tick Authorise a retake and give a reason.' using errcode = '22023'; end if;
  if coalesce(p_retake, false) and coalesce(btrim(p_reason), '') = '' then
    raise exception 'A retake needs a reason.' using errcode = '22023'; end if;
  insert into public.ax_unlocks (student_id, exam_id, is_retake, reason, override_note, expires_at, created_by)
  values (p_student, p_exam, coalesce(p_retake, false), nullif(btrim(coalesce(p_reason, '')), ''), nullif(btrim(coalesce(p_override, '')), ''),
          now() + make_interval(days => greatest(1, least(coalesce(p_days, e.unlock_days), 60))), auth.uid())
  returning * into u;
  return to_jsonb(u);
end $$;

create or replace function public.ax_lock(p_unlock uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  update public.ax_unlocks set status = 'revoked' where id = p_unlock and status = 'open';
end $$;

-- ---------- learner: list, start, state ----------
create or replace function public.ax_my_exams() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x order by x ->> 'at' desc), '[]'::jsonb) from (
    -- open unlocks
    select jsonb_build_object('kind', 'unlock', 'unlock_id', u.id, 'exam_id', e.id, 'title', e.title, 'level_code', e.level_code,
             'expires_at', u.expires_at, 'at', u.created_at, 'attempt_id', u.used_attempt_id, 'is_retake', u.is_retake) as x
      from public.ax_unlocks u join public.ax_exams e on e.id = u.exam_id
     where u.student_id in (select public.my_student_ids()) and u.status = 'open' and u.expires_at > now()
    union all
    -- attempts already made
    select jsonb_build_object('kind', 'attempt', 'attempt_id', a.id, 'exam_id', e.id, 'title', e.title, 'level_code', e.level_code,
             'stage', a.stage, 'at', a.started_at, 'released', coalesce(r.status = 'final', false)) as x
      from public.ax_attempts a join public.ax_exams e on e.id = a.exam_id left join public.ax_reviews r on r.attempt_id = a.id
     where a.student_id in (select public.my_student_ids()) and not a.is_test
  ) q
$$;

create or replace function public.ax_start(p_unlock uuid, p_agent text) returns uuid
language plpgsql security definer set search_path = public as $$
declare u public.ax_unlocks; e public.ax_exams; a public.ax_attempts; v jsonb; g jsonb; prev uuid[];
begin
  select * into u from public.ax_unlocks where id = p_unlock and student_id in (select public.my_student_ids()) for update;
  if not found then raise exception 'This exam is not available.' using errcode = '22023'; end if;
  if u.used_attempt_id is not null then return u.used_attempt_id; end if;   -- already started: continue
  if u.status <> 'open' or u.expires_at <= now() then raise exception 'This exam is locked. Please contact your teacher.' using errcode = '22023'; end if;
  select * into e from public.ax_exams where id = u.exam_id and status = 'live';
  if not found then raise exception 'This exam is not available.' using errcode = '22023'; end if;
  -- on a retake prefer items this student has not met before
  select coalesce(array_agg(r.item_id), '{}') into prev from public.ax_responses r join public.ax_attempts x on x.id = r.attempt_id where x.student_id = u.student_id and x.exam_id = e.id;
  select coalesce(jsonb_agg(id), '[]') into v from (
    select i.id from public.ax_items i where i.exam_id = e.id and i.section = 'vocab' and i.active
     order by (i.id = any (prev)), random() limit e.vocab_n) s;
  select coalesce(jsonb_agg(id), '[]') into g from (
    select i.id from public.ax_items i where i.exam_id = e.id and i.section = 'grammar' and i.active
     order by (i.id = any (prev)), random() limit e.grammar_n) s;
  insert into public.ax_attempts (exam_id, student_id, unlock_id, paper, written_deadline, agent)
  values (e.id, u.student_id, u.id, jsonb_build_object('vocab', v, 'grammar', g),
          now() + make_interval(secs => (jsonb_array_length(v) + jsonb_array_length(g)) * e.secs_per_q + 180), left(p_agent, 300))
  returning * into a;
  update public.ax_unlocks set status = 'used', used_attempt_id = a.id where id = u.id;
  return a.id;
end $$;

-- the teacher can try the exam herself/himself: the attempt is marked as a test and never counted
create or replace function public.ax_start_test(p_exam uuid, p_agent text) returns uuid
language plpgsql security definer set search_path = public as $$
declare e public.ax_exams; a public.ax_attempts; v jsonb; g jsonb;
begin
  if not public.is_admin() then raise exception 'Not allowed' using errcode = '42501'; end if;
  select * into e from public.ax_exams where id = p_exam;
  if not found then raise exception 'Exam not found' using errcode = '22023'; end if;
  select coalesce(jsonb_agg(id), '[]') into v from (select i.id from public.ax_items i where i.exam_id = e.id and i.section = 'vocab' and i.active order by random() limit e.vocab_n) s;
  select coalesce(jsonb_agg(id), '[]') into g from (select i.id from public.ax_items i where i.exam_id = e.id and i.section = 'grammar' and i.active order by random() limit e.grammar_n) s;
  insert into public.ax_attempts (exam_id, is_test, paper, written_deadline, agent)
  values (e.id, true, jsonb_build_object('vocab', v, 'grammar', g),
          now() + make_interval(secs => (jsonb_array_length(v) + jsonb_array_length(g)) * e.secs_per_q + 180), left(p_agent, 300))
  returning * into a;
  return a.id;
end $$;

create or replace function public.ax_state(p_attempt uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a public.ax_attempts; e public.ax_exams; items jsonb; ans jsonb; tasks jsonb; recs jsonb;
begin
  if not public.ax_owns(p_attempt) then raise exception 'Attempt not found' using errcode = '22023'; end if;
  select * into a from public.ax_attempts where id = p_attempt;
  select * into e from public.ax_exams where id = a.exam_id;
  -- an expired written part closes itself
  if a.stage = 'written' and a.written_deadline < now() then perform public.ax_finish_written(p_attempt); select * into a from public.ax_attempts where id = p_attempt; end if;
  if a.stage = 'written' then
    select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'section', i.section, 'stem', i.stem, 'options', i.options) order by o.ord), '[]') into items
      from (select x.v as id, x.ord from jsonb_array_elements_text(a.paper -> 'vocab') with ordinality x(v, ord)
            union all
            select x.v, 1000 + x.ord from jsonb_array_elements_text(a.paper -> 'grammar') with ordinality x(v, ord)) o
      join public.ax_items i on i.id = o.id::uuid;
    select coalesce(jsonb_object_agg(item_id, chosen_index), '{}') into ans from public.ax_responses where attempt_id = p_attempt;
  end if;
  if a.stage = 'oral' then
    select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'position', t.position, 'kind', t.kind, 'title', t.title, 'brief', t.brief,
             'context', t.context, 'questions', t.questions, 'image_path', t.image_path, 'prep_sec', t.prep_sec, 'max_sec', t.max_sec) order by t.position), '[]') into tasks
      from public.ax_tasks t where t.exam_id = a.exam_id and t.active;
    select coalesce(jsonb_agg(jsonb_build_object('task_id', task_id, 'q_index', q_index)), '[]') into recs from public.ax_recordings where attempt_id = p_attempt;
  end if;
  return jsonb_build_object('attempt_id', a.id, 'stage', a.stage, 'title', e.title, 'level_code', e.level_code, 'secs_per_q', e.secs_per_q,
    'deadline', a.written_deadline, 'now', now(), 'items', coalesce(items, '[]'::jsonb), 'answers', coalesce(ans, '{}'::jsonb),
    'tasks', coalesce(tasks, '[]'::jsonb), 'recorded', coalesce(recs, '[]'::jsonb), 'is_test', a.is_test, 'camera_on', a.camera_on);
end $$;

create or replace function public.ax_answer(p_attempt uuid, p_item uuid, p_choice int, p_ms int) returns void
language plpgsql security definer set search_path = public as $$
declare a public.ax_attempts; i public.ax_items;
begin
  if not public.ax_owns(p_attempt) then raise exception 'Attempt not found' using errcode = '22023'; end if;
  select * into a from public.ax_attempts where id = p_attempt;
  if a.stage <> 'written' or a.written_deadline < now() then raise exception 'The written part is closed.' using errcode = '22023'; end if;
  if not ((a.paper -> 'vocab') ? p_item::text or (a.paper -> 'grammar') ? p_item::text) then raise exception 'Question not in this paper.' using errcode = '22023'; end if;
  select * into i from public.ax_items where id = p_item;
  insert into public.ax_responses (attempt_id, item_id, chosen_index, correct, ms)
  values (p_attempt, p_item, p_choice, p_choice is not null and p_choice = i.correct_index, p_ms)
  on conflict (attempt_id, item_id) do nothing;           -- the first answer stands
end $$;

create or replace function public.ax_finish_written(p_attempt uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a public.ax_attempts; vs int; gs int;
begin
  if not public.ax_owns(p_attempt) then raise exception 'Attempt not found' using errcode = '22023'; end if;
  select * into a from public.ax_attempts where id = p_attempt for update;
  if a.stage = 'written' then
    select count(*) filter (where i.section = 'vocab' and r.correct), count(*) filter (where i.section = 'grammar' and r.correct)
      into vs, gs from public.ax_responses r join public.ax_items i on i.id = r.item_id where r.attempt_id = p_attempt;
    update public.ax_attempts set stage = 'oral', vocab_score = coalesce(vs, 0), grammar_score = coalesce(gs, 0), written_submitted_at = now() where id = p_attempt;
  end if;
  return public.ax_figures(p_attempt);
end $$;

create or replace function public.ax_record(p_attempt uuid, p_task uuid, p_q int, p_path text, p_mime text, p_video boolean, p_ms int) returns void
language plpgsql security definer set search_path = public as $$
declare a public.ax_attempts;
begin
  if not public.ax_owns(p_attempt) then raise exception 'Attempt not found' using errcode = '22023'; end if;
  select * into a from public.ax_attempts where id = p_attempt;
  if a.stage <> 'oral' then raise exception 'The speaking part is not open.' using errcode = '22023'; end if;
  if split_part(p_path, '/', 1) <> p_attempt::text then raise exception 'Bad file path.' using errcode = '22023'; end if;
  if not exists (select 1 from public.ax_tasks where id = p_task and exam_id = a.exam_id) then raise exception 'Task not in this exam.' using errcode = '22023'; end if;
  insert into public.ax_recordings (attempt_id, task_id, q_index, storage_path, mime, has_video, duration_ms)
  values (p_attempt, p_task, coalesce(p_q, 0), p_path, p_mime, coalesce(p_video, false), p_ms)
  on conflict (attempt_id, task_id, q_index) do nothing;
  if coalesce(p_video, false) then update public.ax_attempts set camera_on = true where id = p_attempt; end if;
end $$;

create or replace function public.ax_finish(p_attempt uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not public.ax_owns(p_attempt) then raise exception 'Attempt not found' using errcode = '22023'; end if;
  update public.ax_attempts set stage = 'submitted', submitted_at = coalesce(submitted_at, now()) where id = p_attempt and stage = 'oral';
  return public.ax_figures(p_attempt);
end $$;

create or replace function public.ax_event(p_attempt uuid, p_kind text, p_detail text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.ax_owns(p_attempt) then return; end if;
  insert into public.ax_events (attempt_id, kind, detail) values (p_attempt, left(p_kind, 40), left(p_detail, 200));
end $$;

-- what the learner may read about a finished attempt: the written score at once; the rest only after release
create or replace function public.ax_result(p_attempt uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare a public.ax_attempts; r public.ax_reviews; f jsonb; out jsonb;
begin
  if not public.ax_owns(p_attempt) then raise exception 'Attempt not found' using errcode = '22023'; end if;
  select * into a from public.ax_attempts where id = p_attempt;
  select * into r from public.ax_reviews where attempt_id = p_attempt;
  f := public.ax_figures(p_attempt);
  out := jsonb_build_object('stage', a.stage, 'vocab', f -> 'vocab', 'vocab_of', f -> 'vocab_of', 'grammar', f -> 'grammar', 'grammar_of', f -> 'grammar_of',
                            'written', f -> 'written', 'released', coalesce(r.status = 'final', false));
  if coalesce(r.status = 'final', false) then
    out := out || jsonb_build_object('fluency', r.fluency, 'range', r.range_score, 'accuracy', r.accuracy, 'pronunciation', r.pronunciation, 'clarity', r.clarity,
                                     'spoken', f -> 'spoken', 'overall', f -> 'overall', 'outcome', r.outcome, 'feedback', r.feedback, 'pass_mark', f -> 'pass_mark');
  end if;
  return out;
end $$;

-- ---------- finalising a review writes the level result (and a pass moves the student on) ----------
create or replace function public.ax_review_after() returns trigger
language plpgsql security definer set search_path = public as $$
declare a public.ax_attempts; e public.ax_exams; f jsonb;
begin
  if tg_op = 'UPDATE' and old.status = 'final' then
    insert into public.ax_review_versions (attempt_id, snapshot) values (old.attempt_id, to_jsonb(old));
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists ax_reviews_version on public.ax_reviews;
create trigger ax_reviews_version before update on public.ax_reviews for each row execute function public.ax_review_after();

create or replace function public.ax_review_release() returns trigger
language plpgsql security definer set search_path = public as $$
declare a public.ax_attempts; e public.ax_exams; f jsonb;
begin
  if new.status <> 'final' or new.outcome is null then return new; end if;
  select * into a from public.ax_attempts where id = new.attempt_id;
  if a.student_id is null or a.is_test then return new; end if;
  select * into e from public.ax_exams where id = a.exam_id;
  f := public.ax_figures(new.attempt_id);
  insert into public.level_results (student_id, level_code, outcome, score, note, attempt_id)
  values (a.student_id, e.level_code, new.outcome, (f ->> 'overall')::numeric, 'Level exam (Assessment Hub)', a.id)
  on conflict (attempt_id) where attempt_id is not null
  do update set outcome = excluded.outcome, score = excluded.score;
  return new;
end $$;
drop trigger if exists ax_reviews_release on public.ax_reviews;
create trigger ax_reviews_release after insert or update on public.ax_reviews for each row execute function public.ax_review_release();

-- ---------- execute rights ----------
revoke all on function public.ax_owns(uuid), public.ax_figures(uuid), public.ax_unlock(uuid, uuid, int, boolean, text, text), public.ax_lock(uuid),
  public.ax_my_exams(), public.ax_start(uuid, text), public.ax_start_test(uuid, text), public.ax_state(uuid), public.ax_answer(uuid, uuid, int, int),
  public.ax_finish_written(uuid), public.ax_record(uuid, uuid, int, text, text, boolean, int), public.ax_finish(uuid), public.ax_event(uuid, text, text),
  public.ax_result(uuid), public.ax_review_after(), public.ax_review_release() from public, anon;
grant execute on function public.ax_owns(uuid), public.ax_figures(uuid), public.ax_unlock(uuid, uuid, int, boolean, text, text), public.ax_lock(uuid),
  public.ax_my_exams(), public.ax_start(uuid, text), public.ax_start_test(uuid, text), public.ax_state(uuid), public.ax_answer(uuid, uuid, int, int),
  public.ax_finish_written(uuid), public.ax_record(uuid, uuid, int, text, text, boolean, int), public.ax_finish(uuid), public.ax_event(uuid, text, text),
  public.ax_result(uuid) to authenticated;

-- ---------- files ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('exam-recordings', 'exam-recordings', false, 41943040, array['audio/webm','audio/ogg','audio/mp4','audio/mpeg','video/webm','video/mp4'])
on conflict (id) do nothing;
drop policy if exists exam_rec_insert on storage.objects;
create policy exam_rec_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'exam-recordings' and public.ax_owns(nullif(split_part(name, '/', 1), '')::uuid));
drop policy if exists exam_rec_admin_read on storage.objects;
create policy exam_rec_admin_read on storage.objects for select to authenticated
  using (bucket_id = 'exam-recordings' and public.is_admin());

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('exam-images', 'exam-images', true, 5242880, array['image/png','image/jpeg','image/webp'])
on conflict (id) do nothing;
drop policy if exists exam_img_admin on storage.objects;
create policy exam_img_admin on storage.objects for all to authenticated
  using (bucket_id = 'exam-images' and public.is_admin()) with check (bucket_id = 'exam-images' and public.is_admin());

-- ---------- the two exams ----------
insert into public.ax_exams (level_code, title, status) values
  ('A1.L1', 'Level exam: A1.L1 Foundations', 'draft'),
  ('A1.L2', 'Level exam: A1.L2 Daily life', 'draft')
on conflict (level_code) do nothing;

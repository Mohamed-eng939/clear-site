-- Teachers edit their own copy of a deck; the original stays admin-only. A copy shares the original's pictures and audio.
alter table public.decks
  add column if not exists owner_teacher_id uuid references public.teachers(id) on delete cascade,
  add column if not exists source_deck_id uuid references public.decks(id) on delete cascade;
create unique index if not exists decks_one_copy on public.decks(owner_teacher_id, source_deck_id) where owner_teacher_id is not null;
create index if not exists decks_owner on public.decks(owner_teacher_id) where owner_teacher_id is not null;
alter table public.decks drop constraint if exists decks_copy_shape;
alter table public.decks add constraint decks_copy_shape check (
  (owner_teacher_id is null and source_deck_id is null) or
  (owner_teacher_id is not null and source_deck_id is not null and visible_to_students = false));

-- who can see a deck: admin all; teacher the originals and their own copies; students only visible originals of their lessons
create or replace function public.can_view_deck(p_deck uuid) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select public.is_admin()
    or (public.my_teacher_id() is not null and exists (
         select 1 from public.decks d where d.id = p_deck and (d.owner_teacher_id is null or d.owner_teacher_id = public.my_teacher_id())))
    or exists (
         select 1 from public.decks d
          where d.id = p_deck and d.owner_teacher_id is null and d.visible_to_students
            and d.cur_lesson_id in (select l.cur_lesson_id from public.lessons l
                                     where l.cur_lesson_id is not null and l.student_id in (select public.my_student_ids())))
$$;

-- decks: admin writes everything; a teacher can only change or delete their own copy
drop policy if exists decks_staff_w on public.decks;
drop policy if exists decks_admin_w on public.decks;
drop policy if exists decks_teacher_own_u on public.decks;
drop policy if exists decks_teacher_own_d on public.decks;
create policy decks_admin_w on public.decks for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy decks_teacher_own_u on public.decks for update to authenticated
  using (owner_teacher_id is not null and owner_teacher_id = public.my_teacher_id()) with check (owner_teacher_id = public.my_teacher_id());
create policy decks_teacher_own_d on public.decks for delete to authenticated
  using (owner_teacher_id is not null and owner_teacher_id = public.my_teacher_id());

-- a teacher can never move a copy, change its lesson or show it to students
create or replace function public.decks_guard() returns trigger language plpgsql set search_path to 'public' as $$
begin
  if not public.is_admin() then
    new.owner_teacher_id := old.owner_teacher_id; new.source_deck_id := old.source_deck_id; new.cur_lesson_id := old.cur_lesson_id;
    new.visible_to_students := old.visible_to_students; new.source_file_id := old.source_file_id;
  end if;
  return new;
end $$;
drop trigger if exists decks_guard on public.decks;
create trigger decks_guard before update on public.decks for each row execute function public.decks_guard();

-- pictures, audio, video
drop policy if exists deck_assets_staff_w on public.deck_assets;
drop policy if exists deck_assets_admin_w on public.deck_assets;
drop policy if exists deck_assets_teacher_own_w on public.deck_assets;
create policy deck_assets_admin_w on public.deck_assets for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy deck_assets_teacher_own_w on public.deck_assets for all to authenticated
  using (exists (select 1 from public.decks d where d.id = deck_assets.deck_id and d.owner_teacher_id is not null and d.owner_teacher_id = public.my_teacher_id()))
  with check (exists (select 1 from public.decks d where d.id = deck_assets.deck_id and d.owner_teacher_id is not null and d.owner_teacher_id = public.my_teacher_id()));

-- speaker notes
drop policy if exists deck_notes_staff on public.deck_notes;
drop policy if exists deck_notes_read on public.deck_notes;
drop policy if exists deck_notes_admin_w on public.deck_notes;
drop policy if exists deck_notes_teacher_own_w on public.deck_notes;
create policy deck_notes_read on public.deck_notes for select to authenticated using (public.is_staff() and public.can_view_deck(deck_id));
create policy deck_notes_admin_w on public.deck_notes for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy deck_notes_teacher_own_w on public.deck_notes for all to authenticated
  using (exists (select 1 from public.decks d where d.id = deck_notes.deck_id and d.owner_teacher_id is not null and d.owner_teacher_id = public.my_teacher_id()))
  with check (exists (select 1 from public.decks d where d.id = deck_notes.deck_id and d.owner_teacher_id is not null and d.owner_teacher_id = public.my_teacher_id()));

-- files in storage: staff can read; a teacher can only add files into their own copy's folder; only admin can replace or delete
drop policy if exists deck_audio_staff on storage.objects;
drop policy if exists deck_files_staff_read on storage.objects;
drop policy if exists deck_files_teacher_add on storage.objects;
create policy deck_files_staff_read on storage.objects for select to authenticated using (bucket_id = 'materials' and name like 'decks/%' and public.is_staff());
create policy deck_files_teacher_add on storage.objects for insert to authenticated with check (
  bucket_id = 'materials' and name like 'decks/%' and exists (
    select 1 from public.decks d where d.owner_teacher_id is not null and d.owner_teacher_id = public.my_teacher_id() and d.id::text = (storage.foldername(name))[2]));

-- new pictures, audio and video in a teacher's copies are capped at 30 MB in total
create or replace function public.deck_asset_allowance() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare tid uuid; used bigint; added bigint; cap constant bigint := 30 * 1048576;
begin
  select owner_teacher_id into tid from public.decks where id = new.deck_id;
  if tid is null then return new; end if;
  added := coalesce(length(new.data), 0) + coalesce((select (o.metadata->>'size')::bigint from storage.objects o where o.bucket_id = 'materials' and o.name = new.file_path), 0);
  select coalesce(sum(coalesce(length(a.data), 0) + coalesce((select (o.metadata->>'size')::bigint from storage.objects o where o.bucket_id = 'materials' and o.name = a.file_path), 0)), 0)
    into used from public.deck_assets a join public.decks d on d.id = a.deck_id where d.owner_teacher_id = tid;
  if used + added > cap then raise exception 'Your copies have used the 30 MB allowance for new pictures, audio and video. Ask the academy to make room.'; end if;
  return new;
end $$;
drop trigger if exists deck_asset_allowance on public.deck_assets;
create trigger deck_asset_allowance before insert on public.deck_assets for each row execute function public.deck_asset_allowance();

-- teacher: make my copy (one per original, up to 10)
create or replace function public.make_deck_copy(p_deck uuid) returns uuid language plpgsql security definer set search_path to 'public' as $$
declare tid uuid := public.my_teacher_id(); src public.decks%rowtype; existing uuid; n int; newid uuid;
begin
  if tid is null then raise exception 'Only teachers make their own copies.'; end if;
  select * into src from public.decks where id = p_deck;
  if not found or src.owner_teacher_id is not null then raise exception 'Choose an original deck to copy.'; end if;
  select id into existing from public.decks where owner_teacher_id = tid and source_deck_id = p_deck;
  if existing is not null then return existing; end if;
  select count(*) into n from public.decks where owner_teacher_id = tid;
  if n >= 10 then raise exception 'You already have 10 copies. Delete one you no longer need first.'; end if;
  insert into public.decks (cur_lesson_id, title, slides, visible_to_students, owner_teacher_id, source_deck_id)
    values (src.cur_lesson_id, left(src.title, 150) || ' (my copy)', src.slides, false, tid, src.id) returning id into newid;
  insert into public.deck_notes (deck_id, notes) select newid, notes from public.deck_notes where deck_id = src.id;
  return newid;
end $$;

-- teacher: throw away my changes and start again from the original
create or replace function public.reset_deck_copy(p_copy uuid) returns void language plpgsql security definer set search_path to 'public' as $$
declare c public.decks%rowtype; src public.decks%rowtype;
begin
  select * into c from public.decks where id = p_copy and owner_teacher_id is not null and owner_teacher_id = public.my_teacher_id();
  if not found then raise exception 'That is not your copy.'; end if;
  select * into src from public.decks where id = c.source_deck_id;
  if not found then raise exception 'The original deck no longer exists.'; end if;
  update public.decks set slides = src.slides where id = c.id;
  delete from public.deck_notes where deck_id = c.id;
  insert into public.deck_notes (deck_id, notes) select c.id, notes from public.deck_notes where deck_id = src.id;
end $$;

-- admin: make a teacher's copy the official deck (its new pictures and audio move to the original; the copy is removed)
create or replace function public.promote_deck_copy(p_copy uuid) returns uuid language plpgsql security definer set search_path to 'public' as $$
declare c public.decks%rowtype;
begin
  if not public.is_admin() then raise exception 'Not allowed'; end if;
  select * into c from public.decks where id = p_copy and owner_teacher_id is not null;
  if not found then raise exception 'That is not a teacher copy.'; end if;
  update public.decks set slides = c.slides where id = c.source_deck_id;
  insert into public.deck_notes (deck_id, notes) select c.source_deck_id, notes from public.deck_notes where deck_id = p_copy
    on conflict (deck_id) do update set notes = excluded.notes, updated_at = now();
  update public.deck_assets set deck_id = c.source_deck_id where deck_id = p_copy;
  delete from public.decks where id = p_copy;
  return c.source_deck_id;
end $$;

-- admin: files in storage that no deck uses any more (left behind when a copy is deleted)
create or replace function public.unused_deck_files() returns table(name text, size bigint) language plpgsql security definer set search_path to 'public' as $$
begin
  if not public.is_admin() then raise exception 'Not allowed'; end if;
  return query select o.name::text, coalesce((o.metadata->>'size')::bigint, 0) from storage.objects o
    where o.bucket_id = 'materials' and o.name like 'decks/%' and not exists (select 1 from public.deck_assets a where a.file_path = o.name);
end $$;

revoke all on function public.make_deck_copy(uuid), public.reset_deck_copy(uuid), public.promote_deck_copy(uuid), public.unused_deck_files() from public, anon;
grant execute on function public.make_deck_copy(uuid), public.reset_deck_copy(uuid), public.promote_deck_copy(uuid), public.unused_deck_files() to authenticated;

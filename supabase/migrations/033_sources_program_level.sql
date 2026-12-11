-- Sources can belong to a program and level (General English books by level) and a new type for keys
alter table public.cur_sources add column if not exists program text;
alter table public.cur_sources add column if not exists level_code text;
do $$
declare c text;
begin
  select conname into c from pg_constraint
   where conrelid = 'public.cur_sources'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%teachers_book%';
  if c is not null then execute format('alter table public.cur_sources drop constraint %I', c); end if;
  alter table public.cur_sources add constraint cur_sources_kind_check
    check (kind in ('coursebook','teachers_book','workbook','answer_key','standard','wordlist','website','lesson_kit','other'));
end $$;

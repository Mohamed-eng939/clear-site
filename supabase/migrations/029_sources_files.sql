-- Let a source be an uploaded file as well as (or instead of) a link
alter table public.cur_sources
  add column if not exists file_path text,
  add column if not exists file_name text,
  add column if not exists mime text,
  add column if not exists size_bytes bigint;

-- A lesson marked Moved can record the date and time it was moved to.
alter table public.lessons add column if not exists moved_to timestamptz;

-- default: every source and every lesson kit file can be viewed by the Academic department; nobody can edit or download for now
create or replace function public.default_access_rule() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.access_rules (resource_kind, resource_id, grantee_kind, grantee, can_view, can_edit, can_download)
  values (case tg_table_name when 'cur_sources' then 'source' else 'kit_file' end, new.id, 'department', 'academic', true, false, false)
  on conflict do nothing;
  return new;
end $$;
drop trigger if exists cur_sources_default_access on public.cur_sources;
create trigger cur_sources_default_access after insert on public.cur_sources for each row execute function public.default_access_rule();
drop trigger if exists cur_files_default_access on public.cur_files;
create trigger cur_files_default_access after insert on public.cur_files for each row execute function public.default_access_rule();

insert into public.access_rules (resource_kind, resource_id, grantee_kind, grantee, can_view, can_edit, can_download)
select 'source', id, 'department', 'academic', true, false, false from public.cur_sources
on conflict do nothing;
insert into public.access_rules (resource_kind, resource_id, grantee_kind, grantee, can_view, can_edit, can_download)
select 'kit_file', id, 'department', 'academic', true, false, false from public.cur_files
on conflict do nothing;

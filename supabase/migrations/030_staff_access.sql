-- Staff (non-teacher employees) with contract details, and per-file access rules.
-- Teachers stay in public.teachers and always belong to the Academic department.

create table if not exists public.staff (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid unique references auth.users (id) on delete set null,
  full_name     text not null,
  email         text not null,
  phone         text,
  department    text not null check (department in ('financial', 'sales', 'marketing', 'admins', 'other')),
  position      text not null,                       -- the unique title, for example Accountant
  status        text not null default 'active' check (status in ('invited', 'active', 'paused', 'ended')),
  contract_type text not null default 'full_time' check (contract_type in ('full_time', 'part_time', 'contractor')),
  pay_basis     text not null default 'monthly' check (pay_basis in ('monthly', 'per_project')),  -- nobody but teachers is paid by the hour
  pay_amount    numeric(12, 2),
  currency      text not null default 'EGP',
  start_date    date,
  end_date      date,
  notes         text,
  created_at    timestamptz not null default now()
);
create unique index if not exists staff_email_key on public.staff (lower(email));
alter table public.staff enable row level security;
drop policy if exists staff_admin on public.staff;
create policy staff_admin on public.staff for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists staff_own_select on public.staff;
create policy staff_own_select on public.staff for select to authenticated using (user_id = auth.uid());

-- who may view, edit or download one source or one kit file
create table if not exists public.access_rules (
  id            uuid primary key default gen_random_uuid(),
  resource_kind text not null check (resource_kind in ('source', 'kit_file')),
  resource_id   uuid not null,
  grantee_kind  text not null check (grantee_kind in ('department', 'teacher', 'staff')),
  grantee       text not null,        -- department key, or the teacher / staff id
  can_view      boolean not null default true,
  can_edit      boolean not null default false,
  can_download  boolean not null default false,
  created_at    timestamptz not null default now(),
  unique (resource_kind, resource_id, grantee_kind, grantee)
);
create index if not exists access_rules_res_idx on public.access_rules (resource_kind, resource_id);
alter table public.access_rules enable row level security;
drop policy if exists access_rules_admin on public.access_rules;
create policy access_rules_admin on public.access_rules for all to authenticated using (public.is_admin()) with check (public.is_admin());
revoke all on public.staff, public.access_rules from anon;
grant select, insert, update, delete on public.staff, public.access_rules to authenticated;

-- the signed-in person's staff record, if any
create or replace function public.my_staff_id() returns uuid language sql stable security definer set search_path = public as $$
  select id from public.staff where user_id = auth.uid() and status in ('invited', 'active');
$$;

-- does the signed-in person have this permission on this resource?
create or replace function public.has_access(p_kind text, p_id uuid, p_perm text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or exists (
    select 1 from public.access_rules r
     where r.resource_kind = p_kind and r.resource_id = p_id
       and ((p_perm = 'view' and r.can_view) or (p_perm = 'edit' and r.can_edit) or (p_perm = 'download' and r.can_download))
       and (
         (r.grantee_kind = 'department' and (
            (r.grantee = 'academic' and public.my_teacher_id() is not null)
            or r.grantee = (select s.department from public.staff s where s.id = public.my_staff_id())))
         or (r.grantee_kind = 'teacher' and r.grantee = public.my_teacher_id()::text)
         or (r.grantee_kind = 'staff' and r.grantee = public.my_staff_id()::text)
       )
  );
$$;
revoke all on function public.has_access(text, uuid, text) from public, anon;
grant execute on function public.has_access(text, uuid, text) to authenticated;

-- extra read / edit rights that come only from an access rule (admin keeps full control through the existing policies)
drop policy if exists cur_sources_granted_select on public.cur_sources;
create policy cur_sources_granted_select on public.cur_sources for select to authenticated using (public.has_access('source', id, 'view'));
drop policy if exists cur_sources_granted_update on public.cur_sources;
create policy cur_sources_granted_update on public.cur_sources for update to authenticated using (public.has_access('source', id, 'edit')) with check (public.has_access('source', id, 'edit'));
drop policy if exists cur_files_granted_select on public.cur_files;
create policy cur_files_granted_select on public.cur_files for select to authenticated using (public.has_access('kit_file', id, 'view'));
drop policy if exists cur_files_granted_update on public.cur_files;
create policy cur_files_granted_update on public.cur_files for update to authenticated using (public.has_access('kit_file', id, 'edit')) with check (public.has_access('kit_file', id, 'edit'));

-- the stored file itself: readable with a view or download grant
drop policy if exists materials_files_granted_read on storage.objects;
create policy materials_files_granted_read on storage.objects for select to authenticated using (
  bucket_id = 'materials' and (
    exists (select 1 from public.cur_sources s where s.file_path = name and (public.has_access('source', s.id, 'view') or public.has_access('source', s.id, 'download')))
    or exists (select 1 from public.cur_files f where f.file_path = name and (public.has_access('kit_file', f.id, 'view') or public.has_access('kit_file', f.id, 'download')))
  )
);

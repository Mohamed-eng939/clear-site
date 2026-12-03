-- Clients (academies we work for), their deals, curriculum levels and payments. Admin only.
create table if not exists public.clients (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 120),
  contact_name text check (contact_name is null or char_length(contact_name) <= 120),
  contact_email text check (contact_email is null or contact_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  contact_phone text check (contact_phone is null or contact_phone ~ '^\+?[0-9 ()-]{6,20}$'),
  country text,
  website text check (website is null or website ~* '^https?://'),
  status text not null default 'active' check (status in ('lead','active','paused','completed','ended')),
  notes text,
  created_at timestamptz not null default now()
);

create table if not exists public.client_deals (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  service text not null check (service in ('curriculum','training','collaboration')),
  title text not null check (char_length(btrim(title)) between 2 and 160),
  status text not null default 'draft' check (status in ('draft','agreed','in_progress','completed','cancelled')),
  start_on date,
  end_on date,
  currency text not null default 'USD' check (currency in ('USD','EGP','EUR','GBP','SAR','AED','KWD','BHD','QAR','CAD')),
  price_model text not null default 'fixed' check (price_model in ('fixed','per_level','per_session','per_participant','hourly','monthly_retainer','revenue_share')),
  unit_price numeric(12,2) check (unit_price is null or unit_price >= 0),
  total_price numeric(12,2) check (total_price is null or total_price >= 0),
  drive_url text check (drive_url is null or drive_url ~* '^https://'),
  scope text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  check (end_on is null or start_on is null or end_on >= start_on)
);
create index if not exists client_deals_client on public.client_deals(client_id);

create table if not exists public.client_levels (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references public.client_deals(id) on delete cascade,
  number int not null check (number between 1 and 60),
  name text check (name is null or char_length(name) <= 80),
  sessions_count int not null check (sessions_count between 1 and 60),
  has_exam boolean not null default true,
  price numeric(12,2) check (price is null or price >= 0),
  status text not null default 'planned' check (status in ('planned','in_progress','delivered','reviewed')),
  delivered_on date,
  reviewed_on date,
  drive_url text check (drive_url is null or drive_url ~* '^https://'),
  notes text,
  unique (deal_id, number)
);

create table if not exists public.client_payments (
  id uuid primary key default gen_random_uuid(),
  deal_id uuid not null references public.client_deals(id) on delete cascade,
  level_id uuid references public.client_levels(id) on delete set null,
  amount numeric(12,2) not null check (amount > 0),
  paid_on date not null default current_date,
  method text check (method is null or method in ('bank_transfer','instapay','paypal','cash','other')),
  reference text,
  note text,
  created_at timestamptz not null default now()
);
create index if not exists client_payments_deal on public.client_payments(deal_id);

-- what each kind of deal must contain
create or replace function public.client_deal_check() returns trigger language plpgsql as $$
declare d jsonb := new.details; comp text[]; bad text;
begin
  if new.service = 'curriculum' then
    if new.price_model not in ('fixed','per_level') then raise exception 'A curriculum deal is priced as a fixed total or per level.'; end if;
    if coalesce((d->>'levels_count')::int, 0) not between 1 and 60 then raise exception 'Set the number of levels (1 to 60).'; end if;
    if coalesce((d->>'sessions_per_level')::int, 0) not between 1 and 60 then raise exception 'Set the number of sessions per level (1 to 60).'; end if;
    select array_agg(x) into comp from jsonb_array_elements_text(coalesce(d->'components','[]'::jsonb)) x;
    if comp is null or array_length(comp,1) = 0 then raise exception 'Choose what each session includes.'; end if;
    select x into bad from unnest(comp) x where x not in ('ppt','lesson_plan','worksheet','level_exam') limit 1;
    if bad is not null then raise exception 'Unknown session item: %', bad; end if;
  elsif new.service = 'training' then
    if new.price_model not in ('fixed','per_session','per_participant','hourly') then raise exception 'A training deal is priced fixed, per session, per participant or hourly.'; end if;
    if coalesce(d->>'audience','') not in ('teachers','managers','staff','students','mixed') then raise exception 'Choose who is being trained.'; end if;
    if char_length(btrim(coalesce(d->>'topics',''))) < 3 then raise exception 'Write the training topics.'; end if;
    if coalesce(d->>'format','') not in ('online','in_person','hybrid') then raise exception 'Choose online, in person or hybrid.'; end if;
    if coalesce((d->>'participants')::int, 0) not between 1 and 500 then raise exception 'Participants must be between 1 and 500.'; end if;
    if coalesce((d->>'sessions_count')::int, 0) not between 1 and 100 then raise exception 'Sessions must be between 1 and 100.'; end if;
    if coalesce((d->>'hours_per_session')::numeric, 0) not between 0.5 and 12 then raise exception 'Hours per session must be between 0.5 and 12.'; end if;
  elsif new.service = 'collaboration' then
    if new.price_model not in ('fixed','monthly_retainer','hourly','revenue_share') then raise exception 'A collaboration is priced fixed, monthly retainer, hourly or revenue share.'; end if;
    if coalesce(d->>'type','') not in ('co_development','consulting','ongoing_support','quality_review','other') then raise exception 'Choose the type of collaboration.'; end if;
    if coalesce(d->>'commitment','') not in ('one_off','monthly_retainer','ad_hoc') then raise exception 'Choose the commitment: one-off, monthly or ad hoc.'; end if;
    if char_length(btrim(coalesce(d->>'deliverables',''))) < 5 then raise exception 'Write what you will deliver.'; end if;
    if coalesce(d->>'ip_ownership','') not in ('client','mohamed','shared') then raise exception 'Say who owns the materials.'; end if;
    if d->>'commitment' = 'monthly_retainer' and coalesce((d->>'hours_per_month')::numeric, 0) not between 1 and 200 then raise exception 'Hours per month must be between 1 and 200.'; end if;
    if coalesce((d->>'duration_months')::int, 0) not between 1 and 36 then raise exception 'Duration must be between 1 and 36 months.'; end if;
    if new.price_model = 'revenue_share' and coalesce((d->>'revenue_share_pct')::numeric, 0) not between 1 and 100 then raise exception 'Revenue share must be between 1 and 100 percent.'; end if;
  end if;
  if new.status in ('agreed','in_progress','completed') and new.price_model <> 'revenue_share' and coalesce(new.total_price, 0) <= 0 then
    raise exception 'Set the agreed price before the deal is marked agreed.';
  end if;
  if new.status in ('agreed','in_progress','completed') and new.start_on is null then
    raise exception 'Set the start date before the deal is marked agreed.';
  end if;
  return new;
end $$;
drop trigger if exists client_deal_check on public.client_deals;
create trigger client_deal_check before insert or update on public.client_deals for each row execute function public.client_deal_check();

-- a level's status and dates must agree
create or replace function public.client_level_check() returns trigger language plpgsql as $$
begin
  if new.status in ('delivered','reviewed') and new.delivered_on is null then new.delivered_on := current_date; end if;
  if new.status = 'reviewed' and new.reviewed_on is null then new.reviewed_on := current_date; end if;
  if new.status in ('planned','in_progress') then new.reviewed_on := null; end if;
  if new.status = 'planned' then new.delivered_on := null; end if;
  if new.reviewed_on is not null and new.delivered_on is not null and new.reviewed_on < new.delivered_on then raise exception 'Reviewed date cannot be before the delivered date.'; end if;
  return new;
end $$;
drop trigger if exists client_level_check on public.client_levels;
create trigger client_level_check before insert or update on public.client_levels for each row execute function public.client_level_check();

-- a payment tied to a level must be for a level of the same deal
create or replace function public.client_payment_check() returns trigger language plpgsql as $$
begin
  if new.level_id is not null and not exists (select 1 from public.client_levels l where l.id = new.level_id and l.deal_id = new.deal_id) then
    raise exception 'That level belongs to a different deal.';
  end if;
  return new;
end $$;
drop trigger if exists client_payment_check on public.client_payments;
create trigger client_payment_check before insert or update on public.client_payments for each row execute function public.client_payment_check();

alter table public.clients enable row level security;
alter table public.client_deals enable row level security;
alter table public.client_levels enable row level security;
alter table public.client_payments enable row level security;
create policy clients_admin on public.clients for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy client_deals_admin on public.client_deals for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy client_levels_admin on public.client_levels for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy client_payments_admin on public.client_payments for all to authenticated using (public.is_admin()) with check (public.is_admin());
revoke all on public.clients, public.client_deals, public.client_levels, public.client_payments from anon;

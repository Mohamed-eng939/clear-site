-- One client payment (one receipt) can cover several levels: the teacher applies it to the levels it paid for.
create table if not exists public.client_payment_levels (
  payment_id uuid not null references public.client_payments(id) on delete cascade,
  level_id   uuid not null references public.client_levels(id) on delete cascade,
  amount     numeric(12,2) not null check (amount > 0),
  created_at timestamptz not null default now(),
  primary key (payment_id, level_id)
);
create index if not exists client_payment_levels_level on public.client_payment_levels(level_id);

create or replace function public.client_payment_level_check() returns trigger language plpgsql as $$
declare p public.client_payments; used numeric;
begin
  select * into p from public.client_payments where id = new.payment_id;
  if not exists (select 1 from public.client_levels l where l.id = new.level_id and l.deal_id = p.deal_id) then
    raise exception 'That level belongs to a different deal.';
  end if;
  select coalesce(sum(amount), 0) into used from public.client_payment_levels where payment_id = new.payment_id and level_id <> new.level_id;
  if used + new.amount > p.amount + 0.005 then raise exception 'More than the payment is being applied to levels.'; end if;
  return new;
end $$;
drop trigger if exists client_payment_level_check on public.client_payment_levels;
create trigger client_payment_level_check before insert or update on public.client_payment_levels for each row execute function public.client_payment_level_check();

alter table public.client_payment_levels enable row level security;
drop policy if exists client_payment_levels_admin on public.client_payment_levels;
create policy client_payment_levels_admin on public.client_payment_levels for all to authenticated using (public.is_admin()) with check (public.is_admin());
revoke all on public.client_payment_levels from anon;

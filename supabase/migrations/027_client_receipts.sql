-- Client payments get receipt numbers from the same CLEAR-#### counter as student payments.
alter table public.client_payments add column if not exists receipt_no text;

-- number the payments already recorded, oldest first
do $$
declare r record; v int;
begin
  for r in select id from public.client_payments where receipt_no is null order by created_at, id loop
    update public.receipt_counter set n = n + 1 where id = 1 returning n into v;
    update public.client_payments set receipt_no = 'CLEAR-' || lpad(v::text, 4, '0') where id = r.id;
  end loop;
end $$;

alter table public.client_payments alter column receipt_no set not null;
create unique index if not exists client_payments_receipt_no_key on public.client_payments(receipt_no);

drop trigger if exists client_payments_receipt_no on public.client_payments;
create trigger client_payments_receipt_no
  before insert on public.client_payments
  for each row execute function public.set_receipt_no();

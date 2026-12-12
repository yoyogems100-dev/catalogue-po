-- A status for each order line, set by the team:
--   placed      ordered, not dispatched yet (every line starts here)
--   dispatched  dispatched from China
--   sent        sent to the customer
-- Separate from the order's overall status. Lines already fully sent
-- (sent_qty >= quantity) start as 'sent'. Repeat-safe.
alter table public.order_items
  add column if not exists line_status text not null default 'placed';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'order_items_line_status_check') then
    alter table public.order_items
      add constraint order_items_line_status_check check (line_status in ('placed', 'dispatched', 'sent'));
  end if;
end $$;

update public.order_items
  set line_status = 'sent'
  where line_status = 'placed' and quantity > 0 and sent_qty >= quantity;

-- Security hardening (2026-12-10 audit, part 2).
--
-- 1. The public (anon) key could insert rows straight into customers, orders
--    and order_items through policies left from the first version of the
--    site. Every write now goes through the app's server routes with the
--    service-role key, so those policies go, and anon/authenticated lose
--    write privileges on every public table (RLS already blocked writes
--    without a policy; this removes the second door too).
-- 2. link_default_shape_sizes() is SECURITY DEFINER and was callable by
--    anyone through /rest/v1/rpc. It is only meant to run from its trigger,
--    which runs as the owner and keeps working.
-- 3. customers.sessions_valid_after: sessions issued before it stop working
--    (lib/customer-auth.ts). Set when a customer's PIN or password changes.
--
-- Repeat-safe.

begin;

drop policy if exists "anon can insert customers" on public.customers;
drop policy if exists "anon can insert orders" on public.orders;
drop policy if exists "anon can insert order_items" on public.order_items;

revoke insert, update, delete, truncate on all tables in schema public from anon, authenticated;
revoke usage, update on all sequences in schema public from anon, authenticated;

revoke execute on function public.link_default_shape_sizes(integer, integer) from public, anon, authenticated;

alter table public.customers add column if not exists sessions_valid_after timestamptz;

commit;

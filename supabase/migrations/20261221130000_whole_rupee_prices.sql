-- Owner, 2026-12-21: Moissanite selling prices in whole rupees, always rounded
-- up (276.68 -> 277). A category's calculation can carry "whole": true; without
-- it prices keep rounding up to 2 decimals. Same rules as lib/price-formula.ts.
-- Supplier RMB costs and saved customer lists are untouched. Repeat-safe.
begin;

create or replace function public.recompute_rmb_prices() returns integer
language sql security definer set search_path = public as $$
  with m as (
    select nullif(trim(value), '')::numeric as k from settings where key = 'rmb_inr_multiplier'
  ), f as (
    select e.key::int as category_id, e.value as j
    from settings s, jsonb_each(s.value::jsonb) e where s.key = 'rmb_price_formulas'
  ), u as (
    update shape_size_prices p set price_inr = ceil(r.k * case
      when f.j is null then p.price_rmb * m.k
      else (p.price_rmb * (f.j->>'rate')::numeric + carrying_cost(z.size_mm, f.j->'carrying')) * (1 + (f.j->>'profit')::numeric / 100) end) / r.k
    from m, shape_sizes z, categories c left join f on f.category_id = c.id
      cross join lateral (select case when f.j->'whole' = 'true'::jsonb then 1 else 100 end as k) r
    where c.id = p.category_id and z.id = p.shape_size_id and c.price_currency = 'RMB' and p.price_rmb is not null and m.k > 0
    returning 1
  )
  select count(*)::int from u
$$;
revoke all on function public.recompute_rmb_prices() from public, anon, authenticated;
grant execute on function public.recompute_rmb_prices() to service_role;

update public.settings set value = jsonb_set(value::jsonb, '{34,whole}', 'true')::text
where key = 'rmb_price_formulas' and value::jsonb ? '34';

select public.recompute_rmb_prices();

commit;

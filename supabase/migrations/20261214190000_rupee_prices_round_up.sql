-- Owner, 2026-12-14: rupee prices never have more than 2 decimals, always
-- rounded up (0.8556 -> 0.86), and sizes under the first carrying-cost row
-- pay that row's cost (3 mm and smaller pay the 4 mm cost). Covers every RMB
-- category; supplier RMB costs stay exact. Same rules as lib/price-formula.ts.
-- Repeat-safe.
begin;

create or replace function public.carrying_cost(p_size text, p_table jsonb) returns numeric
language sql immutable set search_path = public as $$
  with side as (select max(m[1]::numeric) as mm from regexp_matches(p_size, '\d+(?:\.\d+)?', 'g') m),
  t as (select (r->>0)::numeric as mm, (r->>1)::numeric as cost from jsonb_array_elements(coalesce(p_table, '[]'::jsonb)) r)
  select coalesce(case when side.mm is null then 0
    else coalesce((select cost from t where t.mm >= side.mm order by t.mm limit 1), (select cost from t order by t.mm desc limit 1)) end, 0)
  from side
$$;

create or replace function public.recompute_rmb_prices() returns integer
language sql security definer set search_path = public as $$
  with m as (
    select nullif(trim(value), '')::numeric as k from settings where key = 'rmb_inr_multiplier'
  ), f as (
    select e.key::int as category_id, e.value as j
    from settings s, jsonb_each(s.value::jsonb) e where s.key = 'rmb_price_formulas'
  ), u as (
    update shape_size_prices p set price_inr = ceil(100 * case
      when f.j is null then p.price_rmb * m.k
      else (p.price_rmb * (f.j->>'rate')::numeric + carrying_cost(z.size_mm, f.j->'carrying')) * (1 + (f.j->>'profit')::numeric / 100) end) / 100
    from m, shape_sizes z, categories c left join f on f.category_id = c.id
    where c.id = p.category_id and z.id = p.shape_size_id and c.price_currency = 'RMB' and p.price_rmb is not null and m.k > 0
    returning 1
  )
  select count(*)::int from u
$$;
revoke all on function public.carrying_cost(text, jsonb) from public, anon, authenticated;
revoke all on function public.recompute_rmb_prices() from public, anon, authenticated;
grant execute on function public.carrying_cost(text, jsonb) to service_role;
grant execute on function public.recompute_rmb_prices() to service_role;

select public.recompute_rmb_prices();

commit;

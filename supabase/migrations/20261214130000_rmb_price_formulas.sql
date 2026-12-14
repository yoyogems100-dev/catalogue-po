-- A price calculation per RMB category:
--   rupees = ((cost in RMB x rate) + carrying cost by longest side) + profit %
-- Saved in settings.rmb_price_formulas as {"<category id>": {rate, profit,
-- carrying: [[mm, cost], ...]}}. Categories without one (Nano) stay on
-- RMB x rmb_inr_multiplier. YOTCF starts with the owner's 2026-12-14 figures:
-- rate 15.5, profit 20%, carrying cost 4 to 25 mm, and 30 mm. Repeat-safe.
begin;

-- Cost and profit must never reach buyers: same list as before, plus this key.
drop policy if exists "public read settings" on public.settings;
create policy "public read settings" on public.settings
  for select using (key <> all (array['rmb_inr_multiplier', 'rmb_price_formulas', 'tally_party_links', 'login_message_template', 'discussion_places']));

insert into public.settings (key, value) values ('rmb_price_formulas', '{}')
on conflict (key) do nothing;

update public.settings
set value = (value::jsonb || '{"47": {"rate": 15.5, "profit": 20, "carrying": [[4,0.1],[5,0.15],[6,0.2],[7,0.4],[8,0.8],[9,1.6],[10,2],[11,2.5],[12,3.5],[13,4.5],[14,6],[15,8],[16,10],[17,12],[18,13],[19,14],[20,15],[21,16],[22,17],[23,18],[24,19],[25,20],[30,25]]}}'::jsonb)::text
where key = 'rmb_price_formulas' and not (value::jsonb ? '47');

-- Same rules as lib/price-formula.ts: always the upper size (4.5 pays the
-- 5 mm cost, 3.5 the 4 mm), under the first row nothing, past the last row the last row's cost.
create or replace function public.carrying_cost(p_size text, p_table jsonb) returns numeric
language sql immutable set search_path = public as $$
  with side as (select max(m[1]::numeric) as mm from regexp_matches(p_size, '\d+(?:\.\d+)?', 'g') m),
  t as (select (r->>0)::numeric as mm, (r->>1)::numeric as cost from jsonb_array_elements(coalesce(p_table, '[]'::jsonb)) r)
  select coalesce(case when ceil(side.mm) < (select min(mm) from t) then 0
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
    update shape_size_prices p set price_inr = case
      when f.j is null then round(p.price_rmb * m.k, 4)
      else round((p.price_rmb * (f.j->>'rate')::numeric + carrying_cost(z.size_mm, f.j->'carrying')) * (1 + (f.j->>'profit')::numeric / 100), 4) end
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

-- Prices are on request only: row security already returns no price rows to
-- the public key; take the table permission away too.
revoke all on public.shape_size_prices, public.customer_price_lists from anon, authenticated;

select public.recompute_rmb_prices();

commit;

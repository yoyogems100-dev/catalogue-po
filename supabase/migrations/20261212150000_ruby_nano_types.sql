-- Owner, 2026-12-12: Ruby and Nano sub-kinds are a "Type" chosen on the order
-- form, not separate category cards.
--   Ruby Corundum (2): TSP (default), OSP, Chatam, Pota, Glass Filled
--   Nano (3):          TSP (default), OSP
-- The cards Ruby Glass Filled (23), Ruby Opaque (Chatam) (26), Ruby Pota (51)
-- and One Side Polished (55) are folded in and archived (not deleted: archiving
-- is reversible from Admin > Categories).
--
--  1. Their shapes and sizes are linked to Ruby Corundum (One Side Polished's
--     to Nano as well) -- additive, nothing is unlinked.
--  2. Their order lines move to Ruby Corundum / Nano with the type on the line
--     (order_specs.type). One Side Polished lines go by colour: Ruby -> Ruby
--     Corundum OSP; Green / Green Nano -> Nano OSP. The generic colours those
--     cards used ("Ruby", "Green") become Ruby Red / Green Nano, the colours
--     Ruby Corundum and Nano already offer.
--  3. Glass Filled and Chatam explore photos move to Ruby Corundum, after its own.
--  4. One Side Polished's qualities (HW heavy, AA, GQ, AAA) are added to Ruby
--     Corundum's and Nano's lists; its hot-selling flag and website sources follow.
--  5. The four cards are archived.
-- Repeat-safe; fails (and changes nothing) if any line would be left behind.
begin;

-- 1. Shapes and sizes (union)
insert into public.category_shapes (category_id, shape_id)
select 2, shape_id from public.category_shapes where category_id in (23, 26, 51, 55)
on conflict do nothing;
insert into public.category_shapes (category_id, shape_id)
select 3, shape_id from public.category_shapes where category_id = 55
on conflict do nothing;
insert into public.category_shape_sizes (category_id, shape_size_id)
select 2, shape_size_id from public.category_shape_sizes where category_id in (23, 26, 51, 55)
on conflict do nothing;
insert into public.category_shape_sizes (category_id, shape_size_id)
select 3, shape_size_id from public.category_shape_sizes where category_id = 55
on conflict do nothing;

-- 2. Order lines (colour ids looked up by name so nothing is guessed by number)
with ruby_red as (select id from public.colors where name = 'Ruby Red' and owner_category_id is null limit 1),
     green_nano as (select id from public.colors where name = 'Green Nano' and (owner_category_id is null or owner_category_id = 3) limit 1),
     moves as (
       select oi.id,
              case when oi.category_id = 55 and co.name in ('Green', 'Green Nano') then 3 else 2 end as to_category,
              case oi.category_id when 23 then 'Glass Filled' when 26 then 'Chatam' when 51 then 'Pota' else 'OSP' end as to_type,
              case when co.name = 'Ruby' then (select id from ruby_red)
                   when co.name = 'Green' and oi.category_id = 55 then (select id from green_nano)
                   else oi.color_id end as to_color
       from public.order_items oi
       left join public.colors co on co.id = oi.color_id
       where oi.category_id in (23, 26, 51)
          or (oi.category_id = 55 and co.name in ('Ruby', 'Ruby Red', 'Green', 'Green Nano'))
     )
update public.order_items oi
set category_id = m.to_category,
    color_id = m.to_color,
    order_specs = case when oi.order_specs is null or oi.order_specs->>'kind' = 'grade'
                       then coalesce(oi.order_specs, '{"kind":"grade"}'::jsonb) || jsonb_build_object('type', m.to_type)
                       else oi.order_specs end
from moves m
where oi.id = m.id;

-- The colours a moved line now uses must be linked to its category.
insert into public.category_colors (category_id, color_id)
select distinct category_id, color_id from public.order_items
where category_id in (2, 3) and color_id is not null
  and order_specs->>'type' is not null
on conflict do nothing;

do $$
begin
  if exists (select 1 from public.order_items where category_id in (23, 26, 51, 55)) then
    raise exception 'Some order lines in the old Ruby/OSP cards were not moved -- nothing changed.';
  end if;
  if exists (select 1 from public.order_items oi where oi.order_specs->>'type' is not null
             and (oi.color_id is null or not exists (select 1 from public.colors c where c.id = oi.color_id and (c.owner_category_id is null or c.owner_category_id = oi.category_id)))) then
    raise exception 'A moved line lost its colour -- nothing changed.';
  end if;
end $$;

-- 3. Explore photos follow, after Ruby Corundum's own
update public.photos p
set category_id = 2,
    sort_order = coalesce((select max(sort_order) from public.photos where category_id = 2), 0) + 1 + coalesce(p.sort_order, 0) + case p.category_id when 26 then 1000 else 0 end
where p.category_id in (23, 26);

-- 4. Qualities, hot selling, website sources, customer interests
update public.settings
set value = (
  select jsonb_object_agg(k, v)::text from (
    select k, case
             when k in ('2', '3') then (
               select jsonb_agg(q order by first_seen) from (
                 select q, min(ord) as first_seen from (
                   select value as q, ord from jsonb_array_elements_text(coalesce(j -> k, '[]'::jsonb)) with ordinality as e(value, ord)
                   union all
                   select value, 1000 + ord from jsonb_array_elements_text(coalesce(j -> '55', '[]'::jsonb)) with ordinality as e(value, ord)
                 ) all_q group by q
               ) uniq)
             else j -> k end as v
    from (select value::jsonb as j from public.settings where key = 'category_qualities') s,
         lateral (select jsonb_object_keys(s.j) as k union select '2' union select '3') keys
    where k <> '55'
  ) merged
)
where key = 'category_qualities';

insert into public.hot_selling_options (kind, option_id, category_id)
select kind, option_id, case when category_id = 55 then 3 else 2 end from public.hot_selling_options where category_id in (23, 26, 51, 55)
on conflict do nothing;

update public.site_category_sources s set category_id = 2
where s.category_id in (23, 26)
  and not exists (select 1 from public.site_category_sources x where x.site_category_id = s.site_category_id and x.category_id = 2);

-- A buyer interested in an old card is now interested in Ruby Corundum (OSP: Nano too).
update public.customers c
set interest_category_ids = (
  select array_agg(id order by first_seen) from (
    select id, min(ord) as first_seen from (
      select case when x in (23, 26, 51, 55) then 2 else x end as id, ord from unnest(c.interest_category_ids) with ordinality u(x, ord)
      union all select 3, ord from unnest(c.interest_category_ids) with ordinality u(x, ord) where x = 55
    ) mapped group by id) uniq)
where interest_category_ids && array[23, 26, 51, 55];
update public.customers c
set interested_category_ids = (
  select array_agg(id order by first_seen) from (
    select id, min(ord) as first_seen from (
      select case when x in (23, 26, 51, 55) then 2 else x end as id, ord from unnest(c.interested_category_ids) with ordinality u(x, ord)
      union all select 3, ord from unnest(c.interested_category_ids) with ordinality u(x, ord) where x = 55
    ) mapped group by id) uniq)
where interested_category_ids && array[23, 26, 51, 55];

-- 5. Archive the four cards
update public.categories set archived_at = now() where id in (23, 26, 51, 55) and archived_at is null;

commit;

-- Moissanite (category 34): supplier RMB-per-carat sheet dated 2026-12-05,
-- sent by the owner 2026-12-21. Selling price = cost x 15.5, + 50% profit
-- (editable on Admin > Pricing). Moissanite becomes an RMB category priced per
-- carat. Admin-only: buyers see no prices.
--
-- Additive: no shape, size or colour is removed. The only size Moissanite did
-- not have is Cushion Elongated 8x12. Repeat-safe; running it again puts these
-- costs back but keeps a calculation the owner has since changed.
--
-- Sheet heading -> shape: RS Round; PS Pear; HS Heart; TS (triangle) Triangle;
-- OS Oval; MS Marquise; SQ SQ-Princess; ES Baguette; fat square Cushion; fat
-- rectangle Cushion Elongated; taper Tapered Baguette (sheet 1*1.5*2 = our
-- 2x1.5x1, as for YOTCF). Round is DEF to 2.5 mm and G from 3 mm; the G prices
-- get their own column. Emerald 8*10 is on the sheet twice at one price.
-- Not loaded, because Moissanite does not have the shapes yet: four-point star
-- (6, 7, 8 mm) and four-petal plum blossom (6, 8 mm), all 18.
begin;

create temp table moi_sheet (shape_name text, grade text, rmb numeric, sizes text) on commit drop;
insert into moi_sheet values
  ('Round', 'DEF', 16.5, '0.8 0.9'),
  ('Round', 'DEF', 11.5, '1 1.1 1.2 1.25 1.3 1.4 1.5'),
  ('Round', 'DEF', 10, '1.6 1.7 1.75 1.8 1.9'),
  ('Round', 'DEF', 9, '2 2.25 2.5'),
  ('Round', 'G', 8, '3 3.5'),
  ('Round', 'G', 7.8, '4 4.5'),
  ('Round', 'G', 7.5, '5 5.5 6 6.3 6.5 7 7.2 7.5 8 9 10 11 12 13 14 15 16 18'),
  ('Oval', 'DEF', 17, '2x3'),
  ('Oval', 'DEF', 11.9, '3x4 3x5 4x6 5x7 6x8 7x9 8x10 8x12 9x11 10x12 10x14'),
  ('Pear', 'DEF', 17, '2x3 2.5x3.5'),
  ('Pear', 'DEF', 11.9, '3x4 3x5 4x6 5x7 5x8 6x8 6x9 7x9 7x10 7x11 8x10 8x12 9x13 10x14'),
  ('Marquise', 'DEF', 19, '1.5x3'),
  ('Marquise', 'DEF', 17, '2x4 2.5x5'),
  ('Marquise', 'DEF', 11.9, '3x6 3.5x7 4x8 5x10 6x12 7x14 8x16'),
  ('Heart', 'DEF', 11.9, '3x3 4x4 5x5 6x6 6.5x6.5 7x7 8x8 9x9 10x10'),
  ('SQ-Princess', 'DEF', 19, '1.5x1.5'),
  ('SQ-Princess', 'DEF', 17, '2x2 2.5x2.5'),
  ('SQ-Princess', 'DEF', 11.9, '3x3 4x4 5x5 5.5x5.5 6x6 7x7 8x8 9x9 10x10'),
  ('Emerald Cut', 'DEF', 11.9, '3x4 3x5 4x6 5x7 6x8 7x9 8x10 10x12 10x14'),
  ('Radiant', 'DEF', 11.9, '3x4 3x5 4x6 5x7 6x8 7x9 8x10 9x11 10x12 10x14'),
  ('Cushion', 'DEF', 11.9, '4x4 5x5 6x6 7x7 8x8 9x9 10x10'),
  ('Cushion Elongated', 'DEF', 11.9, '8x12 10x14'),
  ('Asscher', 'DEF', 11.9, '4x4 5x5 6x6 7x7 8x8 9x9 10x10'),
  ('Triangle', 'DEF', 11.9, '4x4 5x5 6x6 7x7 8x8 9x9 10x10 11x11'),
  ('Baguette', 'DEF', 19, '1x1.5 1x2 1.5x2 1.5x2.5 1.5x3'),
  ('Baguette', 'DEF', 17, '2x3 2x4 2.5x5'),
  ('Baguette', 'DEF', 11.9, '3x4 3x5'),
  ('Tapered Baguette', 'DEF', 19, '2x1.5x1 3x2x1'),
  ('Tapered Baguette', 'DEF', 17, '4x3x2');

-- Only shapes Moissanite already has, so a same-named shape made for another
-- category can never be picked.
create temp table moi_rows on commit drop as
select cs.shape_id, z.size_mm, m.grade, m.rmb
from moi_sheet m
cross join lateral regexp_split_to_table(m.sizes, ' ') as z(size_mm)
join public.shapes s on s.name = m.shape_name
join public.category_shapes cs on cs.shape_id = s.id and cs.category_id = 34;

do $$ begin
  if (select count(*) from moi_rows) <> 154 or (select count(distinct (shape_id, size_mm)) from moi_rows) <> 154 then
    raise exception 'Moissanite sheet: expected 154 sizes, each on exactly one shape';
  end if;
end $$;

insert into public.shape_sizes (shape_id, size_mm)
select r.shape_id, r.size_mm from moi_rows r
where not exists (select 1 from public.shape_sizes z where z.shape_id = r.shape_id and z.size_mm = r.size_mm);

-- A size already linked to Moissanite wins over a twin row of the same name.
create temp table moi_sizes on commit drop as
select distinct on (r.shape_id, r.size_mm) r.shape_id, r.size_mm, r.grade, r.rmb, z.id as shape_size_id
from moi_rows r
join public.shape_sizes z on z.shape_id = r.shape_id and z.size_mm = r.size_mm
left join public.category_shape_sizes l on l.category_id = 34 and l.shape_size_id = z.id
order by r.shape_id, r.size_mm, (l.shape_size_id is null), z.id;

insert into public.category_shape_sizes (category_id, shape_size_id)
select 34, shape_size_id from moi_sizes
on conflict do nothing;

insert into public.color_price_groups (name, sort_order, category_id, is_catch_all)
values ('Moissanite G', 11, 34, false)
on conflict (name) do nothing;

update public.categories set price_currency = 'RMB', price_unit = 'carat' where id = 34;

update public.settings
set value = (value::jsonb || '{"34": {"rate": 15.5, "profit": 50, "carrying": []}}')::text
where key = 'rmb_price_formulas' and not (value::jsonb ? '34');

insert into public.shape_size_prices (category_id, shape_id, shape_size_id, price_group_id, price_rmb, price_inr)
select 34, z.shape_id, z.shape_size_id, g.id, z.rmb, null
from moi_sizes z
join public.color_price_groups g on g.category_id = 34
  and g.name = case z.grade when 'G' then 'Moissanite G' else 'White (DEF)' end
on conflict (category_id, shape_id, shape_size_id, price_group_id) do update set price_rmb = excluded.price_rmb;

select public.recompute_rmb_prices();

commit;

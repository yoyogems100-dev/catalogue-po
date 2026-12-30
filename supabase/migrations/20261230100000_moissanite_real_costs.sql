-- Moissanite (34): put the supplier's real RMB-per-carat costs back.
-- After 20261221130000 the category was switched to rupee pricing on
-- Admin > Pricing, which dropped its calculation and replaced each cost with
-- rupees / 16. This restores the costs of the 2026-12-05 sheet (and the star
-- and plum blossom, 18), RMB pricing, and cost x 15.5 + 50% in whole rupees.
-- No selling price changes, in Moissanite or anywhere else: it stops if one would.
begin;

create temp table prices_before on commit drop as
select category_id, shape_id, shape_size_id, price_group_id, price_inr, price_rmb from public.shape_size_prices;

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
  ('Tapered Baguette', 'DEF', 17, '4x3x2'),
  ('Four-Point Star', 'DEF', 18, '6x6 7x7 8x8'),
  ('Four-Petal Plum Blossom', 'DEF', 18, '6x6 8x8');

create temp table moi_costs on commit drop as
select p.shape_id, p.shape_size_id, p.price_group_id, m.rmb
from moi_sheet m
cross join lateral regexp_split_to_table(m.sizes, ' ') as x(size_mm)
join public.shape_size_prices p on p.category_id = 34
join public.shapes s on s.id = p.shape_id and s.name = m.shape_name
join public.shape_sizes z on z.id = p.shape_size_id and z.size_mm = x.size_mm
join public.color_price_groups g on g.id = p.price_group_id
  and g.name = case m.grade when 'G' then 'Moissanite G' else 'White (DEF)' end;

do $$ begin
  if (select count(*) from public.shape_size_prices where category_id = 34) <> 159
    or (select count(*) from moi_costs) <> 159
    or (select count(distinct (shape_id, shape_size_id, price_group_id)) from moi_costs) <> 159 then
    raise exception 'Expected 159 Moissanite prices, each on the supplier sheet once';
  end if;
  if (select price_currency from public.categories where id = 34) <> 'INR'
    or exists (select 1 from public.settings where key = 'rmb_price_formulas' and value::jsonb ? '34') then
    raise exception 'Moissanite is no longer in rupee pricing: check it before restoring costs';
  end if;
end $$;

update public.shape_size_prices p set price_rmb = c.rmb
from moi_costs c
where p.category_id = 34 and p.shape_id = c.shape_id and p.shape_size_id = c.shape_size_id and p.price_group_id = c.price_group_id;

update public.categories set price_currency = 'RMB' where id = 34;

update public.settings
set value = (value::jsonb || '{"34": {"rate": 15.5, "profit": 50, "carrying": [], "whole": true}}')::text
where key = 'rmb_price_formulas';

select public.recompute_rmb_prices();

do $$ begin
  if not exists (select 1 from public.settings where key = 'rmb_price_formulas' and value::jsonb #>> '{34,profit}' = '50') then
    raise exception 'The Moissanite calculation was not saved';
  end if;
  if exists (select 1 from prices_before b full join public.shape_size_prices p
      using (category_id, shape_id, shape_size_id, price_group_id)
      where b.price_inr is distinct from p.price_inr
         or (category_id <> 34 and b.price_rmb is distinct from p.price_rmb)) then
    raise exception 'A selling price would change';
  end if;
end $$;

commit;

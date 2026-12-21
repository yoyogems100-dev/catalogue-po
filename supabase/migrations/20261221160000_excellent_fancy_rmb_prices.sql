-- Excellent (57), Fancy shapes: the owner's RMB sheet of 2026-12-21, 104 sizes
-- (Trapezoid has no price on it). Selling price = (cost x 15.5 + carrying cost)
-- + profit. Carrying cost is YOTCF's own table and profit is 30% (owner,
-- 2026-12-21); both editable on Admin > Pricing.
-- Admin-only prices. Stops if Excellent already has any price.
begin;

do $$ begin
  if exists (select 1 from public.shape_size_prices where category_id = 57) then raise exception 'Excellent already has prices'; end if;
end $$;

create temp table ex_rmb (shape_id int, size_mm text, rmb numeric) on commit drop;
insert into ex_rmb values
  (27, '4x7', 0.8), (27, '5x8', 1), (27, '6x9', 1.5), (27, '7x10', 2.3), (20, '4x6', 0.5), (20, '5x7', 0.8),
  (20, '6x8', 1.5), (20, '7x9', 2.2), (10, '6x6', 0.7), (10, '8x8', 1.3), (10, '10x10', 2.3), (26, '5x7', 0.7),
  (26, '6x8', 1), (26, '7x9', 1.3), (26, '8x10', 1.8), (15, '3x3', 0.3), (15, '4x4', 0.4), (15, '5x5', 0.5),
  (15, '6x6', 0.8), (15, '7x7', 1), (15, '8x8', 1.4), (15, '10x10', 2.5), (15, '12x12', 4.5), (22, '7x9', 2),
  (22, '8x10', 2.5), (22, '8x11', 3), (22, '8x12', 3), (17, '4x6', 0.5), (17, '5x7', 0.6), (17, '6x8', 0.9),
  (17, '5x10', 0.9), (17, '6x12', 1.4), (13, '3x3', 0.3), (13, '4x4', 0.4), (13, '5x5', 0.6), (13, '6x6', 0.9),
  (13, '7x7', 1.5), (13, '8x8', 2), (13, '10x10', 3), (13, '12x12', 5), (18, '4x4', 0.4), (18, '5x5', 0.5),
  (18, '6x6', 0.7), (18, '7x7', 1), (18, '8x8', 1.4), (18, '10x10', 2.3), (18, '12x12', 5), (14, '3x6', 0.18),
  (14, '3.5x7', 0.35), (14, '4x7', 0.8), (14, '4x8', 0.8), (14, '5x9', 1.2), (14, '5x10', 0.9), (14, '6x10', 1.5),
  (14, '7x11', 2.2), (14, '9x16', 4.5), (11, '3x3', 0.3), (11, '4x4', 0.4), (11, '5x5', 0.5), (11, '6x6', 0.8),
  (11, '7x7', 1), (11, '8x8', 1.4), (11, '10x10', 2.3), (11, '12x12', 4), (16, '3x3', 0.3), (16, '4x4', 0.4),
  (16, '5x5', 0.5), (16, '6x6', 0.8), (16, '7x7', 1), (16, '8x8', 1.4), (16, '10x10', 2.3), (16, '12x12', 4),
  (24, '5x7', 0.8), (24, '6x8', 1.5), (24, '7x9', 2.2), (24, '8x10', 2.8), (25, '5x7', 1), (25, '6x8', 1.5),
  (25, '7x9', 2), (25, '8x12', 3), (25, '9x13', 4.5), (19, '2x4', 0.14), (19, '2.5x5', 0.15), (19, '3x5', 0.18),
  (19, '3x6', 0.18), (19, '4x8', 0.7), (19, '5.5x9.5', 1.5), (29, '4x4', 0.4), (29, '5x5', 0.5), (29, '6x6', 0.8),
  (21, '4x4', 0.8), (21, '5x5', 0.9), (21, '6x6', 1.1), (21, '7x7', 1.5), (21, '8x8', 2), (21, '10x10', 3.2),
  (21, '12x12', 6.5), (30, '5x8', 1), (30, '6x9', 1.5), (30, '7x10', 2.5), (28, '5x7', 0.7), (28, '6x8', 1.2),
  (28, '7x9', 1.5), (28, '8x10', 2.3);

create temp table others_before on commit drop as
select category_id, shape_size_id, price_group_id, price_inr from public.shape_size_prices where category_id <> 57;

update public.categories set price_currency = 'RMB' where id = 57;

update public.settings set value = jsonb_set(value::jsonb, '{57}',
  jsonb_build_object('rate', 15.5, 'profit', 30, 'carrying', value::jsonb #> '{47,carrying}'))::text
where key = 'rmb_price_formulas';

insert into public.shape_size_prices (category_id, shape_id, shape_size_id, price_group_id, price_rmb, price_inr)
select 57, e.shape_id, z.id, (select id from public.color_price_groups where is_catch_all and category_id is null), e.rmb, 0
from ex_rmb e
join public.shape_sizes z on z.shape_id = e.shape_id and z.size_mm = e.size_mm
join public.category_shape_sizes l on l.category_id = 57 and l.shape_size_id = z.id;

select public.recompute_rmb_prices();

do $$ begin
  if (select count(*) from public.shape_size_prices where category_id = 57 and price_inr > 0) <> 104 then raise exception 'Expected 104 prices'; end if;
  if coalesce((select jsonb_array_length(value::jsonb #> '{57,carrying}') from public.settings where key = 'rmb_price_formulas'), 0) = 0 then raise exception 'No carrying cost table'; end if;
  if exists (select 1 from others_before b full join (select * from public.shape_size_prices where category_id <> 57) p
      using (category_id, shape_size_id, price_group_id) where b.price_inr is distinct from p.price_inr) then raise exception 'Another category would change'; end if;
end $$;

commit;

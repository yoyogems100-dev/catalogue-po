-- Coloured CZ (12), Rose Cut (21): the owner's RMB sheet of 2026-12-22, 4 sizes
-- in 8 price groups. Selling price = (cost x 15.5 + carrying cost) + 30%, with
-- YOTCF's carrying cost table; all editable on Admin > Pricing. Admin-only
-- prices. Stops if CZ already has any price.
begin;

do $$ begin
  if exists (select 1 from public.shape_size_prices where category_id = 12) then raise exception 'Coloured CZ already has prices'; end if;
end $$;

create temp table others_before on commit drop as
select category_id, shape_size_id, price_group_id, price_inr from public.shape_size_prices;

-- Named with the category in front, which its own price list leaves off.
create temp table rose_groups (n int, name text) on commit drop;
insert into rose_groups values
  (1, 'Coloured CZ Stones White D'),
  (2, 'Coloured CZ Stones Regular'),
  (3, 'Coloured CZ Stones Light'),
  (4, 'Coloured CZ Stones Medium'),
  (5, 'Coloured CZ Stones Special'),
  (6, 'Coloured CZ Stones Premium'),
  (7, 'Coloured CZ Stones Royal Blue'),
  (8, 'Coloured CZ Stones Paraiba');
insert into public.color_price_groups (name, sort_order, is_catch_all, category_id)
select name, n, false, 12 from rose_groups;

create temp table rose_members (code text, n int) on commit drop;
insert into rose_members values
  ('F-23', 1),
  ('F-01', 2), ('F-18', 2), ('F-19', 2), ('F-25', 2), ('F-27', 2), ('F-28', 2), ('F-30', 2),
  ('F-02', 3), ('F-04', 3), ('F-05', 3), ('F-17', 3), ('F-20', 3), ('F-21', 3), ('F-22', 3),
  ('F-24', 4), ('F-26', 4), ('F-29', 4), ('F-34', 4), ('F-36', 4),
  ('F-03', 5), ('F-16', 5),
  ('F-07', 6), ('F-08', 6), ('F-09', 6), ('F-10', 6), ('F-11', 6), ('F-14', 6), ('F-15', 6), ('F-31', 6), ('F-32', 6), ('F-33', 6),
  ('F-06', 7),
  ('F-12', 8), ('F-13', 8), ('F-35', 8);
insert into public.color_price_group_members (group_id, color_id)
select g.id, k.id from rose_members m
join rose_groups r on r.n = m.n
join public.color_price_groups g on g.name = r.name and g.category_id = 12
join public.colors k on k.name like m.code || ' %' and k.owner_category_id is null
join public.category_colors l on l.category_id = 12 and l.color_id = k.id;

update public.categories set price_currency = 'RMB' where id = 12;

update public.settings set value = jsonb_set(value::jsonb, '{12}',
  jsonb_build_object('rate', 15.5, 'profit', 30, 'carrying', value::jsonb #> '{47,carrying}'))::text
where key = 'rmb_price_formulas';

create temp table rose_rmb (size_mm text, n int, rmb numeric) on commit drop;
insert into rose_rmb values
  ('6x6', 1, 0.88), ('6x6', 2, 0.98), ('6x6', 3, 1.2), ('6x6', 4, 1.5), ('6x6', 5, 2.5), ('6x6', 6, 2.7), ('6x6', 7, 2.7), ('6x6', 8, 5.5),
  ('8x8', 1, 1.3), ('8x8', 2, 1.8), ('8x8', 3, 2), ('8x8', 4, 2.5), ('8x8', 5, 4), ('8x8', 6, 4.5), ('8x8', 7, 5), ('8x8', 8, 9),
  ('10x10', 1, 3.2), ('10x10', 2, 3.5), ('10x10', 3, 3.8), ('10x10', 4, 4.8), ('10x10', 5, 8), ('10x10', 6, 9), ('10x10', 7, 11), ('10x10', 8, 18),
  ('12x12', 1, 4.8), ('12x12', 2, 5), ('12x12', 3, 5.5), ('12x12', 4, 7), ('12x12', 5, 13), ('12x12', 6, 15), ('12x12', 7, 16), ('12x12', 8, 28);
insert into public.shape_size_prices (category_id, shape_id, shape_size_id, price_group_id, price_rmb, price_inr)
select 12, 21, z.id, g.id, p.rmb, 0
from rose_rmb p
join rose_groups r on r.n = p.n
join public.color_price_groups g on g.name = r.name and g.category_id = 12
join public.shape_sizes z on z.shape_id = 21 and z.size_mm = p.size_mm
join public.category_shape_sizes l on l.category_id = 12 and l.shape_size_id = z.id;

select public.recompute_rmb_prices();

do $$ begin
  if (select count(*) from public.shape_size_prices where category_id = 12 and price_inr > 0) <> 32 then raise exception 'Expected 32 prices'; end if;
  if (select count(*) from public.color_price_group_members m join public.color_price_groups g on g.id = m.group_id where g.category_id = 12) <> 36 then raise exception 'Expected 36 grouped colours'; end if;
  if coalesce((select jsonb_array_length(value::jsonb #> '{12,carrying}') from public.settings where key = 'rmb_price_formulas'), 0) = 0 then raise exception 'No carrying cost table'; end if;
  if exists (select 1 from others_before b full join (select * from public.shape_size_prices where category_id <> 12) p
      using (category_id, shape_size_id, price_group_id) where b.price_inr is distinct from p.price_inr) then raise exception 'Another category would change'; end if;
end $$;

commit;

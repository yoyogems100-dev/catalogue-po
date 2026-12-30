-- Ruby Corundum (2), Round, Ruby #5 in Gold Quality (GQ): the owner's rupee
-- selling prices of 2026-12-30, per piece, stored as given (no calculation, no
-- RMB cost). A column of its own with no colour linked, so other grades of
-- Ruby #5 never pick these up. A size saved under two spellings (1.5, 1.50)
-- gets the same price on both. Admin-only. Stops if Ruby already has prices.
begin;

do $$ begin
  if exists (select 1 from public.shape_size_prices where category_id = 2) then raise exception 'Ruby Corundum already has prices'; end if;
  if (select price_currency from public.categories where id = 2) is distinct from 'INR' then raise exception 'Ruby Corundum is not priced in rupees'; end if;
end $$;

create temp table others_before on commit drop as select * from public.shape_size_prices;

insert into public.color_price_groups (name, sort_order, is_catch_all, category_id) values ('Ruby #5 GQ', 1, false, 2);

create temp table ruby_inr (size_mm numeric, inr numeric) on commit drop;
insert into ruby_inr values
  (1, 0.16), (1.1, 0.19), (1.2, 0.24), (1.25, 0.25), (1.3, 0.26), (1.4, 0.30), (1.5, 0.33), (1.6, 0.39), (1.7, 0.44), (1.75, 0.48), (1.8, 0.52), (1.9, 0.59), (2, 0.66), (2.1, 0.91), (2.25, 1.10), (2.5, 1.12), (2.75, 1.29), (3, 1.63), (3.25, 2.01), (3.5, 2.29), (3.75, 2.92), (4, 3.46), (4.25, 4.39), (4.5, 5.25), (4.75, 7.00), (5, 7.95), (5.25, 9.08), (5.5, 9.94), (5.75, 12.22), (6, 12.46), (6.5, 17.69), (7, 17.92), (7.5, 24.09), (8, 27.00), (9, 37.38), (10, 53.10);

insert into public.shape_size_prices (category_id, shape_id, shape_size_id, price_group_id, price_rmb, price_inr)
select 2, 1, z.id, g.id, null, p.inr
from public.shape_sizes z
join public.category_shape_sizes l on l.category_id = 2 and l.shape_size_id = z.id
join ruby_inr p on p.size_mm = case when z.size_mm ~ '^[0-9]+([.][0-9]+)?$' then z.size_mm::numeric end
join public.color_price_groups g on g.name = 'Ruby #5 GQ' and g.category_id = 2
where z.shape_id = 1;

do $$ begin
  if (select count(*) from public.shape_size_prices where category_id = 2) <> 42 then raise exception 'Expected 42 prices'; end if;
  if (select count(distinct z.size_mm::numeric) from public.shape_size_prices p join public.shape_sizes z on z.id = p.shape_size_id where p.category_id = 2) <> 36 then raise exception 'Expected 36 sizes'; end if;
  if exists ((select * from others_before except select * from public.shape_size_prices)
      union all (select * from public.shape_size_prices where category_id <> 2 except select * from others_before)) then raise exception 'Another category would change'; end if;
end $$;

commit;

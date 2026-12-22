-- Moissanite (category 34): the last two shapes on the supplier sheet of
-- 2026-12-05, with the photos the owner sent 2026-12-21. Four-Point Star 6, 7,
-- 8 mm and Four-Petal Plum Blossom 6, 8 mm, all RMB 18 per carat.
--
-- Moissanite's own shapes (owner_category_id 34): the shared "Star" is
-- five-pointed and used by eight other categories, and "Plum Blossom" belongs
-- to Semi Precious Beads. Additive and repeat-safe. Deploy the two photos in
-- public/moissanite-shapes first.
begin;

create temp table moi_new (name text, icon_key text, photo text, sort_order int, sizes text) on commit drop;
insert into moi_new values
  ('Four-Point Star', 'star', '/moissanite-shapes/four-point-star.png', 100, '6x6 7x7 8x8'),
  ('Four-Petal Plum Blossom', 'clover', '/moissanite-shapes/four-petal-plum-blossom.png', 101, '6x6 8x8');

insert into public.shapes (name, icon_key, ref_photo_url, sort_order, owner_category_id)
select n.name, n.icon_key, n.photo, n.sort_order, 34 from moi_new n
where not exists (select 1 from public.shapes s where s.name = n.name and s.owner_category_id = 34);

insert into public.category_shapes (category_id, shape_id, ref_photo_url, reference_style)
select 34, s.id, n.photo, 'photo' from moi_new n join public.shapes s on s.name = n.name and s.owner_category_id = 34
on conflict do nothing;

insert into public.shape_sizes (shape_id, size_mm)
select s.id, z.size_mm from moi_new n join public.shapes s on s.name = n.name and s.owner_category_id = 34
cross join lateral regexp_split_to_table(n.sizes, ' ') as z(size_mm)
where not exists (select 1 from public.shape_sizes x where x.shape_id = s.id and x.size_mm = z.size_mm);

create temp table moi_new_sizes on commit drop as
select s.id as shape_id, x.id as shape_size_id
from moi_new n join public.shapes s on s.name = n.name and s.owner_category_id = 34
join public.shape_sizes x on x.shape_id = s.id and x.size_mm = any (string_to_array(n.sizes, ' '));

do $$ begin
  if (select count(*) from moi_new_sizes) <> 5 then raise exception 'Expected 5 star and blossom sizes'; end if;
end $$;

insert into public.category_shape_sizes (category_id, shape_size_id)
select 34, shape_size_id from moi_new_sizes on conflict do nothing;

insert into public.shape_size_prices (category_id, shape_id, shape_size_id, price_group_id, price_rmb, price_inr)
select 34, z.shape_id, z.shape_size_id, g.id, 18, null from moi_new_sizes z
join public.color_price_groups g on g.category_id = 34 and g.name = 'White (DEF)'
on conflict (category_id, shape_id, shape_size_id, price_group_id) do update set price_rmb = excluded.price_rmb;

select public.recompute_rmb_prices();

commit;

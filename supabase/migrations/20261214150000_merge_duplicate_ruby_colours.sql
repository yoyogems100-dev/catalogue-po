-- "Ruby #5" and "Ruby#5" (and "Ruby #3" / "Ruby#3") were each created twice.
-- Keep one of each -- Ruby #5 with its gemstone photo -- and move everything
-- that used the twin onto it, past order lines first so none lose a colour.
-- Matched by id AND name, so running it twice, or elsewhere, changes nothing.
begin;

create temp table colour_merge on commit drop as
select twin.id as twin_id, keep.id as keep_id
from (values (413, 'Ruby#5', 281, 'Ruby #5'), (414, 'Ruby#3', 514, 'Ruby #3')) as p(twin_id, twin_name, keep_id, keep_name)
join colors twin on twin.id = p.twin_id and twin.name = p.twin_name
join colors keep on keep.id = p.keep_id and keep.name = p.keep_name;

update order_items t set color_id = m.keep_id from colour_merge m where t.color_id = m.twin_id;
update supplier_order_lines t set color_id = m.keep_id from colour_merge m where t.color_id = m.twin_id;
update supplier_rates t set color_id = m.keep_id from colour_merge m where t.color_id = m.twin_id;
update photos t set color_id = m.keep_id from colour_merge m where t.color_id = m.twin_id;

insert into category_colors (category_id, color_id)
select t.category_id, m.keep_id from category_colors t join colour_merge m on m.twin_id = t.color_id
on conflict do nothing;

-- The twins had none of these when this was written. Stop rather than lose one.
do $$
begin
  if exists (select 1 from colour_merge m where
       exists (select 1 from category_size_colors t where t.color_id = m.twin_id)
    or exists (select 1 from color_admin_codes t where t.color_id = m.twin_id)
    or exists (select 1 from color_palette_items t where t.color_id = m.twin_id)
    or exists (select 1 from color_price_group_members t where t.color_id = m.twin_id)
    or exists (select 1 from photo_colors t where t.color_id = m.twin_id)
    or exists (select 1 from hot_selling_options t where t.kind = 'color' and t.option_id = m.twin_id)
    or exists (select 1 from site_category_sources t where m.twin_id = any(t.color_ids)))
  then raise exception 'A duplicate Ruby colour is now used somewhere new; nothing was changed.';
  end if;
end $$;

delete from colors c using colour_merge m where c.id = m.twin_id;

commit;

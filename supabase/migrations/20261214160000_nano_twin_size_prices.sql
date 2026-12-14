-- Nano (category 3) lists 14 sizes under two spellings ("3x3" and "3.0") with
-- a price on only one, so an order line could come up unpriced. Copy the
-- price to the other spelling. Only fills gaps: no existing price changes.
begin;

insert into shape_size_prices (category_id, shape_id, shape_size_id, price_group_id, price_inr, price_rmb)
select p.category_id, p.shape_id, twin.id, p.price_group_id, p.price_inr, p.price_rmb
from (values
  (249, '3x3', 784, '3.0'), (251, '4x4', 450, '4.0'), (2145, '2.5x2.5', 1940, '2.5'),
  (800, '10.0', 52, '10.00'), (913, '3.0', 24, '3.00'), (1229, '1.5', 9, '1.50'),
  (1304, '2.0', 14, '2.00'), (1759, '2.5', 19, '2.50'), (1821, '1.0', 4, '1.00'),
  (1971, '5x5', 767, '5.0'), (2003, '3x3', 1490, '3.0'), (2021, '2.5x2.5', 391, '2.5'),
  (2066, '1.5x1.5', 992, '1.5'), (2085, '2x2', 1147, '2.0')
) as t(priced_id, priced_size, twin_id, twin_size)
join shape_sizes priced on priced.id = t.priced_id and priced.size_mm = t.priced_size
join shape_sizes twin on twin.id = t.twin_id and twin.size_mm = t.twin_size and twin.shape_id = priced.shape_id
join shape_size_prices p on p.category_id = 3 and p.shape_size_id = priced.id
on conflict do nothing;

-- A grey, photo-less "Monalisa White" nothing uses; the real one, with its
-- photo, belongs to Coin Stone.
delete from colors c where c.id = 408 and c.name = 'Monalisa White' and c.ref_photo_url is null
  and not exists (select 1 from category_colors t where t.color_id = c.id)
  and not exists (select 1 from order_items t where t.color_id = c.id)
  and not exists (select 1 from photo_colors t where t.color_id = c.id)
  and not exists (select 1 from photos t where t.color_id = c.id)
  and not exists (select 1 from color_palette_items t where t.color_id = c.id)
  and not exists (select 1 from color_price_group_members t where t.color_id = c.id)
  and not exists (select 1 from supplier_order_lines t where t.color_id = c.id)
  and not exists (select 1 from supplier_rates t where t.color_id = c.id);

commit;

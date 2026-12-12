-- Crushed Ice Cut (category 1), All customers (default) prices: the owner's
-- rule since 2026-12-12 is to round prices UP, here to 1 decimal place
-- (21.25 -> 21.3, 23.75 -> 23.8). Only the G-Series A, B and C columns were
-- raised 25% and carry paise; D, E and customer lists are not touched.
-- Repeat-safe: a price already at 1 decimal stays as it is.
begin;

update shape_size_prices p
set price_inr = round(ceil(round(p.price_inr * 10, 6)) / 10, 1)
from color_price_groups g
where g.id = p.price_group_id
  and p.category_id = 1 and g.category_id = 1
  and g.name ~ '^G-Series [ABC]( |$)'
  and p.price_inr is not null
  and p.price_inr * 10 <> trunc(p.price_inr * 10);

commit;

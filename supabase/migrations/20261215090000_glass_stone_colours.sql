-- Glass Stones (category 15) gets nine colours of its own, cropped from the
-- owner's reference photo of pear cabochons
-- (public/reference/colors/glass-stones/). They are Glass Stones' own rows
-- (owner_category_id = 15), so this "Red" or "Green" never changes the
-- shared colours other categories use; the 13 shared colours already linked
-- to Glass Stones stay as they are. sort_order 1-9 keeps the owner's order.
-- Repeat-safe; a photo or hex changed later in admin is never overwritten.
begin;

insert into public.colors (name, hex_value, sort_order, owner_category_id, ref_photo_url)
select v.name, v.hex, v.sort, 15, v.url
from (values
  ('Red',    '#D0203F', 1, '/reference/colors/glass-stones/red.webp'),
  ('Grey',   '#C8CACC', 2, '/reference/colors/glass-stones/grey.webp'),
  ('Green',  '#169A4C', 3, '/reference/colors/glass-stones/green.webp'),
  ('Mint',   '#52C79E', 4, '/reference/colors/glass-stones/mint.webp'),
  ('Blue',   '#1D2FC4', 5, '/reference/colors/glass-stones/blue.webp'),
  ('Aqua',   '#93D3DC', 6, '/reference/colors/glass-stones/aqua.webp'),
  ('Munga',  '#EE4E2E', 7, '/reference/colors/glass-stones/munga.webp'),
  ('Pink',   '#E07AA6', 8, '/reference/colors/glass-stones/pink.webp'),
  ('Firoza', '#2BB0B6', 9, '/reference/colors/glass-stones/firoza.webp')
) as v(name, hex, sort, url)
where exists (select 1 from public.categories where id = 15)
  and not exists (select 1 from public.colors c where c.owner_category_id = 15 and c.name = v.name);

insert into public.category_colors (category_id, color_id)
select 15, c.id from public.colors c
where c.owner_category_id = 15
  and not exists (select 1 from public.category_colors x where x.category_id = 15 and x.color_id = c.id);

commit;

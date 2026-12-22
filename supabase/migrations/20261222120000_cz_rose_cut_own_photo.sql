-- Rose Cut in Coloured CZ (12) is not the YOTCF rose cut (owner, 2026-12-22):
-- show its own stone, the White D of its colour chart. Only this category's
-- link changes. Run after public/reference/colors/rose-cut is live.
update public.category_shapes
set ref_photo_url = '/reference/colors/rose-cut/f23-white-d.webp', reference_style = 'photo'
where category_id = 12 and shape_id = 21 and ref_photo_url is null;

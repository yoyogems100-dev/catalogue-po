-- Fusion Stones (category 10) switches to the supplier's CBX colour chart:
-- CBX01 to CBX70, each with its swatch cut from the owner's chart
-- (public/reference/colors/fusion/cbx01.webp ...). They are Fusion Stones'
-- own rows (owner_category_id = 10), so they never appear in other
-- categories. The seven shared colours Fusion offered until now are only
-- unlinked from Fusion Stones; the colour rows themselves stay, because other
-- categories still use them. No order line references them for this
-- category. Repeat-safe; a photo or hex changed later in admin is never
-- overwritten.
begin;

insert into public.colors (name, hex_value, sort_order, owner_category_id, ref_photo_url)
select v.name, v.hex, v.sort, 10, v.url
from (values
  ('CBX01', '#1BA54F', 1, '/reference/colors/fusion/cbx01.webp'),
  ('CBX02', '#253A98', 2, '/reference/colors/fusion/cbx02.webp'),
  ('CBX03', '#2CB7B6', 3, '/reference/colors/fusion/cbx03.webp'),
  ('CBX04', '#76D5F1', 4, '/reference/colors/fusion/cbx04.webp'),
  ('CBX05', '#2C7248', 5, '/reference/colors/fusion/cbx05.webp'),
  ('CBX06', '#FCE837', 6, '/reference/colors/fusion/cbx06.webp'),
  ('CBX07', '#6A2F30', 7, '/reference/colors/fusion/cbx07.webp'),
  ('CBX08', '#A64050', 8, '/reference/colors/fusion/cbx08.webp'),
  ('CBX09', '#AE4049', 9, '/reference/colors/fusion/cbx09.webp'),
  ('CBX10', '#383E6E', 10, '/reference/colors/fusion/cbx10.webp'),
  ('CBX11', '#E6F477', 11, '/reference/colors/fusion/cbx11.webp'),
  ('CBX12', '#68E4D3', 12, '/reference/colors/fusion/cbx12.webp'),
  ('CBX13', '#20BEAA', 13, '/reference/colors/fusion/cbx13.webp'),
  ('CBX14', '#F2BAC6', 14, '/reference/colors/fusion/cbx14.webp'),
  ('CBX15', '#5FDBDD', 15, '/reference/colors/fusion/cbx15.webp'),
  ('CBX16', '#EFCCA5', 16, '/reference/colors/fusion/cbx16.webp'),
  ('CBX17', '#4CDDD8', 17, '/reference/colors/fusion/cbx17.webp'),
  ('CBX18', '#95E3C8', 18, '/reference/colors/fusion/cbx18.webp'),
  ('CBX19', '#9DE0DF', 19, '/reference/colors/fusion/cbx19.webp'),
  ('CBX20', '#41D2C7', 20, '/reference/colors/fusion/cbx20.webp'),
  ('CBX21', '#F5CFB1', 21, '/reference/colors/fusion/cbx21.webp'),
  ('CBX22', '#7886E6', 22, '/reference/colors/fusion/cbx22.webp'),
  ('CBX23', '#EF9C61', 23, '/reference/colors/fusion/cbx23.webp'),
  ('CBX24', '#F7AFBC', 24, '/reference/colors/fusion/cbx24.webp'),
  ('CBX25', '#7861C7', 25, '/reference/colors/fusion/cbx25.webp'),
  ('CBX26', '#764DA7', 26, '/reference/colors/fusion/cbx26.webp'),
  ('CBX27', '#F9BBE0', 27, '/reference/colors/fusion/cbx27.webp'),
  ('CBX28', '#8298E1', 28, '/reference/colors/fusion/cbx28.webp'),
  ('CBX29', '#F57E5D', 29, '/reference/colors/fusion/cbx29.webp'),
  ('CBX30', '#69E4C3', 30, '/reference/colors/fusion/cbx30.webp'),
  ('CBX31', '#84EE89', 31, '/reference/colors/fusion/cbx31.webp'),
  ('CBX32', '#F7DA9B', 32, '/reference/colors/fusion/cbx32.webp'),
  ('CBX33', '#E93440', 33, '/reference/colors/fusion/cbx33.webp'),
  ('CBX34', '#6CB7ED', 34, '/reference/colors/fusion/cbx34.webp'),
  ('CBX35', '#BC5AC2', 35, '/reference/colors/fusion/cbx35.webp'),
  ('CBX36', '#CDC0D3', 36, '/reference/colors/fusion/cbx36.webp'),
  ('CBX37', '#5DDBF4', 37, '/reference/colors/fusion/cbx37.webp'),
  ('CBX38', '#F3C3AF', 38, '/reference/colors/fusion/cbx38.webp'),
  ('CBX39', '#DA4071', 39, '/reference/colors/fusion/cbx39.webp'),
  ('CBX40', '#14A093', 40, '/reference/colors/fusion/cbx40.webp'),
  ('CBX41', '#BF3277', 41, '/reference/colors/fusion/cbx41.webp'),
  ('CBX42', '#DB3CA3', 42, '/reference/colors/fusion/cbx42.webp'),
  ('CBX43', '#D5B5BD', 43, '/reference/colors/fusion/cbx43.webp'),
  ('CBX44', '#6FE6A8', 44, '/reference/colors/fusion/cbx44.webp'),
  ('CBX45', '#DCBFC1', 45, '/reference/colors/fusion/cbx45.webp'),
  ('CBX46', '#E8776A', 46, '/reference/colors/fusion/cbx46.webp'),
  ('CBX47', '#D4F23F', 47, '/reference/colors/fusion/cbx47.webp'),
  ('CBX48', '#CF73D2', 48, '/reference/colors/fusion/cbx48.webp'),
  ('CBX49', '#1B7A57', 49, '/reference/colors/fusion/cbx49.webp'),
  ('CBX50', '#918AC3', 50, '/reference/colors/fusion/cbx50.webp'),
  ('CBX51', '#EDB4A7', 51, '/reference/colors/fusion/cbx51.webp'),
  ('CBX52', '#18A27D', 52, '/reference/colors/fusion/cbx52.webp'),
  ('CBX53', '#ABE3ED', 53, '/reference/colors/fusion/cbx53.webp'),
  ('CBX54', '#34A97D', 54, '/reference/colors/fusion/cbx54.webp'),
  ('CBX55', '#F3A093', 55, '/reference/colors/fusion/cbx55.webp'),
  ('CBX56', '#D54692', 56, '/reference/colors/fusion/cbx56.webp'),
  ('CBX57', '#D6AE9A', 57, '/reference/colors/fusion/cbx57.webp'),
  ('CBX58', '#D7E8DD', 58, '/reference/colors/fusion/cbx58.webp'),
  ('CBX59', '#EFAF8F', 59, '/reference/colors/fusion/cbx59.webp'),
  ('CBX60', '#EE8A64', 60, '/reference/colors/fusion/cbx60.webp'),
  ('CBX61', '#3FDAE1', 61, '/reference/colors/fusion/cbx61.webp'),
  ('CBX62', '#B0A3E5', 62, '/reference/colors/fusion/cbx62.webp'),
  ('CBX63', '#D6B7DE', 63, '/reference/colors/fusion/cbx63.webp'),
  ('CBX64', '#199775', 64, '/reference/colors/fusion/cbx64.webp'),
  ('CBX65', '#1C8DF5', 65, '/reference/colors/fusion/cbx65.webp'),
  ('CBX66', '#F0B4B0', 66, '/reference/colors/fusion/cbx66.webp'),
  ('CBX67', '#9179F5', 67, '/reference/colors/fusion/cbx67.webp'),
  ('CBX68', '#2DA665', 68, '/reference/colors/fusion/cbx68.webp'),
  ('CBX69', '#1A6E40', 69, '/reference/colors/fusion/cbx69.webp'),
  ('CBX70', '#269776', 70, '/reference/colors/fusion/cbx70.webp')
) as v(name, hex, sort, url)
where exists (select 1 from public.categories where id = 10)
  and not exists (select 1 from public.colors c where c.owner_category_id = 10 and c.name = v.name);

insert into public.category_colors (category_id, color_id)
select 10, c.id from public.colors c
where c.owner_category_id = 10 and c.name ~ '^CBX[0-9]{2}$'
  and not exists (select 1 from public.category_colors x where x.category_id = 10 and x.color_id = c.id);

delete from public.category_colors cc
using public.colors c
where cc.category_id = 10 and cc.color_id = c.id and c.owner_category_id is null
  and c.name in ('Amethyst Purple', 'Diamond Pink', 'Emerald Green', 'Tanzanite Blue', 'Aquamarine', 'Ruby Red', 'Orange');

commit;

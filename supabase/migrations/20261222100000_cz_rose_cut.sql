-- Owner, 2026-12-22: Rose Cut (21) in Coloured CZ Stones (12), sizes 6x6, 8x8,
-- 10x10 and 12x12, with the 36 colours of the Millennium Rose chart. Only adds;
-- repeat-safe. Linking a shape also links its default sizes (trigger), so on the
-- first run the sizes the owner did not ask for are unlinked again.
begin;

do $$ declare first_run boolean; begin
  first_run := not exists (select 1 from public.category_shapes where category_id = 12 and shape_id = 21);
  if first_run and exists (select 1 from public.category_shape_sizes l join public.shape_sizes z on z.id = l.shape_size_id
      where l.category_id = 12 and z.shape_id = 21) then raise exception 'Rose Cut sizes already linked to CZ'; end if;
  insert into public.category_shapes (category_id, shape_id) values (12, 21) on conflict do nothing;
  if first_run then
    delete from public.category_shape_sizes l using public.shape_sizes z
    where l.category_id = 12 and z.id = l.shape_size_id and z.shape_id = 21 and z.size_mm not in ('6x6', '8x8', '10x10', '12x12');
  end if;
end $$;

insert into public.category_shape_sizes (category_id, shape_size_id)
select 12, z.id from public.shape_sizes z
where z.shape_id = 21 and z.size_mm in ('6x6', '8x8', '10x10', '12x12') on conflict do nothing;

create temp table rose_colours (name text, hex_value text, sort_order int) on commit drop;
insert into rose_colours values
  ('F-01 China Red', '#7A0C06', 203),
  ('F-02 Purplish Pink', '#82658C', 204),
  ('F-03 Kunzite', '#724580', 205),
  ('F-04 Purple Pinkish', '#9A5381', 206),
  ('F-05 L-Pink', '#AE8995', 207),
  ('F-06 Sapphire Blue', '#233868', 208),
  ('F-07 Sky Blue', '#0B6586', 209),
  ('F-08 L-Sky Blue', '#8D9795', 210),
  ('F-09 Blue Topaz', '#679394', 211),
  ('F-10 Aquamarine', '#678B7C', 212),
  ('F-11 L-Aquamarine', '#516D82', 213),
  ('F-12 Paraiba Bluish', '#448D7F', 214),
  ('F-13 Paraiba Greenish', '#378633', 215),
  ('F-14 Green', '#064B09', 216),
  ('F-15 L-Green', '#164F07', 217),
  ('F-16 Apple Green', '#77A011', 218),
  ('F-17 L-Apple Green', '#ACB84E', 219),
  ('F-18 Olive', '#5C5515', 220),
  ('F-19 Golden Yellow', '#967A12', 221),
  ('F-20 Fancy Yellow', '#B19C42', 222),
  ('F-21 L-Fancy Yellow', '#B3A55F', 223),
  ('F-22 White G', '#B1AB94', 224),
  ('F-23 White D', '#A59E97', 225),
  ('F-24 Padparadscha', '#A76A68', 226),
  ('F-25 Pink', '#A8647A', 227),
  ('F-26 Morganite Orange', '#A1705B', 228),
  ('F-27 Champagne', '#7F4818', 229),
  ('F-28 Vivid Orange', '#A03613', 230),
  ('F-29 Violet', '#2E0F3D', 231),
  ('F-30 Lavender', '#736380', 232),
  ('F-31 Lavender Bluish', '#A9A8AF', 233),
  ('F-32 Tanzanite', '#333160', 234),
  ('F-33 Mars Stone', '#724F47', 235),
  ('F-34 Smoky Grey', '#796757', 236),
  ('F-35 Color Change Champagne', '#87847C', 237),
  ('F-36 Rhodolite', '#632943', 238);

insert into public.colors (name, hex_value, sort_order)
select r.name, r.hex_value, r.sort_order from rose_colours r
where not exists (select 1 from public.colors k where k.name = r.name and k.owner_category_id is null);

insert into public.category_colors (category_id, color_id)
select 12, k.id from public.colors k join rose_colours r on r.name = k.name where k.owner_category_id is null
on conflict do nothing;

do $$ begin
  if (select count(*) from public.category_colors cc join public.colors k on k.id = cc.color_id join rose_colours r on r.name = k.name
      where cc.category_id = 12) <> 36 then raise exception 'Expected 36 Rose Cut colours'; end if;
  if (select count(*) from public.category_shape_sizes l join public.shape_sizes z on z.id = l.shape_size_id
      where l.category_id = 12 and z.shape_id = 21) < 4 then raise exception 'Expected 4 Rose Cut sizes'; end if;
end $$;

commit;

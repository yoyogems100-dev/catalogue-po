-- Excellent (category 57): the 19 fancy shapes on the owner's sheet of 2026-12-21
-- that it did not offer yet (Kite is the 20th), with only the 96 sizes on that
-- sheet and no prices. Reuses the shared shapes; additive and repeat-safe.
begin;

create temp table ex_shapes (shape_id int, name text) on commit drop;
insert into ex_shapes values (27, 'Arrow'), (20, 'Bucket Shape'), (10, 'D-Cut Shape'), (26, 'Diamond Shape'), (15, 'Eight Diagram'), (22, 'Gourd'), (17, 'Half Moon'), (13, 'Hexagon Queen Cut'), (18, 'Hexagon Step Cut'), (11, 'Leaf Clover'), (16, 'Lily'), (24, 'Long Diamond Cut'), (25, 'Long Hexagon'), (19, 'Lozenge'), (29, 'Pentagon'), (21, 'Rose Cut'), (30, 'Shield Shape'), (28, 'Special Pear'), (31, 'Trapezoid');
create temp table ex_sizes (shape_id int, size_mm text) on commit drop;
insert into ex_sizes values
  (27, '4x7'), (27, '5x8'), (27, '6x9'), (27, '7x10'), (20, '4x6'), (20, '5x7'),
  (20, '6x8'), (20, '7x9'), (10, '6x6'), (10, '8x8'), (10, '10x10'), (26, '5x7'),
  (26, '6x8'), (26, '7x9'), (26, '8x10'), (15, '3x3'), (15, '4x4'), (15, '5x5'),
  (15, '6x6'), (15, '7x7'), (15, '8x8'), (15, '10x10'), (15, '12x12'), (22, '7x9'),
  (22, '8x10'), (22, '8x11'), (22, '8x12'), (17, '4x6'), (17, '5x7'), (17, '6x8'),
  (17, '5x10'), (17, '6x12'), (13, '3x3'), (13, '4x4'), (13, '5x5'), (13, '6x6'),
  (13, '7x7'), (13, '8x8'), (13, '10x10'), (13, '12x12'), (18, '4x4'), (18, '5x5'),
  (18, '6x6'), (18, '7x7'), (18, '8x8'), (18, '10x10'), (18, '12x12'), (11, '3x3'),
  (11, '4x4'), (11, '5x5'), (11, '6x6'), (11, '7x7'), (11, '8x8'), (11, '10x10'),
  (11, '12x12'), (16, '3x3'), (16, '4x4'), (16, '5x5'), (16, '6x6'), (16, '7x7'),
  (16, '8x8'), (16, '10x10'), (16, '12x12'), (24, '5x7'), (24, '6x8'), (24, '7x9'),
  (24, '8x10'), (25, '5x7'), (25, '6x8'), (25, '7x9'), (25, '8x12'), (25, '9x13'),
  (19, '2x4'), (19, '2.5x5'), (19, '3x5'), (19, '3x6'), (19, '4x8'), (19, '5.5x9.5'),
  (29, '4x4'), (29, '5x5'), (29, '6x6'), (21, '4x4'), (21, '5x5'), (21, '6x6'),
  (21, '7x7'), (21, '8x8'), (21, '10x10'), (21, '12x12'), (30, '5x8'), (30, '6x9'),
  (30, '7x10'), (28, '5x7'), (28, '6x8'), (28, '7x9'), (28, '8x10'), (31, '4x6x8');

do $$ begin
  if (select count(*) from ex_shapes e join public.shapes s on s.id = e.shape_id and s.name = e.name) <> 19
    then raise exception 'A shape id does not match its name'; end if;
end $$;

insert into public.shape_sizes (shape_id, size_mm)
select e.shape_id, e.size_mm from ex_sizes e
where not exists (select 1 from public.shape_sizes z where z.shape_id = e.shape_id and z.size_mm = e.size_mm);

insert into public.category_shapes (category_id, shape_id)
select 57, shape_id from ex_shapes on conflict do nothing;

insert into public.category_shape_sizes (category_id, shape_size_id)
select 57, (select min(z.id) from public.shape_sizes z where z.shape_id = e.shape_id and z.size_mm = e.size_mm)
from ex_sizes e on conflict do nothing;

-- Linking a shape also links its default sizes (trigger
-- category_shapes_default_sizes). These shapes carry only the sheet's sizes.
delete from public.category_shape_sizes l
using public.shape_sizes z
where l.category_id = 57 and z.id = l.shape_size_id
  and z.shape_id in (select shape_id from ex_shapes)
  and not exists (select 1 from ex_sizes e where e.shape_id = z.shape_id and e.size_mm = z.size_mm);

commit;

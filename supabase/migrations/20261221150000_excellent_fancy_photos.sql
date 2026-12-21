-- Excellent's own photos for its 20 fancy shapes, cut out of the owner's price
-- list (EXCELLENT STAR PRICE LIST-1.pdf) with the black background removed.
-- Only Excellent changes: other categories keep the shared photos. Deploy
-- public/excellent-shapes first. A photo set by hand is kept.
update public.category_shapes c set ref_photo_url = v.url, reference_style = 'photo'
from (values
  (27, 'Arrow', '/excellent-shapes/arrow.webp'),
  (20, 'Bucket Shape', '/excellent-shapes/bucket-shape.webp'),
  (10, 'D-Cut Shape', '/excellent-shapes/d-cut-shape.webp'),
  (26, 'Diamond Shape', '/excellent-shapes/diamond-shape.webp'),
  (15, 'Eight Diagram', '/excellent-shapes/eight-diagram.webp'),
  (22, 'Gourd', '/excellent-shapes/gourd.webp'),
  (17, 'Half Moon', '/excellent-shapes/half-moon.webp'),
  (13, 'Hexagon Queen Cut', '/excellent-shapes/hexagon-queen-cut.webp'),
  (18, 'Hexagon Step Cut', '/excellent-shapes/hexagon-step-cut.webp'),
  (14, 'Kite', '/excellent-shapes/kite.webp'),
  (11, 'Leaf Clover', '/excellent-shapes/leaf-clover.webp'),
  (16, 'Lily', '/excellent-shapes/lily.webp'),
  (24, 'Long Diamond Cut', '/excellent-shapes/long-diamond-cut.webp'),
  (25, 'Long Hexagon', '/excellent-shapes/long-hexagon.webp'),
  (19, 'Lozenge', '/excellent-shapes/lozenge.webp'),
  (29, 'Pentagon', '/excellent-shapes/pentagon.webp'),
  (21, 'Rose Cut', '/excellent-shapes/rose-cut.webp'),
  (30, 'Shield Shape', '/excellent-shapes/shield-shape.webp'),
  (28, 'Special Pear', '/excellent-shapes/special-pear.webp'),
  (31, 'Trapezoid', '/excellent-shapes/trapezoid.webp')
) as v(shape_id, name, url)
join public.shapes s on s.id = v.shape_id and s.name = v.name
where c.category_id = 57 and c.shape_id = v.shape_id and c.ref_photo_url is null;

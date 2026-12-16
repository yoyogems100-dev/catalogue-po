-- Swiss HHW: a new category for the heavier Swiss high-density CZ the shop
-- stocks in Tally ("Swiss HHW <size> - <gm>"). Round only, White only. Each
-- size comes in one or more weights of 1000 pcs (grams), taken from the Tally
-- stock items; the buyer picks one. No prices (none supplied for HHW).
-- Repeat-safe: re-running adds nothing twice and never changes Swiz High
-- Density CZ (category 39) or any shared shape, size or colour.
BEGIN;

-- Weight choices per size, per category. NULL = the size has none.
ALTER TABLE category_shape_sizes ADD COLUMN IF NOT EXISTS weight_options numeric[];
ALTER TABLE category_shape_sizes DROP CONSTRAINT IF EXISTS category_shape_sizes_weight_options_positive;
ALTER TABLE category_shape_sizes ADD CONSTRAINT category_shape_sizes_weight_options_positive
  CHECK (weight_options IS NULL OR (cardinality(weight_options) BETWEEN 1 AND 50 AND 0 < ALL (weight_options)));

-- The category, listed next to Swiz High Density CZ, with its cover photo
-- until one of its own is chosen.
INSERT INTO categories (num, name, slug, description, badge_types, thumbnail_photo_id)
SELECT 12, 'Swiss HHW', 'swiss-hhw',
  'Swiss high density CZ in the heavier HHW weights. Round, White. Each size comes in its own weights of 1000 pcs: choose the one you need. Price and availability are confirmed by our team.',
  ARRAY['shapes']::text[],
  (SELECT thumbnail_photo_id FROM categories WHERE id = 39)
WHERE NOT EXISTS (SELECT 1 FROM categories WHERE slug = 'swiss-hhw');

-- Round (shape 1) and White (colour 1) only.
INSERT INTO category_shapes (category_id, shape_id)
SELECT c.id, 1 FROM categories c WHERE c.slug = 'swiss-hhw'
  AND NOT EXISTS (SELECT 1 FROM category_shapes x WHERE x.category_id = c.id AND x.shape_id = 1);
INSERT INTO category_colors (category_id, color_id)
SELECT c.id, 1 FROM categories c WHERE c.slug = 'swiss-hhw'
  AND NOT EXISTS (SELECT 1 FROM category_colors x WHERE x.category_id = c.id AND x.color_id = 1);

-- Sizes and their weights (gm per 1000 pcs) from Tally. The Round sizes are
-- the existing master rows (the "0.90" spelling, as Swiz High Density CZ uses).
WITH hhw(size_mm, weights) AS (VALUES
  ('0.90', ARRAY[2.1]::numeric[]),
  ('1.00', ARRAY[4.0, 4.2, 4.8]::numeric[]),
  ('1.10', ARRAY[5.8, 6.42]::numeric[]),
  ('1.20', ARRAY[6.3, 7.56, 8.0, 8.45]::numeric[]),
  ('1.30', ARRAY[7.7, 9.4, 9.8, 10.6]::numeric[]),
  ('1.40', ARRAY[9.4, 11.4, 12.0, 12.6]::numeric[]),
  ('1.45', ARRAY[13.8]::numeric[]),
  ('1.50', ARRAY[13.5, 14.7]::numeric[]),
  ('1.80', ARRAY[22.4]::numeric[])
), sized AS (
  SELECT DISTINCT ON (h.size_mm) s.id AS shape_size_id, h.weights
  FROM hhw h JOIN shape_sizes s ON s.shape_id = 1 AND s.size_mm = h.size_mm
  ORDER BY h.size_mm, s.id
)
INSERT INTO category_shape_sizes (category_id, shape_size_id, weight_options)
SELECT c.id, z.shape_size_id, z.weights FROM categories c CROSS JOIN sized z
WHERE c.slug = 'swiss-hhw'
ON CONFLICT (category_id, shape_size_id) DO NOTHING;

COMMIT;

-- Swiss HHW, part 2. Linking Round to the new category fires the
-- category_shapes_default_sizes trigger, which links every Round size, so the
-- first migration's weighted size rows were skipped (ON CONFLICT DO NOTHING).
-- This keeps only the nine HHW sizes, with their weights from Tally.
-- Runs only while no size of Swiss HHW has weights yet, so once weights are
-- set (here or by the admin) re-running changes nothing. Only Swiss HHW's own
-- join rows are touched.
BEGIN;

CREATE TEMP TABLE hhw_weights ON COMMIT DROP AS
SELECT DISTINCT ON (h.size_mm) s.id AS shape_size_id, h.weights
FROM (VALUES
  ('0.90', ARRAY[2.1]::numeric[]),
  ('1.00', ARRAY[4.0, 4.2, 4.8]::numeric[]),
  ('1.10', ARRAY[5.8, 6.42]::numeric[]),
  ('1.20', ARRAY[6.3, 7.56, 8.0, 8.45]::numeric[]),
  ('1.30', ARRAY[7.7, 9.4, 9.8, 10.6]::numeric[]),
  ('1.40', ARRAY[9.4, 11.4, 12.0, 12.6]::numeric[]),
  ('1.45', ARRAY[13.8]::numeric[]),
  ('1.50', ARRAY[13.5, 14.7]::numeric[]),
  ('1.80', ARRAY[22.4]::numeric[])
) AS h(size_mm, weights)
JOIN shape_sizes s ON s.shape_id = 1 AND s.size_mm = h.size_mm
ORDER BY h.size_mm, s.id;

CREATE TEMP TABLE hhw_cat ON COMMIT DROP AS
SELECT c.id FROM categories c
WHERE c.slug = 'swiss-hhw'
  AND NOT EXISTS (SELECT 1 FROM category_shape_sizes l WHERE l.category_id = c.id AND l.weight_options IS NOT NULL);

DELETE FROM category_shape_sizes l USING hhw_cat c
WHERE l.category_id = c.id AND l.shape_size_id NOT IN (SELECT shape_size_id FROM hhw_weights);

INSERT INTO category_shape_sizes (category_id, shape_size_id, weight_options)
SELECT c.id, w.shape_size_id, w.weights FROM hhw_cat c CROSS JOIN hhw_weights w
ON CONFLICT (category_id, shape_size_id) DO UPDATE SET weight_options = EXCLUDED.weight_options;

COMMIT;

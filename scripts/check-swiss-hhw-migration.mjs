import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

// Runs the Swiss HHW migration twice on a minimal catalogue and checks the
// new category carries Round/White only, its nine sizes with their weights,
// and that category 39 and the shared rows are untouched.
const db = new PGlite();
try {
  await db.exec(`
    CREATE TABLE categories(id serial primary key, num int not null, name text not null, slug text unique, description text,
      badge_types text[] not null default '{shapes}', thumbnail_photo_id int);
    CREATE TABLE shapes(id serial primary key, name text);
    CREATE TABLE colors(id serial primary key, name text);
    CREATE TABLE shape_sizes(id serial primary key, shape_id int references shapes(id), size_mm text);
    CREATE TABLE category_shapes(category_id int references categories(id) on delete cascade, shape_id int references shapes(id));
    CREATE TABLE category_colors(category_id int references categories(id) on delete cascade, color_id int references colors(id));
    CREATE TABLE category_shape_sizes(category_id int references categories(id) on delete cascade, shape_size_id int references shape_sizes(id) on delete cascade,
      diamond_equivalent_ct numeric, pcs_per_ct int, primary key(category_id, shape_size_id));
    INSERT INTO shapes(id, name) VALUES (1, 'Round'), (2, 'Oval');
    -- As in production: linking a shape links all of its sizes.
    CREATE FUNCTION link_all() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      INSERT INTO category_shape_sizes(category_id, shape_size_id) SELECT NEW.category_id, id FROM shape_sizes WHERE shape_id = NEW.shape_id ON CONFLICT DO NOTHING; RETURN NEW; END $$;
    CREATE TRIGGER category_shapes_default_sizes AFTER INSERT ON category_shapes FOR EACH ROW EXECUTE FUNCTION link_all();
    INSERT INTO colors(id, name) VALUES (1, 'White'), (2, 'Canary Yellow');
    SELECT setval('categories_id_seq', 52);
    INSERT INTO categories(id, num, name, slug, thumbnail_photo_id) VALUES (39, 12, 'Swiz High Density CZ', 'high-density-cz', 432);
    INSERT INTO shape_sizes(shape_id, size_mm) VALUES (1,'0.90'),(1,'1.00'),(1,'1.10'),(1,'1.20'),(1,'1.30'),(1,'1.40'),(1,'1.45'),(1,'1.50'),(1,'1.80'),(1,'1.4'),(2,'1.00');
    INSERT INTO category_shape_sizes(category_id, shape_size_id) SELECT 39, id FROM shape_sizes WHERE shape_id = 1;
  `);
  const sql = readFileSync('supabase/migrations/20261216120000_swiss_hhw.sql', 'utf8');
  const fix = readFileSync('supabase/migrations/20261216130000_swiss_hhw_sizes.sql', 'utf8');
  await db.exec(sql);
  await db.exec(fix);
  await db.exec(sql); // repeat-safe
  await db.exec(fix);

  const cat = (await db.query(`SELECT id, num, name, thumbnail_photo_id FROM categories WHERE slug = 'swiss-hhw'`)).rows;
  assert.equal(cat.length, 1, 'one Swiss HHW category');
  assert.equal(cat[0].thumbnail_photo_id, 432);
  const id = cat[0].id;
  assert.deepEqual((await db.query(`SELECT shape_id FROM category_shapes WHERE category_id = $1`, [id])).rows, [{ shape_id: 1 }]);
  assert.deepEqual((await db.query(`SELECT color_id FROM category_colors WHERE category_id = $1`, [id])).rows, [{ color_id: 1 }]);
  const sizes = (await db.query(`SELECT s.size_mm, l.weight_options::text w FROM category_shape_sizes l JOIN shape_sizes s ON s.id = l.shape_size_id WHERE l.category_id = $1 ORDER BY s.size_mm`, [id])).rows;
  assert.equal(sizes.length, 9, 'nine sizes');
  assert.ok(!sizes.some((s) => s.size_mm === '1.4'), 'uses the 1.40 spelling, not its twin');
  assert.equal(sizes.find((s) => s.size_mm === '1.20').w, '{6.3,7.56,8.0,8.45}');
  assert.equal(sizes.find((s) => s.size_mm === '1.45').w, '{13.8}');
  assert.equal(Number((await db.query(`SELECT count(*) n FROM category_shape_sizes WHERE category_id = 39 AND weight_options IS NULL`)).rows[0].n), 10, 'category 39 untouched');
  assert.equal(Number((await db.query(`SELECT count(*) n FROM shape_sizes`)).rows[0].n), 11, 'no master sizes added');
  // Once weights exist, re-running the fix keeps an admin's later changes.
  await db.exec(`INSERT INTO category_shape_sizes(category_id, shape_size_id) SELECT ${id}, id FROM shape_sizes WHERE size_mm = '1.4'`);
  await db.exec(`UPDATE category_shape_sizes SET weight_options = '{2.2}' WHERE category_id = ${id} AND shape_size_id = (SELECT id FROM shape_sizes WHERE size_mm = '0.90')`);
  await db.exec(fix);
  assert.equal(Number((await db.query(`SELECT count(*) n FROM category_shape_sizes WHERE category_id = ${id}`)).rows[0].n), 10, 'later size kept');
  assert.equal((await db.query(`SELECT weight_options::text w FROM category_shape_sizes WHERE category_id = ${id} AND shape_size_id = (SELECT id FROM shape_sizes WHERE size_mm = '0.90')`)).rows[0].w, '{2.2}', 'later weight kept');
  await assert.rejects(db.exec(`UPDATE category_shape_sizes SET weight_options = '{0}' WHERE category_id = ${id}`), /check constraint/);
  await assert.rejects(db.exec(`UPDATE category_shape_sizes SET weight_options = '{}' WHERE category_id = ${id}`), /check constraint/);
  console.log('swiss_hhw migration: ok');
} finally {
  await db.close();
}

// Runs supabase/migrations/20261212150000_ruby_nano_types.sql on a disposable
// PGlite database shaped like production and checks the result.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const db = new PGlite();
const rows = async (sql) => (await db.query(sql)).rows;
const n = async (sql) => (await rows(sql))[0].n;
try {
  await db.exec(`
    CREATE TABLE public.categories(id integer primary key, name text, archived_at timestamptz);
    CREATE TABLE public.shapes(id integer primary key, name text);
    CREATE TABLE public.shape_sizes(id integer primary key, shape_id integer, size_mm text);
    CREATE TABLE public.colors(id integer primary key, name text, owner_category_id integer);
    CREATE TABLE public.category_shapes(category_id integer, shape_id integer, ref_photo_url text, primary key (category_id, shape_id));
    CREATE TABLE public.category_shape_sizes(category_id integer, shape_size_id integer, pcs_per_ct integer, primary key (category_id, shape_size_id));
    CREATE TABLE public.category_colors(category_id integer, color_id integer, primary key (category_id, color_id));
    CREATE TABLE public.order_items(id serial primary key, category_id integer, shape_id integer, shape_size_id integer, color_id integer, quantity integer, order_specs jsonb);
    CREATE TABLE public.photos(id serial primary key, category_id integer, sort_order integer);
    CREATE TABLE public.settings(key text primary key, value text);
    CREATE TABLE public.hot_selling_options(kind text, option_id integer, category_id integer, primary key (category_id, kind, option_id));
    CREATE TABLE public.site_category_sources(site_category_id integer, category_id integer, primary key (site_category_id, category_id));
    CREATE TABLE public.customers(id integer primary key, interest_category_ids integer[], interested_category_ids integer[]);
    INSERT INTO public.categories(id, name) VALUES (1,'Crushed Ice'),(2,'Ruby Corundum'),(3,'Nano'),(23,'Ruby Glass Filled'),(26,'Ruby Opaque (Chatam)'),(51,'Ruby Pota'),(55,'One Side Polished');
    INSERT INTO public.shapes VALUES (1,'Round'),(2,'Pear'),(3,'Oval Cabochon (Pota)'),(4,'Drop');
    INSERT INTO public.shape_sizes VALUES (10,1,'2.50'),(11,2,'4x6'),(12,3,'4x6'),(13,4,'6x8'),(14,1,'1.20');
    INSERT INTO public.colors VALUES (6,'Ruby Red',null),(373,'Green Nano',3),(406,'Green',49),(415,'Ruby',null),(4,'Emerald Green',null);
    INSERT INTO public.category_shapes(category_id, shape_id) VALUES (2,1),(3,1),(26,4),(51,1),(51,3),(55,1),(55,2);
    INSERT INTO public.category_shape_sizes(category_id, shape_size_id) VALUES (2,10),(3,14),(26,13),(51,10),(51,12),(55,11),(55,14);
    INSERT INTO public.category_colors VALUES (2,6),(3,373),(23,6),(26,6),(51,415),(55,373),(55,406),(55,415);
    INSERT INTO public.order_items(category_id, shape_id, shape_size_id, color_id, quantity, order_specs) VALUES
      (51,3,12,415,1000,null),(51,1,10,415,3000,null),
      (55,2,11,415,5000,null),(55,2,11,406,5000,null),(55,1,14,373,5000,null),
      (2,1,10,6,100,null),(3,1,14,373,100,'{"kind":"grade","grade":"AA"}');
    INSERT INTO public.photos(category_id, sort_order) VALUES (2,1),(2,5),(23,1),(26,1),(26,2),(1,1);
    INSERT INTO public.settings VALUES ('category_qualities','{"2": ["5A", "7A", "AA", "AAA", "GQ"], "3": ["AA", "GQ"], "12": ["3A"], "55": ["HW heavy", "AA", "GQ", "AAA"]}');
    INSERT INTO public.hot_selling_options VALUES ('shape',4,23);
    INSERT INTO public.site_category_sources VALUES (19,2),(22,26),(24,23);
    INSERT INTO public.customers VALUES (304, '{7,12,2,3,23,24,26}', '{}'), (305, '{51,1}', '{55}'), (306, '{1}', null);
  `);
  const sql = readFileSync('supabase/migrations/20261212150000_ruby_nano_types.sql', 'utf8');
  await db.exec(sql);
  await db.exec(sql); // repeat-safe

  // Lines moved, with type and the catalogue's own colour.
  assert.equal(await n('SELECT count(*)::int n FROM public.order_items WHERE category_id IN (23,26,51,55)'), 0);
  assert.deepEqual(await rows(`SELECT category_id, color_id, order_specs FROM public.order_items ORDER BY id`), [
    { category_id: 2, color_id: 6, order_specs: { kind: 'grade', type: 'Pota' } },
    { category_id: 2, color_id: 6, order_specs: { kind: 'grade', type: 'Pota' } },
    { category_id: 2, color_id: 6, order_specs: { kind: 'grade', type: 'OSP' } },
    { category_id: 3, color_id: 373, order_specs: { kind: 'grade', type: 'OSP' } },
    { category_id: 3, color_id: 373, order_specs: { kind: 'grade', type: 'OSP' } },
    { category_id: 2, color_id: 6, order_specs: null },
    { category_id: 3, color_id: 373, order_specs: { kind: 'grade', grade: 'AA' } }
  ]);
  // Shapes/sizes are the union; nothing unlinked.
  assert.deepEqual((await rows('SELECT shape_id FROM public.category_shapes WHERE category_id = 2 ORDER BY 1')).map((r) => r.shape_id), [1, 2, 3, 4]);
  assert.deepEqual((await rows('SELECT shape_id FROM public.category_shapes WHERE category_id = 3 ORDER BY 1')).map((r) => r.shape_id), [1, 2]);
  assert.deepEqual((await rows('SELECT shape_size_id FROM public.category_shape_sizes WHERE category_id = 2 ORDER BY 1')).map((r) => r.shape_size_id), [10, 11, 12, 13, 14]);
  assert.equal(await n('SELECT count(*)::int n FROM public.category_shapes WHERE category_id IN (23,26,51,55)'), 5);
  // Every moved line's colour is linked to its category.
  assert.equal(await n(`SELECT count(*)::int n FROM public.order_items oi WHERE NOT EXISTS (SELECT 1 FROM public.category_colors cc WHERE cc.category_id = oi.category_id AND cc.color_id = oi.color_id)`), 0);
  assert.equal(await n('SELECT count(*)::int n FROM public.category_colors WHERE category_id = 2 AND color_id = 415'), 0);
  // Photos: after Ruby Corundum's own, in their order.
  assert.deepEqual((await rows('SELECT category_id, sort_order FROM public.photos ORDER BY id')).map((r) => [r.category_id, r.sort_order]), [[2, 1], [2, 5], [2, 7], [2, 1007], [2, 1008], [1, 1]]);
  // Qualities: One Side Polished's added after each list's own.
  const q = JSON.parse((await rows(`SELECT value FROM public.settings WHERE key = 'category_qualities'`))[0].value);
  assert.deepEqual(q, { 2: ['5A', '7A', 'AA', 'AAA', 'GQ', 'HW heavy'], 3: ['AA', 'GQ', 'HW heavy', 'AAA'], 12: ['3A'] });
  assert.deepEqual(await rows('SELECT kind, option_id, category_id FROM public.hot_selling_options ORDER BY category_id'), [{ kind: 'shape', option_id: 4, category_id: 2 }, { kind: 'shape', option_id: 4, category_id: 23 }]);
  assert.deepEqual(await rows('SELECT site_category_id, category_id FROM public.site_category_sources ORDER BY 1'), [{ site_category_id: 19, category_id: 2 }, { site_category_id: 22, category_id: 2 }, { site_category_id: 24, category_id: 2 }]);
  assert.deepEqual(await rows('SELECT id, interest_category_ids, interested_category_ids FROM public.customers ORDER BY id'), [
    { id: 304, interest_category_ids: [7, 12, 2, 3, 24], interested_category_ids: [] },
    { id: 305, interest_category_ids: [2, 1], interested_category_ids: [2, 3] },
    { id: 306, interest_category_ids: [1], interested_category_ids: null }
  ]);
  assert.deepEqual((await rows('SELECT id FROM public.categories WHERE archived_at IS NOT NULL ORDER BY id')).map((r) => r.id), [23, 26, 51, 55]);

  // A line the migration can't place stops it with nothing changed.
  const fresh = new PGlite();
  await fresh.exec(`
    CREATE TABLE public.categories(id integer primary key, archived_at timestamptz);
    CREATE TABLE public.colors(id integer primary key, name text, owner_category_id integer);
    CREATE TABLE public.category_shapes(category_id integer, shape_id integer, primary key (category_id, shape_id));
    CREATE TABLE public.category_shape_sizes(category_id integer, shape_size_id integer, primary key (category_id, shape_size_id));
    CREATE TABLE public.category_colors(category_id integer, color_id integer, primary key (category_id, color_id));
    CREATE TABLE public.order_items(id serial primary key, category_id integer, color_id integer, order_specs jsonb);
    CREATE TABLE public.photos(id serial primary key, category_id integer, sort_order integer);
    CREATE TABLE public.settings(key text primary key, value text);
    CREATE TABLE public.hot_selling_options(kind text, option_id integer, category_id integer, primary key (category_id, kind, option_id));
    CREATE TABLE public.site_category_sources(site_category_id integer, category_id integer, primary key (site_category_id, category_id));
    CREATE TABLE public.customers(id integer primary key, interest_category_ids integer[], interested_category_ids integer[]);
    INSERT INTO public.categories(id) VALUES (2),(3),(55);
    INSERT INTO public.colors VALUES (4,'Emerald Green',null);
    INSERT INTO public.order_items(category_id, color_id) VALUES (55, 4);`);
  await assert.rejects(fresh.exec(sql), /not moved/);
  await fresh.exec('ROLLBACK');
  assert.equal((await fresh.query('SELECT count(*)::int n FROM public.categories WHERE archived_at IS NOT NULL')).rows[0].n, 0);
  console.log('Ruby/Nano types migration: OK');
} finally {
  await db.close();
}

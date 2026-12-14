import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const sql = readFileSync('supabase/migrations/20261214150000_merge_duplicate_ruby_colours.sql', 'utf8');
const db = new PGlite();
const all = async (q) => (await db.query(q)).rows;
try {
  await db.exec(`
    create table colors (id int primary key, name text, ref_photo_url text);
    create table category_colors (category_id int, color_id int references colors on delete cascade, primary key (category_id, color_id));
    create table order_items (id int primary key, color_id bigint references colors on delete set null);
    create table supplier_order_lines (id int, color_id bigint references colors on delete set null);
    create table supplier_rates (id int, color_id bigint references colors on delete set null);
    create table photos (id int, color_id int references colors on delete set null);
    create table category_size_colors (color_id int); create table color_admin_codes (color_id int);
    create table color_palette_items (color_id int); create table color_price_group_members (color_id int);
    create table photo_colors (color_id int); create table hot_selling_options (kind text, option_id int);
    create table site_category_sources (color_ids int[]);
    insert into colors values (281,'Ruby #5','photo'),(413,'Ruby#5',null),(414,'Ruby#3',null),(514,'Ruby #3',null),(513,'Ruby#2',null);
    insert into category_colors values (2,281),(12,281),(2,413),(2,414),(12,514);
    insert into order_items values (1,281),(2,413),(3,414),(4,514),(5,513),(6,null);`);

  // Used somewhere unexpected: nothing changes.
  await db.exec('insert into photo_colors values (413)');
  await assert.rejects(db.exec(sql)); await db.exec('rollback');
  assert.equal((await all('select * from colors')).length, 5);
  assert.equal((await all('select * from order_items where color_id = 413')).length, 1);
  await db.exec('delete from photo_colors');

  for (let run = 0; run < 2; run++) {
    await db.exec(sql);
    assert.deepEqual((await all('select id from colors order by id')).map((r) => r.id), [281, 513, 514]);
    assert.deepEqual((await all('select color_id from order_items order by id')).map((r) => r.color_id === null ? null : Number(r.color_id)), [281, 281, 514, 514, 513, null]);
    assert.deepEqual((await all('select category_id c, color_id k from category_colors order by 1,2')).map((r) => `${r.c}:${r.k}`), ['2:281', '2:514', '12:281', '12:514']);
  }
  console.log('PASS: Ruby twins merged, every order line keeps a colour, repeat-safe, stops on unexpected use.');
} finally { await db.close(); }

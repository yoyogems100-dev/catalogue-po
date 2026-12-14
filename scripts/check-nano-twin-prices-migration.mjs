import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const sql = readFileSync('supabase/migrations/20261214160000_nano_twin_size_prices.sql', 'utf8');
const db = new PGlite();
const all = async (q) => (await db.query(q)).rows;
try {
  await db.exec(`
    create table colors (id int, name text, ref_photo_url text);
    create table shape_sizes (id int primary key, shape_id int, size_mm text);
    create table shape_size_prices (category_id int, shape_id int, shape_size_id int, price_group_id int, price_inr numeric, price_rmb numeric, primary key (category_id, shape_id, shape_size_id, price_group_id));
    ${['category_colors', 'order_items', 'photo_colors', 'photos', 'color_palette_items', 'color_price_group_members', 'supplier_order_lines', 'supplier_rates'].map((t) => `create table ${t} (color_id int);`).join('')}
    insert into colors values (408,'Monalisa White',null),(409,'Monalisa White','photo');
    insert into shape_sizes values (913,1,'3.0'),(24,1,'3.00'),(2003,71,'3x3'),(1490,71,'3.0'),(2085,71,'2x2'),(1147,9,'2.0');
    insert into shape_size_prices values (3,1,913,1,16,1),(3,1,913,2,32,2),(3,71,2003,1,48,3),(3,71,1490,1,99,9),(5,1,913,1,7,7),(3,71,2085,1,5,5);`);
  for (let run = 0; run < 2; run++) {
    await db.exec(sql);
    const rows = (await all('select * from shape_size_prices order by 1,3,4')).map((r) => `${r.category_id}:${r.shape_size_id}:${r.price_group_id}=${Number(r.price_inr)}/${Number(r.price_rmb)}`);
    // Round 3.00 filled; the existing 99 kept; other stones and a size of another shape untouched.
    assert.deepEqual(rows, ['3:24:1=16/1', '3:24:2=32/2', '3:913:1=16/1', '3:913:2=32/2', '3:1490:1=99/9', '3:2003:1=48/3', '3:2085:1=5/5', '5:913:1=7/7']);
    assert.deepEqual((await all('select id from colors')).map((r) => r.id), [409]);
  }
  console.log('PASS: missing twin prices filled, existing prices kept, unused colour removed, repeat-safe.');
} finally { await db.close(); }

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const sql = (f: string) => readFileSync(`supabase/migrations/${f}.sql`, 'utf8');
// The owner's sheet: Round size in mm -> rupees per piece.
const want: Record<string, number> = { '1': 0.16, '1.1': 0.19, '1.2': 0.24, '1.25': 0.25, '1.3': 0.26, '1.4': 0.3, '1.5': 0.33, '1.6': 0.39, '1.7': 0.44, '1.75': 0.48, '1.8': 0.52, '1.9': 0.59, '2': 0.66, '2.1': 0.91, '2.25': 1.1, '2.5': 1.12, '2.75': 1.29, '3': 1.63, '3.25': 2.01, '3.5': 2.29, '3.75': 2.92, '4': 3.46, '4.25': 4.39, '4.5': 5.25, '4.75': 7, '5': 7.95, '5.25': 9.08, '5.5': 9.94, '5.75': 12.22, '6': 12.46, '6.5': 17.69, '7': 17.92, '7.5': 24.09, '8': 27, '9': 37.38, '10': 53.1 };

test('the 36 Ruby #5 GQ prices load once, on both spellings of a size, and nothing else changes', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create table categories(id int primary key, price_currency text not null default 'INR'); insert into categories values (2,'INR'),(3,'RMB'),(39,'INR');
      create table shape_sizes(id serial primary key, shape_id int, size_mm text);
      insert into shape_sizes(shape_id, size_mm) values (1,'1.00'), (1,'1.10'), (1,'1.20'), (1,'1.30'), (1,'1.40'), (1,'1.50'), (1,'1.60'), (1,'1.70'), (1,'1.80'), (1,'1.90'), (1,'2.00'), (1,'2.10'), (1,'2.50'), (1,'3.00'), (1,'3.50'), (1,'4.00'), (1,'4.25'), (1,'4.50'), (1,'4.75'), (1,'5.00'), (1,'5.25'), (1,'5.50'), (1,'5.75'), (1,'6.00'), (1,'6.50'), (1,'7.00'), (1,'7.50'), (1,'8.00'), (1,'9.00'), (1,'10.00'), (1,'10.0'), (1,'2.25'), (1,'3.0'), (1,'2.75'), (1,'1.5'), (1,'1.75'), (1,'2.0'), (1,'3.5'), (1,'1.25'), (1,'1.0'), (1,'3.25'), (1,'3.75'), (1,'3x5'), (1,'2.20'), (1,'12.0'), (2,'2.00');
      create table category_shape_sizes(category_id int, shape_size_id int); insert into category_shape_sizes select 2, id from shape_sizes;
      insert into shape_sizes(shape_id, size_mm) values (1,'4.0');
      create table color_price_groups(id serial primary key, name text unique, sort_order int default 0, is_catch_all boolean default false, category_id int);
      insert into color_price_groups(name, is_catch_all) values ('All other colors', true);
      create table color_price_group_members(group_id int, color_id int, primary key(group_id, color_id));
      create table shape_size_prices(category_id int, shape_id int, shape_size_id int, price_group_id int, price_rmb numeric, price_inr numeric, primary key(category_id, shape_id, shape_size_id, price_group_id));
      create table settings(key text primary key, value text); insert into settings values ('rmb_inr_multiplier','16'),('rmb_price_formulas','{}');
      insert into shape_size_prices values (3,1,1,1,2,32),(39,1,1,1,null,9.5);`);
    await db.exec(sql('20261214190000_rupee_prices_round_up'));
    await db.exec(sql('20261221130000_whole_rupee_prices'));
    const others = async () => (await db.query('select * from shape_size_prices where category_id <> 2 order by category_id')).rows;
    const before = await others();
    const load = sql('20261230110000_ruby_5_gq_prices');
    await db.exec(load);
    // Recalculating the RMB categories must leave these rupee prices alone.
    await db.exec('select public.recompute_rmb_prices()');
    const rows = (await db.query<any>(`select z.size_mm s, p.shape_id, p.price_rmb, p.price_inr::float p from shape_size_prices p join shape_sizes z on z.id = p.shape_size_id where p.category_id = 2`)).rows;
    assert.equal(rows.length, 42);
    for (const r of rows) { assert.equal(r.shape_id, 1); assert.equal(r.price_rmb, null); assert.equal(r.p, want[String(Number(r.s))], r.s); }
    assert.deepEqual([...new Set(rows.map((r) => String(Number(r.s))))].sort(), Object.keys(want).sort());
    assert.deepEqual(await others(), before);
    await assert.rejects(db.exec(load), /already has prices/);
  } finally { await db.close(); }
});

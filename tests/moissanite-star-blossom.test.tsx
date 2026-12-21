import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

test('star and blossom become Moissanite-only shapes with photos and prices', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create table categories(id int primary key, price_currency text); insert into categories values (34,'RMB');
      create table shapes(id serial primary key, name text, icon_key text, ref_photo_url text, sort_order int default 0, owner_category_id int);
      insert into shapes(name, owner_category_id) values ('Star', null), ('Plum Blossom', 45);
      create table shape_sizes(id serial primary key, shape_id int, size_mm text); insert into shape_sizes(shape_id, size_mm) values (1,'6x6');
      create table category_shapes(category_id int, shape_id int, ref_photo_url text, reference_style text default 'vector', primary key(category_id, shape_id));
      create table category_shape_sizes(category_id int, shape_size_id int, primary key(category_id, shape_size_id));
      create table color_price_groups(id serial primary key, name text unique, category_id int); insert into color_price_groups(name, category_id) values ('White (DEF)', 34);
      create table shape_size_prices(category_id int, shape_id int, shape_size_id int, price_group_id int, price_rmb numeric, price_inr numeric, primary key(category_id, shape_id, shape_size_id, price_group_id));
      create table settings(key text primary key, value text);
      insert into settings values ('rmb_inr_multiplier','16'),('rmb_price_formulas','{"34":{"rate":15.5,"profit":50,"carrying":[]}}');`);
    await db.exec(readFileSync('supabase/migrations/20261214190000_rupee_prices_round_up.sql', 'utf8'));
    const sql = readFileSync('supabase/migrations/20261221120000_moissanite_star_blossom.sql', 'utf8');
    await db.exec(sql); await db.exec(sql);
    const rows = (await db.query<any>(`select s.name, z.size_mm size, p.price_inr::float inr, c.ref_photo_url photo, s.owner_category_id own
      from shape_size_prices p join shapes s on s.id=p.shape_id join shape_sizes z on z.id=p.shape_size_id
      join category_shapes c on c.category_id=34 and c.shape_id=s.id join category_shape_sizes l on l.category_id=34 and l.shape_size_id=z.id order by s.id, z.id`)).rows;
    assert.deepEqual(rows.map((r) => `${r.name} ${r.size} ${r.inr} ${r.own}`), ['Four-Point Star 6x6 418.5 34', 'Four-Point Star 7x7 418.5 34', 'Four-Point Star 8x8 418.5 34', 'Four-Petal Plum Blossom 6x6 418.5 34', 'Four-Petal Plum Blossom 8x8 418.5 34']);
    for (const r of rows) assert.ok(existsSync(`public${r.photo}`), r.photo);
    assert.equal((await db.query<any>('select count(*)::int n from shapes')).rows[0].n, 4); // run twice, added once
    assert.equal((await db.query<any>('select count(*)::int n from category_shapes where shape_id in (1,2)')).rows[0].n, 0);
  } finally { await db.close(); }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { customerCells, rupeePrice } from '../lib/price-formula';
import { splitByColour } from '../lib/pdf/split-by-colour';
import type { PriceListData } from '../lib/pdf/PriceListPdfDocument';

const formula = { rate: 15.5, profit: 50, carrying: [] as [number, number][] };
const migration = readFileSync('supabase/migrations/20261221100000_moissanite_rmb_prices.sql', 'utf8');
const sheet = [...migration.matchAll(/\('([^']+)', '(DEF|G)', ([\d.]+), '([^']+)'\)/g)].flatMap((m) => m[4].split(' ').map((size) => ({ shape: m[1], grade: m[2], rmb: Number(m[3]), size })));

test('Moissanite sells at cost x 15.5 + 50%, rounded up', () => {
  assert.equal(rupeePrice(11.9, '5x7', formula, 16), 276.68); // 276.675
  assert.equal(rupeePrice(16.5, '0.8', formula, 16), 383.63);
  assert.equal(rupeePrice(10, '1.7', formula, 16), 232.5);
});

test('a customer’s own calculation starts from the supplier costs', () => {
  const prices = [{ shapeSizeId: 1, groupId: 10, priceRmb: 11.9 }, { shapeSizeId: 2, groupId: 10, priceRmb: null }];
  const sizes = new Map([[1, '5x7'], [2, '6x8']]);
  assert.deepEqual(customerCells(prices, sizes, { ...formula, profit: 30 }, 'exact'), { '1:10': '239.79' });
  assert.deepEqual(customerCells(prices, sizes, { ...formula, profit: 30 }, 'whole'), { '1:10': '240' });
});

test('a long list with one colour per size prints a table per colour', () => {
  const rows = (n: number, id: number) => Array.from({ length: n }, (_, i) => ({ sizeMm: String(i + 1), prices: { 1: id === 1 ? 5 : null, 2: id === 2 ? 7 : null } }));
  const data: PriceListData = { categoryName: 'M', generatedAt: '', logoUrl: null, contactWhatsapp: null, contactLocation: null, groups: [{ id: 1, name: 'White (DEF)' }, { id: 2, name: 'G' }], sections: [{ shapeName: 'Round', rows: [...rows(50, 1), ...rows(40, 2)], image: 'x' }] };
  const split = splitByColour(data);
  assert.deepEqual(split.sections.map((s) => [s.shapeName, s.rows.length, s.rows[0].prices[0], s.image]), [['Round · White (DEF)', 50, 5, 'x'], ['Round · G', 40, 7, 'x']]);
  // Short lists, and lists where a size has two prices, stay one table.
  const short = { ...data, sections: [{ shapeName: 'Round', rows: rows(5, 1) }] };
  assert.equal(splitByColour(short), short);
  const both = { ...data, sections: [{ shapeName: 'Round', rows: rows(90, 1).map((r) => ({ ...r, prices: { 1: 5, 2: 6 } })) }] };
  assert.equal(splitByColour(both), both);
});

test('the price migration loads every sheet price once and touches nothing else', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create table categories(id int primary key, price_currency text default 'INR', price_unit text); insert into categories values (34,'INR',null),(47,'RMB','piece'),(1,'INR',null);
      create table shapes(id serial primary key, name text);
      create table shape_sizes(id serial primary key, shape_id int, size_mm text);
      create table category_shapes(category_id int, shape_id int, primary key(category_id, shape_id));
      create table category_shape_sizes(category_id int, shape_size_id int, pcs_per_ct int, primary key(category_id, shape_size_id));
      create table color_price_groups(id serial primary key, name text unique, sort_order int, category_id int, is_catch_all boolean default false);
      insert into color_price_groups(name, category_id) values ('White (DEF)', 34);
      create table shape_size_prices(category_id int, shape_id int, shape_size_id int, price_group_id int, price_rmb numeric, price_inr numeric, primary key(category_id, shape_id, shape_size_id, price_group_id));
      create table settings(key text primary key, value text);
      insert into settings values ('rmb_inr_multiplier','16'),('rmb_price_formulas','{"47":{"rate":15.5,"profit":20,"carrying":[[4,0.1]]}}');`);
    // A same-named Round belonging to another category must never be used.
    await db.exec(`insert into shapes(name) values ('Round'); insert into category_shapes values (1,1); insert into shape_sizes(shape_id,size_mm) values (1,'1');`);
    for (const name of new Set(sheet.map((r) => r.shape))) await db.query(`with s as (insert into shapes(name) values ($1) returning id) insert into category_shapes select 34, id from s`, [name]);
    for (const r of sheet) if (!(r.shape === 'Cushion Elongated' && r.size === '8x12')) {
      await db.query(`with z as (insert into shape_sizes(shape_id,size_mm) select id,$2 from shapes where name=$1 order by id desc limit 1 returning id) insert into category_shape_sizes select 34, id, 64 from z`, [r.shape, r.size]);
    }
    await db.exec(`insert into shape_size_prices values (47,1,1,1,1,null);`);
    await db.exec(readFileSync('supabase/migrations/20261214190000_rupee_prices_round_up.sql', 'utf8'));
    await db.exec(migration);

    const all = async () => (await db.query<any>(`select s.name shape, z.size_mm size, g.name grp, p.price_rmb::float rmb, p.price_inr::float inr, l.shape_size_id is not null linked, s.id sid
      from shape_size_prices p join shapes s on s.id=p.shape_id join shape_sizes z on z.id=p.shape_size_id join color_price_groups g on g.id=p.price_group_id
      left join category_shape_sizes l on l.category_id=34 and l.shape_size_id=z.id where p.category_id=34`)).rows;
    const rows = await all();
    assert.equal(rows.length, 154);
    for (const want of sheet) {
      const got = rows.filter((r) => r.shape === want.shape && r.size === want.size);
      assert.equal(got.length, 1, `${want.shape} ${want.size}`);
      assert.equal(got[0].rmb, want.rmb);
      assert.equal(got[0].grp, want.grade === 'G' ? 'Moissanite G' : 'White (DEF)');
      assert.equal(got[0].inr, rupeePrice(want.rmb, want.size, formula, 16)); // database and app agree
      assert.ok(got[0].linked);
      assert.notEqual(got[0].sid, 1);
    }
    const one = async (q: string) => (await db.query<any>(q)).rows[0];
    assert.deepEqual(await one('select price_currency c, price_unit u from categories where id=34'), { c: 'RMB', u: 'carat' });
    assert.equal((await one('select count(*)::int n from shape_sizes')).n, 155); // only 8x12 was new
    assert.equal((await one('select price_inr::float p from shape_size_prices where category_id=47')).p, 18.72); // YOTCF keeps its own rule

    // Run again after the owner changes the profit: same rows, their profit kept.
    await db.exec(`update settings set value=jsonb_set(value::jsonb,'{34,profit}','40')::text where key='rmb_price_formulas'`);
    await db.exec(migration);
    const again = await all();
    assert.equal(again.length, 154);
    assert.equal(again.find((r) => r.shape === 'Oval' && r.size === '5x7').inr, 258.23);
  } finally { await db.close(); }
});

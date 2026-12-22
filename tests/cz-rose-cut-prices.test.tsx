import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PGlite } from '@electric-sql/pglite';
import { columnFitsShape } from '../lib/shape-colors';
import { parseShapeGroup, shapeGroupOf, shapeGroupsFor } from '../lib/shape-groups';
import { packStones } from '../lib/pdf/pack-stones';
import PriceListDownloadButton from '../components/admin/PriceListDownloadButton';
(globalThis as any).React = React;

const sql = (f: string) => readFileSync(`supabase/migrations/${f}.sql`, 'utf8');
// Selling prices worked out from the supplier's sheet: (cost x 15.5 + carrying) + 30%, up to the paisa.
const want: Record<string, number[]> = {"6x6": [18.0, 20.01, 24.44, 30.49, 50.64, 54.67, 54.67, 111.09], "8x8": [27.24, 37.31, 41.34, 51.42, 81.64, 91.72, 101.79, 182.39], "10x10": [67.08, 73.13, 79.17, 99.32, 163.8, 183.95, 224.25, 365.3], "12x12": [101.27, 105.3, 115.38, 145.6, 266.5, 306.8, 326.95, 568.75]};

test('Rose Cut is a list of its own in Coloured CZ, with its own price columns', () => {
  assert.deepEqual(shapeGroupsFor(12), ['rose-cut', 'other']);
  assert.equal(shapeGroupOf(12, 21), 'rose-cut');
  assert.equal(shapeGroupOf(12, 1), 'other');
  assert.equal(shapeGroupOf(57, 21), 'fancy');
  assert.equal(parseShapeGroup(12, 'fancy'), null);
  assert.equal(columnFitsShape(12, 21, ['F-06 Sapphire Blue']), true);
  assert.equal(columnFitsShape(12, 1, ['F-06 Sapphire Blue']), false);
  assert.equal(columnFitsShape(12, 21, ['Green', 'White']), false);
  assert.equal(columnFitsShape(34, 21, []), true);
  const html = renderToStaticMarkup(<PriceListDownloadButton categoryId={12} />);
  assert.match(html, /Rose Cut/); assert.match(html, /Other shapes/); assert.doesNotMatch(html, /Fancy shapes/);
});

test('the PDF packs the 36 stones into three rows', () => {
  const g = (name: string, n: number) => ({ name, stones: Array.from({ length: n }, (_, i) => ({ color: `${name}${i}`, image: null })) });
  const rows = packStones([g('White D', 1), g('Regular', 7), g('Light', 7), g('Medium', 5), g('Special', 2), g('Premium', 10), g('Royal Blue', 1), g('Paraiba', 3)]);
  assert.deepEqual(rows.map((r) => r.map((x) => x.name)), [['White D', 'Regular', 'Medium'], ['Light', 'Special', 'Royal Blue', 'Paraiba'], ['Premium']]);
});

test('the 32 supplier prices load once, and no other category changes', async () => {
  const db = new PGlite();
  try {
    const colours = [...sql('20261222100000_cz_rose_cut').matchAll(/\('(F-\d\d [^']+)'/g)].map((m) => m[1]);
    assert.equal(colours.length, 36);
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create table categories(id int primary key, price_currency text not null default 'INR'); insert into categories values (12,'INR'),(47,'RMB'),(1,'INR');
      create table shape_sizes(id serial primary key, shape_id int, size_mm text); insert into shape_sizes(shape_id, size_mm) values (21,'6x6'),(21,'8x8'),(21,'10x10'),(21,'12x12'),(21,'4x4'),(1,'6x6');
      create table category_shape_sizes(category_id int, shape_size_id int); insert into category_shape_sizes select 12, id from shape_sizes where size_mm <> '4x4'; insert into category_shape_sizes values (47,1);
      create table colors(id serial primary key, name text, owner_category_id int); insert into colors(name) values ('Green'), ${colours.map((c) => `('${c}')`).join(',')};
      create table category_colors(category_id int, color_id int); insert into category_colors select 12, id from colors;
      create table color_price_groups(id serial primary key, name text unique, sort_order int default 0, is_catch_all boolean default false, category_id int);
      insert into color_price_groups(name, is_catch_all) values ('All other colors', true);
      create table color_price_group_members(group_id int, color_id int, primary key(group_id, color_id));
      create table shape_size_prices(category_id int, shape_id int, shape_size_id int, price_group_id int, price_rmb numeric, price_inr numeric, primary key(category_id, shape_id, shape_size_id, price_group_id));
      create table settings(key text primary key, value text);
      insert into settings values ('rmb_inr_multiplier','16'),('rmb_price_formulas','{"47":{"rate":15.5,"profit":20,"carrying":[[4,0.1],[5,0.15],[6,0.2],[7,0.4],[8,0.8],[9,1.6],[10,2],[11,2.5],[12,3.5],[13,4.5]]}}');
      insert into shape_size_prices values (47,21,1,1,2,0),(1,21,1,1,null,9.5);`);
    await db.exec(sql('20261214190000_rupee_prices_round_up'));
    await db.exec(sql('20261221130000_whole_rupee_prices'));
    const others = async () => (await db.query('select * from shape_size_prices where category_id <> 12 order by category_id')).rows;
    const before = await others();
    const load = sql('20261222130000_cz_rose_cut_rmb_prices');
    await db.exec(load);
    const rows = (await db.query<any>(`select z.size_mm s, p.shape_id, p.price_inr::float p from shape_size_prices p join shape_sizes z on z.id = p.shape_size_id join color_price_groups g on g.id = p.price_group_id
      where p.category_id = 12 order by z.id, g.sort_order`)).rows;
    assert.equal(rows.length, 32);
    assert.ok(rows.every((r) => r.shape_id === 21));
    for (const s of Object.keys(want)) assert.deepEqual(rows.filter((r) => r.s === s).map((r) => r.p), want[s]);
    assert.deepEqual(await others(), before);
    await assert.rejects(db.exec(load), /already has prices/);
  } finally { await db.close(); }
});

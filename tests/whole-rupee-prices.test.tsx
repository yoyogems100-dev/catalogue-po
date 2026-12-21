import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { parseFormula, rupeePrice, type PriceFormula } from '../lib/price-formula';

const costs = [7.5, 7.8, 8, 9, 10, 11.5, 11.9, 16.5, 17, 18, 19];
const want = [175, 182, 186, 210, 233, 268, 277, 384, 396, 419, 442];
const whole: PriceFormula = { rate: 15.5, profit: 50, carrying: [], whole: true };

test('whole-rupee prices always round up, and the setting is only kept when on', () => {
  assert.deepEqual(costs.map((c) => rupeePrice(c, '5x5', whole, 16)), want);
  assert.equal(rupeePrice(11.9, '5x5', { rate: 15.5, profit: 50, carrying: [] }, 16), 276.68);
  assert.deepEqual(parseFormula({ ...whole }), whole);
  assert.ok(!('whole' in parseFormula({ rate: 1, profit: 0, carrying: [], whole: false })));
});

test('the database rounds Moissanite the same way and leaves other categories alone', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create table categories(id int primary key, price_currency text); insert into categories values (34,'RMB'),(47,'RMB'),(39,'RMB'),(1,'INR');
      create table shape_sizes(id serial primary key, size_mm text); insert into shape_sizes(size_mm) select '5x5' from generate_series(1,${costs.length});
      create table shape_size_prices(category_id int, shape_size_id int, price_rmb numeric, price_inr numeric);
      create table settings(key text primary key, value text);
      insert into settings values ('rmb_inr_multiplier','16'),('rmb_price_formulas','{"34":{"rate":15.5,"profit":50,"carrying":[]},"47":{"rate":15.5,"profit":20,"carrying":[[4,0.1],[5,0.15]]}}');
      insert into shape_size_prices(category_id, shape_size_id, price_rmb) select c, i, (array[${costs}]::numeric[])[i] from unnest(array[34,47,39]) c, generate_series(1,${costs.length}) i;
      insert into shape_size_prices values (1,1,null,12.34);`);
    await db.exec(readFileSync('supabase/migrations/20261214190000_rupee_prices_round_up.sql', 'utf8'));
    const prices = async (c: string) => (await db.query<any>(`select price_inr::float p from shape_size_prices where category_id in (${c}) order by category_id, shape_size_id`)).rows.map((r) => r.p);
    const others = await prices('1,39,47');
    const sql = readFileSync('supabase/migrations/20261221130000_whole_rupee_prices.sql', 'utf8');
    await db.exec(sql); await db.exec(sql);
    assert.deepEqual(await prices('34'), want);
    assert.deepEqual(await prices('1,39,47'), others);
  } finally { await db.close(); }
});

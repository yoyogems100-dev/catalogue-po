import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { rupeePrice } from '../lib/price-formula';

const sql = (f: string) => readFileSync(`supabase/migrations/${f}.sql`, 'utf8');
const fix = sql('20261230100000_moissanite_real_costs');
const formula = { rate: 15.5, profit: 50, carrying: [] as [number, number][], whole: true as const };
const sheet = [...fix.matchAll(/\('([^']+)', '(DEF|G)', ([\d.]+), '([^']+)'\)/g)].flatMap((m) => m[4].split(' ').map((size) => ({ shape: m[1], grade: m[2], rmb: Number(m[3]), size })));

// Moissanite as it is live: rupee pricing, costs overwritten with rupees / 16.
async function liveLike() {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create table categories(id int primary key, price_currency text); insert into categories values (34,'INR'),(47,'RMB');
    create table shapes(id serial primary key, name text);
    create table shape_sizes(id serial primary key, shape_id int, size_mm text);
    create table color_price_groups(id int primary key, name text, category_id int); insert into color_price_groups values (10,'White (DEF)',34),(29,'Moissanite G',34),(28,'YOTCF All colours',47);
    create table shape_size_prices(category_id int, shape_id int, shape_size_id int, price_group_id int, price_rmb numeric, price_inr numeric, primary key(category_id, shape_id, shape_size_id, price_group_id));
    create table settings(key text primary key, value text);
    insert into settings values ('rmb_inr_multiplier','16'),('rmb_price_formulas','{"47":{"rate":15.5,"profit":25,"carrying":[[4,0.1]]}}');`);
  await db.exec(sql('20261214190000_rupee_prices_round_up'));
  await db.exec(sql('20261221130000_whole_rupee_prices'));
  for (const name of new Set(sheet.map((r) => r.shape))) await db.query('insert into shapes(name) values ($1)', [name]);
  for (const r of sheet) {
    const inr = rupeePrice(r.rmb, r.size, formula, 16);
    await db.query(`with s as (select id from shapes where name=$1), z as (insert into shape_sizes(shape_id,size_mm) select id,$2 from s returning id, shape_id)
      insert into shape_size_prices select 34, shape_id, id, $3, $4, $5 from z`, [r.shape, r.size, r.grade === 'G' ? 29 : 10, inr / 16, inr]);
  }
  await db.exec('insert into shape_size_prices values (47,1,1,28,1,19.5)'); // (15.5 + 0.1) x 1.25
  return db;
}

test('the real costs come back and no selling price moves', async () => {
  const db = await liveLike();
  try {
    assert.equal(sheet.length, 159);
    const inr = async () => (await db.query('select category_id, shape_size_id, price_inr::float p from shape_size_prices order by 1,2')).rows;
    const before = await inr();
    await db.exec(fix);
    assert.deepEqual(await inr(), before);
    const rows = (await db.query<any>(`select s.name shape, z.size_mm size, p.price_rmb::float rmb from shape_size_prices p join shapes s on s.id=p.shape_id join shape_sizes z on z.id=p.shape_size_id where category_id=34`)).rows;
    for (const want of sheet) assert.equal(rows.find((r) => r.shape === want.shape && r.size === want.size).rmb, want.rmb);
    await assert.rejects(db.exec(fix), /no longer in rupee pricing/);
  } finally { await db.close(); }
});

test('it stops, changing nothing, if a selling price was edited since', async () => {
  const db = await liveLike();
  try {
    await db.exec('update shape_size_prices set price_inr = price_inr + 1 where category_id = 34 and shape_size_id = 5');
    await assert.rejects(db.exec(fix), /selling price would change/);
    await db.exec('rollback');
    assert.equal((await db.query<any>('select price_currency c from categories where id=34')).rows[0].c, 'INR');
  } finally { await db.close(); }
});

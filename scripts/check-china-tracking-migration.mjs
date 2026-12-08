import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

// Runs the real migration twice against a disposable in-memory database with
// stand-in catalogue/order tables. The live database is not contacted.
const sql = readFileSync(new URL('../supabase/migrations/20261207120000_china_order_tracking.sql', import.meta.url), 'utf8');
const db = new PGlite();
try {
  await db.exec(`
    create role anon; create role authenticated;
    create table public.suppliers (id bigserial primary key, name text not null, deleted_at timestamptz);
    create table public.categories (id bigserial primary key, name text);
    create table public.shapes (id bigserial primary key, name text);
    create table public.shape_sizes (id bigserial primary key, size_mm text);
    create table public.colors (id bigserial primary key, name text);
    create table public.orders (id bigserial primary key);
    create table public.order_items (id bigserial primary key, order_id bigint references public.orders(id), quantity int);
    insert into public.suppliers (name) values ('Existing supplier');
    insert into public.orders default values;
    insert into public.order_items (order_id, quantity) values (1, 500), (1, 200);
  `);
  await db.exec(sql);
  await db.query(`insert into public.suppliers (name, country, tally_name, tally_group, active) values ('Qing Xing', 'China', 'Qing Xing', 'China Sundry Creditors', true)`);
  await db.query(`insert into public.shipments (label, eta) values ('Air Dec #1', '2026-12-20')`);
  await db.query(`insert into public.supplier_orders (supplier_id, ref, shipment_id) values (2, 'QX-1', 1)`);
  await db.query(`insert into public.supplier_order_lines (supplier_order_id, description, quantity) values (1, 'Red CZ Round 2mm', 1000)`);
  await db.query(`insert into public.supplier_order_links (supplier_order_line_id, order_item_id, qty) values (1, 1, 500), (1, 2, null)`);

  await db.exec(sql);
  const count = async (t) => (await db.query(`select count(*)::int n from public.${t}`)).rows[0].n;
  assert.equal(await count('suppliers'), 2, 'a re-run keeps suppliers');
  assert.equal(await count('supplier_order_links'), 2, 'a re-run keeps links');
  assert.equal((await db.query(`select active from public.suppliers where id = 1`)).rows[0].active, true, 'existing suppliers default to active');

  await assert.rejects(db.query(`insert into public.suppliers (name, tally_name) values ('dup', 'Qing Xing')`), 'tally_name is unique');
  await assert.rejects(db.query(`insert into public.supplier_order_links (supplier_order_line_id, order_item_id) values (1, 1)`), 'one link per line pair');
  await assert.rejects(db.query(`insert into public.supplier_orders (status) values ('lost')`), 'status is checked');
  await assert.rejects(db.query(`insert into public.shipments (label, status) values ('x', 'gone')`), 'shipment status is checked');

  for (const t of ['shipments', 'supplier_orders', 'supplier_order_lines', 'supplier_order_links']) {
    assert.equal((await db.query(`select relrowsecurity from pg_class where relname = $1`, [t])).rows[0].relrowsecurity, true, `${t} has RLS`);
    assert.equal((await db.query(`select has_table_privilege('anon', 'public.${t}', 'select') ok`)).rows[0].ok, false, `anon cannot read ${t}`);
  }

  // Deleting a shipment keeps its orders; deleting a customer line removes only its link.
  await db.exec(`delete from public.shipments where id = 1`);
  assert.equal((await db.query(`select shipment_id from public.supplier_orders where id = 1`)).rows[0].shipment_id, null);
  await db.exec(`delete from public.order_items where id = 2`);
  assert.equal(await count('supplier_order_links'), 1);
  await db.exec(`delete from public.supplier_orders where id = 1`);
  assert.equal(await count('supplier_order_lines'), 0, 'lines go with their order');
  console.log('China tracking migration: supplier Tally columns, shipments/orders/lines/links, checks, RLS, anon revoked, repeat-safe, cascades.');
} finally {
  await db.close();
}

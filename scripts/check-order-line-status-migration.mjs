import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

// Runs the line-status migration twice on a minimal order_items table that
// already has the fulfilment columns, then checks the default, the backfill
// of fully sent lines and the allowed values.
const db = new PGlite();
try {
  await db.exec(`CREATE TABLE public.order_items(id serial primary key, order_id int not null, quantity int not null default 0,
      sent_qty integer not null default 0, needs_check boolean not null default false);
    INSERT INTO public.order_items(order_id, quantity, sent_qty) VALUES (1, 100, 0), (1, 100, 40), (1, 100, 100), (1, 0, 0);`);
  const sql = readFileSync('supabase/migrations/20261212170000_order_item_line_status.sql', 'utf8');
  await db.exec(sql);
  await db.exec(sql); // repeat-safe

  const rows = (await db.query(`SELECT id, line_status FROM order_items ORDER BY id`)).rows.map((r) => r.line_status);
  assert.deepEqual(rows, ['placed', 'placed', 'sent', 'placed'], 'only fully sent lines start as sent');
  await db.exec(`INSERT INTO order_items(order_id, quantity) VALUES (2, 5)`);
  assert.equal((await db.query(`SELECT line_status FROM order_items WHERE order_id = 2`)).rows[0].line_status, 'placed', 'new lines start placed');
  await db.exec(`UPDATE order_items SET line_status = 'dispatched' WHERE id = 1`);
  await assert.rejects(db.exec(`UPDATE order_items SET line_status = 'lost' WHERE id = 1`), 'unknown statuses are refused');
  console.log('order_item_line_status migration: ok');
} finally {
  await db.close();
}

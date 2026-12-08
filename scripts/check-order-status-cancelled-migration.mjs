import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const db = new PGlite();
try {
  // Production shape as of 2026-12-08: seven milestones, no 'cancelled'.
  await db.exec(`CREATE TABLE public.orders(
    id bigint primary key,
    status text NOT NULL DEFAULT 'placed',
    CONSTRAINT orders_status_check CHECK (status = ANY (ARRAY['placed'::text, 'confirmed'::text, 'sourcing'::text, 'quality_check'::text, 'packed'::text, 'shipped'::text, 'delivered'::text]))
  );
  INSERT INTO public.orders VALUES (1, 'placed'), (2, 'shipped'), (3, 'quality_check');`);
  await assert.rejects(db.query(`UPDATE public.orders SET status = 'cancelled' WHERE id = 1`));

  const sql = readFileSync('supabase/migrations/20261208090000_order_status_cancelled.sql', 'utf8');
  await db.exec(sql);
  await db.exec(sql);

  assert.deepEqual((await db.query('SELECT id, status FROM public.orders ORDER BY id')).rows,
    [{ id: 1, status: 'placed' }, { id: 2, status: 'shipped' }, { id: 3, status: 'quality_check' }]);
  await db.query(`UPDATE public.orders SET status = 'cancelled' WHERE id IN (1, 2)`);
  for (const s of ['placed', 'confirmed', 'sourcing', 'quality_check', 'packed', 'shipped', 'delivered']) {
    await db.query(`UPDATE public.orders SET status = $1 WHERE id = 3`, [s]);
  }
  await assert.rejects(db.query(`UPDATE public.orders SET status = 'unknown' WHERE id = 3`));
  await assert.rejects(db.query(`UPDATE public.orders SET status = NULL WHERE id = 3`));
  const n = (await db.query(`SELECT count(*)::int AS n FROM pg_constraint WHERE conname = 'orders_status_check'`)).rows[0].n;
  assert.equal(n, 1);
  console.log("PASS: repeatable; existing orders unchanged; 'cancelled' and all seven milestones allowed; other values refused.");
} finally { await db.close(); }

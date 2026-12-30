import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

// Runs the delivery challans migration twice on top of the GST bills one and checks
// its own number series, the shared customers and that site users can't read it.
const db = new PGlite();
try {
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; GRANT USAGE ON SCHEMA public TO anon, authenticated;`);
  await db.exec(readFileSync('supabase/migrations/20261218100000_gst_bills.sql', 'utf8'));
  const sql = readFileSync('supabase/migrations/20261229100000_gst_challans.sql', 'utf8');
  await db.exec(sql);
  await db.exec(sql); // repeat-safe
  await db.exec(`INSERT INTO gst_bill_parties(name) VALUES ('SAMPLE TRADERS')`);
  const add = (table, no, fy = '2026-27') => db.query(
    `INSERT INTO ${table}(fy, invoice_no, bill_date, party_id, buyer, lines, tax_kind, tax_rate, round_off, total)
     VALUES ($1, $2, '2026-12-18', 1, '{"name":"x"}', '[{"qty":1613,"rate":300}]', 'igst', 0.25, 0.25, 485110)`, [fy, no]);
  await add('gst_bills', 39);
  await add('gst_challans', 39); // a bill with the same number doesn't matter
  await assert.rejects(add('gst_challans', 39), /duplicate key/);
  await add('gst_challans', 39, '2027-28');
  await db.exec(`DELETE FROM gst_bill_parties`);
  assert.equal(Number((await db.query(`SELECT count(*) n FROM gst_challans WHERE party_id IS NULL`)).rows[0].n), 2);
  for (const role of ['anon', 'authenticated']) {
    await db.exec(`SET ROLE ${role}`);
    await assert.rejects(db.query(`SELECT * FROM gst_challans`), /permission denied/);
    await db.exec('RESET ROLE');
  }
  console.log('gst challans migration: ok');
} finally {
  await db.close();
}

import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

// Runs the GST bills migration twice and checks the constraints and that
// anonymous / signed-in site users can't read bills, customers or bank details.
const db = new PGlite();
try {
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; GRANT USAGE ON SCHEMA public TO anon, authenticated;`);
  const sql = readFileSync('supabase/migrations/20261218100000_gst_bills.sql', 'utf8');
  await db.exec(sql);
  await db.exec(sql); // repeat-safe
  await db.exec(`INSERT INTO gst_bill_parties(name, gstin) VALUES ('SAMPLE TRADERS', '27AAAAA0000A1Z5')`);
  const bill = (no, fy = '2026-27') => db.query(
    `INSERT INTO gst_bills(fy, invoice_no, bill_date, party_id, buyer, lines, tax_kind, tax_rate, round_off, total)
     VALUES ($1, $2, '2026-12-15', 1, '{"name":"x"}', '[{"qty":5166.3,"rate":6}]', 'igst', 0.25, -0.29, 31075)`, [fy, no]);
  await bill(282);
  await assert.rejects(bill(282), /duplicate key/); // one number per year
  await bill(282, '2027-28');
  await assert.rejects(db.exec(`INSERT INTO gst_bills(fy, invoice_no, bill_date, buyer, lines, tax_kind, tax_rate, total) VALUES ('2026', 1, '2026-12-15', '{}', '[]', 'igst', 0.25, 1)`), /check/);
  await assert.rejects(db.exec(`INSERT INTO gst_bills(fy, invoice_no, bill_date, buyer, lines, tax_kind, tax_rate, total) VALUES ('2026-27', 9, '2026-12-15', '{}', '[]', 'vat', 0.25, 1)`), /check/);
  assert.equal(Number((await db.query(`SELECT tax_rate FROM gst_bills WHERE invoice_no = 282 LIMIT 1`)).rows[0].tax_rate), 0.25);
  // Deleting a customer keeps their bills.
  await db.exec(`DELETE FROM gst_bill_parties`);
  assert.equal(Number((await db.query(`SELECT count(*) n FROM gst_bills WHERE party_id IS NULL`)).rows[0].n), 2);
  await db.exec(`INSERT INTO gst_bill_settings(key, value) VALUES ('seller', '{"bankLines":"secret"}')`);
  for (const role of ['anon', 'authenticated']) {
    await db.exec(`SET ROLE ${role}`);
    for (const t of ['gst_bills', 'gst_bill_parties', 'gst_bill_settings']) await assert.rejects(db.query(`SELECT * FROM ${t}`), /permission denied/);
    await db.exec('RESET ROLE');
  }
  console.log('gst bills migration: ok');
} finally {
  await db.close();
}

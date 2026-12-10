import test from 'node:test';
import assert from 'node:assert/strict';
import { buildIndex } from '../lib/tally/query';
import { bucketOf, duesReport, partyDues, reminderText } from '../lib/tally/dues';
import type { TallyData, TallyParty } from '../lib/tally/types';

// Made-up data only — this repository is public.
const party = (name: string, group: string, closing: number, closingType: 'Dr' | 'Cr' | '' = 'Dr', opening = 0): TallyParty => ({
  name, group, role: '', state: '', address: '', opening, openingType: opening ? 'Dr' : '', closing, closingType,
  purchased: 0, sold: 0, paidNoStock: 0, receivedNoStock: 0, vouchers: 0, lastTxn: ''
});

function data(): TallyData {
  return {
    version: 1,
    meta: { company: 'Test Co', note: '', fileName: '', uploadedAt: '2026-12-01T00:00:00Z', firstDate: '2026-04-01', lastDate: '2026-12-01' },
    parties: [
      party('Asha Test Jewels', 'Sundry Debtors', 70000, 'Dr', 10000), // 0
      party('Paid Up Traders', 'Sundry Debtors', 0, ''), // 1
      party('Old Debt Co', 'Bad Debt', 5000), // 2
      party('Lotus Supplier', 'Sundry Creditors', 9000, 'Cr'), // 3
      party('Cash', 'Cash-in-hand', 0, ''), // 4
      party('Small Owing', 'Sundry Debtors', 30000) // 5
    ],
    items: ['Emerald Round 2.0'],
    sales: [],
    purchases: [],
    returns: [],
    vouchers: [
      // Asha: bills on 1 Jun (50k), 1 Oct (40k), 20 Nov (20k); a GR on 25 Nov; paid 30k by cash on 5 Nov.
      ['2026-06-01', 'Payment', '101', 0, 'Sundry Debtors', 50000, 2, 48000, '', ''],
      ['2026-10-01', 'Payment', '102', 0, 'Sundry Debtors', 40000, 1, 40000, '', ''],
      ['2026-11-20', 'Receipt', '103', 0, 'Sundry Debtors', 20000, 1, 20000, '', ''],
      ['2026-11-25', 'Receipt', '103(gr)', 0, 'Sundry Debtors', 7000, 1, 7000, '', ''],
      ['2026-11-05', 'Receipt', '', 4, 'Cash-in-hand', 30000, 0, 0, 'Asha Test Jewels 30,000', ''],
      ['2026-11-28', 'Receipt', '', 5, 'Sundry Debtors', 1000, 0, 0, 'Bank 1,000', ''],
      // Small Owing: only a bill older than its balance covers.
      ['2026-11-15', 'Payment', '201', 5, 'Sundry Debtors', 30000, 1, 30000, '', ''],
      ['2026-09-01', 'Payment', 'P9', 3, 'Sundry Creditors', 9000, 1, 9000, '', '']
    ],
    stock: [],
    ledgers: []
  };
}

test('dues: buckets by age', () => {
  assert.equal(bucketOf(0), 'b30');
  assert.equal(bucketOf(30), 'b30');
  assert.equal(bucketOf(31), 'b60');
  assert.equal(bucketOf(90), 'b90');
  assert.equal(bucketOf(91), 'b180');
  assert.equal(bucketOf(181), 'old');
});

test('dues: the balance belongs to the newest bills (first in, first out)', () => {
  const ix = buildIndex(data());
  const d = partyDues(ix, 0, '2026-12-01')!;
  assert.equal(d.total, 70000);
  // 20k (20 Nov, 11 days) + 40k (1 Oct, 61 days) + 10k of the 50k bill from 1 Jun (183 days).
  assert.deepEqual(d.bills.map((b) => [b.vno, b.open, b.days]), [['103', 20000, 11], ['102', 40000, 61], ['101', 10000, 183]]);
  assert.equal(d.buckets.b30, 20000);
  assert.equal(d.buckets.b90, 40000);
  assert.equal(d.buckets.old, 10000);
  assert.equal(d.over90, 10000);
  assert.equal(d.oldestDays, 183);
  // The goods return is not a bill; the cash receipt that names them is their last payment.
  assert.ok(!d.bills.some((b) => b.vno.includes('gr')));
  assert.equal(d.lastPaid, '2026-11-05');
  assert.equal(d.lastPaidAmount, 30000);
});

test('dues: a balance bigger than the bills comes from before the books start', () => {
  const t = data();
  t.parties[5].closing = 45000;
  const ix = buildIndex(t);
  const d = partyDues(ix, 5, '2026-12-01')!;
  assert.deepEqual(d.bills.map((b) => [b.open, Boolean(b.opening)]), [[30000, false], [15000, true]]);
  assert.equal(d.bills[1].date, '2026-04-01');
  assert.equal(d.lastPaid, '2026-11-28');
});

test('dues: report lists only customers who owe, and keeps bad debts out of totals', () => {
  const ix = buildIndex(data());
  const r = duesReport(ix, '2026-12-01');
  assert.deepEqual(r.rows.map((x) => ix.data.parties[x.party].name).sort(), ['Asha Test Jewels', 'Old Debt Co', 'Small Owing']);
  assert.equal(r.total, 100000);
  assert.equal(r.badDebt, 5000);
  assert.equal(Object.values(r.buckets).reduce((a, b) => a + b, 0), r.total);
  assert.equal(partyDues(ix, 1, '2026-12-01'), null);
  assert.equal(partyDues(ix, 3, '2026-12-01'), null);
});

test('dues: reminder lists bills oldest first with the total', () => {
  const ix = buildIndex(data());
  const text = reminderText(ix, partyDues(ix, 0, '2026-12-01')!, { asOf: '2026-12-01', contact: '+91 00000 00000' });
  assert.match(text, /^Namaste Asha Test Jewels,/);
  assert.match(text, /₹70,000 is due/);
  const a = text.indexOf('Bill 101'), b = text.indexOf('Bill 102'), c = text.indexOf('Bill 103');
  assert.ok(a > 0 && a < b && b < c);
  assert.match(text, /Bill 101, 1 Jun 2026 – ₹10,000 \(of ₹50,000\)/);
  assert.match(text, /\+91 00000 00000$/);
});

test('dues: a big account gets amounts by age instead of every bill', () => {
  const t = data();
  for (let k = 0; k < 10; k++) t.vouchers.push([`2026-0${(k % 9) + 1}-10`, 'Payment', `30${k}`, 5, 'Sundry Debtors', 10000, 1, 10000, '', '']);
  t.parties[5].closing = 130000;
  const ix = buildIndex(t);
  const d = partyDues(ix, 5, '2026-12-01')!;
  assert.ok(d.bills.length > 8);
  const text = reminderText(ix, d, { asOf: '2026-12-01' });
  assert.match(text, /Pending \(\d+ bills\):/);
  assert.match(text, /More than 180 days old – ₹/);
  assert.doesNotMatch(text, /Bill 300/);
  assert.match(text, /bill-wise statement/);
});

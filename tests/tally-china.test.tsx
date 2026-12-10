import test from 'node:test';
import assert from 'node:assert/strict';
import { buildIndex } from '../lib/tally/query';
import { chinaPrices, isChinaGroup, saleRates, rmbRate, symOf } from '../lib/tally/china';
import { rate, rupees } from '../lib/tally/format';
import { partyDues } from '../lib/tally/dues';
import type { TallyData, TallyParty } from '../lib/tally/types';

// Made-up data only — this repository is public.
const party = (name: string, group: string): TallyParty => ({
  name, group, role: '', state: '', address: '', opening: 0, openingType: '', closing: 0, closingType: '',
  purchased: 0, sold: 0, paidNoStock: 0, receivedNoStock: 0, vouchers: 0, lastTxn: ''
});

function data(): TallyData {
  return {
    version: 1,
    meta: { company: 'Test Co', note: '', fileName: '', uploadedAt: '2026-12-01T00:00:00Z', firstDate: '2026-04-01', lastDate: '2026-12-01' },
    parties: [
      party('Lotus Works', 'China Sundry Creditors'), // 0
      party('Pine Stones', 'China Sundry Creditors'), // 1
      party('Mumbai Supplier', 'India Sundry Creditors'), // 2
      party('Asha Test Jewels', 'Sundry Debtors') // 3
    ],
    items: ['Test Red Os 3*4', 'Test Blue Rd 2.00'],
    sales: [
      ['2026-07-01', 'S1', 3, 0, 1000, 'Pcs', 1.2, 1200, ''],
      ['2026-09-01', 'S2', 3, 0, 500, 'Pcs', 1.3, 650, '']
    ],
    purchases: [
      ['2026-05-01', 'C1', 0, 0, 10000, 'Pcs', 0.07, 700, ''],
      ['2026-08-01', 'C2', 1, 0, 30000, 'Pcs', 0.08, 2400, ''],
      ['2026-06-01', 'C3', 0, 0, 10000, 'Pcs', 0.075, 750, ''],
      ['2026-06-02', 'I1', 2, 0, 1000, 'Pcs', 0.9, 900, ''], // India: rupees, not a China price
      ['2026-06-03', 'I2', 2, 1, 1000, 'Pcs', 0.5, 500, '']
    ],
    returns: [],
    vouchers: [],
    stock: [['Rmb', 'Primary', 'Rmb', 1000, 13500, 1000, 13500, 0, 0, 0, '', 0, 0, 0, '']],
    ledgers: []
  };
}

test('only China supplier lines count, newest first, with range and weighted average', () => {
  const ix = buildIndex(data());
  const m = chinaPrices(ix);
  assert.equal(m.size, 1, 'the India-only item has no China price');
  const c = m.get(0)!;
  assert.deepEqual(c.buys.map((b) => b.bill), ['C2', 'C3', 'C1']);
  assert.equal(c.last.rate, 0.08);
  assert.equal(c.last.party, 1);
  assert.equal(c.min, 0.07);
  assert.equal(c.max, 0.08);
  assert.ok(Math.abs(c.avg - (700 + 750 + 2400) / 50000) < 1e-9);
  assert.deepEqual(c.suppliers.map((s) => [s.party, s.times]), [[1, 1], [0, 2]]);
});

test('rupee estimate uses the Rmb stock book rate; ¥ for China parties only', () => {
  const ix = buildIndex(data());
  assert.equal(rmbRate(ix.data), 13.5);
  assert.equal(symOf(ix, 0), '¥');
  assert.equal(symOf(ix, 2), '₹');
  assert.ok(isChinaGroup('China Sundry Creditors') && !isChinaGroup('Sundry Creditors'));
  assert.deepEqual(saleRates(ix, 0, 'Pcs'), { rate: 1.3, date: '2026-09-01', min: 1.2, max: 1.3, count: 2 });
  const noRmb = { ...data(), stock: [] };
  assert.equal(rmbRate(noRmb), null);
});

test('rates keep enough places for tiny yuan prices', () => {
  assert.equal(rate(0.0077, '¥'), '¥0.0077');
  assert.equal(rate(0.075, '¥'), '¥0.075');
  assert.equal(rate(0.5), '₹0.5');
  assert.equal(rupees(2400, '¥'), '¥2,400');
});

test('a China supplier with a Dr balance gets no dues card', () => {
  const d = data();
  d.parties[0] = { ...d.parties[0], closing: 5000, closingType: 'Dr' };
  assert.equal(partyDues(buildIndex(d), 0, '2026-12-01'), null);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { buildIndex } from '../lib/tally/query';
import { cleanSettings, DEFAULT_SETTINGS, inventory, inventorySummary, lowStockMessage, niceCeil, orderText } from '../lib/tally/inventory';
import type { TallyData, TallyParty, TallyStock } from '../lib/tally/types';

// Made-up data only — this repository is public.
const party = (name: string, group: string): TallyParty => ({
  name, group, role: '', state: '', address: '', opening: 0, openingType: '', closing: 0, closingType: '',
  purchased: 0, sold: 0, paidNoStock: 0, receivedNoStock: 0, vouchers: 0, lastTxn: ''
});
const stock = (name: string, inHand: number): TallyStock => [name, 'Stones', 'Pcs', 0, 0, inHand, inHand * 0.1, 0, 0, 0, '', 0, 0, 0, ''];

function data(): TallyData {
  return {
    version: 1,
    meta: { company: 'Test Co', note: '', fileName: '', uploadedAt: '2026-12-01T00:00:00Z', firstDate: '2026-04-01', lastDate: '2026-12-01' },
    parties: [party('Lotus Works', 'China Sundry Creditors'), party('Local Cutter', 'Sundry Creditors'), party('Asha Test Jewels', 'Sundry Debtors')],
    items: ['Test Red Os 3*4', 'Test Blue Rd 2.00', 'Test Once Only', 'Rmb'],
    // 180-day window ends 2026-12-01: item 0 sells 18,000 in it (100/day), item 1 sells 1,800 (10/day).
    sales: [
      ['2026-08-01', 'S1', 2, 0, 9000, 'Pcs', 1, 9000, ''],
      ['2026-11-01', 'S2', 2, 0, 9000, 'Pcs', 1, 9000, ''],
      ['2026-09-01', 'S3', 2, 1, 900, 'Pcs', 1, 900, ''],
      ['2026-10-01', 'S4', 2, 1, 900, 'Pcs', 1, 900, ''],
      ['2026-10-05', 'S5', 2, 2, 5000, 'Pcs', 1, 5000, '']
    ],
    purchases: [['2026-05-01', 'C1', 0, 0, 50000, 'Pcs', 0.07, 3500, ''], ['2026-05-02', 'I1', 1, 1, 5000, 'Pcs', 0.5, 2500, '']],
    returns: [], vouchers: [],
    stock: [stock('Test Red Os 3*4', 2000), stock('Test Blue Rd 2.00', 1000), stock('Test Once Only', 10), stock('Rmb', 1000)],
    ledgers: []
  };
}

test('niceCeil rounds up to tidy order numbers', () => {
  assert.equal(niceCeil(0), 0);
  assert.equal(niceCeil(7.2), 8);
  assert.equal(niceCeil(1234), 1300);
  assert.equal(niceCeil(6000), 6000);
  assert.equal(niceCeil(56100), 57000);
});

test('suggested minimum follows sales pace and lead time; China items flagged', () => {
  const rows = inventory(buildIndex(data()), DEFAULT_SETTINGS);
  const red = rows.find((r) => r.name === 'Test Red Os 3*4')!;
  const blue = rows.find((r) => r.name === 'Test Blue Rd 2.00')!;
  const once = rows.find((r) => r.name === 'Test Once Only')!;
  assert.ok(!rows.some((r) => r.name === 'Rmb'), 'the Rmb currency item is not stock');
  // 100/day × (45 China days + 15 safety) = 6,000
  assert.equal(red.suggested, 6000);
  assert.equal(red.fromChina, true);
  assert.equal(red.status, 'low');
  assert.equal(red.china?.rate, 0.07);
  // order = 6,000 + 100 × 60 cover − 2,000 in hand
  assert.equal(red.orderQty, 10000);
  // 10/day × (15 India + 15 safety) = 300, and 1,000 in hand is fine
  assert.equal(blue.suggested, 300);
  assert.equal(blue.status, 'ok');
  assert.equal(blue.fromChina, false);
  // one bill is not a sales pace
  assert.equal(once.suggested, 0);
  assert.equal(once.status, 'untracked');
  assert.equal(rows[0].name, 'Test Red Os 3*4', 'most urgent first');
});

test("the owner's own minimum wins; 0 stops watching", () => {
  const ix = buildIndex(data());
  const s = cleanSettings({ mins: { 'TEST BLUE RD 2.00': 5000, 'test red os 3*4': 0 } });
  const rows = inventory(ix, s);
  const blue = rows.find((r) => r.name === 'Test Blue Rd 2.00')!;
  const red = rows.find((r) => r.name === 'Test Red Os 3*4')!;
  assert.equal(blue.min, 5000);
  assert.equal(blue.minSource, 'you');
  assert.equal(blue.status, 'low');
  assert.equal(red.status, 'untracked');
  const sum = inventorySummary(rows);
  assert.equal(sum.china, 0);
  assert.equal(sum.low, 1);
});

test('cleanSettings drops bad values and keeps defaults', () => {
  const s = cleanSettings({ chinaLeadDays: -3, leadDays: 20, safetyDays: 'x', mins: { a: -1, b: 4, c: NaN } });
  assert.equal(s.chinaLeadDays, DEFAULT_SETTINGS.chinaLeadDays);
  assert.equal(s.leadDays, 20);
  assert.equal(s.safetyDays, DEFAULT_SETTINGS.safetyDays);
  assert.deepEqual(s.mins, { b: 4 });
});

test('notification text and supplier order list', () => {
  const rows = inventory(buildIndex(data()), DEFAULT_SETTINGS);
  const low = rows.filter((r) => r.status === 'low' || r.status === 'out');
  assert.equal(lowStockMessage(low), '1 product went below minimum stock (1 to order from China): Test Red Os 3*4');
  assert.equal(orderText(low, 'Lotus Works'), 'Order for Lotus Works\n1. Test Red Os 3*4 — 10,000 Pcs');
});

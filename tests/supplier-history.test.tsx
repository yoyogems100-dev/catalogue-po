import test from 'node:test';
import assert from 'node:assert/strict';
import { purchaseHistory, matchingItems } from '../lib/suppliers/purchase-history';
import { categoryForTallyItem } from '../lib/suppliers/tally-groups';
import type { TallyData } from '../lib/tally/types';

const data = {
  parties: [{ name: 'Shu' }, { name: 'Qing Xing' }],
  items: ['Ruby Pota Os 3*4', 'Green Neno Rd 3.50', 'Mystery Lot'],
  stock: [['Ruby Pota Os 3*4', 'Red Two Side Polish'], ['Green Neno Rd 3.50', 'Green Neno'], ['Mystery Lot', 'Parcel']],
  purchases: [
    ['2026-05-01', '1', 0, 0, 100, 'pcs', 0.5, 50, ''],
    ['2026-09-03', '2', 0, 0, 100, 'pcs', 0.5, 50, ''],
    ['2026-08-10', '3', 1, 1, 100, 'pcs', 0.5, 50, ''],
    ['2026-08-11', '4', 1, 2, 1, 'lot', 5, 5, ''],
  ],
} as unknown as TallyData;

test('a supplier\'s Tally purchases give its items and categories, with no prices', () => {
  const h = purchaseHistory(data);
  const shu = h.get('shu')!;
  assert.deepEqual(shu.items, [{ item: 'Ruby Pota Os 3*4', times: 2, last: '2026-09-03' }]);
  assert.deepEqual([...shu.categories], [51], 'a "Pota" item is Ruby Pota');
  const qx = h.get('qing xing')!;
  assert.deepEqual([...qx.categories], [3], 'Green Neno is Nano; an unmapped group adds nothing');
  assert.ok(!JSON.stringify([...h.values()].map((x) => x.items)).includes('0.5'), 'no rates');
});

test('searching an item finds it however the size is written', () => {
  const items = purchaseHistory(data).get('shu')!.items;
  assert.equal(matchingItems(items, 'ruby pota 3x4').length, 1);
  assert.equal(matchingItems(items, 'POTA 3 * 4').length, 1);
  assert.equal(matchingItems(items, 'pota 4x6').length, 0);
  assert.equal(matchingItems(items, '').length, 0);
});

test('only clear stock groups map to a category', () => {
  assert.equal(categoryForTallyItem('Wsq 6*6 3A', '3A Shapes'), 35);
  assert.equal(categoryForTallyItem('Something', 'Colour Shape'), null);
  assert.equal(categoryForTallyItem('Moissanite 1ct', 'Parcel'), 34);
});

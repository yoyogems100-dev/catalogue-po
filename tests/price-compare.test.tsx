import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compareLists, increaseLabel } from '@/lib/price-compare';

const base = [11, 14, 19, 27, 38, 52, 74, 101];
const list = (id: number, factors: number[]) => ({ id, entries: factors.flatMap((f, c) => base.map((b, s) => ({ s, g: 40 + c, p: Math.ceil(b * (c + 1) * f - 1e-9) }))) });
const cols = [40, 41, 42];

test('lists are measured against the lowest one, column by column, through the rounding up', () => {
  const r = compareLists([list(0, [1.25, 1.25, 1]), list(1, [1, 1, 1]), list(9, [1, 1, 1]), list(4, [1.6, 1.6, 1.25])], cols)!;
  assert.deepEqual(r.base, [1, 9]);
  assert.deepEqual(r.increase[0], [25, 25, 0]);
  assert.deepEqual(r.increase[4], [60, 60, 25]);
  assert.deepEqual(r.increase[1], [0, 0, 0]);
  assert.equal(increaseLabel(r.increase[0], ['A', 'B', 'C']), 'A, B +25%');
  assert.equal(increaseLabel(r.increase[4], ['A', 'B', 'C']), 'A, B +60% · C +25%');
});

test('nothing to compare with one list; a column the base lacks is left out', () => {
  assert.equal(compareLists([list(0, [1, 1, 1])], cols), null);
  const r = compareLists([list(0, [1, 1]), list(2, [2, 2, 2])], cols)!;
  assert.deepEqual(r.increase[2], [100, 100, null]);
});

test('the price list PDFs never carry the comparison', () => {
  for (const f of ['lib/pdf/GSeriesPriceListDocument.tsx', 'lib/g-series-pdf.ts', 'app/api/admin/pricing/pdf/route.ts', 'components/admin/PriceListDownloadButton.tsx']) {
    assert.doesNotMatch(readFileSync(f, 'utf8'), /price-compare|compareLists|increaseLabel/, f);
  }
});

test('putting another customer on a list never renames the list that was open', () => {
  for (const f of ['app/api/admin/pricing/grid/route.ts', 'app/api/admin/pricing/customer/route.ts']) {
    const put = readFileSync(f, 'utf8').split('export async function PUT')[1].split('export async function DELETE')[0];
    assert.match(put, /saveCustomerPrices\(categoryId, \{ customerName: name/, f);
    assert.doesNotMatch(put, /target_list_id/, f);
  }
});

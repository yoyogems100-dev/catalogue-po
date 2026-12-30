import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { landedCost, listProfit, lowestProfit, profitOn, rupeePrice, type PriceFormula } from '@/lib/price-formula';

const formula: PriceFormula = { rate: 15.5, profit: 30, carrying: [[6, 0.2], [8, 0.8], [10, 2], [12, 3.5]], whole: true };
const costs: Record<string, number[]> = {
  '6x6': [0.88, 0.98, 1.2, 1.5, 2.5, 2.7, 2.7, 5.5], '8x8': [1.3, 1.8, 2, 2.5, 4, 4.5, 5, 9],
  '10x10': [3.2, 3.5, 3.8, 4.8, 8, 9, 11, 18], '12x12': [4.8, 5, 5.5, 7, 13, 15, 16, 28]
};
const pairs = (profit: number) => Object.entries(costs).flatMap(([size, list]) => list.map((rmb) => ({
  price: rupeePrice(rmb, size, { ...formula, profit }, 16), cost: landedCost(rmb, size, formula, 16)
})));

test('a customer list says the profit it was made with, not the category default', () => {
  assert.deepEqual(listProfit(pairs(30), 30), { percent: 30, rounding: 'whole', exact: true });
  assert.deepEqual(listProfit(pairs(50), 30), { percent: 50, rounding: 'whole', exact: true });
  // Prices as saved for a customer: White D 6x6 and Paraiba 12x12.
  assert.equal(pairs(50)[0].price, 21);
  assert.equal(pairs(50)[31].price, 657);
});

test('a couple of hand-typed prices keep the percent; a mixed list shows the overall one', () => {
  const few = pairs(50); few[3].price += 5; few[9].price -= 2;
  assert.equal(listProfit(few, 30)?.percent, 50);
  const mixed = [{ price: 110, cost: 100 }, { price: 170, cost: 100 }, { price: 123, cost: 100 }];
  assert.deepEqual(listProfit(mixed, 30), { percent: 34.3, rounding: null, exact: false });
  assert.equal(listProfit([{ price: 80, cost: 100 }, { price: 71, cost: 100 }], 30)?.percent, -24.5);
  assert.equal(listProfit([{ price: 0, cost: 10 }], 30), null);
});

test('the menu shows the least any price in the list makes', () => {
  assert.equal(lowestProfit(pairs(30)), 30);
  assert.equal(lowestProfit(pairs(50)), 50);
  assert.equal(lowestProfit([{ price: 150, cost: 100 }, { price: 129.9, cost: 100 }, { price: 9, cost: 0 }]), 29);
  assert.equal(lowestProfit([{ price: 0, cost: 10 }]), null);
});

test('profit on one price, and cost without a formula', () => {
  const p = profitOn(21, landedCost(0.88, '6x6', formula, 16))!;
  assert.equal(p.rupees.toFixed(2), '7.16');
  assert.equal(Math.round(p.percent), 52);
  assert.equal(landedCost(2, '6x6', null, 16), 32);
  assert.equal(profitOn(5, 0), null);
});

test('nothing that makes the price list PDF knows the profit', () => {
  for (const f of ['lib/pdf/PriceListPdfDocument.tsx', 'lib/price-list-data.ts', 'app/api/admin/pricing/pdf/route.ts', 'components/admin/PriceListDownloadButton.tsx']) {
    assert.doesNotMatch(readFileSync(f, 'utf8'), /price-formula|lowestProfit|listProfit|landedCost/, f);
  }
});

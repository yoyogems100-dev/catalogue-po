import test from 'node:test';
import assert from 'node:assert/strict';
import { carryingCost, longestSide, parseFormula, parseFormulas, rupeePrice, type PriceFormula } from '../lib/price-formula';

const yotcf: PriceFormula = { rate: 15.5, profit: 20, carrying: [[4, 0.1], [5, 0.15], [20, 15], [25, 20]] };

test('the owner’s example: 15x20 oval at ¥17', () => {
  assert.equal(rupeePrice(17, '15x20', yotcf, 16), 334.2); // ((17 x 15.5) + 15) x 1.20
});

test('carrying cost goes by the longest side', () => {
  assert.equal(longestSide('7x3x2'), 7);
  assert.equal(longestSide('4.50'), 4.5);
  assert.equal(carryingCost('3.00', yotcf.carrying), 0.1);
  assert.equal(carryingCost('2.5x3.5', yotcf.carrying), 0.1);
  assert.equal(carryingCost('3.5x4.5', yotcf.carrying), 0.15);
  assert.equal(carryingCost('4.00', yotcf.carrying), 0.1);
  assert.equal(carryingCost('4.25', yotcf.carrying), 0.15);
  assert.equal(carryingCost('20x30', yotcf.carrying), 20);
  assert.equal(carryingCost('20x30', []), 0);
});

test('rupee prices round up to 2 decimals', () => {
  assert.equal(rupeePrice(0.046, '1.50', yotcf, 16), 0.98); // ((0.046 x 15.5) + 0.1) x 1.20 = 0.9756
  assert.equal(rupeePrice(0.3, '3.50', yotcf, 16), 5.7); // exact: no extra paisa
});

test('without a formula the shared multiplier is used', () => {
  assert.equal(rupeePrice(2.85, '10x10', null, 16), 45.6);
});

test('typed formulas are checked and sorted', () => {
  assert.deepEqual(parseFormula({ rate: '15.5', profit: '20', carrying: [['5', '0.15'], ['4', '0.1']] }), { rate: 15.5, profit: 20, carrying: [[4, 0.1], [5, 0.15]] });
  for (const bad of [{ rate: '', profit: 20 }, { rate: 15.5, profit: '' }, { rate: 1, profit: 1, carrying: [['4', '']] }, { rate: 1, profit: 1, carrying: [[4, 1], [4, 2]] }]) assert.ok('error' in parseFormula(bad));
  assert.deepEqual(parseFormulas('not json'), {});
  assert.deepEqual(Object.keys(parseFormulas('{"47":{"rate":15.5,"profit":20,"carrying":[]},"3":{"rate":0}}')), ['47']);
});

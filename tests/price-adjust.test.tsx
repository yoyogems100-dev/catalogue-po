import test from 'node:test';
import assert from 'node:assert/strict';
import { adjustColumns, adjustPrice, parsePercent, parseRounding, roundMatrixUp, roundPriceUp } from '../lib/price-adjust';

test('25% up on the G-Series A, B and C prices', () => {
  assert.equal(adjustPrice(17, 25), 21.25);
  assert.equal(adjustPrice(19, 25), 23.75);
  assert.equal(adjustPrice(141, 25), 176.25);
  assert.equal(adjustPrice(100, -10), 90);
});

test('rounding only ever goes up', () => {
  assert.equal(roundPriceUp(21.25, 'whole'), 22);
  assert.equal(roundPriceUp(21.25, 'half'), 21.5);
  assert.equal(roundPriceUp(23.75, 'half'), 24);
  assert.equal(roundPriceUp(21.01, 'whole'), 22);
  assert.equal(roundPriceUp(21.25, 'tenth'), 21.3);
  assert.equal(roundPriceUp(23.75, 'tenth'), 23.8);
  assert.equal(roundPriceUp(21.2, 'tenth'), 21.2, 'one decimal already');
  assert.equal(roundPriceUp(0.75, 'tenth'), 0.8);
  assert.equal(roundPriceUp(0.105, 'exact'), 0.11);
  assert.equal(parseRounding('tenth'), 'tenth');
  assert.equal(roundPriceUp(22, 'whole'), 22, 'a round price stays');
  assert.equal(roundPriceUp(21.5, 'half'), 21.5);
  assert.equal(roundPriceUp(0.1 + 0.2, 'exact'), 0.3);
  assert.equal(roundPriceUp(17 * 1.1, 'half'), 19, '18.7 → 19');
  assert.equal(adjustPrice(17, 25, 'whole'), 22);
  assert.equal(adjustPrice(17, 25, 'half'), 21.5);
  assert.deepEqual(roundMatrixUp([[21.25, null], [28.75, 41]], 'whole'), [[22, null], [29, 41]]);
  assert.equal(parseRounding('whole'), 'whole');
  assert.equal(parseRounding('down'), 'exact');
});

test('percent typed by the admin', () => {
  assert.equal(parsePercent('25'), 25);
  assert.equal(parsePercent(' 25 % '), 25);
  assert.equal(parsePercent('-10'), -10);
  assert.equal(parsePercent('+12.5'), 12.5);
  for (const bad of ['', '0', 'abc', '-100', '5000', '1e2']) assert.equal(parsePercent(bad), null, bad);
});

test('only the chosen columns change; empty and junk cells stay', () => {
  const cells = [['17', '19', '23', '41'], ['', '20', 'x', '60']];
  assert.deepEqual(adjustColumns(cells, [0, 1, 2], 25), [['21.25', '23.75', '28.75', '41'], ['', '25', 'x', '60']]);
  assert.deepEqual(adjustColumns(cells, [0], 25, 'whole')[0][0], '22');
  assert.deepEqual(cells[0], ['17', '19', '23', '41'], 'input not mutated');
});

test('rounding alone (no percent) rounds the chosen columns up', () => {
  assert.deepEqual(adjustColumns([['21.3', '23.8', '28.8', '41'], ['22', '', '30.1', '61']], [0, 1, 2], 0, 'whole'), [['22', '24', '29', '41'], ['22', '', '31', '61']]);
});

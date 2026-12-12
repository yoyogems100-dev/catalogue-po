import test from 'node:test';
import assert from 'node:assert/strict';
import { adjustColumns, adjustPrice, parsePercent } from '../lib/price-adjust';

test('25% up on the G-Series A, B and C prices', () => {
  assert.equal(adjustPrice(17, 25), 21.25);
  assert.equal(adjustPrice(19, 25), 23.75);
  assert.equal(adjustPrice(141, 25), 176.25);
  assert.equal(adjustPrice(17, 25, 'whole'), 21);
  assert.equal(adjustPrice(100, -10), 90);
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
  assert.deepEqual(cells[0], ['17', '19', '23', '41'], 'input not mutated');
});

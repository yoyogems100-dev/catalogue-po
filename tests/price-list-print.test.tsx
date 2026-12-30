import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeTwinSizes } from '../lib/pdf/merge-twin-sizes';
import { familyWidths } from '../lib/pdf/g-series-widths';

const row = (sizeMm: string, a: number | null, b: number | null = null) => ({ sizeMm, prices: { 1: a, 2: b } });

test('a size saved under two spellings prints once, in the clearer spelling', () => {
  assert.deepEqual(mergeTwinSizes([row('1.00', 1), row('1.0', 1), row('1.5', 2), row('1.50', 2)]).map((r) => r.sizeMm), ['1.00', '1.50']);
  assert.deepEqual(mergeTwinSizes([row('3.0', 1, 4), row('3x3', 1, 4), row('4x4', 2)]).map((r) => r.sizeMm), ['3x3', '4x4']);
});

test('twins with different prices both print, and different sizes never merge', () => {
  assert.equal(mergeTwinSizes([row('1.5', 1), row('1.50', 2)]).length, 2);
  assert.equal(mergeTwinSizes([row('1.5', 1, 2), row('1.50', 1)]).length, 2);
  assert.equal(mergeTwinSizes([row('3x5', 1), row('5x3', 1), row('3', 1), row('7x3x2', 1)]).length, 4);
  // Tapered baguettes at one price, told apart only by the third measurement.
  assert.equal(mergeTwinSizes([row('3x2x1', 1), row('3x2x1.25', 1), row('3x2x1.5', 1)]).length, 3);
});

test('a Crushed Ice size column is wide enough for the names over it', () => {
  const fam = (...names: string[]) => ({ shapes: names.map((name) => ({ name })) });
  const [three, four] = familyWidths([fam('Octagon', 'Oval', 'Pear'), fam('Heart', 'Cushion', 'Round', 'SQ-Octo')], 551);
  assert.ok(four > 105 && four > three && three >= 70);
  const many = familyWidths(Array.from({ length: 5 }, () => fam('Octagon', 'Cushion', 'Round')), 551);
  assert.ok(many.reduce((a, b) => a + b, 0) <= 551 * 0.42 + 0.01);
});

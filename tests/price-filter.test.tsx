import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareSizes, colourMatches, normalizeCode, normalizeSize, searchTokens, sizeMatches } from '../lib/price-filter';

test('price search: sizes typed any way match', () => {
  assert.equal(normalizeSize('6*8'), '6x8');
  assert.equal(normalizeSize('6 × 8 mm'), '6x8');
  assert.equal(normalizeSize('1.50'), '1.5');
  assert.ok(sizeMatches('6x8', '6*8'));
  assert.ok(sizeMatches('6x8', '6'));
  assert.ok(!sizeMatches('16x20', '6'));
  assert.ok(sizeMatches('1.50', '1.5'));
});

test('price search: colour codes and names', () => {
  assert.equal(normalizeCode('g47'), 'G-47');
  assert.equal(normalizeCode('G-5'), 'G-05');
  assert.equal(normalizeCode('mint'), null);
  const tokens = searchTokens('g47, G-5 mint');
  assert.ok(colourMatches({ code: 'G-47', name: 'Mars Stone' }, tokens));
  assert.ok(colourMatches({ code: 'G-05', name: 'Morganite Orange' }, tokens));
  assert.ok(colourMatches({ code: 'G-79', name: 'Mint Green' }, tokens));
  assert.ok(!colourMatches({ code: 'G-50', name: 'Rhodolite' }, tokens));
});

test('price search: sizes sort by number', () => {
  assert.deepEqual(['1.5', '1.10', '1.0', '1.25', '2.5', '2.10'].sort(compareSizes), ['1.0', '1.10', '1.25', '1.5', '2.10', '2.5']);
  assert.deepEqual(['6x8', '10x12', '6x6', '5x7'].sort(compareSizes), ['5x7', '6x6', '6x8', '10x12']);
});

test('price columns: category name dropped from labels', async () => {
  const { withoutCategoryPrefix } = await import('../lib/price-columns');
  assert.equal(withoutCategoryPrefix('Nano 142# Sea Blue', 'Nano'), '142# Sea Blue');
  assert.equal(withoutCategoryPrefix('G-Series A · White D', 'Crushed Ice Cut'), 'G-Series A · White D');
  assert.equal(withoutCategoryPrefix('Nanoish', 'Nano'), 'Nanoish');
});

test('price currency: RMB to rupees and print format', async () => {
  const { rmbToInr, formatPrice, parseMultiplier } = await import('../lib/price-currency');
  assert.equal(rmbToInr(0.011, 16), 0.18);
  assert.equal(rmbToInr(2.85, 16), 45.6);
  assert.equal(formatPrice(0.0023, false, 'RMB'), '0.0023');
  assert.equal(formatPrice(0.8556), '0.86');
  assert.equal(formatPrice(334.2, true), '334.20');
  assert.equal(formatPrice(1.1, true), '1.10');
  assert.equal(parseMultiplier(' 16 '), 16);
  assert.equal(parseMultiplier('0'), null);
});

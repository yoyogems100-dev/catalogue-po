import test from 'node:test';
import assert from 'node:assert/strict';
import { cellKey, pricedParts } from '../lib/priced-cells';

const sizes = [{ id: 4, shapeId: 1 }, { id: 5, shapeId: 1 }, { id: 90, shapeId: 2 }];

test('only shapes, sizes and columns holding a price are kept, per shape', () => {
  const r = pricedParts([cellKey(4, 38), cellKey(90, 12)], sizes);
  assert.deepEqual([...r.sizeIds], [4, 90]);
  assert.deepEqual([...r.shapeIds], [1, 2]);
  assert.deepEqual([...r.columnsByShape.get(1)!], [38]);
  assert.deepEqual([...r.columnsByShape.get(2)!], [12]);
});

test('a price on a size no longer in the category is ignored', () => {
  assert.equal(pricedParts(['777:38'], sizes).shapeIds.size, 0);
  assert.equal(pricedParts([], sizes).sizeIds.size, 0);
});

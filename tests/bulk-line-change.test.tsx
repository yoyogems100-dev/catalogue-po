import assert from 'node:assert/strict';
import { test } from 'node:test';
import { orderCategoryColors } from '../lib/category-color-order';
import { applyBulkChange, bulkChoices, type BulkOptions, type BulkTarget } from '../lib/bulk-line-change';

test('a colour owned by another category sorts after the shared colours', () => {
  const rows = [
    { id: 532, owner_category_id: 15 }, // Glass Stones' Pink, sort 8
    { id: 12, owner_category_id: null },
    { id: 8, owner_category_id: null },
    { id: 900, owner_category_id: 37 }
  ];
  assert.deepEqual(orderCategoryColors(rows, 37).map((r) => r.id), [900, 12, 8, 532]);
  assert.deepEqual(orderCategoryColors(rows, null).map((r) => r.id), [12, 8, 532, 900]);
});

const opts: Record<number, BulkOptions> = {
  1: {
    shapes: [{ id: 10, name: 'Round' }, { id: 11, name: 'Oval' }],
    colors: [{ id: 100, name: 'Red', hex: null }, { id: 101, name: 'Blue', hex: null }],
    sizes: [{ id: 1, shapeId: 10, sizeMm: '3' }, { id: 2, shapeId: 10, sizeMm: '4' }, { id: 3, shapeId: 11, sizeMm: '4' }, { id: 4, shapeId: 11, sizeMm: '6x4' }]
  },
  2: {
    shapes: [{ id: 10, name: 'Round' }],
    colors: [{ id: 100, name: 'Red', hex: null }],
    sizes: [{ id: 5, shapeId: 10, sizeMm: '3.0' }]
  }
};
const of = (c: number) => opts[c];
const line = (id: number, categoryId: number, shapeId: number, sizeId: number, extra: Partial<BulkTarget> = {}): BulkTarget =>
  ({ id, categoryId, shapeId, sizeId, colorId: 100, fixedPick: false, fixedColor: false, fixedQty: false, ...extra });
const mm = (sizeId: number | null, c: number) => opts[c].sizes.find((s) => s.id === sizeId)?.sizeMm ?? null;

test('choices are what every category has', () => {
  const c = bulkChoices([line(1, 1, 10, 1), line(2, 2, 10, 5)], of);
  assert.deepEqual(c.shapes.map((s) => s.id), [10]);
  assert.deepEqual(c.colors.map((s) => s.id), [100]);
  assert.deepEqual(c.sizes, ['3', '4']);
  assert.equal(c.mixedCategories, true);
});

test('colour, quantity and size apply to each line, skipping what does not fit', () => {
  const r = applyBulkChange([line(1, 1, 10, 1), line(2, 2, 10, 5), line(3, 1, 10, 1, { fixedQty: true })], { qty: 500, sizeMm: '4', colorId: 100 }, of, mm);
  assert.deepEqual(r[0], { id: 1, qty: 500, sizeId: 2, colorId: 100, skipped: [] });
  assert.deepEqual(r[1], { id: 2, qty: 500, colorId: 100, skipped: ['size 4'] });
  assert.deepEqual(r[2].skipped, ['quantity (strips/carats)']);
});

test('a new shape keeps the same size when the shape has it, else asks for one', () => {
  const [kept, cleared] = applyBulkChange([line(1, 1, 10, 2), line(2, 1, 10, 1)], { shapeId: 11 }, of, mm);
  assert.deepEqual(kept, { id: 1, shapeId: 11, sizeId: 3, skipped: [] });
  assert.deepEqual(cleared, { id: 2, shapeId: 11, sizeId: null, skipped: [] });
});

test('special lines keep their pick', () => {
  const [r] = applyBulkChange([line(1, 1, 10, 1, { fixedPick: true })], { colorId: 101, qty: 5 }, of, mm);
  assert.equal(r.colorId, undefined);
  assert.equal(r.qty, 5);
});

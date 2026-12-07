import test from 'node:test';
import assert from 'node:assert/strict';
import { validLineQuantity } from '../lib/order-specs';
import { orderQtyText } from '../lib/quantity-field';

// Admin can leave a line's quantity for later (owner, 2026-12-07): saved as 0.
test('a quantity of 0 is allowed only when the team leaves it for later', () => {
  assert.equal(validLineQuantity(null, 0), false);
  assert.equal(validLineQuantity(null, 0, true), true);
  assert.equal(validLineQuantity(null, 500, true), true);
  assert.equal(validLineQuantity(null, -1, true), false);
  assert.equal(validLineQuantity(null, 1.5, true), false);
  assert.equal(orderQtyText(0), 'Qty to confirm');
  assert.equal(orderQtyText(1200, 'lines'), '1,200 lines');
});

test('admin lines may skip the category and the quantity; buyers still give a quantity', async () => {
  process.env.NEXT_PUBLIC_SUPABASE_URL ||= 'https://example.supabase.co';
  process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'synthetic-test-key';
  const { validateOrderSpecs } = await import('../lib/validate-order-specs');
  const rows: any = {
    shape_sizes: [{ id: 10, shape_id: 2 }],
    colors: [{ id: 4 }],
    category_shape_sizes: [{ category_id: 1, shape_size_id: 10 }],
    category_shapes: [{ category_id: 1, shape_id: 2 }],
    category_colors: [{ category_id: 1, color_id: 4 }],
    category_size_colors: []
  };
  const database = { from(name: string) { let data = rows[name] || []; const q: any = { select() { return q; }, eq(k: string, v: any) { data = data.filter((r: any) => r[k] === v); return q; }, limit(n: number) { data = data.slice(0, n); return q; }, maybeSingle() { return Promise.resolve({ data: data[0] || null, error: null }); }, then(resolve: any) { return Promise.resolve({ data, error: null }).then(resolve); } }; return q; } };
  const noCategory = { categoryId: 0, shapeId: 2, sizeId: 10, colorId: 4, qty: 0 };
  assert.equal((await validateOrderSpecs([noCategory], database, { allowQtyLater: true })).length, 1);
  await assert.rejects(validateOrderSpecs([noCategory], database), /whole quantities/);
  await assert.rejects(validateOrderSpecs([{ ...noCategory, sizeId: null }], database, { allowQtyLater: true }));
  const inCategory = { categoryId: 1, shapeId: 2, sizeId: 10, colorId: 4, qty: 0 };
  assert.equal((await validateOrderSpecs([inCategory], database, { allowQtyLater: true })).length, 1);
  await assert.rejects(validateOrderSpecs([inCategory], database));
});

test('without a category, picks narrow each other and the category list', async () => {
  const { colorsBySizeRow, categoriesForPicks } = await import('../lib/any-category-facets');
  const { sizeGroupsOf, facetAvailability } = await import('../lib/faceted-picker');
  // Ruby: Round 3mm (row 1) in red (7). CZ: Round 3mm + Oval 4x6 (row 2) in white (8).
  const categories = [{ id: 2, shapeIds: [1], colorIds: [7], sizeIds: [1] }, { id: 5, shapeIds: [1, 2], colorIds: [8], sizeIds: [1, 2] }];
  const groups = sizeGroupsOf([{ id: 1, shapeId: 1, sizeMm: '3' }, { id: 2, shapeId: 2, sizeMm: '4x6' }]);
  const allowed = colorsBySizeRow(categories);
  const red = facetAvailability([1, 2], [7, 8], groups, allowed, { shapeIds: [], sizeIdxs: [], colorIds: [7] });
  assert.deepEqual([...red.shapeIds], [1]); // no red Oval
  assert.deepEqual(categoriesForPicks(categories, groups, { shapeIds: [], colorIds: [7], sizeIdxs: [] }), [2]);
  assert.deepEqual(categoriesForPicks(categories, groups, { shapeIds: [1], colorIds: [], sizeIdxs: [] }), [2, 5]);
  assert.deepEqual(categoriesForPicks(categories, groups, { shapeIds: [2], colorIds: [7], sizeIdxs: [] }), []);
});

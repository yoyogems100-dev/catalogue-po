import test from 'node:test';
import assert from 'node:assert/strict';
import { colorFitsShape, ownColorsBySize } from '../lib/shape-colors';
import { facetAvailability, sizeGroupsOf } from '../lib/faceted-picker';
process.env.NEXT_PUBLIC_SUPABASE_URL ||= 'http://127.0.0.1:9';
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'x';

const sizes = [{ id: 240, shapeId: 21, sizeMm: '6x6' }, { id: 7, shapeId: 6, sizeMm: '6x6' }];
const colors = [{ id: 1, name: 'White' }, { id: 253, name: 'Green' }, { id: 901, name: 'F-14 Green' }, { id: 902, name: 'F-23 White D' }];

test('CZ Rose Cut offers only its F-colours, and they go with no other CZ shape', () => {
  const pick = (shapeIds: number[], colorIds: number[] = []) =>
    facetAvailability([21, 6], colors.map((c) => c.id), sizeGroupsOf(sizes), ownColorsBySize(12, sizes, colors), { shapeIds, sizeIdxs: [], colorIds });
  assert.deepEqual([...pick([21]).colorIds], [901, 902]);
  assert.deepEqual([...pick([6]).colorIds], [1, 253]);
  assert.deepEqual([...pick([], [901]).shapeIds], [21]);
  assert.equal(pick([]).colorIds.size, 4);
});

test('other categories, YOTCF rose cut included, are left alone', () => {
  assert.equal(ownColorsBySize(47, sizes, colors), null);
  assert.equal(colorFitsShape(47, 21, 'YOTCF-01'), true);
  assert.equal(colorFitsShape(12, 21, 'YOTCF-01'), false);
});

test('an order for the wrong pair is refused', async () => {
  const { validateOrderSpecs } = await import('../lib/validate-order-specs');
  const rows: Record<string, any[]> = {
    category_shapes: [{ category_id: 12, shape_id: 21 }, { category_id: 12, shape_id: 6 }],
    category_shape_sizes: sizes.map((s) => ({ category_id: 12, shape_size_id: s.id })),
    category_colors: colors.map((c) => ({ category_id: 12, color_id: c.id })),
    shape_sizes: sizes.map((s) => ({ id: s.id, shape_id: s.shapeId })), colors
  };
  const database = { from(name: string) { let data = rows[name] || []; const q: any = { select: () => q, eq(k: string, v: any) { data = data.filter((r) => r[k] === v); return q; }, limit: () => q, maybeSingle: () => Promise.resolve({ data: data[0] || null, error: null }), then: (r: any) => Promise.resolve({ data, error: null }).then(r) }; return q; } };
  const line = { categoryId: 12, shapeId: 21, sizeId: 240, colorId: 901, qty: 10 };
  assert.equal((await validateOrderSpecs([line], database)).length, 1);
  assert.equal((await validateOrderSpecs([{ ...line, shapeId: 6, sizeId: 7, colorId: 1 }], database)).length, 1);
  await assert.rejects(validateOrderSpecs([{ ...line, colorId: 1 }], database), /not offered in the chosen color/);
  await assert.rejects(validateOrderSpecs([{ ...line, shapeId: 6, sizeId: 7 }], database), /not offered in the chosen color/);
});

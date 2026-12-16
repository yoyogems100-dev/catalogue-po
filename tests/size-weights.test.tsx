import test from 'node:test';
import assert from 'node:assert/strict';
import { normalWeight, weightList, weightText } from '../lib/size-weights';
import { optionSpec, specText, specKey, withoutWeight } from '../lib/order-specs';

test('weights are cleaned, sorted and de-duplicated', () => {
  assert.equal(normalWeight('4.200'), '4.2');
  assert.equal(normalWeight('8.00 gm'), '8');
  assert.equal(normalWeight(13.8), '13.8');
  assert.equal(normalWeight('0'), null);
  assert.equal(normalWeight('abc'), null);
  assert.deepEqual(weightList(['8.45', 6.3, '7.56', '8.0', '8', 'x']), ['6.3', '7.56', '8', '8.45']);
  assert.deepEqual(weightList(null), []);
  assert.equal(weightText('8.45'), '8.45 gm / 1000 pcs');
});

test('a weight rides on the line spec and shows in its text', () => {
  const spec = optionSpec(null, null, '7.56');
  assert.deepEqual(spec, { kind: 'grade', weight: '7.56' });
  assert.equal(specText(spec), '7.56 gm / 1000 pcs');
  assert.equal(specText(optionSpec('HHW heavier', 'TSP', '4.2')), 'TSP · Quality HHW heavier · 4.2 gm / 1000 pcs');
  assert.notEqual(specKey(optionSpec(null, null, '4.2')), specKey(optionSpec(null, null, '4.8')), 'two weights stay two lines');
  assert.equal(optionSpec(null, null, null), undefined);
});

test('moving a line to another size drops only its weight', () => {
  assert.equal(withoutWeight(optionSpec(null, null, '4.2')), undefined);
  assert.deepEqual(withoutWeight(optionSpec('5A', null, '4.2')), { kind: 'grade', grade: '5A' });
  const grade = optionSpec('5A');
  assert.equal(withoutWeight(grade), grade);
});

test('a weight is accepted only from the size\'s own list', async () => {
  process.env.NEXT_PUBLIC_SUPABASE_URL ||= 'https://example.supabase.co'; process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'synthetic-test-key';
  const { validateOrderSpecs } = await import('../lib/validate-order-specs');
  const rows: any = {
    settings: [],
    shape_sizes: [{ id: 6, shape_id: 1 }, { id: 7, shape_id: 1 }],
    category_shape_sizes: [{ category_id: 60, shape_size_id: 6, weight_options: [6.3, 7.56, 8.0, 8.45] }, { category_id: 60, shape_size_id: 7, weight_options: null }],
    category_shapes: [{ category_id: 60, shape_id: 1 }],
    category_colors: [{ category_id: 60, color_id: 1 }]
  };
  const database = { from(name: string) { let data = rows[name] || []; const q: any = { select() { return q; }, eq(k: string, v: any) { data = data.filter((r: any) => r[k] === v); return q; }, in(k: string, v: any[]) { data = data.filter((r: any) => v.includes(r[k])); return q; }, limit(n: number) { data = data.slice(0, n); return q; }, maybeSingle() { return Promise.resolve({ data: data[0] || null, error: null }); }, then(resolve: any) { return Promise.resolve({ data, error: null }).then(resolve); } }; return q; } };
  const line: any = { categoryId: 60, shapeId: 1, sizeId: 6, colorId: 1, qty: 1000, orderSpecs: { kind: 'grade', weight: '8.00' } };
  assert.deepEqual((await validateOrderSpecs([line], database))[0].orderSpecs, { kind: 'grade', weight: '8' });
  await assert.rejects(validateOrderSpecs([{ ...line, orderSpecs: { kind: 'grade', weight: '9' } }], database), /weight is not offered/);
  await assert.rejects(validateOrderSpecs([{ ...line, sizeId: 7 }], database), /weight is not offered/);
  // No weight is fine: the team confirms it.
  assert.equal((await validateOrderSpecs([{ ...line, orderSpecs: undefined }], database))[0].orderSpecs, undefined);
});

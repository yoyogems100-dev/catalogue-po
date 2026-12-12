import test from 'node:test';
import assert from 'node:assert/strict';
import { isFiltered, lineFilterChoices, matchesLineFilter, NO_LINE_FILTER, type FilterLine } from '../lib/line-filter';
import { cleanDraftPayload } from '../lib/order-draft-payload';

const line = (p: Partial<FilterLine>): FilterLine => ({ categoryId: 1, categoryName: 'CZ', shapeId: 10, shapeName: 'Round', sizeMm: '2', colorId: 100, colorName: 'White', supplierId: null, ...p });
const lines = [
  line({}),
  line({ sizeMm: '3', supplierId: 7 }),
  line({ shapeId: 11, shapeName: 'Oval', sizeMm: '4x6', colorId: 101, colorName: 'Red' }),
  line({ categoryId: 2, categoryName: 'Glass', colorId: 101, colorName: 'Red', supplierId: 7 })
];

test('filters narrow lines by every field, including unassigned supplier', () => {
  assert.equal(isFiltered(NO_LINE_FILTER), false);
  assert.equal(lines.filter((l) => matchesLineFilter(l, { ...NO_LINE_FILTER, color: [101] })).length, 2);
  assert.equal(lines.filter((l) => matchesLineFilter(l, { ...NO_LINE_FILTER, color: [101], category: [1] })).length, 1);
  assert.equal(lines.filter((l) => matchesLineFilter(l, { ...NO_LINE_FILTER, supplier: ['none'] })).length, 2);
  assert.equal(lines.filter((l) => matchesLineFilter(l, { ...NO_LINE_FILTER, supplier: [7], size: ['3'] })).length, 1);
});

test('several values in one filter widen it; across filters they narrow', () => {
  assert.equal(lines.filter((l) => matchesLineFilter(l, { ...NO_LINE_FILTER, color: [100, 101] })).length, 4);
  assert.equal(lines.filter((l) => matchesLineFilter(l, { ...NO_LINE_FILTER, supplier: [7, 'none'] })).length, 4);
  assert.equal(lines.filter((l) => matchesLineFilter(l, { ...NO_LINE_FILTER, supplier: [7], color: [100, 101] })).length, 2);
  assert.equal(lines.filter((l) => matchesLineFilter(l, { ...NO_LINE_FILTER, size: ['2', '3'], category: [1] })).length, 2);
});

test('each list only offers values left by the other filters, with counts', () => {
  const c = lineFilterChoices(lines, { ...NO_LINE_FILTER, category: [1] });
  // Category list ignores its own pick, so Glass can still be chosen.
  assert.deepEqual(c.category.map((o) => o.label), ['CZ', 'Glass']);
  assert.deepEqual(c.shape.map((o) => [o.label, o.count]), [['Oval', 1], ['Round', 2]]);
  assert.deepEqual(c.size.map((o) => o.value), ['2', '3', '4x6']);
  assert.deepEqual(c.supplier, [{ value: 7, count: 1 }]);
  assert.equal(c.noSupplier, 2);
});

test('status and flag filters narrow lines too', () => {
  const withStatus = [line({ lineStatus: 'placed', needsCheck: false }), line({ lineStatus: 'dispatched', needsCheck: true }), line({ lineStatus: 'sent', needsCheck: false }), line({ lineStatus: 'dispatched', needsCheck: false })];
  assert.equal(withStatus.filter((l) => matchesLineFilter(l, { ...NO_LINE_FILTER, status: ['dispatched'] })).length, 2);
  assert.equal(withStatus.filter((l) => matchesLineFilter(l, { ...NO_LINE_FILTER, status: ['placed', 'sent'] })).length, 2);
  assert.equal(withStatus.filter((l) => matchesLineFilter(l, { ...NO_LINE_FILTER, flag: ['flagged'] })).length, 1);
  const c = lineFilterChoices(withStatus, NO_LINE_FILTER);
  assert.deepEqual(c.status.map((s) => [s.value, s.count]), [['placed', 1], ['dispatched', 2], ['sent', 1]]);
  assert.deepEqual(c.flag.map((s) => [s.value, s.count]), [['flagged', 1], ['unflagged', 3]]);
});

test('a draft keeps each line supplier and drops junk', () => {
  const r = cleanDraftPayload({ cart: [{ id: 'a', categoryId: 1, shapeId: 1, sizeId: 1, colorId: 1, qty: 5, supplierId: 9 }, { id: 'b', supplierId: 'x' }] });
  assert.ok('payload' in r);
  assert.equal(r.payload.cart[0].supplierId, 9);
  assert.equal(r.payload.cart[1].supplierId, undefined);
});

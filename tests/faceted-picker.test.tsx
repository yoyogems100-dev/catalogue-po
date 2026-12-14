import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allowedColorsOf, facetAvailability, pickedSizeRows, sizeGroupsOf, stoneChoices, stoneDefaults } from '../lib/faceted-picker';
import { referencePhotos } from '../lib/order-reference-photos';

// Round 5, 7 · Heart 6x6 · Cushion 6x6, 8x8 (6x6 and 6 are one size: lib/size-label)
const ROUND = 1, HEART = 2, CUSHION = 3;
const rows = [
  { id: 11, shapeId: ROUND, sizeMm: '5' },
  { id: 12, shapeId: ROUND, sizeMm: '7' },
  { id: 21, shapeId: HEART, sizeMm: '6x6' },
  { id: 31, shapeId: CUSHION, sizeMm: '6 x 6 mm' },
  { id: 32, shapeId: CUSHION, sizeMm: '8x8' }
];
const groups = sizeGroupsOf(rows);
const shapes = [ROUND, HEART, CUSHION];
const idx = (label: string) => groups.findIndex((g) => g.key === label);
const none = { shapeIds: [] as number[], sizeIdxs: [] as number[], colorIds: [] as number[] };

test('nothing picked offers everything; sizes are merged by millimetre and sorted', () => {
  assert.deepEqual(groups.map((g) => g.key), ['5', '6', '7', '8']);
  const a = facetAvailability(shapes, [7], groups, null, none);
  assert.equal(a.shapeIds.size, 3);
  assert.equal(a.sizeIdxs.size, 4);
});

test('a size picked first narrows the shapes to those cut in it', () => {
  const a = facetAvailability(shapes, [7], groups, null, { ...none, sizeIdxs: [idx('6')] });
  assert.deepEqual([...a.shapeIds].sort(), [HEART, CUSHION]);
  assert.deepEqual(pickedSizeRows(groups, [idx('6')], []).map((r) => r.id).sort(), [21, 31]);
});

test('a shape picked first narrows the sizes, and several shapes need a shared size', () => {
  const one = facetAvailability(shapes, [7], groups, null, { ...none, shapeIds: [CUSHION] });
  assert.deepEqual([...one.sizeIdxs].map((i) => groups[i].key).sort(), ['6', '8']);
  const two = facetAvailability(shapes, [7], groups, null, { ...none, shapeIds: [CUSHION, HEART] });
  assert.deepEqual([...two.sizeIdxs].map((i) => groups[i].key), ['6']);
});

test('a material picked first narrows shapes and sizes, and they narrow materials', () => {
  const TIGER = 100, AMETHYST = 101;
  // Tiger eye: Round 7 and Cushion 8x8. Amethyst: Round 5 only.
  const allowed = allowedColorsOf([[12, TIGER], [32, TIGER], [11, AMETHYST]]);
  const byMaterial = facetAvailability(shapes, [TIGER, AMETHYST], groups, allowed, { ...none, colorIds: [TIGER] });
  assert.deepEqual([...byMaterial.shapeIds].sort(), [ROUND, CUSHION]);
  assert.deepEqual([...byMaterial.sizeIdxs].map((i) => groups[i].key).sort(), ['7', '8']);
  const byShape = facetAvailability(shapes, [TIGER, AMETHYST], groups, allowed, { ...none, shapeIds: [CUSHION] });
  assert.deepEqual([...byShape.colorIds], [TIGER]);
  const bySize = facetAvailability(shapes, [TIGER, AMETHYST], groups, allowed, { ...none, sizeIdxs: [idx('5')] });
  assert.deepEqual([...bySize.colorIds], [AMETHYST]);
});

test('a size picked before any shape still brings its photos first', () => {
  const photos = [
    { id: 1, url: 'a', shapeIds: [ROUND], colorIds: [], sizeIds: [] },
    { id: 2, url: 'b', shapeIds: [HEART], colorIds: [7], sizeIds: [21] }
  ];
  const bySize = referencePhotos(photos, { shapeIds: [], colorIds: [], sizeIds: pickedSizeRows(groups, [idx('6')], []).map((r) => r.id) });
  assert.deepEqual(bySize.photos.map((p) => p.id), [2, 1]);
});

test('a round 6 and a square-sided 6x6 are one size in the list', () => {
  const g = sizeGroupsOf([{ id: 1, shapeId: ROUND, sizeMm: '6.00' }, { id: 2, shapeId: CUSHION, sizeMm: '6x6' }, { id: 3, shapeId: CUSHION, sizeMm: '6.0' }]);
  assert.equal(g.length, 1);
  assert.deepEqual(g[0].rows.map((r) => r.id), [1, 2, 3]);
});

test('stone first: a picked stone brings its own shape and size', () => {
  // Oval 10x12 (1) and 9x11 (2), Cushion Elongated 8x10 (3), Oval 8x10 (4)
  const groups = sizeGroupsOf([
    { id: 1, shapeId: 66, sizeMm: '10x12' }, { id: 2, shapeId: 66, sizeMm: '9x11' },
    { id: 3, shapeId: 49, sizeMm: '8x10' }, { id: 4, shapeId: 66, sizeMm: '8x10' }
  ]);
  const [RUBY, BLUE, YELLOW, NONE] = [515, 517, 521, 999];
  const allowed = allowedColorsOf([[1, RUBY], [3, BLUE], [2, YELLOW], [1, YELLOW]]);
  const mm = (idxs: number[]) => idxs.map((i) => groups[i].sizeMm);

  const ruby = stoneDefaults(groups, allowed, [RUBY]);
  assert.deepEqual([ruby.shapeIds, mm(ruby.sizeIdxs)], [[66], ['10x12']]);
  const both = stoneDefaults(groups, allowed, [RUBY, BLUE]);
  assert.deepEqual([both.shapeIds, mm(both.sizeIdxs)], [[66, 49], ['10x12', '8x10']]);
  assert.deepEqual(stoneDefaults(groups, allowed, []), { shapeIds: [], sizeIdxs: [] });
  assert.deepEqual(stoneDefaults(groups, allowed, [NONE]), { shapeIds: [], sizeIdxs: [] });

  // A stone held in two sizes starts on the first and offers both.
  assert.deepEqual(mm(stoneDefaults(groups, allowed, [YELLOW]).sizeIdxs), ['9x11']);
  assert.deepEqual(mm(stoneChoices(groups, allowed, [YELLOW], [66]).sizeIdxs), ['9x11', '10x12']);
});

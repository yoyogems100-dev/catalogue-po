import test from 'node:test';
import assert from 'node:assert/strict';
import type { CatalogueMap } from '../lib/catalogue-map';
import { isReady, normalizeLine, parsePastedList, resolveAll, type ResolveContext } from '../lib/paste-order';
import { tableGroups, tableHasError, tableLines } from '../lib/size-table';

// A small catalogue shaped like the live one: Nano, Coloured CZ (and a second
// CZ stone that also has Yellow), Ruby Corundum with 5A / 7A, Rainbow.
const OVAL_PEAR = ['4x6', '5x7', '6x8', '7x9', '8x10', '9x11', '10x14'];
let nextSize = 100;
const sizes: CatalogueMap['sizes'] = [];
const sizeIds = (shapeId: number, list: string[]) => list.map((sizeMm) => {
  const found = sizes.find((s) => s.shapeId === shapeId && s.sizeMm === sizeMm);
  if (found) return found.id;
  sizes.push({ id: nextSize, shapeId, sizeMm });
  return nextSize++;
});
const PEAR = 1, OVAL = 2, OCTAGON = 3, ROUND_CHECKER = 4, ROUND = 5, SQ_PRINCESS = 6;
const pearSizes = sizeIds(PEAR, OVAL_PEAR), ovalSizes = sizeIds(OVAL, OVAL_PEAR);
const octSizes = sizeIds(OCTAGON, ['4x6', '5x7', '6x8', '7x9', '8x10', '10x12']);
const checkerSizes = sizeIds(ROUND_CHECKER, ['3', '4', '5']);
const roundSizes = sizeIds(ROUND, ['1.1', '1.2', '2.1', '3']);
const sqPrincessSizes = sizeIds(SQ_PRINCESS, ['2.5', '3.0', '3.5']);

const map: CatalogueMap = {
  materials: [],
  categories: [
    { id: 3, name: 'Nano', slug: 'nano', colorIds: [114, 20], shapeIds: [PEAR, OVAL, ROUND], sizeIds: [...pearSizes, ...ovalSizes, ...roundSizes] },
    { id: 12, name: 'Coloured CZ Stones', slug: 'cz', colorIds: [30, 31, 32, 7, 41], shapeIds: [PEAR, OVAL, OCTAGON, ROUND_CHECKER, SQ_PRINCESS], sizeIds: [...pearSizes, ...ovalSizes, ...octSizes, ...checkerSizes, ...sqPrincessSizes] },
    { id: 38, name: 'Heighted CZ Stones', slug: 'hcz', colorIds: [30], shapeIds: [PEAR], sizeIds: pearSizes },
    { id: 2, name: 'Ruby Corundum', slug: 'ruby', colorIds: [5, 6, 7], shapeIds: [PEAR, OVAL], sizeIds: [...pearSizes, ...ovalSizes] },
    { id: 29, name: 'Rainbow Corundum', slug: 'rainbow', colorIds: [40], shapeIds: [PEAR], sizeIds: pearSizes },
  ],
  shapes: [
    { id: PEAR, name: 'Pear', refPhotoUrl: null }, { id: OVAL, name: 'Oval', refPhotoUrl: null },
    { id: OCTAGON, name: 'Octagon', refPhotoUrl: null }, { id: ROUND_CHECKER, name: 'Round Checker', refPhotoUrl: null },
    { id: ROUND, name: 'Round', refPhotoUrl: null }, { id: SQ_PRINCESS, name: 'SQ-Princess', refPhotoUrl: null },
  ],
  sizes,
  colors: [
    { id: 114, name: 'Blue Nano #114', hex: null, refPhotoUrl: null, familyId: 10 },
    { id: 20, name: 'Green Nano', hex: null, refPhotoUrl: null, familyId: 9 },
    { id: 30, name: 'Yellow', hex: null, refPhotoUrl: null, familyId: 7 },
    { id: 31, name: 'Pink', hex: null, refPhotoUrl: null, familyId: 5 },
    { id: 32, name: 'White', hex: null, refPhotoUrl: null, familyId: 1 },
    { id: 5, name: 'Ruby #5', hex: null, refPhotoUrl: null, familyId: 4 },
    { id: 6, name: 'Ruby Red', hex: null, refPhotoUrl: null, familyId: 4 },
    { id: 7, name: 'Ruby #3', hex: null, refPhotoUrl: null, familyId: 4 },
    { id: 41, name: 'G-White', hex: null, refPhotoUrl: null, familyId: 1 },
    { id: 40, name: 'Default', hex: null, refPhotoUrl: null, familyId: null },
  ],
};
const ctx: ResolveContext = {
  qualities: (categoryId) => (categoryId === 2 ? ['5A', '7A'] : []),
  ownPage: (categoryId) => categoryId === 29,
};
const sizeOf = (id: number | null) => sizes.find((s) => s.id === id)?.sizeMm;
const read = (text: string, picks = {}) => {
  const { rows, ignored } = parsePastedList(text, map);
  return { rows, ignored, resolved: resolveAll(rows, picks, map, ctx) };
};

test('numbers are tidied the way buyers write them', () => {
  assert.equal(normalizeLine('4 X 6 - 1,000 pcs'), '4x6 - 1000pcs');
  assert.equal(normalizeLine('2.5 X 1.5 X 1.25 = 10,000'), '2.5x1.5x1.25 = 10000');
  assert.equal(normalizeLine('5 mm 2k'), '5mm 2000pcs');
  assert.equal(normalizeLine('8 x 10mm 1,00,000'), '8x10mm 100000');
});

test('a WhatsApp list: the heading line carries down, a new shape keeps the colour', () => {
  const { rows, resolved } = read('Blue Nano #114 Pear\n4 X 6 1000\n5x7 - 2,000 pcs\n\nOval\n4x6 1000\n10 x 14 250');
  assert.equal(rows.length, 4);
  assert.ok(resolved.every(isReady), JSON.stringify(resolved.map((r) => r.missing)));
  assert.deepEqual(resolved.map((r) => [r.categoryId, r.colorId, r.shapeId, sizeOf(r.sizeId), r.qty]), [
    [3, 114, PEAR, '4x6', 1000], [3, 114, PEAR, '5x7', 2000], [3, 114, OVAL, '4x6', 1000], [3, 114, OVAL, '10x14', 250],
  ]);
});

test("rows copied from the team's order sheet: columns, blank cells carried down, remarks kept", () => {
  const sheet = [
    'SR.NO\tORDER DATE\tNAME\tITEM\tSHAPE\tSIZE\tQUANTITY\tREMARK',
    '1\t\tDiscovery Jewels\tBlue Nano #114\tPear\t4 X 6 \t1000\t',
    '\t\t\t\t\t5 X 7 \t2000\t',
    '\t\t\t\t\t\t\t',
    '\t\t\tYellow CZ\tOval\t4 X 6\t600\t',
    '\t\t\t\tOcto\t5 X 7\t175\tRadiant-Cut Required',
    '\t\t\t\t\t6 X 8\t150\t',
    'RUBY#5\t3 X 4\t3000\tRuby#5\tPear\t5 X 7\t650\tFor Hand Setting',
  ].join('\n');
  const { rows, resolved, ignored } = read(sheet);
  assert.equal(rows.length, 6);
  assert.deepEqual(resolved.map((r) => [r.categoryId, r.colorId, r.shapeId, sizeOf(r.sizeId), r.qty]), [
    [3, 114, PEAR, '4x6', 1000], [3, 114, PEAR, '5x7', 2000],
    [12, 30, OVAL, '4x6', 600], [12, 30, OCTAGON, '5x7', 175], [12, 30, OCTAGON, '6x8', 150],
    [2, 5, PEAR, '5x7', 650],
  ]);
  // The customer's name in the NAME column is not a note; the remark is, for its block.
  assert.equal(rows[0].hints.note, '');
  assert.equal(rows[3].hints.note, 'Radiant-Cut Required');
  assert.equal(rows[4].hints.note, 'Radiant-Cut Required');
  assert.equal(rows[5].hints.note, 'For Hand Setting');
  // The block typed beside the table (no shape) is reported, not dropped.
  assert.equal(ignored.length, 1);
  assert.match(ignored[0], /3 X 4/);
  // Ruby offers qualities but none is said: the line still goes in, without one.
  assert.deepEqual(resolved[5].missing, []);
  assert.equal(resolved[5].grade, null);
  assert.deepEqual(resolved[5].gradeChoices, ['5A', '7A']);
});

test('"Yellow CZ" alone could be two stones: it asks, and a choice carries to the rows below', () => {
  const text = 'Yellow CZ Pear\n4x6 500\n5x7 500';
  const first = read(text);
  assert.deepEqual(first.resolved[0].missing, ['stone']);
  assert.deepEqual(first.resolved[0].categoryChoices.sort(), [12, 38]);
  const second = read(text, { [first.rows[0].key]: { categoryId: 12 } });
  assert.ok(second.resolved.every(isReady));
  assert.ok(second.resolved.every((r) => r.categoryId === 12));
});

test('a size the shape is not cut in says so, with the nearest sizes', () => {
  const { resolved } = read('Yellow Coloured CZ Octagon 9x11 100');
  assert.deepEqual(resolved[0].missing, ['size']);
  assert.match(resolved[0].problem || '', /No 9x11 mm — nearest/);
});

test('quality on the line, word order, shape spellings and 2k', () => {
  const { resolved } = read('Ruby #5 Pear 5A\n6x8 500\nWhite checker round 4mm 2k\npink cz octo 7 X 9 100');
  assert.deepEqual([resolved[0].grade, resolved[0].qty, sizeOf(resolved[0].sizeId)], ['5A', 500, '6x8']);
  assert.deepEqual([resolved[1].categoryId, resolved[1].shapeId, sizeOf(resolved[1].sizeId), resolved[1].qty], [12, ROUND_CHECKER, '4', 2000]);
  assert.deepEqual([resolved[2].colorId, resolved[2].shapeId, sizeOf(resolved[2].sizeId)], [31, OCTAGON, '7x9']);
  assert.ok(resolved.every(isReady));
});

test('a plain-words line under a block becomes its note; a missing quantity is asked for', () => {
  const { rows, resolved } = read('Pink CZ Octo\n5x7 175\n6x8 150\nfor hand setting\nWhite CZ Pear 4x6');
  assert.equal(rows[0].hints.note, 'for hand setting');
  assert.equal(rows[1].hints.note, 'for hand setting');
  assert.equal(rows[2].hints.note, '');
  assert.deepEqual(resolved[2].missing, ['quantity']);
});

test('melee sizes written as decimals; a stone ordered on its own page is flagged', () => {
  const { resolved } = read('green nano round 1.10 15000\n1.20mm 15000\nrainbow corundum pear 4x6 100');
  assert.deepEqual(resolved.slice(0, 2).map((r) => [sizeOf(r.sizeId), r.qty]), [['1.1', 15000], ['1.2', 15000]]);
  assert.equal(resolved[2].ownPage, true);
  assert.equal(isReady(resolved[2]), false);
});

test('size table: every size of the picked shapes, filled rows become lines', () => {
  const rows = [
    { id: 1, shape_id: 9, size_mm: '5x7' }, { id: 2, shape_id: 9, size_mm: '4x6' },
    { id: 3, shape_id: 8, size_mm: '3' }, { id: 4, shape_id: 9, size_mm: '10x14' },
  ];
  const groups = tableGroups([9, 8], rows, (s) => s.id !== 3);
  assert.deepEqual(groups.map((g) => [g.shapeId, g.sizes.map((s) => s.size_mm)]), [[9, ['4x6', '5x7', '10x14']]]);
  const lines = tableLines(groups, { 1: '2000', 2: '', 4: '0', 3: '50' });
  assert.deepEqual(lines.map((l) => [l.size.size_mm, l.qty]), [['5x7', 2000]]);
  assert.equal(tableHasError(groups, { 2: '1.5' }), true);
  assert.equal(tableHasError(groups, { 3: 'x' }), false); // a hidden size doesn't block
});


test('line notes: tidied, capped, and kept in the comment when the column is missing', async () => {
  const { cleanLineNote, commentWithLineNotes, insertOrderItems } = await import('../lib/line-note');
  assert.equal(cleanLineNote('  Radiant   cut \n required '), 'Radiant cut required');
  assert.equal(cleanLineNote('   '), null);
  assert.equal(cleanLineNote('x'.repeat(400))?.length, 300);
  assert.equal(commentWithLineNotes('Urgent', [{ shapeName: 'Octagon', sizeMm: '5x7', colorName: 'Yellow', note: 'Radiant cut' }, { shapeName: 'Pear', sizeMm: '4x6', colorName: 'Pink' }]),
    'Urgent\nOctagon 5x7 Yellow: Radiant cut');
  const inserted: unknown[][] = [];
  const db = { from: () => ({ insert: async (rows: any[]) => { inserted.push(rows); return rows.some((r) => 'note' in r) ? { error: { code: 'PGRST204', message: "Could not find the 'note' column" } } : { error: null }; } }) };
  const result = await insertOrderItems(db, [{ quantity: 5, note: 'x' }]);
  assert.deepEqual(result, { error: null, notesKept: false });
  assert.deepEqual(inserted[1], [{ quantity: 5 }]);
});

test('the WhatsApp message shows a line note after its line', async () => {
  const { buildOrderMessage } = await import('../lib/order-message');
  const msg = buildOrderMessage([{ categoryId: 12, categoryName: 'Coloured CZ Stones', shapeId: 3, shapeName: 'Octagon', sizeId: 1, sizeMm: '5x7', colorId: 30, colorName: 'Yellow', qty: 175, requestType: 'Place Order', note: 'Radiant cut' }], 'Discovery', '');
  assert.match(msg, /• Octagon · 5x7 · Yellow — 175 _\(Radiant cut\)_/);
});

test('quantity shorthand: 1k is 1000', async () => {
  const { expandQtyShorthand } = await import('../lib/quantity');
  assert.equal(expandQtyShorthand('1k'), '1000');
  assert.equal(expandQtyShorthand('2.5K'), '2500');
  assert.equal(expandQtyShorthand('15'), '15');
  assert.equal(expandQtyShorthand('k'), 'k');
});

test('stone search: colour + stone words find the pair; a stone word alone finds the stone', async () => {
  const { searchStones } = await import('../lib/stone-search');
  const label = (h: { categoryName: string; colorName: string | null }) => `${h.colorName ?? '—'} / ${h.categoryName}`;
  assert.equal(label(searchStones(map, 'yellow coloured cz')[0]), 'Yellow / Coloured CZ Stones');
  assert.ok(searchStones(map, 'yellow cz').slice(0, 2).every((h) => h.colorName === 'Yellow'));
  assert.equal(label(searchStones(map, 'ruby 5')[0]), 'Ruby #5 / Ruby Corundum');
  assert.equal(label(searchStones(map, 'nano 114')[0]), 'Blue Nano #114 / Nano');
  assert.equal(label(searchStones(map, 'nano')[0]), '— / Nano');
  assert.deepEqual(searchStones(map, 'zzz'), []);
});

test('a slip copied with line numbers: numbers dropped, Ps/Os shorthand, a stone named on the line', () => {
  const { rows, resolved } = read('1. Green Nano PS 5x7 hq 500\n2 Green Nano OS 6x8 hq 300\n3) Ruby #5 Pear 8x12 hq 200\n4 Yellow Heighted Pear 4x6 100');
  assert.equal(rows.length, 4);
  assert.deepEqual(resolved.map((r) => r.qty), [500, 300, 200, 100]);
  assert.deepEqual(resolved.slice(0, 2).map((r) => [r.categoryId, r.shapeId, sizeOf(r.sizeId)]), [[3, PEAR, '5x7'], [3, OVAL, '6x8']]);
  assert.equal(resolved[2].categoryId, 2);
  assert.equal(resolved[3].categoryId, 38);
  assert.ok(rows.every((r) => !/\b[1-4]\b/.test(r.hints.note)));
  // A list that merely starts with sizes keeps them.
  const sizesFirst = read('4 Green Nano Pear 4x6 100\n7 Green Nano Pear 5x7 100\n9 Green Nano Pear 6x8 100');
  assert.equal(sizesFirst.rows.length, 3);
});

test('a colour line above a shape heading still holds ("G white" then "square princess")', () => {
  const { resolved } = read('G white\nsquare  princess \n2.5 mm = 200 pcs \n3.0 mm = 200 pcs \n3.5 mm = 200 pcs');
  assert.ok(resolved.every(isReady), JSON.stringify(resolved.map((r) => r.missing)));
  assert.deepEqual(resolved.map((r) => [r.categoryId, r.colorId, r.shapeId, sizeOf(r.sizeId), r.qty]), [
    [12, 41, SQ_PRINCESS, '2.5', 200], [12, 41, SQ_PRINCESS, '3.0', 200], [12, 41, SQ_PRINCESS, '3.5', 200],
  ]);
});

test('"Ruby3#" is the Ruby Corundum #3; "Pan" is a pear; an unknown shape word asks for the shape but keeps the colour', () => {
  const { resolved } = read('Ruby3#\n\nOval  5x7: 1000 pcs\nPan 4x6: 5,000 pcs\nBolo 4x6: 5,000 Pcs');
  assert.deepEqual(resolved.map((r) => [r.categoryId, r.colorId, r.shapeId, r.qty]), [[2, 7, OVAL, 1000], [2, 7, PEAR, 5000], [2, 7, null, 5000]]);
  assert.deepEqual(resolved[2].missing, ['shape']);
  assert.match(resolved[2].problem || '', /bolo/);
  assert.ok(isReady(resolved[0]) && isReady(resolved[1]));
});

test('a size alone ("1.10 20000") with no shape is a round size', () => {
  const { resolved } = read('Blue Nano #114\n1.10 20000\n1.20 20000\n4x6 1000');
  assert.deepEqual(resolved.map((r) => [r.categoryId, r.shapeId, sizeOf(r.sizeId), r.qty]), [[3, ROUND, '1.1', 20000], [3, ROUND, '1.2', 20000], [3, null, undefined, 1000]]);
  assert.deepEqual(resolved[2].missing, ['shape']);
});

test('spaces never matter: names typed run together or apart, codes with or without dashes', () => {
  const same = (variants: string[], want: [number, number, number, string]) => {
    for (const v of variants) {
      const r = read(v).resolved[0];
      assert.deepEqual([r.categoryId, r.colorId, r.shapeId, sizeOf(r.sizeId)], want, v);
    }
  };
  same(['Ruby3# Pear 4x6 100', 'Ruby 3# pear 4x6 100', 'Ruby #3 Pear 4x6 100', 'ruby3 pear4x6 100', '3# Ruby pear 4 x 6 100'], [2, 7, PEAR, '4x6']);
  same(['Gwhite sq princess 2.5 200', 'G white sqprincess 2.5 200', 'g.white squareprincess 2.5mm 200', 'G-White square princess 2.5 mm = 200 pcs'], [12, 41, SQ_PRINCESS, '2.5']);
  same(['RubyRed pear 4x6 100', 'ruby red pear 4x6 100'], [2, 6, PEAR, '4x6']);
  same(['nano114 pear 4x6 100', 'bluenano#114 pear 4x6 100', '114 nano pear 4x6 100', 'Blue Nano #114 Pear 4x6 100'], [3, 114, PEAR, '4x6']);
});

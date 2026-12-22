import test from 'node:test';
import assert from 'node:assert/strict';
import type { CatalogueMap } from '../lib/catalogue-map';
import { pasteGaps, gapRequest, withGapAdded } from '../lib/paste-gaps';
import { isReady, parsePastedList, resolveAll } from '../lib/paste-order';

// A buyer's table (owner, 2026-12-22): SHAPE and CUT columns, trade spellings,
// "PIS" for pieces, and several colours on one line with "30+30".
const OCT_PRINCESS = 1, ASSCHER = 2, OVAL = 3, CUSHION = 4, CUSHION_LONG = 5, EIGHT = 6, ROUND = 7, PEAR = 8, SQ_PRINCESS = 9;
const WHITE = 1, GREEN = 2, YELLOW = 3, RUBY = 4, RUBY5 = 5;
const SIZES: [number, string[]][] = [
  [OCT_PRINCESS, ['8x10', '10x12']], [ASSCHER, ['8x8', '10x10', '13x13']], [OVAL, ['8x10', '10x12']], [CUSHION, ['13x13']],
  [CUSHION_LONG, ['8x12']], [EIGHT, ['9x9']], [ROUND, ['10']], [PEAR, ['8x10']], [SQ_PRINCESS, ['8x8']],
];
const sizes = SIZES.flatMap(([shapeId, list]) => list.map((sizeMm, i) => ({ id: shapeId * 100 + i, shapeId, sizeMm })));
const names: [number, string][] = [[OCT_PRINCESS, 'Octagon Princess'], [ASSCHER, 'Asscher'], [OVAL, 'Oval'], [CUSHION, 'Cushion'], [CUSHION_LONG, 'Cushion Elongated'], [EIGHT, 'Eight Diagram'], [ROUND, 'Round'], [PEAR, 'Pear'], [SQ_PRINCESS, 'SQ-Princess']];
const all = names.map(([id]) => id);
const cat = (id: number, name: string, colorIds: number[], shapeIds: number[]) => ({ id, name, slug: null, colorIds, shapeIds, sizeIds: sizes.filter((s) => shapeIds.includes(s.shapeId)).map((s) => s.id) });
const map: CatalogueMap = {
  materials: [], sizes,
  categories: [
    cat(32, '7A Quality', [WHITE], all), cat(12, 'Coloured CZ Stones', [WHITE, GREEN, YELLOW, RUBY, RUBY5], all),
    cat(48, 'White Round', [WHITE], [ROUND]), cat(2, 'Ruby Corundum', [RUBY5], [OVAL]),
  ],
  shapes: names.map(([id, name]) => ({ id, name, refPhotoUrl: null })),
  colors: ([[WHITE, 'White'], [GREEN, 'Green'], [YELLOW, 'Yellow'], [RUBY, 'Ruby'], [RUBY5, 'Ruby #5']] as [number, string][]).map(([id, name]) => ({ id, name, hex: null, refPhotoUrl: null, familyId: null })),
};
const read = (text: string) => { const p = parsePastedList(text, map); return { ...p, resolved: resolveAll(p.rows, {}, map) }; };

const ROWS = `OCTO\tPRINCESS\t8*10\tWHITE \t50 PIS
OCTO \tPRINCESS\t10*12\tGREEN , YELLOW\t30+30 PIS
LONG CUSION\tPRINCESS\t8*12\tWHITE \t20 PIS
ROUND\tPRINCESS\t10\tWHITE \t20 PS
AS\t\t10*10\tWHITE , RUBY\t20+10 PIS
AS\tPRINCESS\t13*13\tYELLOW , GREEN , RUBY\t5+6+7 PIS
OV\tPRINCESS\t10*12\tWHITE\t20 PIS
CUSION\tPRINCESS\t13*13\tWHITE\t5 PIS
8 DAIGRAM\t\t9*9\tWHITE\t20 PIS`;
const WANT = [
  [OCT_PRINCESS, '8x10', WHITE, 50], [OCT_PRINCESS, '10x12', GREEN, 30], [OCT_PRINCESS, '10x12', YELLOW, 30],
  [CUSHION_LONG, '8x12', WHITE, 20], [ROUND, '10', WHITE, 20], [ASSCHER, '10x10', WHITE, 20], [ASSCHER, '10x10', RUBY, 10],
  [ASSCHER, '13x13', YELLOW, 5], [ASSCHER, '13x13', GREEN, 6], [ASSCHER, '13x13', RUBY, 7],
  [OVAL, '10x12', WHITE, 20], [CUSHION, '13x13', WHITE, 5], [EIGHT, '9x9', WHITE, 20],
];

for (const [how, change] of [['tabs', (s: string) => s], ['plain spaces', (s: string) => s.replace(/\t/g, ' ')]] as const) {
  for (const head of ['APE\tCUT\tSIZE\tCOLOUR\tPIS', 'SHAPE\tCUT\tSIZE\tCOLOUR\tPIece']) {
    test(`the table reads line for line, pasted with ${how}, headed ${head.split('\t')[0]}`, () => {
      const { rows, ignored } = read(change(`${head}\n${ROWS}`));
      assert.deepEqual(rows.map((r) => [r.hints.shapeIds, r.hints.sizeText, r.hints.colorIds, r.hints.qty]), WANT.map(([s, z, c, q]) => [[s], z, [c], q]));
      assert.deepEqual(ignored, []);
      assert.equal(new Set(rows.map((r) => r.key)).size, rows.length);
      assert.ok(rows.every((r) => ['', 'princess'].includes(r.hints.note)), JSON.stringify(rows.map((r) => r.hints.note)));
    });
    test(`"7A" above the table is every line's stone (${how}, ${head.split('\t')[0]})`, () => {
      const { resolved } = read(change(`7A\n${head}\n${ROWS}`));
      assert.ok(resolved.every((r) => r.categoryId === 32));
      WANT.forEach(([, , colour], i) => assert.equal(isReady(resolved[i]), colour === WHITE));
      assert.deepEqual(resolved[1].missing, ['colour']);
      assert.match(resolved[1].problem || '', /7A Quality has no Green/);
    });
  }
}

test('one quantity for two colours is asked, never guessed; "each" settles it', () => {
  const asked = read('7A\nCZ octo princess 10*12 green, yellow 20 pis').resolved;
  assert.deepEqual(asked.map((r) => [r.colorId, r.qty, r.missing]), [[GREEN, null, ['quantity']], [YELLOW, null, ['quantity']]]);
  assert.match(asked[0].problem || '', /2 colours/);
  assert.deepEqual(read('CZ octo princess 10*12 green, yellow 20 pis each').resolved.map((r) => r.qty), [20, 20]);
  assert.deepEqual(read('CZ octo princess 10*12 green 20+20 pcs').resolved.map((r) => r.qty), [null]);
});

test('"White" is a colour, not the White Round stone; written "white round" it still is', () => {
  assert.equal(read('Octo princess 8*10 white 50').resolved[0].problem, 'Which stone?');
  assert.equal(read('White round 10 mm 50').resolved[0].categoryId, 48);
});

test('"ps" is a pear unless it counts pieces of another shape', () => {
  assert.deepEqual(read('CZ white PS 8x10 100').rows[0].hints.shapeIds, [PEAR]);
  const r = read('CZ round 10 white 20 ps').rows[0].hints;
  assert.deepEqual([r.shapeIds, r.qty], [[ROUND], 20]);
});

test('9 mm and 9x9 are one size, whichever way the shape lists it', () => {
  const of = (line: string) => { const r = read(`CZ white ${line} 50 pcs`).resolved[0]; return sizes.find((s) => s.id === r.sizeId)?.sizeMm; };
  assert.equal(of('asscher 10 mm'), '10x10');
  assert.equal(of('asscher 10x10 mm'), '10x10');
  assert.equal(of('eight diagram 9mm'), '9x9');
  assert.equal(of('round 10 mm'), '10');
  assert.equal(of('round 10x10 mm'), '10');
  assert.equal(of('round 9x9 mm'), undefined);
  assert.equal(of('oval 10x10'), undefined);
});

test('what the stone lacks can be added from the list, and the lines then read as ready', () => {
  const p = parsePastedList('7A\nasscher 9 mm white 20\nasscher 9x9 white 30\nround 12x12 white 10\noval 8x10 green 5', map);
  let m: CatalogueMap = { ...map, categories: map.categories.map((c) => (c.id === 32 ? { ...c, shapeIds: c.shapeIds.filter((id) => id !== ASSCHER) } : c)) };
  const gaps = pasteGaps(p.rows, resolveAll(p.rows, {}, m), m);
  assert.deepEqual(gaps.map(gapRequest), [
    { kind: 'size', shapeId: ASSCHER, sizeMm: '9x9' }, { kind: 'size', shapeId: ROUND, sizeMm: '12' }, { kind: 'color', id: GREEN },
  ]);
  gaps.forEach((g, i) => { m = withGapAdded(m, g, g.kind === 'color' ? g.colorId : 9000 + i); });
  const after = resolveAll(p.rows, {}, m);
  assert.ok(after.every(isReady), JSON.stringify(after.map((r) => [r.missing, r.problem])));
  assert.deepEqual(pasteGaps(p.rows, after, m), []);
});

test('a stone chosen by hand keeps the line: a colour it lacks is asked for, not replaced', () => {
  const { rows } = parsePastedList('AS PRINCESS 13*13 YELLOW , GREEN , RUBY 5+5+5 PIS', map);
  const r = resolveAll(rows, { [rows[0].key]: { categoryId: 32 } }, map)[0];
  assert.deepEqual([r.categoryId, r.shapeId, r.colorId, r.qty, r.missing], [32, ASSCHER, null, 5, ['colour']]);
  assert.match(r.problem || '', /7A Quality has no Yellow/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { cutFromNotes, cutsPdfItems, fillColours, groupByCut, matchColorCode, notesWithCut, parseCutsPdfRequest, repeatedColours } from '../lib/cuts-pdf';
import { onIvory } from '../lib/pdf/ivory';
import { BODY_H, CONTENT_W, COVER_H, COVER_LABEL_H, COVER_MAX, blockH, coverGrid, layoutCuts } from '../lib/pdf/cuts-layout';

const colors = [1, 2, 13, 23].map((n) => ({ id: 100 + n, name: `YOTCF-${String(n).padStart(2, '0')}` }));
const photo = (id: number, over: object = {}) => ({ id, notes: null, shapeIds: [1], colorIds: [101], isCoverOnly: false, parentPhotoId: null, ...over });

test('cut comes from the note, else the shape; charts, covers and angles are left out', () => {
  const items = cutsPdfItems([
    photo(1, { notes: 'Birdnest Round · YOTCF-01' }),
    photo(2),
    photo(3, { notes: 'Round · colour chart', colorIds: [] }),
    photo(4, { isCoverOnly: true }),
    photo(5, { parentPhotoId: 1 }),
    photo(6, { colorIds: [101, 102] })
  ], [{ id: 1, name: 'Round' }], colors);
  assert.deepEqual(items, [{ photoId: 1, cut: 'Birdnest Round', code: 'YOTCF-01' }, { photoId: 2, cut: 'Round', code: 'YOTCF-01' }]);
  assert.equal(cutFromNotes('just a note'), null);
});

test('typed codes match the chart however they are written', () => {
  for (const typed of ['YOTCF-13', 'yotcf 13', 'YOTCF13', '13']) assert.equal(matchColorCode(typed, colors)?.id, 113, typed);
  assert.equal(matchColorCode('2', colors)?.name, 'YOTCF-02');
  for (const typed of ['', 'YOTCF-99', 'ABC-13', '3']) assert.equal(matchColorCode(typed, colors), null, typed);
});

test('a correction rewrites the note without losing the rest of it', () => {
  assert.equal(notesWithCut('Rose · YOTCF-01 (tray R1C1)', 'Rose', 'YOTCF-01', 'YOTCF-02'), 'Rose · YOTCF-02 (tray R1C1)');
  assert.equal(notesWithCut('Rose · YOTCF-01', 'Rose Cut', 'YOTCF-01', 'YOTCF-01'), 'Rose Cut · YOTCF-01');
  assert.equal(notesWithCut(null, 'Round', 'YOTCF-01', 'YOTCF-02'), 'Round · YOTCF-02');
  assert.equal(notesWithCut('8 mm', 'Round', 'YOTCF-01', 'YOTCF-02'), 'Round · YOTCF-02 · 8 mm');
});

test('request is validated', () => {
  assert.ok('error' in parseCutsPdfRequest(null));
  assert.ok('error' in parseCutsPdfRequest({ items: [{ photo_id: 1, cut: 'Round', code: ' ' }] }));
  assert.ok('error' in parseCutsPdfRequest({ items: [{ photo_id: 1, cut: 'a', code: 'b' }, { photo_id: 1, cut: 'a', code: 'b' }] }));
  assert.deepEqual(parseCutsPdfRequest({ items: [{ photo_id: 1, cut: ' Round ', code: 'YOTCF-01' }] }), { items: [{ photoId: 1, cut: 'Round', code: 'YOTCF-01' }], onlyCut: null, fill: [] });
  const one = { photo_id: 1, cut: 'Rose', code: 'A' }, two = { photo_id: 2, cut: 'Round', code: 'B' };
  assert.deepEqual(parseCutsPdfRequest({ items: [one], single_cut: true, fill: [two] }), { items: [{ photoId: 1, cut: 'Rose', code: 'A' }], onlyCut: 'Rose', fill: [{ photoId: 2, cut: 'Round', code: 'B' }] });
  assert.ok('error' in parseCutsPdfRequest({ items: [one, two], single_cut: true }));
  assert.ok('error' in parseCutsPdfRequest({ items: [one], fill: [two] }));
});

test('one cut on its own: one page, missing colours filled from a single other cut', () => {
  const all = [cut('Firework', 24), cut('Round', 24), cut('Cushion', 6)];
  const flat = all.flatMap((s) => s.stones.map((x) => ({ ...x, cut: s.cut })));
  const others = flat.filter((x) => x.cut !== 'Cushion');
  const fill = fillColours(all[2].stones.map((x) => x.code), others);
  assert.equal(fill.length, 18);
  assert.ok(fill.every((x) => x.cut === 'Round'));
  assert.deepEqual(fillColours(all[0].stones.map((x) => x.code), others), []);
  const pages = layoutCuts([all[2]], [{ shownIn: 'Round', stones: fill }]);
  assert.equal(pages.length, 1);
  assert.equal(new Set([...pages[0][0].rows.flat(), ...pages[0][0].otherRows.flat()].map((x) => x.code)).size, 24);
  assert.equal(layoutCuts([all[0]], [null]).length, 1);
});

test('white backdrops become ivory; dark ones are left alone', async () => {
  const pixel = async (background: string) => [...(await sharp(await onIvory(await sharp({ create: { width: 60, height: 60, channels: 3, background } }).png().toBuffer(), 60)).raw().toBuffer()).subarray(0, 3)];
  const near = (a: number[], b: number[]) => assert.ok(a.every((v, i) => Math.abs(v - b[i]) <= 2), `${a} vs ${b}`);
  near(await pixel('#ffffff'), [250, 248, 243]);
  near(await pixel('#faf8f3'), [250, 248, 243]);
  near(await pixel('#303030'), [48, 48, 48]);
});

const cut = (name: string, n: number) => ({ cut: name, stones: Array.from({ length: n }, (_, i) => ({ code: `C-${i}`, image: '', thumb: '' })) });

test('every stone is laid out once, and no page overflows', () => {
  const pages = layoutCuts([cut('Round', 24), cut('Rose', 5), cut('Cushion', 31), cut('Pear', 70)]);
  assert.equal(pages.flat().flatMap((b) => b.rows.flat()).length, 130);
  for (const page of pages) assert.ok(page.reduce((h, b) => h + blockH(b.rows.flat().length, b.cols, b.others?.stones.length, b.otherCols), 0) <= BODY_H);
  assert.equal(groupByCut([{ cut: 'A', code: 'C-10' }, { cut: 'A', code: 'C-2' }])[0].items[0].code, 'C-2');
});

test('YOTCF: each cut is whole on a page and shows all 24 colours', () => {
  const pages = layoutCuts([cut('Firecracker', 24), cut('Rose', 24), cut('Round', 24), cut('Birdnest', 11), cut('Checker', 11), cut('Starlight', 4), cut('Cushion', 6)]);
  assert.equal(pages.length, 7);
  for (const b of pages.flat()) {
    assert.ok(blockH(b.rows.flat().length, b.cols, b.others?.stones.length, b.otherCols) <= BODY_H, b.cut);
    assert.ok(b.rows.length < 2 || b.rows[b.rows.length - 1].length > 1, `${b.cut} leaves one stone alone`);
    assert.ok(!b.continued);
    const codes = [...b.rows.flat(), ...b.otherRows.flat()].map((s) => s.code);
    assert.equal(new Set(codes).size, 24, b.cut);
    assert.equal(codes.length, 24, b.cut);
    assert.equal(b.others?.shownIn ?? null, b.rows.flat().length === 24 ? null : 'Round');
  }
});

test('a colour photographed twice in one cut starts with the first photo only', () => {
  const item = (photoId: number, cutName: string, code: string) => ({ photoId, cut: cutName, code });
  assert.deepEqual([...repeatedColours([item(1, 'A', '17'), item(2, 'B', '17'), item(3, 'A', '17'), item(4, 'A', '18')])], [3]);
});

test('the cover holds every cut on one page', () => {
  for (let n = 1; n <= COVER_MAX; n++) {
    const { cols, size } = coverGrid(n);
    assert.ok(size >= 60 && size * cols <= CONTENT_W, `${n} across`);
    assert.ok(Math.ceil(n / cols) * (size + COVER_LABEL_H) <= COVER_H, `${n} down`);
  }
});

test('stones print centred at one size whatever margin the photo had', async () => {
  const widthOf = async (r: number, cx: number) => {
    const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="#fff"/><circle cx="${cx}" cy="150" r="${r}" fill="#234"/></svg>`);
    const { data, info } = await sharp(await onIvory(svg, 200)).raw().toBuffer({ resolveWithObject: true });
    const dark = Array.from({ length: 200 }, (_, x) => x).filter((x) => data[(100 * 200 + x) * info.channels] < 140);
    return [dark.length, (dark[0] + dark[dark.length - 1]) / 2];
  };
  for (const [r, cx] of [[60, 200], [130, 200], [80, 130]]) {
    const [width, centre] = await widthOf(r, cx);
    assert.ok(Math.abs(width - 176) <= 4 && Math.abs(centre - 99.5) <= 2, `r${r}: ${width} at ${centre}`);
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { cutFromNotes, cutsPdfItems, groupByCut, matchColorCode, notesWithCut, parseCutsPdfRequest } from '../lib/cuts-pdf';
import { onIvory } from '../lib/pdf/ivory';
import { BODY_H, HEAD_H, TILE_H, colourChart, layoutCuts } from '../lib/pdf/cuts-layout';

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
  assert.deepEqual(parseCutsPdfRequest({ items: [{ photo_id: 1, cut: ' Round ', code: 'YOTCF-01' }] }), { items: [{ photoId: 1, cut: 'Round', code: 'YOTCF-01' }] });
});

test('white backdrops become ivory; dark ones are left alone', async () => {
  const pixel = async (background: string) => [...(await sharp(await onIvory(await sharp({ create: { width: 60, height: 60, channels: 3, background } }).png().toBuffer(), 60)).raw().toBuffer()).subarray(0, 3)];
  const near = (a: number[], b: number[]) => assert.ok(a.every((v, i) => Math.abs(v - b[i]) <= 2), `${a} vs ${b}`);
  near(await pixel('#ffffff'), [250, 248, 243]);
  near(await pixel('#faf8f3'), [250, 248, 243]);
  near(await pixel('#303030'), [48, 48, 48]);
});

test('every stone is laid out once, and no page overflows', () => {
  const sections = ['Round', 'Rose', 'Cushion'].map((cut, i) => ({ cut, stones: Array.from({ length: [24, 5, 31][i] }, (_, n) => ({ code: `C-${n}`, image: '', thumb: '' })) }));
  const pages = layoutCuts(sections);
  assert.equal(pages.flat().flatMap((b) => b.rows.flat()).length, 60);
  for (const page of pages) assert.ok(page.reduce((h, b) => h + HEAD_H + b.rows.length * TILE_H, 0) <= BODY_H);
  assert.equal(colourChart(sections).flatMap((t) => t.rows).length, 31);
  assert.equal(groupByCut([{ cut: 'A', code: 'C-10' }, { cut: 'A', code: 'C-2' }])[0].items[0].code, 'C-2');
});

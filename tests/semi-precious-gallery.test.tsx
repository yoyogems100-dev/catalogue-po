import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  EMPTY_STATE, activeStoneIds, effectiveView, enquiryText, groupPhotos, onePerStoneAndShape, photoEnquiryText,
  readState, shapeCountByStone, stonesMatching, visiblePhotos, writeState,
  type GalleryPhoto, type GalleryShape, type GalleryStone
} from '../lib/semi-precious-gallery';

const shapes: GalleryShape[] = [
  { id: 91, name: 'Star', sizes: ['8x8'], icon: 'star' },
  { id: 95, name: 'Heart', sizes: ['6x6'], icon: 'heart' },
  { id: 96, name: 'Oval', sizes: ['6x8'], icon: 'oval' }
];
const stones: GalleryStone[] = [
  { id: 1, name: 'Rose Quartz', swatch: null },
  { id: 2, name: 'Amazonite', swatch: null },
  { id: 3, name: 'Blue Lace Agate', swatch: null },
  { id: 4, name: 'Moss Agate', swatch: null }
];
const ph = (id: number, shapeId: number, stoneId: number): GalleryPhoto => ({ id, url: `u${id}`, thumb: `t${id}`, shapeId, stoneId });
const photos = [ph(10, 91, 1), ph(11, 91, 3), ph(12, 95, 1), ph(13, 95, 2), ph(14, 96, 2), ph(15, 96, 4), ph(16, 95, 3)];

test('one photo per stone in a shape: the first in photo order wins', () => {
  const out = onePerStoneAndShape([ph(1, 95, 2), ph(2, 95, 2), ph(3, 96, 2), ph(4, 95, 1)]);
  assert.deepEqual(out.map((p) => p.id), [1, 3, 4]);
});

test('nothing picked shows every photo, grouped by shape in catalogue order', () => {
  const vis = visiblePhotos(photos, EMPTY_STATE, stones);
  assert.equal(vis.length, photos.length);
  assert.equal(effectiveView(EMPTY_STATE), 'shape');
  assert.deepEqual(groupPhotos(vis, 'shape', shapes, stones).map((g) => [g.id, g.items.length]), [[91, 2], [95, 3], [96, 2]]);
});

test('several picked stones narrow the photos to exactly those stones', () => {
  const state = { ...EMPTY_STATE, stones: [2, 1] };
  const vis = visiblePhotos(photos, state, stones);
  assert.deepEqual(vis.map((p) => p.id).sort(), [10, 12, 13, 14]);
  assert.ok(vis.every((p) => p.stoneId === 1 || p.stoneId === 2));
});

test('picking stones switches to "by stone", in the order they were picked', () => {
  const state = { ...EMPTY_STATE, stones: [2, 1] };
  assert.equal(effectiveView(state), 'stone');
  const groups = groupPhotos(visiblePhotos(photos, state, stones), 'stone', shapes, stones, state.stones);
  assert.deepEqual(groups.map((g) => g.id), [2, 1]);
  // Inside a stone, its shapes follow catalogue order.
  assert.deepEqual(groups[0].items.map((p) => p.shapeId), [95, 96]);
});

test('an explicit view choice overrides the automatic one', () => {
  assert.equal(effectiveView({ ...EMPTY_STATE, stones: [1], view: 'shape' }), 'shape');
  assert.equal(effectiveView({ ...EMPTY_STATE, view: 'stone' }), 'stone');
});

test('stones and shape filter together; an empty result has no groups', () => {
  assert.deepEqual(visiblePhotos(photos, { ...EMPTY_STATE, stones: [1, 2], shape: 95 }, stones).map((p) => p.id), [12, 13]);
  const none = visiblePhotos(photos, { ...EMPTY_STATE, stones: [4], shape: 91 }, stones);
  assert.equal(none.length, 0);
  assert.deepEqual(groupPhotos(none, 'shape', shapes, stones), []);
});

test('search with nothing picked narrows to matching stones; picked stones win over search', () => {
  assert.deepEqual(stonesMatching(stones, ' agate ').map((s) => s.id), [3, 4]);
  assert.deepEqual(stonesMatching(stones, 'lace AGATE').map((s) => s.id), [3]);
  assert.deepEqual([...activeStoneIds({ ...EMPTY_STATE, q: 'agate' }, stones)!].sort(), [3, 4]);
  assert.deepEqual([...activeStoneIds({ ...EMPTY_STATE, q: 'agate', stones: [1] }, stones)!], [1]);
  assert.equal(activeStoneIds(EMPTY_STATE, stones), null);
  assert.equal(visiblePhotos(photos, { ...EMPTY_STATE, q: 'zzz' }, stones).length, 0);
});

test('shape count per stone', () => {
  const m = shapeCountByStone(photos);
  assert.equal(m.get(1), 2);
  assert.equal(m.get(4), 1);
});

test('the filters survive a round trip through the address', () => {
  const state = { stones: [3, 1], shape: 95, view: 'shape' as const, q: '' };
  const qs = writeState(state);
  assert.equal(qs, '?stones=3%2C1&shape=95&view=shape');
  assert.deepEqual(readState(qs, stones, shapes), state);
  assert.equal(writeState(EMPTY_STATE), '');
});

test('a hand-edited address cannot select stones or shapes that do not exist', () => {
  const s = readState('?stones=1,999,abc,1&shape=12345&view=weird&q=' + 'x'.repeat(100), stones, shapes);
  assert.deepEqual(s.stones, [1]);
  assert.equal(s.shape, null);
  assert.equal(s.view, null);
  assert.equal(s.q.length, 60);
});

test('WhatsApp texts name the stones and the photo', () => {
  assert.match(enquiryText([stones[0], stones[1]]), /interested in: Rose Quartz, Amazonite\./);
  assert.match(enquiryText([]), /looking at your Semi Precious Beads photos/);
  assert.equal(
    photoEnquiryText('Amazonite', shapes[1], 13),
    'Hi YOYO GEMS, from your Semi Precious Beads photos: Amazonite, Heart 6x6 mm (photo 13). Please share price and availability.'
  );
});

import { pinRequestText, pinRequestUrl, PIN_REQUEST_WHATSAPP } from '../lib/pin-request';

test('Request PIN goes to the PIN number with the ready-made message', () => {
  assert.equal(PIN_REQUEST_WHATSAPP, '919950760695');
  assert.match(pinRequestText(), /PIN to see your complete catalogue and place orders/);
  assert.match(pinRequestText(' 98290 12345 '), /WhatsApp number: 98290 12345$/);
  const url = pinRequestUrl('9829012345');
  assert.ok(url.startsWith('https://wa.me/919950760695?text='));
  assert.equal(decodeURIComponent(url.split('text=')[1]), pinRequestText('9829012345'));
  assert.ok(pinRequestUrl(undefined, '911234567890').startsWith('https://wa.me/911234567890?'));
});

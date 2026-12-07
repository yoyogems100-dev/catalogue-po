import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeOrderPhotos, orderPhotoPath, orderPhotosOf, ORDER_PHOTOS_MAX } from '../lib/order-photos';
import { cleanDraftPayload } from '../lib/order-draft-payload';

const uuid = (n: number) => `0000000${n}-aaaa-4bbb-8ccc-dddddddddddd`.slice(-36);

test('order photo paths: buyer folder and team folder', () => {
  assert.equal(orderPhotoPath({ customerId: 42 }, uuid(1)), `order-photos/c42/${uuid(1)}.webp`);
  assert.equal(orderPhotoPath('admin', uuid(1)), `order-photos/admin/${uuid(1)}.webp`);
});

test('a buyer can only attach their own uploads; the team can attach any', () => {
  const mine = orderPhotoPath({ customerId: 42 }, uuid(1));
  const theirs = orderPhotoPath({ customerId: 7 }, uuid(2));
  const team = orderPhotoPath('admin', uuid(3));
  const raw = [mine, theirs, team, mine, '../secret.webp', 'discussions/42/x.webp', 5];
  assert.deepEqual(sanitizeOrderPhotos(raw, 42), [mine]);
  assert.deepEqual(sanitizeOrderPhotos(raw), [mine, theirs, team]);
  assert.deepEqual(sanitizeOrderPhotos('nope'), []);
});

test('order photos are capped', () => {
  const many = Array.from({ length: 15 }, (_, i) => orderPhotoPath('admin', uuid(i + 1)));
  assert.equal(sanitizeOrderPhotos(many).length, ORDER_PHOTOS_MAX);
});

test('an order row without the column reads as no photos', () => {
  assert.deepEqual(orderPhotosOf({ id: 1 }), []);
  assert.deepEqual(orderPhotosOf(null), []);
});

test('drafts keep attached photos, and only when there are some', () => {
  const p = orderPhotoPath('admin', uuid(1));
  const withPhotos = cleanDraftPayload({ customerMode: 'existing', selectedCustomerId: 3, photos: [p, 'bad'] });
  assert.ok('payload' in withPhotos && withPhotos.payload.photos?.length === 1);
  const without = cleanDraftPayload({ customerMode: 'existing', selectedCustomerId: 3 });
  assert.ok('payload' in without && !('photos' in without.payload));
  const onlyPhotos = cleanDraftPayload({ customerMode: 'existing', photos: [p] });
  assert.ok('payload' in onlyPhotos);
});

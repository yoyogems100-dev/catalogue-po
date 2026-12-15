import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildPdfItems } from '../lib/pdf/build-pdf-items';
import { publicThumbDataUrl } from '../lib/pdf/image-data-url';

test('order PDF lines carry the colour photo, and lines without one stay plain', () => {
  const maps = { categoryName: { 15: 'Glass Stones' }, shapeName: { 1: 'Pear' }, sizeMm: { 2: '10x14' }, colorName: { 7: 'Firoza', 8: 'White' }, colorPhoto: { 7: 'data:image/jpeg;base64,AAAA', 8: null } };
  const [withPhoto, without] = buildPdfItems([
    { category_id: 15, shape_id: 1, shape_size_id: 2, color_id: 7, quantity: 10 },
    { category_id: 15, shape_id: 1, shape_size_id: 2, color_id: 8, quantity: 10 }
  ], maps);
  assert.equal(withPhoto.colorPhoto, 'data:image/jpeg;base64,AAAA');
  assert.equal(without.colorPhoto, null);
});

test('PDF thumbnails read Glass Stones colour files and never fetch a foreign host', async () => {
  assert.match(String(await publicThumbDataUrl('/reference/colors/glass-stones/firoza.webp', 60)), /^data:image\/jpeg;base64,/);
  assert.equal(await publicThumbDataUrl('https://example.com/photo.webp', 60), null);
  assert.equal(await publicThumbDataUrl('//example.com/photo.webp', 60), null);
  assert.equal(await publicThumbDataUrl('/../package.json', 60), null);
});

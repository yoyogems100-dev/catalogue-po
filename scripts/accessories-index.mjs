// Regenerates lib/accessories/catalogue.json and photos.json from the Accessories page.
// Run after adding or changing ranges in public/po/accessories/index.html.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractAccessories, extractAccessoryPhotos } from '../lib/accessories/extract.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = fs.readFileSync(path.join(root, 'public/po/accessories/index.html'), 'utf8');
const data = extractAccessories(html);
fs.writeFileSync(path.join(root, 'lib/accessories/catalogue.json'), JSON.stringify(data, null, 1) + '\n');
const photos = extractAccessoryPhotos(html);
fs.writeFileSync(path.join(root, 'lib/accessories/photos.json'), JSON.stringify(photos) + '\n');
const n = Object.values(photos).reduce((a, l) => a + l.length, 0);
console.log(`Accessories index: ${data.ranges.length} ranges, ${data.styles.length} styles, ${n} photos`);

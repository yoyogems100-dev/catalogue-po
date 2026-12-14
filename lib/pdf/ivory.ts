import sharp from 'sharp';

/** The brand ivory every cuts & colours page is printed on. */
export const IVORY = '#FAF8F3';
const IVORY_RGB = [250, 248, 243];
const PROBE = 240;
/** How much of the square the stone fills. */
const FILL = 0.88;

/**
 * A stone photo as a square JPEG whose plain light backdrop is the page's
 * ivory, so the stone sits on the page with no box around it, and whose stone
 * is centred at the same size whatever margin the photo had. The backdrop is
 * read from the four corners and each channel scaled to match; a photo with a
 * busy or dark backdrop is only resized.
 */
export async function onIvory(bytes: Buffer, size: number): Promise<Buffer> {
  const upright = await sharp(bytes, { limitInputPixels: 40_000_000 }).rotate().flatten({ background: '#ffffff' })
    .resize({ width: 1400, height: 1400, fit: 'inside', withoutEnlargement: true }).toColourspace('srgb').removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const raw = { width: upright.info.width, height: upright.info.height, channels: 3 as const };
  const square = { width: PROBE, height: PROBE, fit: 'contain' as const, background: '#ffffff' };
  const probe = await sharp(upright.data, { raw }).resize(square).raw().toBuffer();
  const at = (x: number, y: number) => { const i = (y * PROBE + x) * 3; return [probe[i], probe[i + 1], probe[i + 2]]; };
  const near = 5, far = PROBE - 6;
  const corners = [at(near, near), at(far, near), at(near, far), at(far, far)];
  const jpeg = { quality: 86, chromaSubsampling: '4:4:4' };
  if (!corners.every((c) => Math.min(...c) >= 225)) {
    return sharp(upright.data, { raw }).resize({ ...square, width: size, height: size, background: IVORY }).jpeg(jpeg).toBuffer();
  }
  const backdrop = [0, 1, 2].map((k) => corners.reduce((s, c) => s + c[k], 0) / 4);

  const stone = stoneBox(probe, backdrop);
  let image = sharp(upright.data, { raw });
  if (stone) {
    const long = Math.max(raw.width, raw.height), unit = long / PROBE;
    const side = Math.round((stone.side / FILL) * unit);
    const left = Math.round(stone.cx * unit - (long - raw.width) / 2 - side / 2), top = Math.round(stone.cy * unit - (long - raw.height) / 2 - side / 2);
    const x0 = Math.max(0, left), y0 = Math.max(0, top), x1 = Math.min(raw.width, left + side), y1 = Math.min(raw.height, top + side);
    const [r, g, b] = backdrop.map(Math.round);
    image = sharp(await image.extract({ left: x0, top: y0, width: x1 - x0, height: y1 - y0 })
      .extend({ left: x0 - left, top: y0 - top, right: left + side - x1, bottom: top + side - y1, background: { r, g, b } }).raw().toBuffer(), { raw: { width: side, height: side, channels: 3 } });
  }
  const data = await image.resize({ ...square, width: size, height: size }).raw().toBuffer();
  const scale = backdrop.map((v, k) => Math.min(1.08, IVORY_RGB[k] / v));
  for (let i = 0; i < data.length; i++) data[i] = Math.min(255, Math.round(data[i] * scale[i % 3]));
  return sharp(data, { raw: { width: size, height: size, channels: 3 } }).jpeg(jpeg).toBuffer();
}

/** The stone's centre and longer side in the probe, ignoring soft shadow and stray specks. */
function stoneBox(probe: Buffer, backdrop: number[]) {
  const cols = new Array(PROBE).fill(0), rows = new Array(PROBE).fill(0);
  for (let y = 0; y < PROBE; y++) for (let x = 0; x < PROBE; x++) {
    const i = (y * PROBE + x) * 3;
    if (Math.max(...backdrop.map((v, k) => v - probe[i + k])) > 45) { cols[x]++; rows[y]++; }
  }
  const span = (counts: number[]) => { const hit = (n: number) => n >= 6; const a = counts.findIndex(hit); return a < 0 ? null : [a, PROBE - 1 - [...counts].reverse().findIndex(hit)]; };
  const h = span(cols), v = span(rows);
  if (!h || !v) return null;
  const side = Math.max(h[1] - h[0], v[1] - v[0]) + 1;
  return side < PROBE * 0.2 ? null : { cx: (h[0] + h[1] + 1) / 2, cy: (v[0] + v[1] + 1) / 2, side };
}

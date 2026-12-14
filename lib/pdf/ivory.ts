import sharp from 'sharp';

/** The brand ivory every cuts & colours page is printed on. */
export const IVORY = '#FAF8F3';
const IVORY_RGB = [250, 248, 243];

/**
 * A stone photo as a square JPEG whose plain light backdrop is the page's
 * ivory, so the stone sits on the page with no box around it. The backdrop is
 * read from the four corners and each channel scaled to match; a photo with a
 * busy or dark backdrop is left as it is.
 */
export async function onIvory(bytes: Buffer, size: number): Promise<Buffer> {
  const { data, info } = await sharp(bytes, { limitInputPixels: 40_000_000 }).rotate().flatten({ background: '#ffffff' })
    .resize({ width: size, height: size, fit: 'contain', background: '#ffffff' }).toColourspace('srgb').removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const at = (x: number, y: number) => { const i = (y * info.width + x) * 3; return [data[i], data[i + 1], data[i + 2]]; };
  const m = Math.max(2, Math.round(size * 0.02)), far = size - 1 - m;
  const corners = [at(m, m), at(far, m), at(m, far), at(far, far)];
  if (corners.every((c) => Math.min(...c) >= 225)) {
    const scale = [0, 1, 2].map((k) => Math.min(1.08, IVORY_RGB[k] / (corners.reduce((s, c) => s + c[k], 0) / 4)));
    for (let i = 0; i < data.length; i++) data[i] = Math.min(255, Math.round(data[i] * scale[i % 3]));
  }
  return sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } }).jpeg({ quality: 86, chromaSubsampling: '4:4:4' }).toBuffer();
}

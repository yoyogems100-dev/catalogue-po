import sharp from 'sharp';
import { textWatermarkSvg, WATERMARK_TEXT } from '@/lib/watermark-render';
import { publicThumbDataUrl } from '@/lib/pdf/image-data-url';
import { supabaseAdmin } from '@/lib/supabase-admin';
import type { PriceListColorChart } from '@/lib/pdf/PriceListPdfDocument';

/**
 * Categories whose price list ends with a colour reference, and the shape
 * whose photos show the colours. The colours are the same in every shape, so
 * each is printed once. YOTCF (47): the Round (1) stones.
 */
const COLOR_CHART_SHAPE: Record<number, number> = { 47: 1 };

// These photos are one stone centred on white, filling about 61% of the
// width: keep the middle so the stone fills its tile.
const KEEP = 0.7;
const TILE_PX = 400;

// The photos' own mark is too faint to read at print size, so one clear YOYO
// GEMS is drawn across each stone, in the pixels: white with a thin dark edge,
// so it reads on light and dark stones alike.
let cachedMark: Promise<Buffer> | null = null;
function stoneMark(): Promise<Buffer> {
  cachedMark ??= sharp(Buffer.from(textWatermarkSvg(WATERMARK_TEXT, 50, 0.5, '#ffffff', 0.07)!))
    .rotate(-32, { background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
  return cachedMark;
}

// Kept for the life of the server; a photo that failed is tried again next time.
const cache = new Map<string, Promise<string | null>>();

function stoneDataUrl(storagePath: string): Promise<string | null> {
  let hit = cache.get(storagePath);
  if (!hit) {
    hit = (async () => {
      try {
        const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/photos/${storagePath}`, { signal: AbortSignal.timeout(10000) });
        if (!res.ok) return null;
        const image = sharp(Buffer.from(await res.arrayBuffer()));
        const { width = 0, height = 0 } = await image.metadata();
        const side = Math.round(Math.min(width, height) * KEEP);
        if (!side) return null;
        const jpg = await image
          .extract({ left: Math.round((width - side) / 2), top: Math.round((height - side) / 2), width: side, height: side })
          .resize(TILE_PX, TILE_PX)
          .flatten({ background: '#ffffff' })
          .composite([{ input: await stoneMark(), gravity: 'centre' }])
          .jpeg({ quality: 88, chromaSubsampling: '4:4:4' })
          .toBuffer();
        return `data:image/jpeg;base64,${jpg.toString('base64')}`;
      } catch {
        return null;
      }
    })();
    cache.set(storagePath, hit);
    hit.then((url) => { if (!url) cache.delete(storagePath); });
  }
  return hit;
}

/** One stone photo from public/ (already cut out on its own), with the same mark across it. */
export async function stoneTile(source: string | null | undefined): Promise<string | null> {
  const plain = await publicThumbDataUrl(source, TILE_PX);
  if (!plain) return null;
  const mark = await sharp(await stoneMark()).resize({ width: 300, height: 300, fit: 'inside' }).png().toBuffer();
  const jpg = await sharp(Buffer.from(plain.slice(plain.indexOf(',') + 1), 'base64')).resize(TILE_PX, TILE_PX)
    .composite([{ input: mark, gravity: 'centre' }]).jpeg({ quality: 90, chromaSubsampling: '4:4:4' }).toBuffer();
  return `data:image/jpeg;base64,${jpg.toString('base64')}`;
}

/**
 * Every photographed colour of the category, once each, in code order. Only
 * photos tagged with exactly one shape and one colour count, so finished
 * chart images and group shots stay out.
 */
export async function loadColorChart(categoryId: number): Promise<PriceListColorChart | null> {
  const shapeId = COLOR_CHART_SHAPE[categoryId];
  if (!shapeId) return null;
  const { data: photos } = await supabaseAdmin
    .from('photos')
    .select('id, storage_path, photo_shapes(shape_id), photo_colors(color_id, colors(name))')
    .eq('category_id', categoryId).not('storage_path', 'is', null).order('sort_order').order('id');

  const paths = new Map<string, string>();
  (photos || []).forEach((p: any) => {
    if (p.photo_shapes?.length !== 1 || p.photo_shapes[0].shape_id !== shapeId || p.photo_colors?.length !== 1) return;
    const color = p.photo_colors[0].colors?.name;
    if (color && !paths.has(color)) paths.set(color, p.storage_path);
  });

  const stones = (await Promise.all([...paths]
    .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
    .map(async ([color, path]) => ({ color, image: await stoneDataUrl(path) }))))
    .filter((s): s is { color: string; image: string } => Boolean(s.image));
  return stones.length ? stones : null;
}

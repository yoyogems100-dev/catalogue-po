import sharp from 'sharp';
import { supabaseAdmin } from '@/lib/supabase-admin';
import type { PriceListColorChart } from '@/lib/pdf/PriceListPdfDocument';

/** Categories whose price list ends with a reference colour chart. */
const COLOR_CHART_CATEGORY_IDS = [47]; // YOTCF

// These photos are one stone centred on white, filling about 61% of the
// width: keep the middle so the stone fills its tile.
const KEEP = 0.7;
const TILE_PX = 220;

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

/**
 * Every colour of the category in each shape it has been photographed in.
 * Only photos tagged with exactly one shape and one colour count, so finished
 * chart images and group shots stay out. A shape with no such photo is left
 * out, never shown with another shape's stone.
 */
export async function loadColorChart(categoryId: number): Promise<PriceListColorChart | null> {
  if (!COLOR_CHART_CATEGORY_IDS.includes(categoryId)) return null;
  const { data: photos } = await supabaseAdmin
    .from('photos')
    .select('id, storage_path, photo_shapes(shape_id, shapes(name)), photo_colors(color_id, colors(name))')
    .eq('category_id', categoryId).not('storage_path', 'is', null).order('sort_order').order('id');

  const shapes = new Map<number, { shapeName: string; stones: Map<string, string> }>();
  (photos || []).forEach((p: any) => {
    if (p.photo_shapes?.length !== 1 || p.photo_colors?.length !== 1) return;
    const { shape_id, shapes: shape } = p.photo_shapes[0];
    const color = p.photo_colors[0].colors?.name;
    if (!shape?.name || !color) return;
    if (!shapes.has(shape_id)) shapes.set(shape_id, { shapeName: shape.name, stones: new Map() });
    const { stones } = shapes.get(shape_id)!;
    if (!stones.has(color)) stones.set(color, p.storage_path);
  });

  const sections = await Promise.all([...shapes.values()].map(async ({ shapeName, stones }) => ({
    shapeName,
    stones: (await Promise.all([...stones]
      .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
      .map(async ([color, path]) => ({ color, image: await stoneDataUrl(path) }))))
      .filter((s): s is { color: string; image: string } => Boolean(s.image))
  })));
  const filled = sections.filter((s) => s.stones.length);
  return filled.length ? filled : null;
}

import { supabasePublic } from '@/lib/supabase-public';
import { photoUrl } from '@/lib/photos';
import { getSettings } from '@/lib/settings';
import { fetchAllRows } from '@/lib/fetch-all-rows';
import Gallery from './Gallery';
import { onePerStoneAndShape, type GalleryPhoto, type GalleryShape, type GalleryStone } from '@/lib/semi-precious-gallery';
import { categoryCatalogues } from '@/lib/category-catalogues';

// A photos-only view of Semi Precious Beads (owner, 2026-12-16): a link of its
// own, like /accessories, with no purchase form. It sits under /po, so the
// sign-in middleware sends a signed-out visitor to the trade login first and
// back here afterwards.
const CATEGORY_ID = 45;

export const revalidate = 60;

export const metadata = {
  title: 'Semi Precious Beads — YOYO GEMS',
  description: 'Photos of every YOYO GEMS Semi Precious Beads stone, by shape.'
};

export default async function SemiPreciousPhotosPage() {
  const [{ data: shapes }, { data: colors }, { data: shapeSizes }, { data: stocked }, photos, shapesByPhoto, colorsByPhoto, settings] = await Promise.all([
    supabasePublic.from('category_shapes').select('shapes(id, name, sort_order, icon_key)').eq('category_id', CATEGORY_ID),
    supabasePublic.from('category_colors').select('colors(id, name, ref_photo_url, sort_order)').eq('category_id', CATEGORY_ID),
    supabasePublic.from('category_shape_sizes').select('shape_sizes(id, shape_id, size_mm)').eq('category_id', CATEGORY_ID),
    fetchAllRows<{ shape_size_id: number }>((from, to) =>
      supabasePublic.from('category_size_colors').select('shape_size_id', { count: 'exact' }).eq('category_id', CATEGORY_ID).range(from, to)),
    fetchAllRows<{ id: number; storage_path: string | null; drive_id: string | null; photo_crop: any; sort_order: number | null }>((from, to) =>
      supabasePublic.from('photos').select('id, storage_path, drive_id, photo_crop, sort_order', { count: 'exact' })
        .eq('category_id', CATEGORY_ID).eq('is_cover_only', false).order('sort_order').order('id').range(from, to)),
    joinRows('photo_shapes', 'shape_id'),
    joinRows('photo_colors', 'color_id'),
    getSettings()
  ]);

  // Sizes belong to the shape here: the photos carry no size tags. Only sizes
  // with at least one stone on the order form are shown.
  const stockedSizes = new Set((stocked || []).map((r) => r.shape_size_id));
  const sizesByShape = new Map<number, string[]>();
  for (const z of (shapeSizes || []).map((r: any) => r.shape_sizes).filter((z: any) => z && stockedSizes.has(z.id)).sort((a: any, b: any) => a.id - b.id)) {
    sizesByShape.set(z.shape_id, [...(sizesByShape.get(z.shape_id) || []), String(z.size_mm)]);
  }
  const colorRows = (colors || []).map((r: any) => r.colors).filter(Boolean)
    .sort((a: any, b: any) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.name.localeCompare(b.name));
  const colorIds = new Set<number>(colorRows.map((c: any) => c.id));

  const shapeList: GalleryShape[] = (shapes || []).map((r: any) => r.shapes).filter(Boolean)
    .sort((a: any, b: any) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.name.localeCompare(b.name))
    .map((s: any) => ({ id: s.id, name: s.name, sizes: sizesByShape.get(s.id) || [], icon: s.icon_key || null }));
  const shapeIds = new Set(shapeList.map((s) => s.id));

  const all: GalleryPhoto[] = [];
  for (const p of photos.data || []) {
    const url = photoUrl(p);
    const shapeId = (shapesByPhoto.get(p.id) || []).find((id) => shapeIds.has(id));
    const stoneId = (colorsByPhoto.get(p.id) || []).find((id) => colorIds.has(id));
    if (!url || !shapeId || !stoneId) continue;
    all.push({
      id: p.id,
      url,
      shapeId,
      stoneId,
      thumb: url.replace('/storage/v1/object/public/', '/storage/v1/render/image/public/') + '?width=480&quality=75'
    });
  }
  const items = onePerStoneAndShape(all);

  const stones: GalleryStone[] = colorRows
    .filter((c: any) => items.some((p) => p.stoneId === c.id))
    .map((c: any) => ({ id: c.id, name: c.name, swatch: c.ref_photo_url || null }));
  const shapesWithPhotos = shapeList.filter((s) => items.some((p) => p.shapeId === s.id));
  const digits = (settings.whatsapp_number || '').replace(/\D/g, '');
  const whatsapp = digits ? (digits.length === 10 ? `91${digits}` : digits) : null;

  return <Gallery shapes={shapesWithPhotos} stones={stones} photos={items} whatsapp={whatsapp} pdf={categoryCatalogues(CATEGORY_ID).find((c) => /Ask/.test(c.label))?.href ?? null} />;
}

// photo id -> linked ids, for this category's photos only.
async function joinRows(table: 'photo_shapes' | 'photo_colors', column: string) {
  const { data: rows } = await fetchAllRows<any>((from, to) =>
    supabasePublic.from(table).select(`photo_id, ${column}, photos!inner(category_id)`, { count: 'exact' })
      .eq('photos.category_id', CATEGORY_ID).range(from, to));
  const map = new Map<number, number[]>();
  for (const r of rows || []) map.set(r.photo_id, [...(map.get(r.photo_id) || []), r[column]]);
  return map;
}

import { NextRequest, NextResponse } from 'next/server';
import { isAdminAuthed } from '@/lib/auth';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { getCategoryPricing } from '@/lib/pricing';
import { fetchAdminColorCodes } from '@/lib/color-admin-codes';
import { orderCategoryColors } from '@/lib/category-color-order';
import { fittingSizes } from '@/lib/shape-size-fit';
import { fetchAllRows } from '@/lib/fetch-all-rows';
import { offersAllShapeSizes } from '@/lib/link-order-sizes';
import { sameSizeKey } from '@/lib/size-label';
import { weightList } from '@/lib/size-weights';

// Returns the shapes/colors/sizes linked to a category -- used by the admin
// "create order" builder to populate pickers as each category is added,
// without pulling the entire catalog upfront.
export async function GET(req: NextRequest, { params: paramsPromise }: { params: Promise<{ id: string }> }) {
  const params = await paramsPromise;
  if (!(await isAdminAuthed())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const categoryId = Number(params.id);
  // 0 = no category ("Stone to confirm"): the whole catalogue's shapes,
  // colours and sizes, so a line can be taken as colour + shape + size alone.
  if (categoryId === 0) return NextResponse.json(await wholeCatalogueOptions());

  const [{ data: catShapes }, { data: catColors }, { data: catSizes }, { data: catTags }] = await Promise.all([
    // ref_photo_url here is the category's own shape photo, which wins over the
    // shape's shared default -- same precedence the public category route uses.
    supabaseAdmin.from('category_shapes').select('shape_id, ref_photo_url').eq('category_id', categoryId),
    supabaseAdmin.from('category_colors').select('color_id').eq('category_id', categoryId),
    supabaseAdmin.from('category_shape_sizes').select('shape_size_id').eq('category_id', categoryId),
    supabaseAdmin.from('category_tags').select('tag_id').eq('category_id', categoryId)
  ]);

  const shapeIds = (catShapes || []).map((r: any) => r.shape_id);
  const colorIds = (catColors || []).map((r: any) => r.color_id);
  const sizeIds = (catSizes || []).map((r: any) => r.shape_size_id);
  const tagIds = (catTags || []).map((r: any) => r.tag_id);

  const [{ data: shapes }, { data: colors }, { data: sizes }, { data: tags }] = await Promise.all([
    shapeIds.length ? supabaseAdmin.from('shapes').select('id, name, icon_key, ref_photo_url').in('id', shapeIds).order('sort_order').order('name') : Promise.resolve({ data: [] }),
    colorIds.length ? supabaseAdmin.from('colors').select('id, name, hex_value, ref_photo_url, owner_category_id').in('id', colorIds).order('sort_order').order('name') : Promise.resolve({ data: [] }),
    sizeIds.length ? supabaseAdmin.from('shape_sizes').select('id, shape_id, size_mm').in('id', sizeIds) : Promise.resolve({ data: [] }),
    // Specifications too, so the standalone photo uploader can tag a batch with
    // everything a photo carries without a second trip per category.
    tagIds.length ? supabaseAdmin.from('tags').select('id, name').in('id', tagIds).order('name') : Promise.resolve({ data: [] })
  ]);

  const [pricing, codes] = await Promise.all([getCategoryPricing(categoryId, supabaseAdmin), fetchAdminColorCodes(supabaseAdmin, colorIds)]);

  // ?allSizes=1 (the admin order pickers): every shape the catalogue's stones
  // use and every size those shapes have, not only what is linked to this
  // stone -- a shape or size someone forgot to link is still orderable, and
  // is linked when the order is saved (lib/link-order-sizes; owner, 2026-12-08).
  const linkedSizes = fittingSizes(sizes || [], shapes || []);
  // Sizes that come in set weights (Swiss HHW): the weights to choose from.
  // Read on its own so a database without the column still loads the lists.
  const weightsBySize = new Map<number, string[]>();
  if (sizeIds.length) {
    const { data: weighted, error: weightError } = await supabaseAdmin.from('category_shape_sizes').select('shape_size_id, weight_options').eq('category_id', categoryId).not('weight_options', 'is', null);
    if (!weightError) for (const row of (weighted || []) as any[]) {
      const list = weightList(row.weight_options || []);
      if (list.length) weightsBySize.set(row.shape_size_id, list);
    }
  }
  let otherSizes: any[] = [];
  let otherShapes: any[] = [];
  // A stone whose sizes carry weights keeps its own size list, as Moissanite
  // does: a size from elsewhere would have no weight to choose.
  if (req.nextUrl.searchParams.get('allSizes') === '1' && offersAllShapeSizes(categoryId) && weightsBySize.size === 0) {
    // Shapes some stone carries: old, unlinked master rows stay out.
    const used = await fetchAllRows<{ shape_id: number }>((f, t) => supabaseAdmin.from('category_shapes').select('shape_id', { count: 'exact' }).order('category_id').order('shape_id').range(f, t));
    const onStone = new Set(shapeIds);
    const extraIds = [...new Set((used.data || []).map((r) => r.shape_id))].filter((id) => !onStone.has(id));
    if (extraIds.length) {
      const { data } = await supabaseAdmin.from('shapes').select('id, name, icon_key, ref_photo_url').in('id', extraIds).order('sort_order').order('name');
      otherShapes = data || [];
    }
    const allShapes = [...(shapes || []), ...otherShapes];
    const allShapeIds = allShapes.map((s: any) => s.id);
    const master = allShapeIds.length
      ? await fetchAllRows<any>((f, t) => supabaseAdmin.from('shape_sizes').select('id, shape_id, size_mm', { count: 'exact' }).in('shape_id', allShapeIds).order('id').range(f, t))
      : { data: [] as any[] };
    const have = new Set(linkedSizes.map((s: any) => `${s.shape_id}:${sameSizeKey(s.size_mm)}`));
    for (const s of fittingSizes(master.data || [], allShapes)) {
      const key = `${s.shape_id}:${sameSizeKey(s.size_mm)}`;
      if (have.has(key)) continue;
      have.add(key);
      otherSizes.push(s);
    }
  }

  return NextResponse.json({
    // Icons and reference photos are included so the admin builder's pickers
    // can look like the customer-facing ones instead of bare native selects.
    shapes: (shapes || []).map((s: any) => {
      const link: any = (catShapes || []).find((l: any) => l.shape_id === s.id);
      return { id: s.id, name: s.name, iconKey: s.icon_key, refPhotoUrl: link?.ref_photo_url || s.ref_photo_url || null };
    }).concat(otherShapes.map((s: any) => ({ id: s.id, name: s.name, iconKey: s.icon_key, refPhotoUrl: s.ref_photo_url || null, notLinked: true }))),
    // adminCode: the owner's own code, shown after the name in admin only.
    colors: orderCategoryColors((colors || []) as any[], categoryId).map((c: any) => ({ id: c.id, name: c.name, hex: c.hex_value, refPhotoUrl: c.ref_photo_url, adminCode: codes[c.id] || null })),
    // A 6x9 linked under Square or 3x4 under Round is left out (lib/shape-size-fit).
    sizes: [
      ...linkedSizes.map((s: any) => ({ id: s.id, shapeId: s.shape_id, sizeMm: s.size_mm, ...(weightsBySize.has(s.id) ? { weightOptions: weightsBySize.get(s.id) } : {}) })),
      // notLinked: shown in admin, linked to this stone once ordered.
      ...otherSizes.map((s: any) => ({ id: s.id, shapeId: s.shape_id, sizeMm: s.size_mm, notLinked: true }))
    ],
    tags: (tags || []).map((t: any) => ({ id: t.id, name: t.name })),
    pricing
  });
}

async function wholeCatalogueOptions() {
  const [{ data: shapes }, { data: colors }, sizes] = await Promise.all([
    supabaseAdmin.from('shapes').select('id, name, icon_key, ref_photo_url').order('sort_order').order('name'),
    supabaseAdmin.from('colors').select('id, name, hex_value, ref_photo_url, owner_category_id').order('sort_order').order('name'),
    fetchAllRows<{ id: number; shape_id: number; size_mm: string }>((from, to) => supabaseAdmin.from('shape_sizes').select('id, shape_id, size_mm', { count: 'exact' }).order('id').range(from, to))
  ]);
  // Only shapes and colours some category carries: old, unlinked master rows stay out.
  const [shapeLinks, colorLinks, sizeLinks] = await Promise.all([
    fetchAllRows<{ category_id: number; shape_id: number }>((from, to) => supabaseAdmin.from('category_shapes').select('category_id, shape_id', { count: 'exact' }).order('category_id').order('shape_id').range(from, to)),
    fetchAllRows<{ category_id: number; color_id: number }>((from, to) => supabaseAdmin.from('category_colors').select('category_id, color_id', { count: 'exact' }).order('category_id').order('color_id').range(from, to)),
    fetchAllRows<{ category_id: number; shape_size_id: number }>((from, to) => supabaseAdmin.from('category_shape_sizes').select('category_id, shape_size_id', { count: 'exact' }).order('category_id').order('shape_size_id').range(from, to))
  ]);
  const usedShapes = new Set((shapeLinks.data || []).map((r) => r.shape_id));
  const usedColors = new Set((colorLinks.data || []).map((r) => r.color_id));
  const usedSizes = new Set((sizeLinks.data || []).map((r) => r.shape_size_id));
  const shapeList = (shapes || []).filter((s: any) => usedShapes.has(s.id));
  const colorList = orderCategoryColors((colors || []).filter((c: any) => usedColors.has(c.id)), null);
  const codes = await fetchAdminColorCodes(supabaseAdmin, colorList.map((c: any) => c.id));
  return {
    shapes: shapeList.map((s: any) => ({ id: s.id, name: s.name, iconKey: s.icon_key, refPhotoUrl: s.ref_photo_url || null })),
    colors: colorList.map((c: any) => ({ id: c.id, name: c.name, hex: c.hex_value, refPhotoUrl: c.ref_photo_url, adminCode: codes[c.id] || null })),
    sizes: fittingSizes((sizes.data || []).filter((s) => usedSizes.has(s.id)), shapeList).map((s: any) => ({ id: s.id, shapeId: s.shape_id, sizeMm: s.size_mm })),
    tags: [],
    pricing: null,
    // What each category carries, so picks made without a category narrow the
    // other lists and the category list (lib/any-category-facets).
    categories: catalogueOf(shapeLinks.data || [], colorLinks.data || [], sizeLinks.data || [])
  };
}

function catalogueOf(shapes: { category_id: number; shape_id: number }[], colors: { category_id: number; color_id: number }[], sizes: { category_id: number; shape_size_id: number }[]) {
  const byId = new Map<number, { id: number; shapeIds: number[]; colorIds: number[]; sizeIds: number[] }>();
  const of = (id: number) => { if (!byId.has(id)) byId.set(id, { id, shapeIds: [], colorIds: [], sizeIds: [] }); return byId.get(id)!; };
  for (const r of shapes) of(r.category_id).shapeIds.push(r.shape_id);
  for (const r of colors) of(r.category_id).colorIds.push(r.color_id);
  for (const r of sizes) of(r.category_id).sizeIds.push(r.shape_size_id);
  return [...byId.values()];
}

import { sizeFitsShape } from '@/lib/shape-size-fit';
import { RAINBOW_CATEGORY_ID } from '@/lib/order-specs';

// Admin orders: the Shape and Size lists offer every shape the stones use and
// every size a shape has, not only the ones already linked to the stone
// (owner, 2026-12-08: Hole Punched had no plain Baguette, so its 2.5x5 never
// showed). A shape or size picked that way is linked to the stone before the
// order is checked, so it shows there from then on. Nothing is ever unlinked.
//
// Rainbow Corundum and Moissanite keep their own size lists: their sizes
// carry per-size settings (stone counts, the supplier chart).
export const FIXED_SIZE_CATEGORY_IDS = new Set([RAINBOW_CATEGORY_ID, 34]);

export function offersAllShapeSizes(categoryId: number): boolean {
  return Number.isInteger(categoryId) && categoryId > 0 && !FIXED_SIZE_CATEGORY_IDS.has(categoryId);
}

type Line = { categoryId: number; shapeId: number; sizeId: number | null };

/** Links each line's shape and size to its stone. Returns how many links were made. */
export async function linkOrderSizes(lines: Line[], database: any): Promise<number> {
  const wanted = new Map<string, Line>();
  const shapeOnly = new Map<string, { categoryId: number; shapeId: number }>();
  for (const l of lines) {
    const categoryId = Number(l.categoryId), shapeId = Number(l.shapeId), sizeId = l.sizeId == null ? null : Number(l.sizeId);
    if (!offersAllShapeSizes(categoryId) || !shapeId) continue;
    if (sizeId) wanted.set(`${categoryId}:${sizeId}`, { categoryId, shapeId, sizeId });
    else shapeOnly.set(`${categoryId}:${shapeId}`, { categoryId, shapeId });
  }
  let made = 0;
  // A line with no size yet (a custom size) still needs its shape on the stone.
  for (const l of shapeOnly.values()) {
    const { data: shape } = await database.from('shapes').select('id').eq('id', l.shapeId).maybeSingle();
    if (!shape) continue;
    const { data: linked } = await database.from('category_shapes').select('shape_id').eq('category_id', l.categoryId).eq('shape_id', l.shapeId).maybeSingle();
    if (linked) continue;
    const { error } = await database.from('category_shapes').upsert({ category_id: l.categoryId, shape_id: l.shapeId }, { onConflict: 'category_id,shape_id', ignoreDuplicates: true });
    if (error) throw Error('Could not add the shape to this stone. Please retry.');
    made++;
  }
  if (!wanted.size) return made;
  const sizeIds = [...new Set([...wanted.values()].map((l) => l.sizeId!))];
  const { data: sizes, error } = await database.from('shape_sizes').select('id, shape_id, size_mm').in('id', sizeIds);
  if (error) throw Error('Could not check the sizes. Please retry.');
  const shapeIds = [...new Set((sizes || []).map((s: any) => s.shape_id))];
  const { data: shapes } = shapeIds.length ? await database.from('shapes').select('id, name').in('id', shapeIds) : { data: [] };
  const shapeName = new Map<number, string>((shapes || []).map((s: any) => [s.id, s.name]));
  const sizeOf = new Map<number, any>((sizes || []).map((s: any) => [s.id, s]));
  for (const l of wanted.values()) {
    const size = sizeOf.get(l.sizeId!);
    // Only a real size of the line's own shape, and one that fits it.
    if (!size || size.shape_id !== l.shapeId || !sizeFitsShape(shapeName.get(size.shape_id), size.size_mm)) continue;
    const { data: linked } = await database.from('category_shape_sizes').select('shape_size_id').eq('category_id', l.categoryId).eq('shape_size_id', l.sizeId).maybeSingle();
    if (linked) continue;
    const [shapeLink, sizeLink] = await Promise.all([
      database.from('category_shapes').upsert({ category_id: l.categoryId, shape_id: l.shapeId }, { onConflict: 'category_id,shape_id', ignoreDuplicates: true }),
      database.from('category_shape_sizes').upsert({ category_id: l.categoryId, shape_size_id: l.sizeId }, { onConflict: 'category_id,shape_size_id', ignoreDuplicates: true })
    ]);
    if (shapeLink.error || sizeLink.error) throw Error('Could not add the size to this stone. Please retry.');
    made++;
  }
  return made;
}

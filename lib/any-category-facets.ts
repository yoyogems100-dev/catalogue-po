// Admin › New order with no category chosen (owner, 2026-12-07): the category
// is optional, but each pick still narrows the rest. A colour offers only the
// shapes and sizes some stone carries in it, a shape only its colours and
// sizes, and the category list shows only the stones carrying every pick.
import type { AllowedColors, SizeGroup, FacetRow } from './faceted-picker';

export type CategoryCarries = { id: number; shapeIds: number[]; colorIds: number[]; sizeIds: number[] };

/** For each shape_sizes row, the colours any category carrying that row has. */
export function colorsBySizeRow(categories: CategoryCarries[]): AllowedColors {
  const map = new Map<number, Set<number>>();
  for (const cat of categories) {
    for (const sizeId of cat.sizeIds) {
      let set = map.get(sizeId);
      if (!set) map.set(sizeId, (set = new Set()));
      for (const c of cat.colorIds) set.add(c);
    }
  }
  return map;
}

/**
 * Categories carrying every picked shape and colour, and every picked size
 * (in one of the picked shapes, or any shape when none is picked).
 */
export function categoriesForPicks<R extends FacetRow>(
  categories: CategoryCarries[],
  groups: SizeGroup<R>[],
  picks: { shapeIds: number[]; colorIds: number[]; sizeIdxs: number[] }
): number[] {
  return categories
    .filter((cat) => {
      const shapes = new Set(cat.shapeIds), colors = new Set(cat.colorIds), sizes = new Set(cat.sizeIds);
      if (!picks.shapeIds.every((id) => shapes.has(id))) return false;
      if (!picks.colorIds.every((id) => colors.has(id))) return false;
      return picks.sizeIdxs.every((i) => (groups[i]?.rows || []).some((r) => sizes.has(r.id) && (!picks.shapeIds.length || picks.shapeIds.includes(r.shapeId))));
    })
    .map((cat) => cat.id);
}

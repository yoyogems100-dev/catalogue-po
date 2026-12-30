/** A price cell is "sizeId:groupId", the key the Pricing page uses throughout. */
export const cellKey = (shapeSizeId: number, groupId: number) => `${shapeSizeId}:${groupId}`;

/**
 * Which sizes, price columns and shapes hold at least one of these cells, so
 * the Pricing page can leave out the empty ones. Columns are per shape: one
 * priced only for Round says nothing under Oval.
 */
export function pricedParts(cells: Iterable<string>, sizes: { id: number; shapeId: number }[]) {
  const shapeOf = new Map(sizes.map((s) => [s.id, s.shapeId]));
  const sizeIds = new Set<number>();
  const shapeIds = new Set<number>();
  const columnsByShape = new Map<number, Set<number>>();
  for (const cell of cells) {
    const [sizeId, groupId] = cell.split(':').map(Number);
    const shapeId = shapeOf.get(sizeId);
    if (shapeId === undefined) continue; // a size since removed from the category
    sizeIds.add(sizeId);
    shapeIds.add(shapeId);
    if (!columnsByShape.has(shapeId)) columnsByShape.set(shapeId, new Set());
    columnsByShape.get(shapeId)!.add(groupId);
  }
  return { sizeIds, shapeIds, columnsByShape };
}

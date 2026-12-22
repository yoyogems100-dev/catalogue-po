/**
 * Categories sold as two separate price lists by shape, never printed together:
 * - Excellent (57): Fancy shapes -- exactly the 20 on the owner's sheet of
 *   2026-12-21 -- and Regular, which is every other shape.
 * - Coloured CZ (12): Rose Cut, with its own colours, and every other shape.
 */
export type ShapeGroup = 'fancy' | 'regular' | 'rose-cut' | 'other';

export const SHAPE_GROUP_LABEL: Record<ShapeGroup, string> = { fancy: 'Fancy shapes', regular: 'Regular', 'rose-cut': 'Rose Cut', other: 'Other shapes' };

/** `shapes` belong to the first list, every other shape to the second. */
const SPLITS: Record<number, { groups: [ShapeGroup, ShapeGroup]; shapes: ReadonlySet<number> }> = {
  /** Kite, Hexagon Queen/Step, Bucket, Long Diamond, Long Hexagon, Eight Diagram, Arrow, Lozenge, Pentagon,
      Shield, Half Moon, Gourd, D-Cut, Leaf Clover, Lily, Diamond Shape, Special Pear, Rose Cut, Trapezoid. */
  57: { groups: ['fancy', 'regular'], shapes: new Set([10, 11, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 24, 25, 26, 27, 28, 29, 30, 31]) },
  12: { groups: ['rose-cut', 'other'], shapes: new Set([21]) }
};

/** The lists a category splits into; empty for a category with one list. */
export function shapeGroupsFor(categoryId: number | null | undefined): ShapeGroup[] {
  return (categoryId && SPLITS[categoryId]?.groups) || [];
}

export function shapeGroupOf(categoryId: number, shapeId: number): ShapeGroup | null {
  const split = SPLITS[categoryId];
  return split ? split.groups[split.shapes.has(shapeId) ? 0 : 1] : null;
}

/** A group from a request, or null when it isn't one of this category's. */
export function parseShapeGroup(categoryId: number, raw: unknown): ShapeGroup | null {
  return shapeGroupsFor(categoryId).find((g) => g === raw) ?? null;
}

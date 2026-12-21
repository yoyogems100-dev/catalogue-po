/**
 * Categories sold as two separate price lists by shape. Excellent (57) has
 * Fancy shapes -- exactly the 20 on the owner's sheet of 2026-12-21 -- and
 * Regular, which is every other shape. The two are never printed together.
 */
export type ShapeGroup = 'fancy' | 'regular';

export const SHAPE_GROUP_LABEL: Record<ShapeGroup, string> = { fancy: 'Fancy shapes', regular: 'Regular' };

/** Kite, Hexagon Queen/Step, Bucket, Long Diamond, Long Hexagon, Eight Diagram, Arrow, Lozenge, Pentagon,
    Shield, Half Moon, Gourd, D-Cut, Leaf Clover, Lily, Diamond Shape, Special Pear, Rose Cut, Trapezoid. */
const FANCY_SHAPE_IDS: Record<number, ReadonlySet<number>> = {
  57: new Set([10, 11, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 24, 25, 26, 27, 28, 29, 30, 31])
};

/** The lists a category splits into; empty for a category with one list. */
export function shapeGroupsFor(categoryId: number | null | undefined): ShapeGroup[] {
  return categoryId && FANCY_SHAPE_IDS[categoryId] ? ['fancy', 'regular'] : [];
}

export function shapeGroupOf(categoryId: number, shapeId: number): ShapeGroup | null {
  const fancy = FANCY_SHAPE_IDS[categoryId];
  return fancy ? (fancy.has(shapeId) ? 'fancy' : 'regular') : null;
}

/** A group from a request, or null when it isn't one of this category's. */
export function parseShapeGroup(categoryId: number, raw: unknown): ShapeGroup | null {
  return shapeGroupsFor(categoryId).find((g) => g === raw) ?? null;
}

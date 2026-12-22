import type { AllowedColors } from './faceted-picker';

/**
 * A shape with a colour range of its own inside a larger category. Coloured CZ
 * (12), Rose Cut (21): only the 36 colours of its own chart, F-01 to F-36, and
 * no other CZ shape comes in those (owner, 2026-12-22). Kept as a rule: one row
 * in category_size_colors would oblige every CZ size to list its colours.
 */
const OWN_COLORS: Record<number, { shapeId: number; code: RegExp }> = { 12: { shapeId: 21, code: /^F-\d{2}(\s|$)/ } };

export function hasOwnColors(categoryId: number): boolean {
  return categoryId in OWN_COLORS;
}

/** Whether this category offers the shape in this colour, going by the rule above only. */
export function colorFitsShape(categoryId: number, shapeId: number, colorName: string): boolean {
  const rule = OWN_COLORS[categoryId];
  return !rule || (shapeId === rule.shapeId) === rule.code.test(colorName);
}

/** Whether a price column covers any colour this shape comes in; always true without a rule. */
export function columnFitsShape(categoryId: number, shapeId: number, columnColors: string[]): boolean {
  return !hasOwnColors(categoryId) || columnColors.some((name) => colorFitsShape(categoryId, shapeId, name));
}

/** The rule as a size -> colours map for the pickers; null when the category has none. */
export function ownColorsBySize(categoryId: number, sizes: { id: number; shapeId: number }[], colors: { id: number; name: string }[]): AllowedColors {
  const rule = OWN_COLORS[categoryId];
  if (!rule) return null;
  const own = new Set(colors.filter((c) => rule.code.test(c.name)).map((c) => c.id));
  const rest = new Set(colors.filter((c) => !own.has(c.id)).map((c) => c.id));
  return new Map(sizes.map((s) => [s.id, s.shapeId === rule.shapeId ? own : rest]));
}

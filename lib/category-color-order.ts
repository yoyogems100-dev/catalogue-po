/**
 * Colour lists for one category: the category's own colours first, then the
 * shared master colours, and last any colour another category owns that got
 * linked here (Glass Stones' "Pink" on 5A CZ, say). Category-owned colours
 * number from 1 within their own category, so on sort_order alone they jump
 * ahead of every shared colour in whichever category they are linked to.
 *
 * Stable: within each group the incoming order (sort_order, then name) stays.
 * With no category (the "any category" list), owned colours go after shared.
 */
export function orderCategoryColors<T extends { owner_category_id?: number | null }>(rows: T[], categoryId: number | null): T[] {
  const rank = (c: T) => (c.owner_category_id == null ? 1 : categoryId != null && c.owner_category_id === categoryId ? 0 : 2);
  return rows.map((c, i) => ({ c, i })).sort((a, b) => rank(a.c) - rank(b.c) || a.i - b.i).map((x) => x.c);
}

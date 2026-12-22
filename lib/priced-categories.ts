import { supabaseAdmin } from '@/lib/supabase-admin';
import { fetchAllRows } from '@/lib/fetch-all-rows';
import { shapeGroupOf, shapeGroupsFor, type ShapeGroup } from '@/lib/shape-groups';
import { parseCurrency, type PriceCurrency } from '@/lib/price-currency';

// Apart from lib/price-list-data.ts on purpose: that file reads photos from
// public/ by a computed path, so a page importing it is packed with the whole
// folder and the deploy goes over the Hobby plan's 12 functions.

export type PricedCategory = { id: number; name: string; slug: string; sizes: number; pricedSizes: number; currency: PriceCurrency;
  /** Excellent and Coloured CZ: each of their two lists that has prices. Empty for everyone else. */
  groups: { group: ShapeGroup; sizes: number; pricedSizes: number }[] };

/**
 * Every category with at least one saved price, in catalogue order, with how
 * many of its linked sizes carry a price. Drives the Pricing page's list of
 * downloadable price lists and the all-categories PDF.
 */
export async function pricedCategories(): Promise<PricedCategory[]> {
  const { data: prices } = await fetchAllRows<{ category_id: number; shape_size_id: number }>((from, to) =>
    // Ordered on the whole key, so pages never overlap or skip a row.
    supabaseAdmin.from('shape_size_prices').select('category_id, shape_size_id', { count: 'exact' })
      .not('price_inr', 'is', null).order('category_id').order('shape_id').order('shape_size_id').order('price_group_id').range(from, to));
  const pricedByCategory = new Map<number, Set<number>>();
  (prices || []).forEach((p) => {
    if (!pricedByCategory.has(p.category_id)) pricedByCategory.set(p.category_id, new Set());
    pricedByCategory.get(p.category_id)!.add(p.shape_size_id);
  });
  const ids = [...pricedByCategory.keys()];
  if (!ids.length) return [];

  const [{ data: categories }, { data: links }] = await Promise.all([
    supabaseAdmin.from('categories').select('*').in('id', ids).order('num'),
    fetchAllRows<{ category_id: number; shape_size_id: number; shape_sizes: any }>((from, to) =>
      supabaseAdmin.from('category_shape_sizes').select('category_id, shape_size_id, shape_sizes(shape_id)', { count: 'exact' })
        .in('category_id', ids).order('category_id').order('shape_size_id').range(from, to))
  ]);
  const linked = new Map<number, Set<number>>();
  (links || []).forEach((l) => {
    if (!linked.has(l.category_id)) linked.set(l.category_id, new Set());
    linked.get(l.category_id)!.add(l.shape_size_id);
  });

  return (categories || []).map((c: any) => {
    const sizes = linked.get(c.id) || new Set<number>();
    const priced = pricedByCategory.get(c.id)!;
    // Only sizes still linked to the category count -- a price left on a
    // size since removed from it is not on the price list.
    const pricedSizes = [...priced].filter((id) => sizes.has(id)).length;
    const groups = shapeGroupsFor(c.id).map((group) => {
      const own = (links || []).filter((l) => l.category_id === c.id && shapeGroupOf(c.id, l.shape_sizes?.shape_id) === group);
      return { group, sizes: own.length, pricedSizes: own.filter((l) => priced.has(l.shape_size_id)).length };
    }).filter((g) => g.pricedSizes > 0);
    return { id: c.id, name: c.name, slug: c.slug, sizes: sizes.size, pricedSizes, currency: parseCurrency(c.price_currency), groups };
  }).filter((c) => c.pricedSizes > 0);
}

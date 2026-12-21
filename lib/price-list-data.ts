import { supabaseAdmin } from '@/lib/supabase-admin';
import { getSettings } from '@/lib/settings';
import { getPdfLogoDataUrl } from '@/lib/pdf/brand';
import { priceColumns, groupsInScope, showShapeHeadings, withoutCategoryPrefix } from '@/lib/price-columns';
import { customerListEntries } from '@/lib/customer-prices';
import { loadColorChart } from '@/lib/price-color-chart';
import { publicThumbDataUrl } from '@/lib/pdf/image-data-url';
import { fetchAllRows } from '@/lib/fetch-all-rows';
import { compareSizes } from '@/lib/price-filter';
import type { PriceListData, PriceListShapeSection } from '@/lib/pdf/PriceListPdfDocument';
import { parseCurrency, type PriceCurrency } from '@/lib/price-currency';

/** Categories whose price list shows each shape's photo beside its table: Moissanite. */
const SHAPE_PHOTO_CATEGORIES = new Set([34]);

export type PricedCategory = { id: number; name: string; slug: string; sizes: number; pricedSizes: number; currency: PriceCurrency };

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
    fetchAllRows<{ category_id: number; shape_size_id: number }>((from, to) =>
      supabaseAdmin.from('category_shape_sizes').select('category_id, shape_size_id', { count: 'exact' })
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
    return { id: c.id, name: c.name, slug: c.slug, sizes: sizes.size, pricedSizes, currency: parseCurrency(c.price_currency) };
  }).filter((c) => c.pricedSizes > 0);
}

/**
 * The plain price list's contents: a table per shape, one column per colour
 * group, holding the default prices or a customer's saved copy (listId).
 * Sizes with no price in any column are left out. `currency` RMB prints an
 * RMB-priced category's supplier RMB prices; otherwise rupees.
 */
export async function loadStandardPriceList(
  categoryId: number,
  opts: { customerName?: string | null; date?: string; listId?: number | null; currency?: PriceCurrency } = {}
): Promise<{ data: PriceListData } | { error: string; status: number }> {
  const [{ data: category }, { data: shapeLinks }, { data: groups }, { data: prices }, { data: categoryColors }, { data: groupMembers }, settings] = await Promise.all([
    supabaseAdmin.from('categories').select('*').eq('id', categoryId).single(),
    supabaseAdmin.from('category_shapes').select('shape_id, ref_photo_url, shapes(id, name, ref_photo_url)').eq('category_id', categoryId),
    supabaseAdmin.from('color_price_groups').select('id, name, is_catch_all, category_id').order('sort_order'),
    supabaseAdmin.from('shape_size_prices').select('shape_id, shape_size_id, price_group_id, price_inr, price_rmb').eq('category_id', categoryId),
    supabaseAdmin.from('category_colors').select('color_id, colors(name)').eq('category_id', categoryId),
    supabaseAdmin.from('color_price_group_members').select('group_id, color_id'),
    getSettings()
  ]);

  if (!category) return { error: 'Category not found', status: 404 };

  const shapeIds = (shapeLinks || []).map((s: any) => s.shape_id);
  const { data: sizeLinks } = shapeIds.length
    ? await supabaseAdmin.from('category_shape_sizes').select('shape_size_id, shape_sizes(id, shape_id, size_mm)').eq('category_id', categoryId)
    : { data: [] };

  const sizesByShape: Record<number, { id: number; sizeMm: string }[]> = {};
  (sizeLinks || []).forEach((s: any) => {
    const shapeId = s.shape_sizes.shape_id;
    if (!sizesByShape[shapeId]) sizesByShape[shapeId] = [];
    sizesByShape[shapeId].push({ id: s.shape_sizes.id, sizeMm: s.shape_sizes.size_mm });
  });
  Object.values(sizesByShape).forEach((list) =>
    list.sort((a, b) => compareSizes(a.sizeMm, b.sizeMm))
  );

  // RMB only where the category is priced in RMB and it's the default list
  // (a customer's saved prices are rupees).
  const currency: PriceCurrency = opts.currency === 'RMB' && parseCurrency((category as any).price_currency) === 'RMB' && !opts.listId ? 'RMB' : 'INR';
  const priceField = currency === 'RMB' ? 'price_rmb' : 'price_inr';
  const priceLookup = new Map<string, number>();
  const customer = opts.listId ? await customerListEntries(categoryId, opts.listId) : null;
  if (opts.listId && !customer) return { error: 'That customer’s prices were not found.', status: 404 };
  if (customer) customer.entries.forEach((e) => priceLookup.set(`${e.shapeSizeId}:${e.groupId}`, e.price));
  else (prices || []).forEach((p: any) => { if (p[priceField] !== null) priceLookup.set(`${p.shape_size_id}:${p.price_group_id}`, Number(p[priceField])); });

  const colorsFormatted = (categoryColors || [])
    .map((row: any) => ({ id: row.color_id, name: (Array.isArray(row.colors) ? row.colors[0] : row.colors)?.name }))
    .filter((c: any): c is { id: number; name: string } => Boolean(c.name));
  // Same columns and the same naming rule the admin table uses, so the PDF a
  // customer receives matches the screen the price was typed into.
  const columns = priceColumns(groupsInScope(groups || [], categoryId), colorsFormatted, groupMembers || [], categoryId);
  // A column with no price in it at all (e.g. "All other colors" on a
  // white-only list) is a column of dashes: leave it off.
  const pricedGroupIds = new Set([...priceLookup.keys()].map((k) => Number(k.split(':')[1])));
  const groupsFormatted = columns
    .map((c) => ({ id: c.groupId, name: withoutCategoryPrefix(c.label, category.name), colors: c.colors }))
    .filter((g) => pricedGroupIds.has(g.id));

  // Only priced sizes are listed, and only shapes that have one get a
  // section -- a row of dashes, or a whole empty table, says nothing.
  const priced = (shapeLinks || [])
    .map((s: any) => {
      const sizes = sizesByShape[s.shape_id] || [];
      const rows = sizes.map((size) => {
        const rowPrices: Record<number, number | null> = {};
        groupsFormatted.forEach((g: { id: number }) => {
          const price = priceLookup.get(`${size.id}:${g.id}`);
          rowPrices[g.id] = price ?? null;
        });
        return { sizeMm: size.sizeMm, prices: rowPrices };
      }).filter((r) => Object.values(r.prices).some((v) => v !== null));
      return { shapeName: s.shapes.name, rows, photo: (s.ref_photo_url || s.shapes.ref_photo_url || null) as string | null };
    })
    .filter((section) => section.rows.length > 0)
    // Round first, the way every supplier sheet and our own chart run.
    .sort((a, b) => Number(b.shapeName === 'Round') - Number(a.shapeName === 'Round'));
  const withPhotos = SHAPE_PHOTO_CATEGORIES.has(categoryId);
  const sections: PriceListShapeSection[] = await Promise.all(priced.map(async ({ photo, ...section }) => (
    withPhotos ? { ...section, image: await publicThumbDataUrl(photo) } : section
  )));

  return {
    data: {
      categoryName: category.name,
      generatedAt: new Date().toISOString(),
      groups: groupsFormatted,
      // With one shape there is nothing to tell apart, so the table needs no
      // heading over it -- most of these categories are round only.
      showShapeHeadings: showShapeHeadings(sections.length),
      sections,
      priceUnit: (category as any).price_unit ?? null,
      currency,
      logoUrl: await getPdfLogoDataUrl(),
      contactWhatsapp: settings.whatsapp_number || null,
      contactLocation: settings.location || null,
      customerName: opts.customerName || null,
      date: opts.date || null,
      colorChart: sections.length ? await loadColorChart(categoryId) : null
    }
  };
}

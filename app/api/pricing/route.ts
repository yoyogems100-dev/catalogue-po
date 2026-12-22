import { NextRequest, NextResponse } from 'next/server';
import { isAdminAuthed } from '@/lib/auth';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { hasOwnColors } from '@/lib/shape-colors';
import { priceColumns, groupsInScope, withoutCategoryPrefix } from '@/lib/price-columns';
import { normalizePriceUnit, PRICE_UNIT_MAX } from '@/lib/price-unit';
import { parseQuantityFields, quantityFieldFor, QUANTITY_FIELDS_SETTING_KEY } from '@/lib/quantity-field';
import { catalogueChanged } from '@/lib/catalogue-cache';
import { categoryCurrency, getPriceFormulas, getRmbMultiplier, savePriceFormula } from '@/lib/price-currency-server';
import { RMB_MULTIPLIER_KEY, inrToRmb, parseCurrency, parseMultiplier } from '@/lib/price-currency';
import { parseFormula, rupeePrice, type PriceFormula } from '@/lib/price-formula';

export async function GET(req: NextRequest) {
  if (!(await isAdminAuthed())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const categoryId = Number(req.nextUrl.searchParams.get('category_id'));
  if (!categoryId) return NextResponse.json({ error: 'category_id required' }, { status: 400 });

  const [{ data: shapes }, { data: groups }, { data: prices }, { data: categoryColors }, { data: groupMembers }, { data: category }, { data: quantitySetting } ] = await Promise.all([
    supabaseAdmin
      .from('category_shapes')
      .select('shape_id, shapes(id, name)')
      .eq('category_id', categoryId),
    supabaseAdmin.from('color_price_groups').select('id, name, sort_order, is_catch_all, category_id').order('sort_order'),
    supabaseAdmin.from('shape_size_prices').select('shape_id, shape_size_id, price_group_id, price_inr, price_rmb').eq('category_id', categoryId),
    supabaseAdmin.from('category_colors').select('color_id, colors(name, ref_photo_url)').eq('category_id', categoryId),
    supabaseAdmin.from('color_price_group_members').select('group_id, color_id'),
    supabaseAdmin.from('categories').select('*').eq('id', categoryId).single(),
    supabaseAdmin.from('settings').select('value').eq('key', QUANTITY_FIELDS_SETTING_KEY).maybeSingle()
  ]);

  const currency = parseCurrency((category as any)?.price_currency);
  const [multiplier, formulas] = await Promise.all([getRmbMultiplier(), getPriceFormulas()]);
  const shapeIds = (shapes || []).map((s: any) => s.shape_id);
  const { data: sizes } = shapeIds.length
    ? await supabaseAdmin
        .from('category_shape_sizes')
        .select('shape_size_id, shape_sizes(id, shape_id, size_mm)')
        .eq('category_id', categoryId)
    : { data: [] };

  const sizesFormatted = (sizes || []).map((s: any) => ({ id: s.shape_sizes.id, shapeId: s.shape_sizes.shape_id, sizeMm: s.shape_sizes.size_mm }));
  const shapesWithSizes = new Set(sizesFormatted.map((s) => s.shapeId));

  const colorsFormatted = (categoryColors || [])
    .map((row: any) => ({ id: row.color_id, name: (Array.isArray(row.colors) ? row.colors[0] : row.colors)?.name }))
    .filter((c: any): c is { id: number; name: string } => Boolean(c.name));

  return NextResponse.json({
    // A shape with no size linked to this category has nothing to price, so
    // its tab opened onto an empty table. Ruby Synthetic had four of those.
    shapes: (shapes || []).map((s: any) => ({ id: s.shapes.id, name: s.shapes.name })).filter((s: any) => shapesWithSizes.has(s.id)),
    sizes: sizesFormatted,
    columns: priceColumns(groupsInScope(groups || [], categoryId), colorsFormatted, groupMembers || [], categoryId)
      .map((c) => ({ ...c, label: withoutCategoryPrefix(c.label, (category as any)?.name) })),
    // The stones shown under CZ Rose Cut's table, by colour name.
    colorPhotos: hasOwnColors(categoryId)
      ? Object.fromEntries((categoryColors || []).map((row: any) => (Array.isArray(row.colors) ? row.colors[0] : row.colors)).filter((c: any) => c?.name && c.ref_photo_url).map((c: any) => [c.name, c.ref_photo_url]))
      : {},
    prices: (prices || []).map((p: any) => ({ shapeId: p.shape_id, shapeSizeId: p.shape_size_id, groupId: p.price_group_id, priceInr: p.price_inr, priceRmb: p.price_rmb })),
    // RMB categories are typed in RMB; rupees = RMB x multiplier, or the
    // category's own calculation when it has one.
    currency,
    multiplier,
    formula: formulas[categoryId] || null,
    // null means "piece" in the column; the UI and the PDFs resolve that
    // through priceUnitLabel() rather than each guessing a default.
    priceUnit: (category as any)?.price_unit ?? null,
    quantityField: quantityFieldFor(parseQuantityFields(quantitySetting?.value), categoryId)
  });
}

export async function PATCH(req: NextRequest) {
  if (!(await isAdminAuthed())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  catalogueChanged();
  const { category_id, shape_id, shape_size_id, price_group_id, price_inr, price_rmb } = await req.json();
  const rmbCategory = (await categoryCurrency(Number(category_id))) === 'RMB';
  // An RMB category's cell is its RMB price; the rupee price follows from it.
  const typed = rmbCategory ? price_rmb : price_inr;
  if (!category_id || !shape_id || !shape_size_id || !price_group_id) {
    return NextResponse.json({ error: 'category_id, shape_id, shape_size_id, price_group_id required' }, { status: 400 });
  }
  if (typed === null || typed === '' || typed === undefined) {
    const { error } = await supabaseAdmin
      .from('shape_size_prices')
      .delete()
      .match({ category_id, shape_id, shape_size_id, price_group_id });
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ ok: true });
  }
  let rupees: number | null = null;
  if (rmbCategory) {
    const [multiplier, formulas, { data: size }] = await Promise.all([
      getRmbMultiplier(), getPriceFormulas(),
      supabaseAdmin.from('shape_sizes').select('size_mm').eq('id', shape_size_id).maybeSingle()
    ]);
    if (!size) return NextResponse.json({ error: 'That size was not found.' }, { status: 400 });
    rupees = rupeePrice(Number(typed), size.size_mm, formulas[Number(category_id)] || null, multiplier);
  }
  const { error } = await supabaseAdmin
    .from('shape_size_prices')
    .upsert(
      rmbCategory
        ? { category_id, shape_id, shape_size_id, price_group_id, price_rmb: Number(typed), price_inr: rupees }
        : { category_id, shape_id, shape_size_id, price_group_id, price_inr },
      { onConflict: 'category_id,shape_id,shape_size_id,price_group_id' }
    );
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}

// The unit a category's prices are quoted in ("per piece", "per strip"). It
// sits here rather than on the category CRUD route because it is only ever
// edited from the pricing screen, beside the prices it describes.
export async function PUT(req: NextRequest) {
  if (!(await isAdminAuthed())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  catalogueChanged();
  const { category_id, price_unit } = await req.json();
  if (!category_id) return NextResponse.json({ error: 'category_id required' }, { status: 400 });
  const unit = normalizePriceUnit(price_unit);
  if (unit === undefined) return NextResponse.json({ error: `Unit must be 1-${PRICE_UNIT_MAX} characters.` }, { status: 400 });
  const { error } = await supabaseAdmin.from('categories').update({ price_unit: unit }).eq('id', category_id);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true, priceUnit: unit });
}

/**
 * RMB pricing controls on Admin > Pricing (POST, beside the price edits).
 *  { multiplier }                    saves "1 RMB = ₹x" and re-derives the rupee
 *                                price of every RMB-priced category.
 *  { category_id, formula }  saves the category's own calculation (rate,
 *                                profit %, carrying cost), or null for the
 *                                plain multiplier, and re-derives its prices.
 *  { category_id, currency } switches a category between rupee and RMB
 *                                pricing. Switching to RMB starts each RMB
 *                                price from the rupee price ÷ multiplier, so
 *                                no price changes; switching back keeps the
 *                                rupee prices as they are.
 */
export async function POST(req: NextRequest) {
  if (!(await isAdminAuthed())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  catalogueChanged();

  if (body?.multiplier !== undefined) {
    const m = parseMultiplier(body.multiplier);
    if (m === null) return NextResponse.json({ error: 'Enter a multiplier above 0, e.g. 16.' }, { status: 400 });
    const { error } = await supabaseAdmin.from('settings').upsert({ key: RMB_MULTIPLIER_KEY, value: String(m) }, { onConflict: 'key' });
    if (error) return NextResponse.json({ error: 'The multiplier could not be saved. Please retry.' }, { status: 500 });
    const { data: updated, error: rpcError } = await supabaseAdmin.rpc('recompute_rmb_prices');
    if (rpcError) return NextResponse.json({ error: 'Saved, but the rupee prices could not be updated. Please save again.' }, { status: 500 });
    return NextResponse.json({ ok: true, multiplier: m, updated: Number(updated) || 0 });
  }

  const categoryId = Number(body?.category_id);
  if (categoryId && body?.formula !== undefined) {
    const formula = body.formula === null ? null : parseFormula(body.formula);
    if (formula && 'error' in formula) return NextResponse.json({ error: formula.error }, { status: 400 });
    if ((await categoryCurrency(categoryId)) !== 'RMB') return NextResponse.json({ error: 'Only a category priced in RMB uses a price calculation.' }, { status: 400 });
    try { await savePriceFormula(categoryId, formula as PriceFormula | null); }
    catch { return NextResponse.json({ error: 'The calculation could not be saved. Please retry.' }, { status: 500 }); }
    const { error: rpcError } = await supabaseAdmin.rpc('recompute_rmb_prices');
    if (rpcError) return NextResponse.json({ error: 'Saved, but the rupee prices could not be updated. Please save again.' }, { status: 500 });
    return NextResponse.json({ ok: true, formula });
  }
  const currency = body?.currency;
  if (!categoryId || (currency !== 'INR' && currency !== 'RMB')) {
    return NextResponse.json({ error: 'category_id and currency (INR or RMB) required' }, { status: 400 });
  }
  // Switching starts from today's rupee prices at the plain multiplier, so a
  // calculation left from before must not change them afterwards.
  try { if ((await getPriceFormulas())[categoryId]) await savePriceFormula(categoryId, null); }
  catch { return NextResponse.json({ error: 'The category could not be switched. Please retry.' }, { status: 500 }); }
  if (currency === 'RMB') {
    const m = await getRmbMultiplier();
    const { data: rows, error: readError } = await supabaseAdmin
      .from('shape_size_prices').select('category_id, shape_id, shape_size_id, price_group_id, price_inr').eq('category_id', categoryId).not('price_inr', 'is', null);
    if (readError) return NextResponse.json({ error: 'Prices could not be read. Please retry.' }, { status: 500 });
    if (rows?.length) {
      const { error } = await supabaseAdmin.from('shape_size_prices').upsert(
        rows.map((r: any) => ({ ...r, price_rmb: inrToRmb(Number(r.price_inr), m) })),
        { onConflict: 'category_id,shape_id,shape_size_id,price_group_id' }
      );
      if (error) return NextResponse.json({ error: 'Prices could not be converted. Nothing was switched.' }, { status: 500 });
    }
  }
  const { error } = await supabaseAdmin.from('categories').update({ price_currency: currency }).eq('id', categoryId);
  if (error) return NextResponse.json({ error: 'The category could not be switched. Please retry.' }, { status: 500 });
  return NextResponse.json({ ok: true, currency });
}

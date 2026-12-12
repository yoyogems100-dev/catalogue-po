import { NextRequest, NextResponse } from 'next/server';
import { isAdminAuthed } from '@/lib/auth';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { catalogueChanged } from '@/lib/catalogue-cache';
import { getRmbMultiplier } from '@/lib/price-currency-server';
import { RMB_MULTIPLIER_KEY, inrToRmb, parseMultiplier } from '@/lib/price-currency';

/**
 * RMB pricing controls on Admin > Pricing.
 *  PUT { multiplier }            saves "1 RMB = ₹x" and re-derives the rupee
 *                                price of every RMB-priced category.
 *  PUT { category_id, currency } switches a category between rupee and RMB
 *                                pricing. Switching to RMB starts each RMB
 *                                price from the rupee price ÷ multiplier, so
 *                                no price changes; switching back keeps the
 *                                rupee prices as they are.
 */
export async function PUT(req: NextRequest) {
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
  const currency = body?.currency;
  if (!categoryId || (currency !== 'INR' && currency !== 'RMB')) {
    return NextResponse.json({ error: 'category_id and currency (INR or RMB) required' }, { status: 400 });
  }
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

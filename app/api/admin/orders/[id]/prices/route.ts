import { NextRequest, NextResponse } from 'next/server';
import { isAdminAuthed } from '@/lib/auth';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { catalogueChanged } from '@/lib/catalogue-cache';

// Prices are optional -- pass null/empty to clear a price back out.
export async function PATCH(req: NextRequest, { params: paramsPromise }: { params: Promise<{ id: string }> }) {
  const params = await paramsPromise;
  if (!(await isAdminAuthed())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  catalogueChanged();

  const orderId = Number(params.id);
  const body = await req.json();
  const { prices } = body;

  // { supplierForAll: id | null, itemIds?: number[] } -- one supplier on every
  // line of the order, or only on the listed lines (the ones a filter left
  // showing). Only supplier_id changes; prices are left as they are.
  if (body && 'supplierForAll' in body) {
    const raw = body.supplierForAll;
    const supplierId = raw === null || raw === '' ? null : Number(raw);
    if (supplierId !== null && !(Number.isSafeInteger(supplierId) && supplierId > 0)) return NextResponse.json({ error: 'Choose a valid supplier.' }, { status: 400 });
    if (!Number.isSafeInteger(orderId) || orderId <= 0) return NextResponse.json({ error: 'Order not found.' }, { status: 404 });
    const itemIds = body.itemIds;
    if (itemIds !== undefined && !(Array.isArray(itemIds) && itemIds.length > 0 && itemIds.length <= 1000 && itemIds.every((n: unknown) => Number.isSafeInteger(n) && (n as number) > 0))) {
      return NextResponse.json({ error: 'Choose the lines again and retry.' }, { status: 400 });
    }
    let query = supabaseAdmin.from('order_items').update({ supplier_id: supplierId }).eq('order_id', orderId);
    if (itemIds) query = query.in('id', itemIds);
    const { error } = await query;
    if (error) return NextResponse.json({ error: itemIds ? 'Could not set the supplier on those lines.' : 'Could not set the supplier on every line.' }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  if (!Array.isArray(prices) || prices.length === 0 || prices.some(p =>
    !Number.isSafeInteger(p?.itemId) || p.itemId <= 0 ||
    !(p.unitPrice === '' || p.unitPrice === null ||
      ((typeof p.unitPrice === 'string' || typeof p.unitPrice === 'number') &&
        /^\d+(\.\d+)?$/.test(String(p.unitPrice).trim()) && Number.isFinite(Number(p.unitPrice)))) ||
    !(p.costPrice === '' || p.costPrice === null || p.costPrice === undefined ||
      ((typeof p.costPrice === 'string' || typeof p.costPrice === 'number') && /^\d+(\.\d+)?$/.test(String(p.costPrice).trim()) && Number.isFinite(Number(p.costPrice)))) ||
    !(p.supplierId === null || p.supplierId === '' || p.supplierId === undefined || (Number.isSafeInteger(Number(p.supplierId)) && Number(p.supplierId) > 0))
  )) return NextResponse.json({ error: 'Enter valid supplier, CP and SP values or leave them blank.' }, { status: 400 });

  for (const p of prices) {
    const value = p.unitPrice === '' || p.unitPrice === null ? null : Number(p.unitPrice);
    const costPrice = p.costPrice === '' || p.costPrice === null || p.costPrice === undefined ? null : Number(p.costPrice);
    const { data, error } = await supabaseAdmin.from('order_items').update({ unit_price: value, cost_price: costPrice, cost_currency: 'INR', supplier_id: p.supplierId || null })
      .eq('id', p.itemId).eq('order_id', orderId).select('id').maybeSingle();
    if (error || !data) return NextResponse.json({ error: 'Could not save every price. Some may have saved; review and retry.' }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}

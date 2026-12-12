import { NextRequest, NextResponse } from 'next/server';
import { isAdminAuthed } from '@/lib/auth';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { catalogueChanged } from '@/lib/catalogue-cache';
import { isLineStatus, lineStatusOf, parseSent, sentAfterStatus, sentOf, statusAfterSent } from '@/lib/line-fulfilment';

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

  // { fulfilment: { itemIds, sentQty?: number | 'all', needsCheck?: boolean, lineStatus?: 'placed' | 'dispatched' | 'sent' } }
  // -- "Update lines": the same sent amount / check flag on many lines at once.
  // A sent amount is capped at each line's own quantity; 'all' = fully sent.
  if (body && 'fulfilment' in body) {
    const f = body.fulfilment || {};
    const itemIds = f.itemIds;
    if (!Number.isSafeInteger(orderId) || orderId <= 0) return NextResponse.json({ error: 'Order not found.' }, { status: 404 });
    if (!(Array.isArray(itemIds) && itemIds.length > 0 && itemIds.length <= 1000 && itemIds.every((n: unknown) => Number.isSafeInteger(n) && (n as number) > 0))) {
      return NextResponse.json({ error: 'Choose the lines again and retry.' }, { status: 400 });
    }
    const wantSent = 'sentQty' in f, wantCheck = 'needsCheck' in f, wantStatus = 'lineStatus' in f;
    if (!wantSent && !wantCheck && !wantStatus) return NextResponse.json({ error: 'Nothing to change' }, { status: 400 });
    if (wantStatus && !isLineStatus(f.lineStatus)) return NextResponse.json({ error: 'Choose a valid line status.' }, { status: 400 });
    const { data: lines, error: readError } = await supabaseAdmin.from('order_items').select('*').eq('order_id', orderId).in('id', itemIds);
    if (readError) return NextResponse.json({ error: 'Could not read the lines. Please retry.' }, { status: 500 });
    if (!lines?.length) return NextResponse.json({ error: 'Those lines are no longer on the order. Reload the page.' }, { status: 404 });
    if (wantSent && !('sent_qty' in lines[0])) return NextResponse.json({ error: 'Delivery tracking is not switched on yet (database update pending).' }, { status: 409 });
    if (wantStatus && lineStatusOf(lines[0]) === null) return NextResponse.json({ error: 'Line status is not switched on yet (database update pending).' }, { status: 409 });
    let failed = 0;
    for (const line of lines) {
      const patch: { sent_qty?: number; needs_check?: boolean; line_status?: string } = {};
      const qty = Number(line.quantity) || 0;
      const currentStatus = lineStatusOf(line);
      let sent = sentOf(line);
      if (wantStatus) {
        sent = sentAfterStatus(f.lineStatus, sent, qty);
        if (f.lineStatus !== currentStatus) patch.line_status = f.lineStatus;
      }
      if (wantSent) {
        const s = f.sentQty === 'all' ? qty : parseSent(f.sentQty, qty);
        if (s === null) return NextResponse.json({ error: 'Enter a whole number for the amount sent.' }, { status: 400 });
        sent = s;
        if (!wantStatus && currentStatus !== null) {
          const next = statusAfterSent(currentStatus, s, qty);
          if (next !== currentStatus) patch.line_status = next;
        }
      }
      if (sent !== sentOf(line)) patch.sent_qty = sent;
      if (wantCheck && (f.needsCheck === true) !== !!line.needs_check) patch.needs_check = f.needsCheck === true;
      if (!Object.keys(patch).length) continue;
      const { error } = await supabaseAdmin.from('order_items').update(patch).eq('id', line.id).eq('order_id', orderId);
      if (error) failed++;
    }
    if (failed) return NextResponse.json({ error: `${failed} line${failed === 1 ? '' : 's'} could not be saved. Others did; review and retry.` }, { status: 500 });
    return NextResponse.json({ ok: true, lines: lines.length });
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

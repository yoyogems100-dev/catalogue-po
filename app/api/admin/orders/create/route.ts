import { validateOrderSpecs } from '@/lib/validate-order-specs';
import { linkOrderSizes } from '@/lib/link-order-sizes';
import { normalizePhone } from '@/lib/phone';
import { NextRequest, NextResponse } from 'next/server';
import { isAdminAuthed } from '@/lib/auth';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { findOrCreateCustomer } from '@/lib/customer-identity';
import { cleanLineNote, commentWithLineNotes, insertOrderItems } from '@/lib/line-note';
import { buildOrderMessage, type OrderCartItem } from '@/lib/order-message';
import { withShapeCodes } from '@/lib/shape-codes-server';
import { getCategoryPricing } from '@/lib/pricing';
import { lineInrPrice } from '@/lib/pricing-calc';
import { catalogueChanged } from '@/lib/catalogue-cache';
import { ANY_CATEGORY_ID } from '@/lib/cart-storage';
import { deleteOrderDraft } from '@/lib/order-drafts';
import { orderDateTimestamp } from '@/lib/order-date';
import { sanitizeOrderPhotos } from '@/lib/order-photos';
import { saveOrderPhotos } from '@/lib/order-photos-server';

export async function POST(req: NextRequest) {
  if (!(await isAdminAuthed())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  catalogueChanged();

  const body = await req.json();
  const requestType: string = body.requestType || 'Place Order';
  // Admin's order builder still picks one type for the whole order (no per-line
  // UI there yet) -- stamp it onto every item so buildOrderMessage's per-line
  // grouping still works the same as the single-type case.
  let cart: OrderCartItem[] = Array.isArray(body.cart)
    ? body.cart.map((item: OrderCartItem) => ({ ...item, requestType }))
    : [];
  const comment: string = (body.comment || '').trim();
  const existingCustomerId: number | null = body.customerId ? Number(body.customerId) : null;
  const newCustomerPhone: string = (body.newCustomerPhone || '').trim();
  const newCustomerName: string = (body.newCustomerName || '').trim();

  if (cart.length === 0) {
    return NextResponse.json({ error: 'Cart is empty' }, { status: 400 });
  }

  // A past order entered now: its real day (null = today, keep the time now).
  const orderDate = orderDateTimestamp(body.orderDate);
  if ('error' in orderDate) return NextResponse.json({ error: orderDate.error }, { status: 400 });
  const placedAt = orderDate.at;

  // A size picked from the shape's full list is linked to the stone first.
  try { await linkOrderSizes(cart as any, supabaseAdmin); } catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : 'Could not add the size to this stone.' }, { status: 400 }); }
  try { cart = await validateOrderSpecs(cart, undefined, { allowQtyLater: true }); } catch(error) { return NextResponse.json({error:error instanceof Error?error.message:'Invalid order options'},{status:400}); }
  let customerId: number | null = null;
  let contactName: string | null = null;

  if (existingCustomerId) {
    const { data: existing } = await supabaseAdmin.from('customers').select('id, name, deleted_at').eq('id', existingCustomerId).maybeSingle();
    if (!existing) return NextResponse.json({ error: 'Customer not found' }, { status: 400 });
    if (existing.deleted_at) return NextResponse.json({ error: 'This customer is in the Bin. Restore them first, or pick another customer.' }, { status: 400 });
    customerId = existing.id;
    contactName = existing.name;
  } else if (newCustomerPhone) {
    const digits = normalizePhone(newCustomerPhone);
    if (digits.length < 10) return NextResponse.json({ error: 'Enter a valid phone number' }, { status: 400 });

    let identity;
    try {
      identity = await findOrCreateCustomer({ phone: digits });
    } catch (error) {
      return NextResponse.json({ error: error instanceof Error ? error.message : 'Could not identify the customer.' }, { status: 400 });
    }
    customerId = identity.id;
    contactName = identity.name;

    // Admin explicitly typed a name here -- treat it as authoritative (this is the
    // backend-created-customer path from Part 0; setting it now is the equivalent
    // of profile completion, not a loose guess like the public order form's field).
    if (newCustomerName) {
      await supabaseAdmin.from('customers').update({ name: newCustomerName }).eq('id', customerId);
      contactName = newCustomerName;
    }
  }

  // Suppliers picked per line in the builder (internal only). Each must be a
  // saved supplier that isn't in the Bin; a line without one stays unassigned.
  const supplierByLine: (number | null)[] = (Array.isArray(body.cart) ? body.cart : []).map((item: any) => {
    const n = Number(item?.supplierId);
    return Number.isSafeInteger(n) && n > 0 ? n : null;
  });
  // A selling rate the team set from the price list (₹ per piece). It is the
  // line's price, as if typed on the order page afterwards.
  const rateByLine: (number | null)[] = (Array.isArray(body.cart) ? body.cart : []).map((item: any) => {
    const n = Number(item?.rate);
    return Number.isFinite(n) && n > 0 && n < 10_000_000 ? Math.round(n * 10000) / 10000 : null;
  });
  const pickedSupplierIds = [...new Set(supplierByLine.filter((n): n is number => n !== null))];
  if (pickedSupplierIds.length) {
    const { data: found, error: supplierError } = await supabaseAdmin.from('suppliers').select('id').in('id', pickedSupplierIds).is('deleted_at', null);
    if (supplierError) return NextResponse.json({ error: 'Suppliers could not be checked. Please retry.' }, { status: 500 });
    if ((found || []).length !== pickedSupplierIds.length) return NextResponse.json({ error: 'A supplier on one of the lines was removed. Pick the supplier again.' }, { status: 400 });
  }

  const distinctCategoryIds = [...new Set(cart.map((i) => i.categoryId))].filter((id) => id !== ANY_CATEGORY_ID);
  const pricingByCategory = new Map(
    await Promise.all(distinctCategoryIds.map(async (id) => [id, await getCategoryPricing(id, supabaseAdmin)] as const))
  );
  const cartWithPrices: OrderCartItem[] = cart.map((item) => {
    const pricing = pricingByCategory.get(item.categoryId);
    const unitPriceInr = !item.orderSpecs && pricing && item.sizeId != null ? lineInrPrice(pricing, item.shapeId, item.sizeId, item.colorId) : null;
    return { ...item, note: cleanLineNote(item.note), unitPriceInr };
  });

  const message = buildOrderMessage(await withShapeCodes(cartWithPrices), contactName || '', comment);

  const { data: order, error: orderError } = await supabaseAdmin
    .from('orders')
    .insert({
      customer_id: customerId,
      status: 'placed',
      request_type: requestType,
      contact_name: contactName,
      comment: comment || null,
      whatsapp_message: message,
      ...(placedAt ? { created_at: placedAt } : {})
    })
    .select('id')
    .single();

  if (orderError || !order) {
    return NextResponse.json({ error: orderError?.message || 'Failed to create order' }, { status: 400 });
  }

  const itemRows = cartWithPrices.map((item, n) => ({
    order_id: order.id,
    category_id: item.categoryId === ANY_CATEGORY_ID ? null : item.categoryId,
    shape_id: item.shapeId,
    shape_size_id: item.sizeId,
    color_id: item.colorId,
    quantity: item.qty,
    order_specs: item.orderSpecs || null,
    request_type: item.requestType,
    note: cleanLineNote(item.note),
    unit_price: rateByLine[n] ?? item.unitPriceInr ?? null,
    ...(supplierByLine[n] ? { supplier_id: supplierByLine[n] } : {})
  }));

  const { error: itemsError, notesKept } = await insertOrderItems(supabaseAdmin, itemRows);
  // A database without order_items.note yet: the notes go in the comment.
  if (!itemsError && !notesKept) {
    await supabaseAdmin.from('orders').update({ comment: commentWithLineNotes(comment, cartWithPrices) }).eq('id', order.id);
  }
  if (itemsError) {
    // See app/api/orders/create/route.ts for why this rollback matters --
    // the order row above already committed.
    await supabaseAdmin.from('orders').delete().eq('id', order.id);
    return NextResponse.json({ error: itemsError.message }, { status: 400 });
  }

  // Admin chose "Dispatch from Jaipur". Set on its own so an order is still
  // created if the column isn't in the database yet.
  if (body.fromJaipur === true) {
    await supabaseAdmin.from('orders').update({ dispatch_from_jaipur: true }).eq('id', order.id);
  }

  // Photos the team attached. Set on their own, like Jaipur above.
  const photos = sanitizeOrderPhotos(body.photos);
  if (photos.length) await saveOrderPhotos(order.id, photos);

  await supabaseAdmin.from('order_status_history').insert({ order_id: order.id, status: 'placed', ...(placedAt ? { changed_at: placedAt } : {}) });
  await supabaseAdmin.from('order_notes').insert({
    order_id: order.id,
    author_type: 'admin',
    message: placedAt ? `Order created by admin (offline/phone request), dated ${String(body.orderDate)}` : 'Order created by admin (offline/phone request)',
    internal_only: false
  });

  // Placed from a saved draft: the draft is now a real order, so it goes.
  const draftId = Number(body.draftId);
  if (Number.isSafeInteger(draftId) && draftId > 0) await deleteOrderDraft(draftId);

  return NextResponse.json({ orderId: order.id });
}

import { validateOrderSpecs } from '@/lib/validate-order-specs';
import { getQuantityFields } from '@/lib/quantity-fields-server';
import { formatQtyTotals } from '@/lib/quantity-field';
import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { getCustomerSession } from '@/lib/customer-auth';
import { cleanLineNote, commentWithLineNotes, insertOrderItems } from '@/lib/line-note';
import { buildOrderMessage, type OrderCartItem } from '@/lib/order-message';
import { withShapeCodes } from '@/lib/shape-codes-server';
import { notifyAdmin } from '@/lib/notify-admin';
import { getCategoryPricing } from '@/lib/pricing';
import { lineInrPrice } from '@/lib/pricing-calc';
import { parseQuantity } from '@/lib/quantity';
import { ANY_CATEGORY_ID } from '@/lib/cart-storage';
import { sanitizeOrderPhotos } from '@/lib/order-photos';
import { saveOrderPhotos } from '@/lib/order-photos-server';

export async function POST(req: NextRequest) {
  const body = await req.json();
  let cart: OrderCartItem[] = Array.isArray(body.cart)
    ? body.cart.map((item: OrderCartItem) => ({ ...item, requestType: item.requestType || 'Place Order' }))
    : [];
  const comment: string = (body.comment || '').trim();

  if (cart.length === 0) {
    return NextResponse.json({ error: 'Cart is empty' }, { status: 400 });
  }
  // A quotation asks what something would cost, so its quantity is optional:
  // 0 is stored to mean "not specified" (order_items.quantity is NOT NULL).
  // Purchase lines still require a positive whole quantity, and a quotation
  // that DOES carry a quantity is held to the same bounds.
  if (cart.some((item) => {
    if (typeof item.qty !== 'number' || !Number.isInteger(item.qty) || item.qty < 0) return true;
    if (item.requestType === 'Request Quotation') return item.qty !== 0 && parseQuantity(String(item.qty)) === null;
    return parseQuantity(String(item.qty)) === null;
  })) {
    return NextResponse.json({ error: 'Every purchase line needs a positive whole quantity.' }, { status: 400 });
  }

  try { cart = await validateOrderSpecs(cart); } catch(error) { return NextResponse.json({error:error instanceof Error?error.message:'Invalid order options'},{status:400}); }

  // Sending a requirement now requires a verified account. Guest submissions
  // could arrive with no name and no number at all, leaving the team an order
  // they had no way to reply to -- and leaving the buyer no record of it. The
  // cart asks unauthenticated visitors to sign in before it offers Send; this
  // is the matching server-side rule, so the check can't be skipped.
  const session = await getCustomerSession();
  const customerId: number | null = session?.customerId ?? null;
  // Set when someone allowed to order for others placed this for the buyer.
  const placedBy = session && session.actorId !== session.customerId ? session.actorId : null;
  if (!customerId) {
    return NextResponse.json(
      { error: 'Please sign in so we can confirm price and availability with you.' },
      { status: 401 }
    );
  }


  // Prices are always computed fresh here from the admin-set price/multiplier,
  // never trusted from the client -- a cart can span multiple categories, so
  // pricing is fetched once per distinct category present.
  const distinctCategoryIds = [...new Set(cart.map((i) => i.categoryId))].filter((id) => id !== ANY_CATEGORY_ID);

  // A cart saved on the device can outlive a category the team has since
  // archived; ask the buyer to remove those lines rather than accept them.
  const { data: archivedInCart } = await supabaseAdmin
    .from('categories').select('name').in('id', distinctCategoryIds).not('archived_at', 'is', null);
  if (archivedInCart?.length) {
    const names = archivedInCart.map((c: { name: string }) => c.name).join(', ');
    return NextResponse.json(
      { error: `${names} ${archivedInCart.length === 1 ? 'is' : 'are'} no longer in the catalogue. Please remove ${archivedInCart.length === 1 ? 'it' : 'them'} from your requirement and send again.` },
      { status: 400 }
    );
  }
  const pricingByCategory = new Map(
    await Promise.all(distinctCategoryIds.map(async (id) => [id, await getCategoryPricing(id, supabaseAdmin)] as const))
  );
  const fieldOf = await getQuantityFields();
  const cartWithPrices: OrderCartItem[] = cart.map((item) => {
    const pricing = pricingByCategory.get(item.categoryId);
    const unitPriceInr = !item.orderSpecs && pricing && item.sizeId != null ? lineInrPrice(pricing, item.shapeId, item.sizeId, item.colorId) : null;
    return { ...item, note: cleanLineNote(item.note), unitPriceInr, qtyUnit: fieldOf(item.categoryId).unit };
  });

  const { data: customerRecord } = await supabaseAdmin
    .from('customers').select('name, company').eq('id', customerId).maybeSingle();
  const contactName = (customerRecord?.name || customerRecord?.company || '').trim();
  const { data: placedByRecord } = placedBy
    ? await supabaseAdmin.from('customers').select('name, company').eq('id', placedBy).maybeSingle()
    : { data: null };
  const placedByName = placedByRecord ? (placedByRecord.name || placedByRecord.company || '').trim() || `customer #${placedBy}` : null;

  const message = buildOrderMessage(await withShapeCodes(cartWithPrices), contactName, comment);

  // Order-level request_type is a summary for admin filtering/badges -- "Mixed"
  // when the cart has both Place Order and Request Quotation lines, since each
  // line now carries its own type (order_items.request_type is the source of truth).
  const distinctTypes = new Set(cart.map((i) => i.requestType));
  const orderLevelRequestType = distinctTypes.size > 1 ? 'Mixed' : cart[0]?.requestType || 'Place Order';

  const { data: order, error: orderError } = await supabaseAdmin
    .from('orders')
    .insert({
      customer_id: customerId,
      status: 'placed',
      request_type: orderLevelRequestType,
      contact_name: contactName || null,
      comment: comment || null,
      whatsapp_message: message,
      ...(placedBy ? { placed_by_customer_id: placedBy } : {})
    })
    .select('id')
    .single();

  if (orderError || !order) {
    return NextResponse.json({ error: orderError?.message || 'Failed to create order' }, { status: 400 });
  }

  const itemRows = cartWithPrices.map((item) => ({
    order_id: order.id,
    category_id: item.categoryId === ANY_CATEGORY_ID ? null : item.categoryId,
    shape_id: item.shapeId,
    shape_size_id: item.sizeId,
    // Custom size ranges (e.g. "0.7-1.5") don't have a shape_sizes row -- sizeId
    // is null for those, so the free-text label is persisted here instead.
    custom_size: item.sizeId == null ? item.sizeMm : null,
    color_id: item.colorId,
    quantity: item.qty,
    order_specs: item.orderSpecs || null,
    request_type: item.requestType,
    note: cleanLineNote(item.note),
    // Stored at creation time, not recomputed later -- so the PDF/order record
    // stays historically accurate even if the admin changes prices afterward.
    unit_price: item.unitPriceInr ?? null
  }));

  const { error: itemsError, notesKept } = await insertOrderItems(supabaseAdmin, itemRows);
  // A database without order_items.note yet: the notes go in the comment.
  if (!itemsError && !notesKept) {
    await supabaseAdmin.from('orders').update({ comment: commentWithLineNotes(comment, cartWithPrices) }).eq('id', order.id);
  }
  if (itemsError) {
    // The order row above already committed -- without this, a failed items
    // insert leaves a permanent zero-item "ghost" order (status 'placed') that
    // the customer never actually confirmed, polluting admin order history.
    await supabaseAdmin.from('orders').delete().eq('id', order.id);
    return NextResponse.json({ error: itemsError.message }, { status: 400 });
  }

  // Photos the buyer attached (only from their own uploads). Saved on their
  // own so the order still goes through if the column isn't there yet.
  const photos = sanitizeOrderPhotos(body.photos, customerId);
  const photosSaved = photos.length > 0 && await saveOrderPhotos(order.id, photos);

  await supabaseAdmin.from('order_status_history').insert({ order_id: order.id, status: 'placed' });

  // Best-effort by design (see lib/notify-admin.ts): written after the reply,
  // so a slow or failed notification insert never delays the confirmation.
  notifyAdmin({
    type: 'new_order',
    orderId: order.id,
    message: `New order #${order.id} placed${contactName ? ` by ${contactName}` : ''}${placedByName ? ` (entered by ${placedByName})` : ''} -- ${cart.length} line${cart.length > 1 ? 's' : ''}, ${formatQtyTotals(cartWithPrices.map((i) => ({ qty: i.qty, unit: i.qtyUnit })))}${photosSaved ? `, ${photos.length} photo${photos.length > 1 ? 's' : ''} attached` : ''}`
  });

  return NextResponse.json({ orderId: order.id, message });
}

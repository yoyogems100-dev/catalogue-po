import { hasFulfilmentColumns, lineStatusOf, sentOf } from '@/lib/line-fulfilment';
import { supplierKey } from '@/lib/china-tracking';
import { chinaSourcesForItems } from '@/lib/china-tracking-server';
import { tallySuppliers } from '@/lib/tally/suppliers';
import { adminColorLabel, fetchAdminColorCodes } from '@/lib/color-admin-codes';
import { orderCategoryColors } from '@/lib/category-color-order';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { fetchAllRows } from '@/lib/fetch-all-rows';
import Link from 'next/link';
import OrderAdminClient from './OrderAdminClient';
import BinnedOrderBanner from './BinnedOrderBanner';
import { orderPhotosOf } from '@/lib/order-photos';
import { usualFromCustomer } from '@/lib/usual-picks';
import { getLastOrder } from '@/lib/last-order-server';
import { getQuantityFields } from '@/lib/quantity-fields-server';
import { normalizePacketWeights } from '@/lib/packet-weights';
import type { WeightUnit } from '@/lib/quantity-field';
import { ANY_CATEGORY_ID, ANY_CATEGORY_NAME } from '@/lib/cart-storage';
import { getStageSets, getCouriers, customerPin } from '@/lib/order-stages-server';

// See app/admin/categories/page.tsx for why this is needed on every admin page.
export const dynamic = 'force-dynamic';

export default async function AdminOrderDetailPage({ params: paramsPromise, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ edit?: string }> }) {
  const params = await paramsPromise;
  const orderId = Number(params.id);

  // Read alongside the queries below; only used for the supplier picker.
  const tallyPromise = tallySuppliers();

  // Everything that needs only the order id is read in one parallel round
  // trip; the customer and the item lookups follow in a second. This page
  // used to await nine queries one after another.
  const [
    { data: order },
    { data: items },
    { data: history },
    { data: notes },
    { data: suppliers },
    { data: supplierCategoryLinks },
    { data: allCategories }
  ] = await Promise.all([
    supabaseAdmin
      .from('orders')
      .select('id, status, payment_status, created_at, comment, request_type, contact_name, customer_id, whatsapp_message, pdf_url, invoice_url, deleted_at')
      .eq('id', orderId)
      .single(),
    supabaseAdmin.from('order_items').select('*').eq('order_id', orderId),
    supabaseAdmin
      .from('order_status_history')
      .select('id, status, changed_at, message_sent')
      .eq('order_id', orderId)
      .order('changed_at', { ascending: true }),
    supabaseAdmin
      .from('order_notes')
      .select('id, author_type, message, internal_only, created_at')
      .eq('order_id', orderId)
      .order('created_at', { ascending: true }),
    supabaseAdmin.from('suppliers').select('id,name,tally_name').order('name'),
    supabaseAdmin.from('supplier_categories').select('supplier_id,category_id'),
    // Every category, so a line can be moved to another one (or given one later).
    supabaseAdmin.from('categories').select('id, name').order('num')
  ]);

  if (!order) {
    return <p>Order not found. <Link href="/admin/orders">&larr; Back</Link></p>;
  }

  const categoryIds = [...new Set((items || []).map((i: any) => i.category_id).filter(Boolean))];
  const shapeIds = [...new Set((items || []).map((i: any) => i.shape_id).filter(Boolean))];
  const sizeIds = [...new Set((items || []).map((i: any) => i.shape_size_id).filter(Boolean))];
  const colorIds = [...new Set((items || []).map((i: any) => i.color_id).filter(Boolean))];

  const [
    { data: customer },
    { data: customerOrderHistoryRaw },
    { data: cats },
    { data: shapesData },
    { data: sizesData },
    { data: colorsData },
    { data: catShapes },
    { data: catColors },
    { data: catSizes },
    stageSets,
    pin
  ] = await Promise.all([
    order.customer_id
      ? supabaseAdmin.from('customers').select('*').eq('id', order.customer_id).single()
      : Promise.resolve({ data: null }),
    order.customer_id
      ? supabaseAdmin
          .from('orders')
          .select('id, status, created_at')
          .eq('customer_id', order.customer_id)
          .neq('id', orderId)
          .is('deleted_at', null)
          .order('created_at', { ascending: false })
          .limit(3)
      : Promise.resolve({ data: [] }),
    categoryIds.length ? supabaseAdmin.from('categories').select('id, name').in('id', categoryIds) : Promise.resolve({ data: [] }),
    shapeIds.length ? supabaseAdmin.from('shapes').select('id, name').in('id', shapeIds) : Promise.resolve({ data: [] }),
    sizeIds.length ? supabaseAdmin.from('shape_sizes').select('id, size_mm').in('id', sizeIds) : Promise.resolve({ data: [] }),
    colorIds.length ? supabaseAdmin.from('colors').select('id, name, hex_value').in('id', colorIds) : Promise.resolve({ data: [] }),
    // For the line editor below: each order category's linked options.
    categoryIds.length ? supabaseAdmin.from('category_shapes').select('category_id, shape_id').in('category_id', categoryIds) : Promise.resolve({ data: [] }),
    categoryIds.length ? supabaseAdmin.from('category_colors').select('category_id, color_id').in('category_id', categoryIds) : Promise.resolve({ data: [] }),
    categoryIds.length ? fetchAllRows<{ category_id: number; shape_size_id: number }>((from, to) => supabaseAdmin.from('category_shape_sizes').select('category_id, shape_size_id', { count: 'exact' }).in('category_id', categoryIds).order('category_id').order('shape_size_id').range(from, to)) : Promise.resolve({ data: [] })
,
    // Stage names + WhatsApp messages (admin-edited), and the buyer's PIN for
    // the "Order placed" message's login details.
    getStageSets(),
    customerPin(order.customer_id)
  ]);
  // Only shown for a customer record that still exists, as before.
  const customerOrderHistory = customer ? customerOrderHistoryRaw : [];

  const catMap: Record<number, string> = Object.fromEntries((cats || []).map((c: any) => [c.id, c.name]));
  // Read on its own so the page still opens if the column isn't there yet.
  const [fieldOf, { data: packetRow }, couriers] = await Promise.all([
    getQuantityFields(),
    supabaseAdmin.from('orders').select('*').eq('id', orderId).maybeSingle(),
    getCouriers()
  ]);
  // Admin-only dispatch details; absent columns read as China route, no courier.
  const fromJaipur = (packetRow as any)?.dispatch_from_jaipur === true;
  const courier = typeof (packetRow as any)?.courier === 'string' ? (packetRow as any).courier : null;
  const dispatchReady = !!packetRow && 'dispatch_from_jaipur' in (packetRow as any);
  // Attached photos; the box hides until the column exists.
  const photos = orderPhotosOf(packetRow);
  const photosReady = !!packetRow && 'photos' in (packetRow as any);
  // Who entered it, when an account allowed to order for others placed it for this buyer.
  const placedById = (packetRow as any)?.placed_by_customer_id as number | null | undefined;
  const { data: placedBy } = placedById
    ? await supabaseAdmin.from('customers').select('id, name, company').eq('id', placedById).maybeSingle()
    : { data: null };
  const packetWeights = normalizePacketWeights((packetRow as any)?.packet_weights) || null;
  const weightUnitOf: Record<number, WeightUnit> = Object.fromEntries(categoryIds.map((id: number) => [id, fieldOf(id).weightUnit || 'g']));
  const shapeMap: Record<number, string> = Object.fromEntries((shapesData || []).map((s: any) => [s.id, s.name]));
  const sizeMap: Record<number, string> = Object.fromEntries((sizesData || []).map((s: any) => [s.id, s.size_mm]));
  // Admin only: "YOTCF-05 (#39)" -- the owner's own code after the name. The
  // PDF, WhatsApp text and the buyer's views read the plain name elsewhere.
  const colorCodes = await fetchAdminColorCodes(supabaseAdmin, [...new Set([...colorIds, ...((catColors || []).map((r: any) => r.color_id))])] as number[]);
  const colorMap: Record<number, { name: string; hex: string | null }> = Object.fromEntries(
    (colorsData || []).map((c: any) => [c.id, { name: adminColorLabel(c.name, colorCodes[c.id]), hex: c.hex_value }])
  );

  const suppliersFormatted = (suppliers || []).map((supplier: any) => ({
    id: supplier.id,
    name: supplier.name,
    categoryIds: (supplierCategoryLinks || []).filter((link: any) => link.supplier_id === supplier.id).map((link: any) => link.category_id),
  }));

  // Creditor ledgers from the last Tally upload that aren't saved as suppliers
  // yet: listed in each line's supplier picker and saved on first pick.
  const savedKeys = new Set((suppliers || []).flatMap((s: any) => [s.name, s.tally_name]).filter(Boolean).map(supplierKey));
  const tallyOnlySuppliers = (await tallyPromise)
    .filter((t) => t.active && !savedKeys.has(supplierKey(t.name)) && !savedKeys.has(supplierKey(t.tally_name)))
    .map((t) => ({ name: t.name, country: t.country }));

  // Which China orders each line is linked to, for the dispatch view (read-only).
  const chinaSources = await chinaSourcesForItems((items || []).map((it: any) => it.id));
  const itemsFormatted = (items || []).map((it: any) => ({
    id: it.id,
    // No category yet ("Stone to confirm") is 0 in the editor.
    categoryId: it.category_id ?? ANY_CATEGORY_ID,
    categoryName: it.category_id == null ? ANY_CATEGORY_NAME : catMap[it.category_id] || '—',
    shapeId: it.shape_id || null,
    shapeName: shapeMap[it.shape_id] || '—',
    sizeId: it.shape_size_id || null,
    sizeMm: sizeMap[it.shape_size_id] || it.custom_size || '—',
    colorId: it.color_id || null,
    colorName: colorMap[it.color_id]?.name || '—',
    colorHex: colorMap[it.color_id]?.hex || '#ccc',
    orderSpecs: it.order_specs || null,
    sentQty: sentOf(it),
    needsCheck: !!it.needs_check,
    tracked: hasFulfilmentColumns(it),
    lineStatus: lineStatusOf(it),
    china: chinaSources[it.id] || [],
    note: it.note || null,
    quantity: it.quantity,
    qtyUnit: fieldOf(it.category_id).unit,
    unitPrice: it.unit_price != null ? Number(it.unit_price) : null,
    costPrice: it.cost_price != null ? Number(it.cost_price) : null,
    supplierId: it.supplier_id || null,
    requestType: it.request_type || 'Place Order'
  }));

  // For editing: fetch each order category's linked shapes/sizes/colors, so admin
  // can add a new line within a category already on this order (offline/phone
  // requests) -- same pattern as the customer editor, but admin can always edit
  // regardless of status.
  let categoryOptions: Record<number, { shapes: { id: number; name: string }[]; colors: { id: number; name: string; hex: string | null }[]; sizes: { id: number; shapeId: number; sizeMm: string }[] }> = {};
  if (categoryIds.length > 0) {
    const allShapeIds = [...new Set((catShapes || []).map((r: any) => r.shape_id))];
    const allColorIds = [...new Set((catColors || []).map((r: any) => r.color_id))];
    const allSizeIds = [...new Set((catSizes || []).map((r: any) => r.shape_size_id))];

    const [{ data: allShapes }, { data: allColors }, { data: allSizes }] = await Promise.all([
      allShapeIds.length ? supabaseAdmin.from('shapes').select('id, name').in('id', allShapeIds) : Promise.resolve({ data: [] }),
      allColorIds.length ? supabaseAdmin.from('colors').select('id, name, hex_value, owner_category_id').in('id', allColorIds).order('sort_order').order('name') : Promise.resolve({ data: [] }),
      allSizeIds.length ? supabaseAdmin.from('shape_sizes').select('id, shape_id, size_mm').in('id', allSizeIds) : Promise.resolve({ data: [] })
    ]);

    const shapeById = Object.fromEntries((allShapes || []).map((s: any) => [s.id, s]));
    const sizeById = Object.fromEntries((allSizes || []).map((s: any) => [s.id, s]));

    categoryOptions = Object.fromEntries(
      categoryIds.map((cid: number) => [
        cid,
        {
          shapes: (catShapes || []).filter((r: any) => r.category_id === cid).map((r: any) => shapeById[r.shape_id]).filter(Boolean),
          colors: orderCategoryColors((allColors || []).filter((c: any) => (catColors || []).some((r: any) => r.category_id === cid && r.color_id === c.id)), cid)
            .map((c: any) => ({ id: c.id, name: adminColorLabel(c.name, colorCodes[c.id]), hex: c.hex_value })),
          sizes: (catSizes || []).filter((r: any) => r.category_id === cid).map((r: any) => sizeById[r.shape_size_id]).filter(Boolean).map((s: any) => ({ id: s.id, shapeId: s.shape_id, sizeMm: s.size_mm }))
        }
      ])
    );
  }

  return (
    <>
      <Link href="/admin/orders" className="back-link">&larr; All orders</Link>
      {order.deleted_at && <BinnedOrderBanner orderId={order.id} deletedAt={order.deleted_at} />}
      {placedBy && <p className="admin-placed-by">Entered by <Link href={`/admin/customers/${placedBy.id}`}>{placedBy.name || placedBy.company || `customer #${placedBy.id}`}</Link> on the customer&rsquo;s behalf.</p>}
      <OrderAdminClient
        orderId={order.id}
        status={order.status}
        stageSets={stageSets}
        fromJaipur={fromJaipur}
        courier={courier}
        couriers={couriers}
        dispatchReady={dispatchReady}
        customerPin={pin}
        paymentStatus={order.payment_status}
        pdfUrl={order.pdf_url}
        invoiceUrl={order.invoice_url}
        createdAt={order.created_at}
        comment={order.comment}
        photos={photos}
        photosReady={photosReady}
        requestType={order.request_type}
        contactName={order.contact_name}
        customer={customer}
        // Their last order other than this one comes next in the line editor.
        usual={{ ...usualFromCustomer(customer), lastOrder: customer ? await getLastOrder(customer.id, orderId) : null }}
        customerOrderHistory={customerOrderHistory || []}
        items={itemsFormatted}
        categoryOptions={categoryOptions}
        allCategories={(allCategories || []).map((c: any) => ({ id: c.id, name: c.name }))}
        history={history || []}
        notes={notes || []}
        suppliers={suppliersFormatted}
        tallySuppliers={tallyOnlySuppliers}
        startEditing={(await searchParams).edit === '1'}
        packetWeights={packetWeights}
        weightUnitOf={weightUnitOf}
      />
    </>
  );
}

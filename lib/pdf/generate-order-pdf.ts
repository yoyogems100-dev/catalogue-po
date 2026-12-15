import React from 'react';
import { renderToBuffer } from '@react-pdf/renderer';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { orderDocUrl } from '@/lib/order-docs';
import { saveOrderDoc } from '@/lib/order-docs-server';
import { getSettings } from '@/lib/settings';
import { milestoneLabel } from '@/lib/order-milestones';
import { stagesForOrder } from '@/lib/order-stages-server';
import OrderPdfDocument from './OrderPdfDocument';
import { getPdfLogoDataUrl } from './brand';
import { buildPdfItems } from './build-pdf-items';
import { publicThumbDataUrl } from './image-data-url';
import { getQuantityFields } from '../quantity-fields-server';
import { normalizePacketWeights, weighedPackets } from '../packet-weights';

// Shared by the order-summary/quotation PDF and the invoice PDF -- same
// document data assembly and upload, just a different storage path/URL
// column and (for the invoice) the docTitle and an all-priced requirement.
export async function generateOrderPdf(orderId: number, { isInvoice = false }: { isInvoice?: boolean } = {}) {
  const { data: order } = await supabaseAdmin
    .from('orders')
    .select('id, status, request_type, created_at, comment, customer_id, contact_name')
    .eq('id', orderId)
    .single();

  if (!order) return { error: 'Order not found', status: 404 } as const;

  const { data: customer } = order.customer_id
    ? await supabaseAdmin.from('customers').select('name, phone, company').eq('id', order.customer_id).single()
    : { data: null };

  const { data: items, error: itemsError } = await supabaseAdmin
    .from('order_items')
    .select('*')
    .eq('order_id', orderId);

  if (itemsError) return { error: 'Could not load order items. Please retry.', status: 500 } as const;

  if (isInvoice && (items || []).some((i: any) => i.unit_price == null)) {
    return { error: 'Please enter all the selling prices.', status: 400 } as const;
  }

  const categoryIds = [...new Set((items || []).map((i: any) => i.category_id).filter(Boolean))];
  const shapeIds = [...new Set((items || []).map((i: any) => i.shape_id).filter(Boolean))];
  const sizeIds = [...new Set((items || []).map((i: any) => i.shape_size_id).filter(Boolean))];
  const colorIds = [...new Set((items || []).map((i: any) => i.color_id).filter(Boolean))];

  const [{ data: cats }, { data: shapesData }, { data: sizesData }, { data: colorsData }] = await Promise.all([
    categoryIds.length ? supabaseAdmin.from('categories').select('id, name').in('id', categoryIds) : Promise.resolve({ data: [] }),
    shapeIds.length ? supabaseAdmin.from('shapes').select('id, name').in('id', shapeIds) : Promise.resolve({ data: [] }),
    sizeIds.length ? supabaseAdmin.from('shape_sizes').select('id, size_mm').in('id', sizeIds) : Promise.resolve({ data: [] }),
    colorIds.length ? supabaseAdmin.from('colors').select('id, name, ref_photo_url').in('id', colorIds) : Promise.resolve({ data: [] })
  ]);

  const catMap: Record<number, string> = Object.fromEntries((cats || []).map((c: any) => [c.id, c.name]));
  const shapeMap: Record<number, string> = Object.fromEntries((shapesData || []).map((s: any) => [s.id, s.name]));
  const sizeMap: Record<number, string> = Object.fromEntries((sizesData || []).map((s: any) => [s.id, s.size_mm]));
  const colorMap: Record<number, string> = Object.fromEntries((colorsData || []).map((c: any) => [c.id, c.name]));

  // The colour's reference photo prints beside its name, so the buyer and the
  // team see the actual stone colour on paper too. A photo that can't be read
  // just leaves the name on its own.
  const colorPhoto: Record<number, string | null> = Object.fromEntries(
    await Promise.all((colorsData || []).map(async (c: any) => [c.id, await publicThumbDataUrl(c.ref_photo_url, 120)] as const))
  );

  const fieldOf = await getQuantityFields();
  const pdfItems = buildPdfItems(items || [], { categoryName: catMap, shapeName: shapeMap, sizeMm: sizeMap, colorName: colorMap, colorPhoto }, (id) => fieldOf(id).unit);

  // Read on its own so a PDF still generates if the column isn't there yet.
  const { data: packetRow } = await supabaseAdmin.from('orders').select('packet_weights').eq('id', orderId).maybeSingle();
  const packets = weighedPackets(
    (items || []).filter((it: any) => it.request_type !== 'Request Quotation').map((it: any) => ({
      categoryId: it.category_id,
      categoryName: catMap[it.category_id] || '',
      shapeId: it.shape_id || null,
      shapeName: shapeMap[it.shape_id] || '',
      sizeId: it.shape_size_id || null,
      sizeMm: sizeMap[it.shape_size_id] || it.custom_size || '',
      quantity: it.quantity,
      qtyUnit: fieldOf(it.category_id).unit
    })),
    normalizePacketWeights((packetRow as any)?.packet_weights)
  ).map((p) => ({ label: p.label, detail: `${p.count} · ${p.quantity}`, weight: p.weight }));

  const settings = await getSettings();

  // renderToBuffer's TS signature expects a ReactElement<DocumentProps> specifically
  // (the <Document> element itself), not a wrapping component's element -- cast needed
  // purely to satisfy the type checker, no behavior change.
  const buffer = await renderToBuffer(
    React.createElement(OrderPdfDocument, {
      data: {
        orderId: order.id,
        statusLabel: milestoneLabel(order.status, await stagesForOrder(order.id)),
        requestType: order.request_type || 'Place Order',
        createdAt: order.created_at,
        customerName: customer?.name || order.contact_name || null,
        customerPhone: customer?.phone || null,
        customerCompany: (customer as any)?.company || null,
        comment: order.comment,
        items: pdfItems,
        packets,
        contactWhatsapp: settings.whatsapp_number || null,
        contactLocation: settings.location || null,
        logoUrl: await getPdfLogoDataUrl(),
        isInvoice
      }
    }) as any
  );

  // Private storage: the PDF names the buyer and their prices (lib/order-docs.ts).
  const kind = isInvoice ? 'invoice' : 'order';
  try {
    await saveOrderDoc(orderId, kind, buffer);
  } catch (e) {
    return { error: e instanceof Error ? e.message : 'Could not save the PDF.', status: 400 } as const;
  }

  // The link only opens for the admin or the buyer, after sign-in; `v` changes
  // on every regeneration so the browser doesn't show the previous copy.
  const url = orderDocUrl(orderId, kind);

  const { error: saveError } = await supabaseAdmin.from('orders').update(isInvoice ? { invoice_url: url } : { pdf_url: url }).eq('id', orderId);
  if (saveError) return { error: 'PDF generated but could not be attached to the order. Please retry.', status: 500 } as const;

  return { url } as const;
}

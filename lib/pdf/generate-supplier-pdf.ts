import React from 'react';
import { renderToBuffer } from '@react-pdf/renderer';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { getSettings } from '@/lib/settings';
import OrderPdfDocument, { type PdfItem, type PdfSupplier } from './OrderPdfDocument';
import { getPdfLogoDataUrl } from './brand';
import { buildPdfItems } from './build-pdf-items';
import { publicThumbDataUrl } from './image-data-url';
import { getQuantityFields } from '../quantity-fields-server';

// The supplier's copy of an order: a "Purchase Order" naming the supplier,
// never the buyer. Not saved anywhere -- it is made on demand and downloaded.
// Rates shown are the supplier's own cost rates, only when every priced line
// is in the same currency; the buyer's selling prices never appear.

type Result = { buffer: Buffer; fileName: string } | { error: string; status: number };

const ids = (rows: any[], key: string) => [...new Set(rows.map((r) => r[key]).filter(Boolean))] as number[];

async function names(rows: any[]) {
  const [cats, shapes, sizes, colors] = [ids(rows, 'category_id'), ids(rows, 'shape_id'), ids(rows, 'shape_size_id'), ids(rows, 'color_id')];
  const none = Promise.resolve({ data: [] as any[] });
  const [{ data: c }, { data: s }, { data: z }, { data: k }] = await Promise.all([
    cats.length ? supabaseAdmin.from('categories').select('id, name').in('id', cats) : none,
    shapes.length ? supabaseAdmin.from('shapes').select('id, name').in('id', shapes) : none,
    sizes.length ? supabaseAdmin.from('shape_sizes').select('id, size_mm').in('id', sizes) : none,
    colors.length ? supabaseAdmin.from('colors').select('id, name, ref_photo_url').in('id', colors) : none
  ]);
  const map = (list: any[] | null, f: string) => Object.fromEntries((list || []).map((r: any) => [r.id, r[f]]));
  const colorPhoto: Record<number, string | null> = Object.fromEntries(
    await Promise.all((k || []).map(async (r: any) => [r.id, await publicThumbDataUrl(r.ref_photo_url, 120)] as const))
  );
  return { categoryName: map(c, 'name'), shapeName: map(s, 'name'), sizeMm: map(z, 'size_mm'), colorName: map(k, 'name'), colorPhoto };
}

async function loadSupplier(id: number): Promise<PdfSupplier | null> {
  const { data } = await supabaseAdmin.from('suppliers').select('*').eq('id', id).maybeSingle();
  if (!data) return null;
  return { name: data.name, company: data.company ?? null, phone: data.phone ?? null, address: data.address ?? null };
}

async function render(props: { orderId: number; refLabel: string; createdAt: string; supplier: PdfSupplier; items: PdfItem[]; comment: string | null; currency: string }) {
  const settings = await getSettings();
  return renderToBuffer(
    React.createElement(OrderPdfDocument, {
      data: {
        orderId: props.orderId,
        refLabel: props.refLabel,
        statusLabel: '',
        requestType: 'Place Order',
        createdAt: props.createdAt,
        customerName: null,
        customerPhone: null,
        customerCompany: null,
        comment: props.comment,
        items: props.items,
        contactWhatsapp: settings.whatsapp_number || null,
        contactLocation: settings.location || null,
        logoUrl: await getPdfLogoDataUrl(),
        supplier: props.supplier,
        currency: props.currency
      }
    }) as any
  );
}

const slug = (s: string) => s.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'Supplier';

/** One currency for every priced line, else no rates at all (null). */
export function commonCurrency(lines: { rate: number | null; currency: string }[]): string | null {
  const priced = lines.filter((l) => l.rate != null);
  if (!priced.length) return null;
  const set = new Set(priced.map((l) => l.currency || 'INR'));
  return set.size === 1 ? [...set][0] : null;
}

/**
 * A buyer's order, as the supplier sees it. With lines assigned to this
 * supplier, only those lines; with none assigned to them, every line.
 */
export async function supplierPdfForOrder(orderId: number, supplierId: number): Promise<Result> {
  const [{ data: order }, supplier] = await Promise.all([
    supabaseAdmin.from('orders').select('id, created_at').eq('id', orderId).maybeSingle(),
    loadSupplier(supplierId)
  ]);
  if (!order) return { error: 'Order not found', status: 404 };
  if (!supplier) return { error: 'Supplier not found', status: 404 };
  const { data: all, error } = await supabaseAdmin.from('order_items').select('*').eq('order_id', orderId).order('id');
  if (error) return { error: 'Could not load order items. Please retry.', status: 500 };
  const items = (all || []).filter((i: any) => i.request_type !== 'Request Quotation');
  const theirs = items.filter((i: any) => i.supplier_id === supplierId);
  const rows = theirs.length ? theirs : items;
  if (!rows.length) return { error: 'This order has no lines to send.', status: 400 };

  const currency = commonCurrency(rows.map((i: any) => ({ rate: i.cost_price != null ? Number(i.cost_price) : null, currency: i.cost_currency || 'INR' })));
  const fieldOf = await getQuantityFields();
  // buildPdfItems copies only allow-listed fields; the selling price is then
  // swapped for the supplier's own rate (or none).
  const pdfItems = buildPdfItems(rows, await names(rows), (id) => fieldOf(id).unit)
    .map((it, n) => ({ ...it, unitPrice: currency && rows[n].cost_price != null ? Number(rows[n].cost_price) : null, requestType: 'Place Order' }));

  const buffer = await render({ orderId, refLabel: `Ref: Order #${orderId}`, createdAt: order.created_at, supplier, items: pdfItems, comment: null, currency: currency || 'INR' });
  return { buffer, fileName: `YOYO-GEMS-PO-${orderId}-${slug(supplier.name)}.pdf` };
}

/** An order placed with a supplier (China orders & dispatch). */
export async function supplierPdfForSupplierOrder(supplierOrderId: number): Promise<Result> {
  const { data: order } = await supabaseAdmin.from('supplier_orders').select('*').eq('id', supplierOrderId).is('deleted_at', null).maybeSingle();
  if (!order) return { error: 'Supplier order not found', status: 404 };
  const supplier = order.supplier_id ? await loadSupplier(order.supplier_id) : null;
  if (!supplier) return { error: 'Choose the supplier for this order first.', status: 400 };
  const { data: lines, error } = await supabaseAdmin.from('supplier_order_lines').select('*').eq('supplier_order_id', supplierOrderId).order('sort_order').order('id');
  if (error) return { error: 'Could not load the lines. Please retry.', status: 500 };
  if (!lines?.length) return { error: 'This order has no lines yet.', status: 400 };

  const priced = (lines as any[]).some((l) => l.rate != null);
  const { colorPhoto } = await names(lines as any[]);
  const items: PdfItem[] = (lines as any[]).map((l) => ({
    description: l.description,
    note: l.notes || null,
    colorPhoto: l.color_id ? colorPhoto[l.color_id] || null : null,
    categoryName: '', shapeName: '', sizeMm: '', colorName: '',
    quantity: l.quantity,
    qtyUnit: l.unit || null,
    unitPrice: priced && l.rate != null ? Number(l.rate) : null,
    requestType: 'Place Order'
  }));
  const ref = order.ref ? ` · ${order.ref}` : '';
  const buffer = await render({
    orderId: order.id, refLabel: `PO #${order.id}${ref}`, createdAt: order.placed_on || order.created_at,
    supplier, items, comment: order.notes || null, currency: order.currency || 'INR'
  });
  return { buffer, fileName: `YOYO-GEMS-PO-${order.id}-${slug(supplier.name)}.pdf` };
}

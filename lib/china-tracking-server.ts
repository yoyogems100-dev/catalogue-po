import 'server-only';
import { demoTracking, trackingDemo } from '@/lib/china-tracking-demo';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { fetchAllRows } from '@/lib/fetch-all-rows';
import { balanceOf, sentOf } from '@/lib/line-fulfilment';
import {
  expectedOf, indiaToday, isLate, stageOf, supplyOf,
  type ChinaLineRow, type ChinaOrderRow, type LinkRow, type ShipmentRow, type Stage, type Supply
} from '@/lib/china-tracking';

// Everything the tracking dashboard shows, loaded in a handful of batched
// queries. Before the database update the new tables are missing: `ready` is
// false and the page says so instead of failing.

const CLOSED_CUSTOMER = ['delivered', 'cancelled'];

export function isMissingTable(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return error.code === '42P01' || error.code === 'PGRST205' || /(supplier_order|shipments)/.test(error.message || '') && /does not exist|schema cache|not find/i.test(error.message || '');
}

export type Names = {
  category: Map<number, string>; shape: Map<number, string>; size: Map<number, string>; color: Map<number, string>;
  supplier: Map<number, { name: string; country: string | null }>;
};

export type CustomerLine = {
  id: number; orderId: number; orderDate: string; customerId: number | null; buyer: string; company: string | null;
  description: string; category_id: number; shape_id: number | null; shape_size_id: number | null; color_id: number | null;
  quantity: number; sent: number; left: number; fromJaipur: boolean; supply: Supply;
  sources: { chinaOrderId: number; lineId: number; qty: number | null; stage: Stage; supplier: string; expected: string | null }[];
};

export type ChinaOrderView = ChinaOrderRow & {
  supplier: string; country: string | null; stage: Stage; expected: string | null; late: boolean;
  shipment: ShipmentRow | null; lines: (ChinaLineRow & { links: (LinkRow & { customer: CustomerLine | null; orderId: number | null })[] })[];
  customerOrderIds: number[]; buyers: string[]; totalQty: number;
};

export type TrackingData = {
  ready: boolean; today: string;
  chinaOrders: ChinaOrderView[]; shipments: (ShipmentRow & { orders: ChinaOrderView[]; late: boolean })[];
  customerLines: CustomerLine[]; names: Names;
};

const describe = (n: Names, r: { category_id: number | null; shape_id: number | null; shape_size_id: number | null; color_id: number | null; custom_size?: string | null }) => {
  const size = (r.shape_size_id && n.size.get(r.shape_size_id)) || r.custom_size || '';
  return [
    r.color_id ? n.color.get(r.color_id) : null,
    [r.shape_id ? n.shape.get(r.shape_id) : null, size ? `${size}${/\d$/.test(size) ? ' mm' : ''}` : null].filter(Boolean).join(' '),
    r.category_id ? n.category.get(r.category_id) : null
  ].filter(Boolean).join(' · ') || 'Order line';
};

type ItemRow = { id: number; order_id: number; category_id: number; shape_id: number | null; shape_size_id: number | null; color_id: number | null; custom_size?: string | null; quantity: number; request_type?: string | null; sent_qty?: number | null };
type OrderRow = { id: number; customer_id: number | null; contact_name: string | null; created_at: string; status: string; dispatch_from_jaipur?: boolean | null };

async function itemsFor(orderIds: number[]): Promise<ItemRow[]> {
  const items: ItemRow[] = [];
  for (let i = 0; i < orderIds.length; i += 200) {
    const { data, error } = await fetchAllRows<ItemRow>((from, to) =>
      supabaseAdmin.from('order_items').select('*', { count: 'exact' }).in('order_id', orderIds.slice(i, i + 200)).order('id').range(from, to));
    if (error) throw new Error('Order lines could not be loaded.');
    items.push(...(data || []));
  }
  return items;
}

export async function loadTracking(opts: { receivedWithinDays?: number } = {}): Promise<TrackingData> {
  if (trackingDemo()) return demoTracking();
  const today = indiaToday();
  const since = new Date(Date.parse(`${today}T00:00:00Z`) - (opts.receivedWithinDays ?? 30) * 86400000).toISOString().slice(0, 10);

  // 1. China side. Open orders plus anything received in the last month.
  const [so, sh] = await Promise.all([
    fetchAllRows<ChinaOrderRow>((from, to) => supabaseAdmin.from('supplier_orders').select('*', { count: 'exact' })
      .is('deleted_at', null).or(`status.not.in.(received,cancelled),updated_at.gte.${since}`).order('id').range(from, to)),
    fetchAllRows<ShipmentRow>((from, to) => supabaseAdmin.from('shipments').select('*', { count: 'exact' })
      .is('deleted_at', null).or(`status.neq.received,updated_at.gte.${since}`).order('id').range(from, to))
  ]);
  const ready = !isMissingTable(so.error) && !isMissingTable(sh.error);
  if (ready && (so.error || sh.error)) throw new Error('China orders could not be loaded.');
  const chinaRows = ready ? so.data || [] : [];
  const shipmentRows = ready ? sh.data || [] : [];
  const chinaIds = chinaRows.map((o) => o.id);

  let lineRows: ChinaLineRow[] = [];
  let linkRows: LinkRow[] = [];
  if (chinaIds.length) {
    const { data, error } = await fetchAllRows<ChinaLineRow>((from, to) => supabaseAdmin.from('supplier_order_lines').select('*', { count: 'exact' })
      .in('supplier_order_id', chinaIds).order('sort_order').order('id').range(from, to));
    if (error) throw new Error('China order lines could not be loaded.');
    lineRows = data || [];
    const lineIds = lineRows.map((l) => l.id);
    for (let i = 0; i < lineIds.length; i += 300) {
      const { data: links, error: le } = await supabaseAdmin.from('supplier_order_links').select('*').in('supplier_order_line_id', lineIds.slice(i, i + 300));
      if (le) throw new Error('Links could not be loaded.');
      linkRows.push(...((links || []) as LinkRow[]));
    }
  }

  // 2. Customer side: open orders with something left to send, plus any
  //    order a China line is linked to (so a link never shows as blank).
  const { data: openOrders, error: oe } = await fetchAllRows<OrderRow>((from, to) =>
    supabaseAdmin.from('orders').select('*', { count: 'exact' }).is('deleted_at', null)
      .not('status', 'in', `(${CLOSED_CUSTOMER.join(',')})`).order('id').range(from, to));
  if (oe) throw new Error('Orders could not be loaded.');
  const orders = new Map((openOrders || []).map((o) => [o.id, o]));
  let items = await itemsFor([...orders.keys()]);
  const knownItems = new Set(items.map((i) => i.id));
  const linkedMissing = [...new Set(linkRows.map((l) => l.order_item_id).filter((id) => !knownItems.has(id)))];
  if (linkedMissing.length) {
    const { data: extra } = await supabaseAdmin.from('order_items').select('*').in('id', linkedMissing);
    const extraOrderIds = [...new Set((extra || []).map((e: ItemRow) => e.order_id).filter((id: number) => !orders.has(id)))];
    if (extraOrderIds.length) {
      const { data: eo } = await supabaseAdmin.from('orders').select('*').in('id', extraOrderIds);
      (eo || []).forEach((o: OrderRow) => orders.set(o.id, o));
    }
    items = items.concat((extra || []) as ItemRow[]);
  }

  // 3. Names, all at once.
  const uniq = (xs: (number | null | undefined)[]) => [...new Set(xs.filter((x): x is number => typeof x === 'number'))];
  const all = [...items, ...lineRows];
  const customerIds = uniq([...orders.values()].map((o) => o.customer_id));
  const [cats, shapes, sizes, colors, customers, suppliers] = await Promise.all([
    supabaseAdmin.from('categories').select('id,name').in('id', uniq(all.map((r) => r.category_id)).concat(-1)),
    supabaseAdmin.from('shapes').select('id,name').in('id', uniq(all.map((r) => r.shape_id)).concat(-1)),
    supabaseAdmin.from('shape_sizes').select('id,size_mm').in('id', uniq(all.map((r) => r.shape_size_id)).concat(-1)),
    supabaseAdmin.from('colors').select('id,name').in('id', uniq(all.map((r) => r.color_id)).concat(-1)),
    supabaseAdmin.from('customers').select('id,name,company').in('id', customerIds.concat(-1)),
    supabaseAdmin.from('suppliers').select('*').in('id', uniq(chinaRows.map((o) => o.supplier_id)).concat(-1))
  ]);
  const names: Names = {
    category: new Map((cats.data || []).map((r) => [r.id, r.name])),
    shape: new Map((shapes.data || []).map((r) => [r.id, r.name])),
    size: new Map((sizes.data || []).map((r) => [r.id, r.size_mm])),
    color: new Map((colors.data || []).map((r) => [r.id, r.name])),
    supplier: new Map((suppliers.data || []).map((r: { id: number; name: string; country?: string | null }) => [r.id, { name: r.name, country: r.country ?? null }]))
  };
  const customerById = new Map((customers.data || []).map((c) => [c.id, c]));

  // 4. Join it up.
  const shipmentById = new Map(shipmentRows.map((s) => [s.id, s]));
  const chinaById = new Map(chinaRows.map((o) => {
    const shipment = o.shipment_id ? shipmentById.get(o.shipment_id) || null : null;
    const stage = stageOf(o, shipment);
    const expected = expectedOf(o, shipment);
    return [o.id, { o, shipment, stage, expected }];
  }));
  const lineById = new Map(lineRows.map((l) => [l.id, l]));
  const linksByItem = new Map<number, LinkRow[]>();
  linkRows.forEach((l) => linksByItem.set(l.order_item_id, [...(linksByItem.get(l.order_item_id) || []), l]));

  const customerLines = new Map<number, CustomerLine>();
  for (const it of items) {
    const order = orders.get(it.order_id);
    if (!order || it.request_type === 'Request Quotation') continue;
    const sent = sentOf(it);
    const cust = order.customer_id ? customerById.get(order.customer_id) : undefined;
    const sources = (linksByItem.get(it.id) || []).flatMap((lk) => {
      const line = lineById.get(lk.supplier_order_line_id);
      const c = line && chinaById.get(line.supplier_order_id);
      if (!line || !c) return [];
      return [{ chinaOrderId: c.o.id, lineId: line.id, qty: lk.qty, stage: c.stage, supplier: (c.o.supplier_id && names.supplier.get(c.o.supplier_id)?.name) || 'Supplier not set', expected: c.expected }];
    });
    const fromJaipur = !!order.dispatch_from_jaipur;
    customerLines.set(it.id, {
      id: it.id, orderId: order.id, orderDate: order.created_at, customerId: order.customer_id,
      buyer: cust?.name || order.contact_name || cust?.company || 'Guest order', company: cust?.company || null,
      description: describe(names, it), category_id: it.category_id, shape_id: it.shape_id, shape_size_id: it.shape_size_id, color_id: it.color_id,
      quantity: it.quantity, sent, left: balanceOf(it.quantity, sent), fromJaipur,
      supply: supplyOf(sources.map((s) => s.stage), fromJaipur), sources
    });
  }

  const chinaOrders: ChinaOrderView[] = chinaRows.map((o) => {
    const c = chinaById.get(o.id)!;
    const lines = lineRows.filter((l) => l.supplier_order_id === o.id).map((l) => ({
      ...l,
      links: linkRows.filter((lk) => lk.supplier_order_line_id === l.id).map((lk) => {
        const cl = customerLines.get(lk.order_item_id) || null;
        return { ...lk, customer: cl, orderId: cl?.orderId ?? null };
      })
    }));
    const linked = lines.flatMap((l) => l.links.map((lk) => lk.customer)).filter((x): x is CustomerLine => !!x);
    const sup = o.supplier_id ? names.supplier.get(o.supplier_id) : undefined;
    return {
      ...o, supplier: sup?.name || 'Supplier not set', country: sup?.country ?? null,
      stage: c.stage, expected: c.expected, late: isLate(c.stage, c.expected, today), shipment: c.shipment, lines,
      customerOrderIds: [...new Set(linked.map((l) => l.orderId))].sort((a, b) => a - b),
      buyers: [...new Set(linked.map((l) => l.buyer))],
      totalQty: lines.reduce((n, l) => n + l.quantity, 0)
    };
  });

  const shipments = shipmentRows.map((s) => ({
    ...s,
    orders: chinaOrders.filter((o) => o.shipment_id === s.id),
    late: !!s.eta && s.status !== 'arrived' && s.status !== 'received' && s.eta < today
  }));

  return { ready, today, chinaOrders, shipments, customerLines: [...customerLines.values()], names };
}

/** One China order a customer line is linked to, for the order page's dispatch view. */
export type LineChinaSource = {
  chinaOrderId: number; supplier: string; ref: string | null; stage: Stage;
  /** Pieces of this customer line covered by the China line (null = not split). */
  qty: number | null; chinaQty: number; received: number; expected: string | null;
};

/**
 * The China orders linked to these customer lines, keyed by order_items.id.
 * Read-only. Before the tracking tables exist, or on any read error, it is
 * simply empty, so the order page never fails because of it.
 */
export async function chinaSourcesForItems(itemIds: number[]): Promise<Record<number, LineChinaSource[]>> {
  const out: Record<number, LineChinaSource[]> = {};
  if (!itemIds.length || trackingDemo()) return out;
  try {
    const links: LinkRow[] = [];
    for (let i = 0; i < itemIds.length; i += 300) {
      const { data, error } = await supabaseAdmin.from('supplier_order_links').select('*').in('order_item_id', itemIds.slice(i, i + 300));
      if (error) return out;
      links.push(...((data || []) as LinkRow[]));
    }
    if (!links.length) return out;
    const { data: lines, error: le } = await supabaseAdmin.from('supplier_order_lines')
      .select('id, supplier_order_id, quantity, received_qty').in('id', [...new Set(links.map((l) => l.supplier_order_line_id))]);
    if (le || !lines?.length) return out;
    const { data: orders, error: oe } = await supabaseAdmin.from('supplier_orders')
      .select('*').in('id', [...new Set(lines.map((l) => l.supplier_order_id))]).is('deleted_at', null);
    if (oe || !orders?.length) return out;
    const shipmentIds = [...new Set((orders as ChinaOrderRow[]).map((o) => o.shipment_id).filter((x): x is number => !!x))];
    const supplierIds = [...new Set((orders as ChinaOrderRow[]).map((o) => o.supplier_id).filter((x): x is number => !!x))];
    const [{ data: ships }, { data: sups }] = await Promise.all([
      shipmentIds.length ? supabaseAdmin.from('shipments').select('id, status, eta').in('id', shipmentIds) : Promise.resolve({ data: [] }),
      supplierIds.length ? supabaseAdmin.from('suppliers').select('id, name').in('id', supplierIds) : Promise.resolve({ data: [] })
    ]);
    const lineById = new Map(lines.map((l) => [l.id as number, l]));
    const orderById = new Map((orders as ChinaOrderRow[]).map((o) => [o.id, o]));
    const shipById = new Map(((ships || []) as Pick<ShipmentRow, 'id' | 'status' | 'eta'>[]).map((s) => [s.id, s]));
    const supName = new Map(((sups || []) as { id: number; name: string }[]).map((s) => [s.id, s.name]));
    for (const link of links) {
      const line = lineById.get(link.supplier_order_line_id);
      const order = line && orderById.get(line.supplier_order_id);
      if (!line || !order) continue;
      const ship = order.shipment_id ? shipById.get(order.shipment_id) : null;
      (out[link.order_item_id] ||= []).push({
        chinaOrderId: order.id,
        supplier: (order.supplier_id && supName.get(order.supplier_id)) || 'Supplier not set',
        ref: order.ref,
        stage: stageOf(order, ship),
        qty: link.qty,
        chinaQty: Number(line.quantity) || 0,
        received: Number(line.received_qty) || 0,
        expected: expectedOf(order, ship)
      });
    }
  } catch {
    return {};
  }
  return out;
}

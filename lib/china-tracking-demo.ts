import 'server-only';
import { gunzipSync } from 'zlib';
import { DATA_FILE, readTallyFile } from '@/lib/tally/store';
import { expectedOf, indiaToday, isLate, stageOf, supplyOf, suppliersFromTally, type ChinaLineRow, type ChinaOrderRow, type LinkRow, type ShipmentRow } from '@/lib/china-tracking';
import type { ChinaOrderView, CustomerLine, TrackingData } from '@/lib/china-tracking-server';

// Local preview only (TRACKING_DEMO=1, never in production): sample China
// orders, shipments and buyer lines so the screens can be tried on
// localhost without the new tables or touching the live database. Supplier
// names come from the local Tally snapshot when TALLY_LOCAL_DIR has one.

export const trackingDemo = () => process.env.TRACKING_DEMO === '1' && process.env.NODE_ENV !== 'production';

export async function demoSuppliers() {
  const buf = await readTallyFile(DATA_FILE).catch(() => null);
  let list: { name: string; country: string | null; active: boolean }[] = [];
  if (buf) { try { list = suppliersFromTally(JSON.parse(gunzipSync(buf).toString('utf8')).parties || []); } catch { /* sample names below */ } }
  if (!list.length) list = ['Supplier A', 'Supplier B', 'Supplier C', 'Supplier D'].map((name) => ({ name, country: 'China', active: true }));
  return list.map((s, i) => ({ id: i + 1, name: s.name, country: s.country, active: s.active }));
}

const plus = (today: string, d: number) => new Date(Date.parse(`${today}T00:00:00Z`) + d * 86400000).toISOString().slice(0, 10);

export async function demoTracking(): Promise<TrackingData> {
  const today = indiaToday();
  const sup = (await demoSuppliers()).filter((s) => s.active && s.country === 'China');
  const S = (i: number) => sup[i % sup.length];
  const shipments: ShipmentRow[] = [
    { id: 1, label: 'Air cargo · 2 Dec', mode: 'air', forwarder: 'Forwarder', tracking_no: 'GZ-55120', status: 'in_transit', shipped_on: plus(today, -5), eta: plus(today, 2), arrived_on: null, boxes: 3, weight_kg: 18.5, cost: null, notes: null },
    { id: 2, label: 'Courier · 25 Nov', mode: 'courier', forwarder: 'Courier', tracking_no: 'CX-0091', status: 'customs', shipped_on: plus(today, -12), eta: plus(today, -2), arrived_on: null, boxes: 1, weight_kg: 4, cost: null, notes: null },
    { id: 3, label: 'Air cargo · 20 Nov', mode: 'air', forwarder: 'Forwarder', tracking_no: 'GZ-54001', status: 'arrived', shipped_on: plus(today, -16), eta: plus(today, -6), arrived_on: plus(today, -5), boxes: 2, weight_kg: 9, cost: null, notes: null }
  ];
  const orders: ChinaOrderRow[] = [
    { id: 101, supplier_id: S(0).id, ref: 'QX-1201', status: 'confirmed', placed_on: plus(today, -6), expected_on: plus(today, 9), shipment_id: null, amount: 8400, currency: 'RMB', paid: false, notes: null },
    { id: 102, supplier_id: S(1).id, ref: 'B21-88', status: 'placed', placed_on: plus(today, -15), expected_on: plus(today, -3), shipment_id: null, amount: null, currency: 'RMB', paid: false, notes: null },
    { id: 103, supplier_id: S(2).id, ref: 'C109-4', status: 'ready', placed_on: plus(today, -10), expected_on: plus(today, 5), shipment_id: null, amount: 3150, currency: 'RMB', paid: true, notes: null },
    { id: 104, supplier_id: S(3).id, ref: null, status: 'shipped', placed_on: plus(today, -14), expected_on: null, shipment_id: 1, amount: 12000, currency: 'RMB', paid: true, notes: null },
    { id: 105, supplier_id: S(4).id, ref: 'TB-77', status: 'shipped', placed_on: plus(today, -20), expected_on: null, shipment_id: 2, amount: 2200, currency: 'RMB', paid: true, notes: null },
    { id: 106, supplier_id: S(5).id, ref: 'ICE-5', status: 'shipped', placed_on: plus(today, -25), expected_on: null, shipment_id: 3, amount: 5400, currency: 'RMB', paid: true, notes: null },
    { id: 107, supplier_id: S(0).id, ref: 'QX-1188', status: 'shipped', placed_on: plus(today, -22), expected_on: null, shipment_id: 3, amount: 1900, currency: 'RMB', paid: true, notes: null }
  ];
  const L = (id: number, so: number, description: string, quantity: number): ChinaLineRow => ({ id, supplier_order_id: so, description, quantity, unit: null, received_qty: 0, rate: null, notes: null, sort_order: id, category_id: null, shape_id: null, shape_size_id: null, color_id: null });
  const lines = [
    L(1, 101, 'Red · Round 2 mm · CZ', 5000), L(2, 101, 'Green · Round 3 mm · CZ', 2000),
    L(3, 102, 'White · Baguette 2x4 · CZ', 1500), L(4, 103, 'Pink · Pear 4x6 · Nano', 800),
    L(5, 104, 'Blue · Oval 5x7 · Spinel', 1200), L(6, 104, 'White · Round 1.5 mm · Moissanite', 3000),
    L(7, 105, 'White · Tapered baguette 2x5x3 · CZ', 600), L(8, 106, 'White · Crushed ice cushion 8 mm', 400), L(9, 107, 'Black · Round 2.5 mm · CZ', 2500),
    // A long order, to try how the editor copes with many lines.
    ...['Red', 'Green', 'Blue', 'Pink', 'Yellow', 'Black'].flatMap((c, ci) => ['1.5', '2', '2.5', '3', '4'].map((mm, mi) => L(20 + ci * 5 + mi, 101, `${c} · Round ${mm} mm · CZ`, 500 * (mi + 1))))
  ];
  const buyers = ['Buyer — Jaipur', 'Buyer — Mumbai', 'Buyer — Surat', 'Buyer — Rajkot', 'Buyer — Delhi', 'Buyer — Chennai'];
  const C = (id: number, orderId: number, b: number, description: string, quantity: number, daysAgo: number, fromJaipur = false) =>
    ({ id, orderId, orderDate: `${plus(today, -daysAgo)}T10:00:00+05:30`, customerId: null, buyer: buyers[b], company: null, description, category_id: 1, shape_id: null, shape_size_id: null, color_id: null, quantity, sent: 0, left: quantity, fromJaipur, supply: 'none' as const, sources: [] }) as CustomerLine;
  const cust = [
    C(1, 901, 0, 'Red · Round 2 mm · CZ', 3000, 8), C(2, 902, 1, 'Red · Round 2 mm · CZ', 2000, 7), C(3, 902, 1, 'Green · Round 3 mm · CZ', 2000, 7),
    C(4, 903, 2, 'White · Baguette 2x4 · CZ', 1500, 18), C(5, 904, 3, 'Pink · Pear 4x6 · Nano', 800, 11),
    C(6, 905, 4, 'Blue · Oval 5x7 · Spinel', 1200, 16), C(7, 905, 4, 'White · Round 1.5 mm · Moissanite', 1000, 16),
    C(8, 906, 5, 'White · Tapered baguette 2x5x3 · CZ', 600, 21), C(9, 907, 0, 'White · Crushed ice cushion 8 mm', 400, 26),
    C(10, 908, 2, 'Black · Round 2.5 mm · CZ', 2500, 24), C(11, 909, 3, 'Yellow · Heart 5 mm · CZ', 700, 14), C(12, 909, 3, 'Purple · Square 3 mm · CZ', 900, 14),
    C(13, 910, 1, 'Champagne · Round 1.25 mm · Moissanite', 1500, 3), C(14, 911, 5, 'White · Round 2 mm · CZ', 5000, 2, true)
  ];
  const links: LinkRow[] = [[1, 1, 3000], [1, 2, 2000], [2, 3, 2000], [3, 4, 1500], [4, 5, 800], [5, 6, 1200], [6, 7, 1000], [7, 8, 600], [8, 9, 400], [9, 10, 2500]]
    .map(([line, item, qty], i) => ({ id: i + 1, supplier_order_line_id: line, order_item_id: item, qty }));
  const supById = new Map((await demoSuppliers()).map((s) => [s.id, s]));
  const shipById = new Map(shipments.map((s) => [s.id, s]));
  const meta = new Map(orders.map((o) => { const sh = o.shipment_id ? shipById.get(o.shipment_id)! : null; return [o.id, { stage: stageOf(o, sh), expected: expectedOf(o, sh), sh }]; }));
  for (const c of cust) {
    c.sources = links.filter((k) => k.order_item_id === c.id).map((k) => {
      const line = lines.find((l) => l.id === k.supplier_order_line_id)!; const o = orders.find((x) => x.id === line.supplier_order_id)!; const m = meta.get(o.id)!;
      return { chinaOrderId: o.id, lineId: line.id, qty: k.qty, stage: m.stage, supplier: supById.get(o.supplier_id!)?.name || '', expected: m.expected };
    });
    c.supply = supplyOf(c.sources.map((s) => s.stage), c.fromJaipur);
  }
  const chinaOrders: ChinaOrderView[] = orders.map((o) => {
    const m = meta.get(o.id)!;
    const ls = lines.filter((l) => l.supplier_order_id === o.id).map((l) => ({ ...l, links: links.filter((k) => k.supplier_order_line_id === l.id).map((k) => { const c = cust.find((x) => x.id === k.order_item_id) || null; return { ...k, customer: c, orderId: c?.orderId ?? null }; }) }));
    const linked = ls.flatMap((l) => l.links.map((k) => k.customer)).filter((x): x is CustomerLine => !!x);
    const s = supById.get(o.supplier_id!);
    return { ...o, supplier: s?.name || '', country: s?.country ?? null, stage: m.stage, expected: m.expected, late: isLate(m.stage, m.expected, today), shipment: m.sh, lines: ls, customerOrderIds: [...new Set(linked.map((l) => l.orderId))], buyers: [...new Set(linked.map((l) => l.buyer))], totalQty: ls.reduce((n, l) => n + l.quantity, 0) };
  });
  return {
    ready: true, today, chinaOrders, customerLines: cust,
    shipments: shipments.map((s) => ({ ...s, orders: chinaOrders.filter((o) => o.shipment_id === s.id), late: !!s.eta && s.status !== 'arrived' && s.status !== 'received' && s.eta < today })),
    names: { category: new Map(), shape: new Map(), size: new Map(), color: new Map(), supplier: new Map() }
  };
}

import Link from 'next/link';
import { notFound } from 'next/navigation';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { loadTracking } from '@/lib/china-tracking-server';
import { trackingDemo } from '@/lib/china-tracking-demo';
import { expectedOf, isLate, stageOf, STAGE_LABEL, type ChinaLineRow, type ChinaOrderRow, type LinkRow, type ShipmentRow } from '@/lib/china-tracking';
import ChinaOrderEditor, { type EditorLine } from '../ChinaOrderEditor';
import { editorCandidates, editorSuppliers, openShipments } from '../editor-data';
import { DueText } from '../../ChinaOrderCard';
import '../../tracking.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'China order · Admin · YOYO GEMS', robots: { index: false, follow: false } };

export default async function ChinaOrderPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ warn?: string }> }) {
  const id = Number((await params).id);
  const sp = await searchParams;
  if (!Number.isSafeInteger(id) || id <= 0) notFound();
  // Read this order directly (it may be older than the dashboard's window).
  const [data, suppliers] = await Promise.all([loadTracking(), editorSuppliers()]);
  let order: ChinaOrderRow | null, lineRows: ChinaLineRow[], links: LinkRow[], shipment: ShipmentRow | null;
  if (trackingDemo()) {
    const v = data.chinaOrders.find((o) => o.id === id);
    if (!v) notFound();
    order = v; lineRows = v.lines; links = v.lines.flatMap((l) => l.links); shipment = v.shipment;
  } else {
    order = (await supabaseAdmin.from('supplier_orders').select('*').eq('id', id).is('deleted_at', null).maybeSingle<ChinaOrderRow>()).data;
    if (!order) notFound();
    lineRows = ((await supabaseAdmin.from('supplier_order_lines').select('*').eq('supplier_order_id', id).order('sort_order').order('id')).data || []) as ChinaLineRow[];
    const lineIds = lineRows.map((l) => l.id);
    links = lineIds.length ? (((await supabaseAdmin.from('supplier_order_links').select('*').in('supplier_order_line_id', lineIds)).data || []) as LinkRow[]) : [];
    shipment = order.shipment_id ? (await supabaseAdmin.from('shipments').select('*').eq('id', order.shipment_id).maybeSingle<ShipmentRow>()).data : null;
  }
  const lines: EditorLine[] = lineRows.map((l) => ({
    key: `l${l.id}`, id: l.id, description: l.description, quantity: l.quantity, unit: l.unit || '', received_qty: l.received_qty,
    rate: l.rate === null ? '' : String(l.rate), notes: l.notes || '', category_id: l.category_id, shape_id: l.shape_id, shape_size_id: l.shape_size_id, color_id: l.color_id,
    links: links.filter((k) => k.supplier_order_line_id === l.id).map((k) => ({ order_item_id: k.order_item_id, qty: k.qty }))
  }));
  const stage = stageOf(order, shipment);
  const expected = expectedOf(order, shipment);
  const shipments = openShipments(data);
  if (shipment && !shipments.some((s) => s.id === shipment.id)) shipments.unshift({ id: shipment.id, label: shipment.label });
  const supplier = suppliers.find((s) => s.id === order.supplier_id);
  const stageNote = shipment && stage !== ownStage(order.status) ? `Shown as “${STAGE_LABEL[stage]}” because its shipment is “${shipment.status.replace('_', ' ')}”.` : undefined;

  return (
    <div className="trk">
      <nav className="trk-crumbs"><Link href="/admin/tracking">China orders &amp; dispatch</Link> / <Link href="/admin/tracking?view=china">China orders</Link> / #{id}</nav>
      <div className="trk-head">
        <div>
          <h1>{supplier?.name || 'China order'} <small>#{id}</small></h1>
          <p className="trk-head-sub">
            <span className={`trk-pill trk-stage-${stage}`}>{STAGE_LABEL[stage]}</span>
            {expected && stage !== 'received' && stage !== 'cancelled' && <DueText date={expected} today={data.today} />}
            {isLate(stage, expected, data.today) && <b className="trk-late-text">Late — chase the supplier</b>}
          </p>
        </div>
      </div>
      {sp.warn === 'lines' && <p className="trk-warn">The order was saved but some lines were not. Please check them and save again.</p>}
      <ChinaOrderEditor
        initial={{ id, supplier_id: order.supplier_id, ref: order.ref || '', status: order.status, placed_on: order.placed_on, expected_on: order.expected_on || '', shipment_id: order.shipment_id, amount: order.amount === null ? '' : String(order.amount), currency: order.currency, paid: order.paid, notes: order.notes || '' }}
        initialLines={lines} suppliers={suppliers} shipments={shipments} candidates={editorCandidates(data)} stageNote={stageNote} />
    </div>
  );
}

// The stage an order's own status would give without a shipment.
function ownStage(status: ChinaOrderRow['status']) {
  return stageOf({ status }, null);
}

import Link from 'next/link';
import { notFound } from 'next/navigation';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { loadTracking, type ChinaOrderView } from '@/lib/china-tracking-server';
import { trackingDemo } from '@/lib/china-tracking-demo';
import { SHIPMENT_STATUS_LABEL, type ShipmentRow } from '@/lib/china-tracking';
import ShipmentEditor, { type ShipOrder } from '../ShipmentEditor';
import { DueText } from '../../ChinaOrderCard';
import '../../tracking.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Shipment · Admin · YOYO GEMS', robots: { index: false, follow: false } };

const view = (o: ChinaOrderView): ShipOrder => ({ id: o.id, supplier: o.supplier, ref: o.ref, lines: o.lines.length, qty: o.totalQty, buyers: o.buyers });

export default async function ShipmentPage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0) notFound();
  const data = await loadTracking({ receivedWithinDays: 365 });
  const shipment = trackingDemo()
    ? data.shipments.find((s) => s.id === id) || null
    : (await supabaseAdmin.from('shipments').select('*').eq('id', id).is('deleted_at', null).maybeSingle<ShipmentRow>()).data;
  if (!shipment) notFound();
  const inside = data.chinaOrders.filter((o) => o.shipment_id === id).map(view);
  const available = data.chinaOrders.filter((o) => !o.shipment_id && (o.stage === 'ordered' || o.stage === 'ready')).map(view);
  return (
    <div className="trk">
      <nav className="trk-crumbs"><Link href="/admin/tracking">China orders &amp; dispatch</Link> / <Link href="/admin/tracking?view=shipments">Shipments</Link> / {shipment.label}</nav>
      <div className="trk-head"><div>
        <h1>{shipment.label}</h1>
        <p className="trk-head-sub">
          <span className={`trk-pill trk-ship-${shipment.status}`}>{SHIPMENT_STATUS_LABEL[shipment.status]}</span>
          {shipment.eta && shipment.status !== 'arrived' && shipment.status !== 'received' && <DueText date={shipment.eta} today={data.today} prefix="ETA" />}
        </p>
      </div></div>
      <ShipmentEditor shipment={shipment} inside={inside} available={available} />
    </div>
  );
}

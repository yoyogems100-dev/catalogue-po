import Link from 'next/link';
import { loadTracking } from '@/lib/china-tracking-server';
import { mergeIntoDraftLines, indiaToday } from '@/lib/china-tracking';
import ChinaOrderEditor, { type EditorLine } from '../ChinaOrderEditor';
import { editorCandidates, editorSuppliers, openShipments } from '../editor-data';
import '../../tracking.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'New China order · Admin · YOYO GEMS', robots: { index: false, follow: false } };

// ?items=1,2,3 starts the order from buyer lines chosen on the dispatch list:
// the same stone for several buyers becomes one line, linked to each of them.
export default async function NewChinaOrderPage({ searchParams }: { searchParams: Promise<{ items?: string; supplier?: string }> }) {
  const sp = await searchParams;
  const itemIds = new Set((sp.items || '').split(',').filter((v) => /^\d+$/.test(v)).map(Number));
  const [data, suppliers] = await Promise.all([loadTracking(), editorSuppliers()]);
  if (!data.ready) return <p className="trk-warn">China orders switch on after the database update.</p>;
  const picked = data.customerLines.filter((l) => itemIds.has(l.id));
  const drafts = mergeIntoDraftLines(picked.map((l) => ({ id: l.id, description: l.description, left: l.left || l.quantity, category_id: l.category_id, shape_id: l.shape_id, shape_size_id: l.shape_size_id, color_id: l.color_id })));
  const lines: EditorLine[] = drafts.map((d, i) => ({ key: `d${i}`, id: null, description: d.description, quantity: d.quantity, unit: '', received_qty: 0, rate: '', notes: '', category_id: d.category_id, shape_id: d.shape_id, shape_size_id: d.shape_size_id, color_id: d.color_id, links: d.links }));
  if (!lines.length) lines.push({ key: 'd0', id: null, description: '', quantity: 0, unit: '', received_qty: 0, rate: '', notes: '', category_id: null, shape_id: null, shape_size_id: null, color_id: null, links: [] });
  const supplierId = /^\d+$/.test(sp.supplier || '') ? Number(sp.supplier) : null;
  return (
    <div className="trk">
      <nav className="trk-crumbs"><Link href="/admin/tracking">China orders &amp; dispatch</Link> / New China order</nav>
      <h1>New China order</h1>
      {picked.length > 0 && <p className="trk-intro">Made from {picked.length} buyer {picked.length === 1 ? 'line' : 'lines'} ({[...new Set(picked.map((l) => l.buyer))].join(', ')}). Same stones are combined; each stays linked to its buyer.</p>}
      <ChinaOrderEditor
        initial={{ id: null, supplier_id: supplierId, ref: '', status: 'placed', placed_on: indiaToday(), expected_on: '', shipment_id: null, amount: '', currency: 'RMB', paid: false, notes: '' }}
        initialLines={lines} suppliers={suppliers} shipments={openShipments(data)} candidates={editorCandidates(data)} />
    </div>
  );
}

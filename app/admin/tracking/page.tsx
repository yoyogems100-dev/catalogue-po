import Link from 'next/link';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { trackingDemo } from '@/lib/china-tracking-demo';
import { loadTracking, type ChinaOrderView, type CustomerLine } from '@/lib/china-tracking-server';
import { daysUntil, isReady, SHIPMENT_MODE_LABEL, SHIPMENT_STATUS_LABEL, STAGE_LABEL, SUPPLY_LABEL, type Stage, type Supply } from '@/lib/china-tracking';
import ChinaOrderCard, { DueText } from './ChinaOrderCard';
import DispatchList, { type DispatchBuyer } from './DispatchList';
import AddSuppliersMenu from '../suppliers/AddSuppliersMenu';
import NewShipmentButton from './NewShipmentButton';
import './tracking.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'China orders & dispatch · Admin · YOYO GEMS', robots: { index: false, follow: false } };

const VIEWS = ['overview', 'china', 'dispatch', 'shipments'] as const;
type View = (typeof VIEWS)[number];
const BOARD: Stage[] = ['ordered', 'ready', 'in_transit', 'received'];
type SupplyFilter = 'all' | 'ready' | 'transit' | 'ordered' | 'none';
const SUPPLY_FILTERS: SupplyFilter[] = ['all', 'ready', 'transit', 'ordered', 'none'];
const FILTER_LABEL: Record<SupplyFilter, string> = { all: 'All', ready: 'Ready to send', transit: SUPPLY_LABEL.transit, ordered: SUPPLY_LABEL.ordered, none: SUPPLY_LABEL.none };
const inFilter = (f: SupplyFilter, s: Supply) => f === 'all' || (f === 'ready' ? isReady(s) : s === f);
const fmt = (n: number) => n.toLocaleString('en-IN');
const day = (iso: string) => new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: iso.length === 10 ? 'UTC' : 'Asia/Kolkata' });

// One place to follow goods from China to the buyer: what was ordered from
// which supplier, which shipment it is on, and which buyers' lines it fills.
export default async function TrackingPage({ searchParams }: { searchParams: Promise<{ view?: string; q?: string; supply?: string; stage?: string }> }) {
  const sp = await searchParams;
  const view: View = (VIEWS as readonly string[]).includes(sp.view || '') ? sp.view as View : 'overview';
  const q = (sp.q || '').trim().toLowerCase().slice(0, 80);
  const supplyFilter = (SUPPLY_FILTERS as string[]).includes(sp.supply || '') ? sp.supply as SupplyFilter : 'all';
  const stageFilter = (BOARD as string[]).includes(sp.stage || '') || sp.stage === 'late' ? sp.stage! : 'open';

  let data;
  try { data = await loadTracking(); }
  catch (e) { return <p role="alert">{e instanceof Error ? e.message : 'Tracking could not be loaded.'} Please refresh.</p>; }
  const { ready, today, chinaOrders, shipments, customerLines } = data;

  const demo = trackingDemo();
  const [{ count: tallySuppliers }, { data: categories }] = await Promise.all([
    demo || !ready ? Promise.resolve({ count: 0 }) : supabaseAdmin.from('suppliers').select('id', { count: 'exact', head: true }).not('tally_name', 'is', null).is('deleted_at', null),
    demo ? Promise.resolve({ data: [] }) : supabaseAdmin.from('categories').select('id,name,slug').order('num')
  ]);

  // ---- numbers
  const open = chinaOrders.filter((o) => o.stage !== 'received' && o.stage !== 'cancelled');
  const lateOrders = open.filter((o) => o.late);
  const onTheWay = open.filter((o) => o.stage === 'in_transit');
  const arrivingSoon = open.filter((o) => o.expected && daysUntil(o.expected, today) >= 0 && daysUntil(o.expected, today) <= 7);
  const toSend = customerLines.filter((l) => l.left > 0);
  const readyLines = toSend.filter((l) => isReady(l.supply));
  const unordered = toSend.filter((l) => l.supply === 'none');
  const lateShipments = shipments.filter((s) => s.late);
  const oldUnordered = unordered.filter((l) => daysUntil(l.orderDate.slice(0, 10), today) <= -10);

  const matches = (o: ChinaOrderView) => !q || [o.supplier, o.ref, `#${o.id}`, o.shipment?.label, o.shipment?.tracking_no, ...o.buyers, ...o.customerOrderIds.map((n) => `#${n}`), ...o.lines.map((l) => l.description)]
    .some((v) => v && v.toLowerCase().includes(q));
  const lineMatches = (l: CustomerLine) => !q || [l.buyer, l.company, l.description, `#${l.orderId}`, ...l.sources.map((s) => s.supplier)].some((v) => v && v.toLowerCase().includes(q));

  const buyers = groupByBuyer(toSend.filter(lineMatches).filter((l) => inFilter(supplyFilter, l.supply)));
  const openForPicker = open.map((o) => ({ id: o.id, label: `#${o.id} · ${o.supplier}${o.ref ? ` · ${o.ref}` : ''}` }));
  const href = (p: Record<string, string | undefined>) => {
    const u = new URLSearchParams();
    const merged = { view, q: sp.q, supply: sp.supply, stage: sp.stage, ...p };
    Object.entries(merged).forEach(([k, v]) => { if (v && !(k === 'view' && v === 'overview')) u.set(k, v); });
    return `/admin/tracking${u.size ? `?${u}` : ''}`;
  };

  const tiles = [
    { label: 'Ready to send', value: readyLines.length, sub: 'lines with goods in Jaipur', href: href({ view: 'dispatch', supply: 'ready' }), tone: 'good' },
    { label: 'Not ordered yet', value: unordered.length, sub: 'buyer lines with no China order', href: href({ view: 'dispatch', supply: 'none' }), tone: unordered.length ? 'warn' : '' },
    { label: 'On the way', value: onTheWay.length, sub: 'China orders shipped', href: href({ view: 'china', stage: 'in_transit' }), tone: '' },
    { label: 'Due in 7 days', value: arrivingSoon.length, sub: 'expected in Jaipur', href: href({ view: 'china', stage: undefined }), tone: '' },
    { label: 'Late', value: lateOrders.length + lateShipments.length, sub: 'past their expected date', href: href({ view: 'china', stage: 'late' }), tone: lateOrders.length + lateShipments.length ? 'bad' : '' },
    { label: 'Open China orders', value: open.length, sub: `${fmt(open.reduce((n, o) => n + o.totalQty, 0))} pcs ordered`, href: href({ view: 'china', stage: undefined }), tone: '' }
  ];

  const chinaList = (stageFilter === 'late' ? lateOrders : stageFilter === 'open' ? open : chinaOrders.filter((o) => o.stage === stageFilter))
    .filter(matches)
    .sort((a, b) => Number(b.late) - Number(a.late) || (a.expected || '9999').localeCompare(b.expected || '9999') || b.id - a.id);

  return (
    <div className="trk">
      <header className="trk-head">
        <div>
          <h1>China orders &amp; dispatch</h1>
          <p>What you ordered from suppliers, where it is, and which buyers are waiting for it.</p>
        </div>
        {ready && <div className="trk-head-actions">
          <Link className="btn" href="/admin/tracking/china/new">+ China order</Link>
          <NewShipmentButton />
          <AddSuppliersMenu categories={categories || []} stay demo={demo} hint={!demo && !tallySuppliers ? 'Not synced with Tally yet' : undefined} />
        </div>}
      </header>

      {trackingDemo() && <p className="trk-warn" role="status">Local preview with sample orders. Supplier names are from your Tally data; buyers are made up. Saving is switched off.</p>}
      {!ready && <p className="trk-warn" role="status">This page switches on after the database update (migration <code>20261207120000_china_order_tracking</code>). Until then nothing can be saved here.</p>}

      <nav className="trk-tabs" aria-label="Tracking views">
        {([['overview', 'Overview', null], ['china', 'China orders', open.length], ['dispatch', 'To dispatch', toSend.length], ['shipments', 'Shipments', shipments.filter((s) => s.status !== 'received').length]] as const).map(([v, label, n]) => (
          <Link key={v} href={href({ view: v, stage: undefined, supply: undefined })} aria-current={view === v ? 'page' : undefined}>
            {label}{n !== null && <span>{n}</span>}
          </Link>
        ))}
      </nav>

      {view !== 'overview' && (
        <form method="get" className="trk-search">
          <input type="hidden" name="view" value={view} />
          {sp.supply && <input type="hidden" name="supply" value={sp.supply} />}
          {sp.stage && <input type="hidden" name="stage" value={sp.stage} />}
          <input type="search" name="q" defaultValue={sp.q || ''} placeholder="Supplier, buyer, stone, #order, tracking no." aria-label="Search" />
          <button className="btn-ghost">Search</button>
        </form>
      )}

      {view === 'overview' && <>
        <div className="trk-tiles">
          {tiles.map((t) => (
            <Link key={t.label} href={t.href} className={`trk-tile ${t.tone ? `trk-tile-${t.tone}` : ''}`}>
              <span>{t.label}</span><strong>{fmt(t.value)}</strong><small>{t.sub}</small>
            </Link>
          ))}
        </div>

        {(lateOrders.length > 0 || lateShipments.length > 0 || oldUnordered.length > 0 || readyLines.length > 0) && (
          <section className="trk-section">
            <h2>Needs attention</h2>
            <ul className="trk-alerts">
              {lateShipments.map((s) => (
                <li key={`s${s.id}`} className="trk-alert-bad"><Link href={`/admin/tracking/shipments/${s.id}`}><b>{s.label}</b> was due {day(s.eta!)} and is still “{SHIPMENT_STATUS_LABEL[s.status]}”{s.tracking_no ? ` · ${s.tracking_no}` : ''}</Link></li>
              ))}
              {lateOrders.filter((o) => !o.shipment || !lateShipments.some((s) => s.id === o.shipment_id)).slice(0, 8).map((o) => (
                <li key={`o${o.id}`} className="trk-alert-bad"><Link href={`/admin/tracking/china/${o.id}`}><b>{o.supplier}</b> #{o.id} — {STAGE_LABEL[o.stage]}, expected {day(o.expected!)}{o.buyers.length ? ` · for ${o.buyers.slice(0, 3).join(', ')}` : ''}</Link></li>
              ))}
              {readyLines.length > 0 && (
                <li className="trk-alert-good"><Link href={href({ view: 'dispatch', supply: 'ready' })}><b>{readyLines.length} {readyLines.length === 1 ? 'line is' : 'lines are'} ready to pack</b> for {new Set(readyLines.map((l) => l.buyer)).size} buyers — goods are in Jaipur</Link></li>
              )}
              {oldUnordered.length > 0 && (
                <li className="trk-alert-warn"><Link href={href({ view: 'dispatch', supply: 'none' })}><b>{oldUnordered.length} buyer {oldUnordered.length === 1 ? 'line has' : 'lines have'} waited 10+ days</b> with nothing ordered in China</Link></li>
              )}
            </ul>
          </section>
        )}

        <section className="trk-section">
          <div className="trk-section-head"><h2>China orders by stage</h2><Link href={href({ view: 'china' })}>See all</Link></div>
          {chinaOrders.length === 0
            ? <p className="trk-empty">No China orders yet. Start from <Link href={href({ view: 'dispatch', supply: 'none' })}>buyer lines not ordered yet</Link>, or <Link href="/admin/tracking/china/new">add one</Link>.</p>
            : <div className="trk-board">
              {BOARD.map((stage) => {
                const col = chinaOrders.filter((o) => o.stage === stage).sort((a, b) => Number(b.late) - Number(a.late) || (a.expected || '9999').localeCompare(b.expected || '9999'));
                return (
                  <div key={stage} className={`trk-col trk-col-${stage}`}>
                    <h3>{STAGE_LABEL[stage]}<span>{col.length}</span></h3>
                    {col.slice(0, 6).map((o) => <ChinaOrderCard key={o.id} order={o} today={today} compact />)}
                    {col.length > 6 && <Link className="trk-more" href={href({ view: 'china', stage })}>+ {col.length - 6} more</Link>}
                    {col.length === 0 && <p className="trk-col-empty">Nothing here</p>}
                  </div>
                );
              })}
            </div>}
        </section>

        {shipments.some((s) => s.status !== 'received') && (
          <section className="trk-section">
            <div className="trk-section-head"><h2>Shipments on the move</h2><Link href={href({ view: 'shipments' })}>See all</Link></div>
            <div className="trk-ship-grid">{shipments.filter((s) => s.status !== 'received').slice(0, 4).map((s) => <ShipmentCard key={s.id} s={s} today={today} />)}</div>
          </section>
        )}
      </>}

      {view === 'china' && <>
        <nav className="trk-chips" aria-label="Stage">
          {([['open', 'All open'], ['late', `Late (${lateOrders.length})`], ...BOARD.map((s) => [s, STAGE_LABEL[s]])] as [string, string][]).map(([v, label]) => (
            <Link key={v} href={href({ stage: v === 'open' ? undefined : v })} aria-current={stageFilter === v ? 'true' : undefined}>{label}</Link>
          ))}
        </nav>
        {chinaList.length === 0 ? <p className="trk-empty">{q ? 'Nothing matches.' : 'No China orders here.'}</p>
          : <div className="trk-list">{chinaList.map((o) => <ChinaOrderCard key={o.id} order={o} today={today} />)}</div>}
      </>}

      {view === 'dispatch' && <>
        <nav className="trk-chips" aria-label="Where the goods are">
          {SUPPLY_FILTERS.map((v) => {
            const n = toSend.filter((l) => inFilter(v, l.supply)).length;
            return <Link key={v} href={href({ supply: v === 'all' ? undefined : v })} aria-current={supplyFilter === v ? 'true' : undefined} className={v !== 'all' ? `trk-chip-${v}` : undefined}>
              {FILTER_LABEL[v]} <span>{n}</span>
            </Link>;
          })}
        </nav>
        <DispatchList buyers={buyers} openOrders={openForPicker} canEdit={ready} />
      </>}

      {view === 'shipments' && (
        shipments.length === 0 ? <p className="trk-empty">No shipments yet. Make one with “+ Shipment”, then put China orders in it.</p>
          : <div className="trk-ship-grid">{shipments.filter((s) => !q || [s.label, s.tracking_no, s.forwarder, ...s.orders.map((o) => o.supplier)].some((v) => v && v.toLowerCase().includes(q)))
            .sort((a, b) => Number(a.status === 'received') - Number(b.status === 'received') || (a.eta || '9999').localeCompare(b.eta || '9999'))
            .map((s) => <ShipmentCard key={s.id} s={s} today={today} />)}</div>
      )}
    </div>
  );
}

function groupByBuyer(lines: CustomerLine[]): DispatchBuyer[] {
  const map = new Map<string, DispatchBuyer>();
  for (const l of lines) {
    const key = l.customerId ? `c${l.customerId}` : `o${l.orderId}`;
    const b = map.get(key) || { key, customerId: l.customerId, buyer: l.buyer, company: l.company, oldest: l.orderDate, lines: [] };
    b.lines.push({
      id: l.id, orderId: l.orderId, orderDate: l.orderDate, description: l.description, quantity: l.quantity, sent: l.sent, left: l.left, supply: l.supply,
      sources: l.sources.map((s) => ({ chinaOrderId: s.chinaOrderId, supplier: s.supplier, stage: s.stage, expected: s.expected, qty: s.qty }))
    });
    if (l.orderDate < b.oldest) b.oldest = l.orderDate;
    map.set(key, b);
  }
  const rank = (b: DispatchBuyer) => b.lines.some((l) => isReady(l.supply)) ? 0 : 1;
  for (const b of map.values()) b.lines.sort((x, y) => x.orderId - y.orderId || x.description.localeCompare(y.description));
  return [...map.values()].sort((a, b) => rank(a) - rank(b) || a.oldest.localeCompare(b.oldest));
}

function ShipmentCard({ s, today }: { s: Awaited<ReturnType<typeof loadTracking>>['shipments'][number]; today: string }) {
  const buyers = [...new Set(s.orders.flatMap((o) => o.buyers))];
  return (
    <Link href={`/admin/tracking/shipments/${s.id}`} className={`trk-ship card ${s.late ? 'trk-late' : ''}`}>
      <div className="trk-ship-top">
        <strong>{s.label}</strong>
        <span className={`trk-pill trk-ship-${s.status}`}>{SHIPMENT_STATUS_LABEL[s.status]}</span>
      </div>
      <div className="trk-ship-meta">
        <span>{SHIPMENT_MODE_LABEL[s.mode]}{s.forwarder ? ` · ${s.forwarder}` : ''}</span>
        {s.tracking_no && <span>Tracking {s.tracking_no}</span>}
        {s.status !== 'received' && s.status !== 'arrived' && s.eta && <DueText date={s.eta} today={today} prefix="ETA" />}
        {s.arrived_on && <span>Arrived {day(s.arrived_on)}</span>}
      </div>
      <div className="trk-ship-orders">
        {s.orders.length ? s.orders.map((o) => <span key={o.id}>{o.supplier} #{o.id}</span>) : <em>No China orders in it yet</em>}
      </div>
      {buyers.length > 0 && <div className="trk-for">For {buyers.slice(0, 4).join(', ')}{buyers.length > 4 ? ` +${buyers.length - 4}` : ''}</div>}
    </Link>
  );
}

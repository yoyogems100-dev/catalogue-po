import Link from 'next/link';
import { daysUntil, STAGE_LABEL } from '@/lib/china-tracking';
import type { ChinaOrderView } from '@/lib/china-tracking-server';

const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/** "Due 12 Dec · in 5 days" / "Due 2 Dec · 3 days late". */
export function DueText({ date, today, prefix = 'Due' }: { date: string; today: string; prefix?: string }) {
  const n = daysUntil(date, today);
  const rel = n === 0 ? 'today' : n === 1 ? 'tomorrow' : n > 0 ? `in ${n} days` : `${-n} ${n === -1 ? 'day' : 'days'} late`;
  return <span className={n < 0 ? 'trk-due trk-due-late' : n <= 3 ? 'trk-due trk-due-soon' : 'trk-due'}>{prefix} {day(date)} · {rel}</span>;
}

export default function ChinaOrderCard({ order: o, today, compact = false }: { order: ChinaOrderView; today: string; compact?: boolean }) {
  const active = o.stage !== 'received' && o.stage !== 'cancelled';
  return (
    <Link href={`/admin/tracking/china/${o.id}`} className={`trk-card card ${o.late ? 'trk-late' : ''}`}>
      <div className="trk-card-top">
        <strong>{o.supplier}</strong>
        {!compact && <span className={`trk-pill trk-stage-${o.stage}`}>{STAGE_LABEL[o.stage]}</span>}
      </div>
      <div className="trk-card-meta">
        <span>#{o.id}{o.ref ? ` · ${o.ref}` : ''}</span>
        <span>{o.lines.length} {o.lines.length === 1 ? 'line' : 'lines'} · {o.totalQty.toLocaleString('en-IN')} pcs</span>
      </div>
      {active && o.expected && <DueText date={o.expected} today={today} />}
      {o.shipment && <span className="trk-card-ship">📦 {o.shipment.label}{o.shipment.tracking_no ? ` · ${o.shipment.tracking_no}` : ''}</span>}
      {o.buyers.length > 0
        ? <div className="trk-for">For {o.buyers.slice(0, 3).join(', ')}{o.buyers.length > 3 ? ` +${o.buyers.length - 3}` : ''}{!compact && o.customerOrderIds.length ? ` · orders ${o.customerOrderIds.map((n) => `#${n}`).join(' ')}` : ''}</div>
        : <div className="trk-for trk-for-none">For stock (no buyer linked)</div>}
    </Link>
  );
}

'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { STAGE_LABEL, SUPPLY_LABEL, type Stage, type Supply } from '@/lib/china-tracking';

export type DispatchLine = {
  id: number; orderId: number; orderDate: string; description: string; quantity: number; sent: number; left: number; supply: Supply;
  sources: { chinaOrderId: number; supplier: string; stage: Stage; expected: string | null; qty: number | null }[];
};
export type DispatchBuyer = { key: string; customerId: number | null; buyer: string; company: string | null; oldest: string; lines: DispatchLine[] };

const fmt = (n: number) => n.toLocaleString('en-IN');
const day = (iso: string) => new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: iso.length === 10 ? 'UTC' : 'Asia/Kolkata' });

// Buyer lines still to send, with where their goods are. Tick lines and
// order them from a supplier in one go (new China order), or add them to an
// open one; identical stones from several buyers become one China line.
export default function DispatchList({ buyers, openOrders, canEdit }: { buyers: DispatchBuyer[]; openOrders: { id: number; label: string }[]; canEdit: boolean }) {
  const router = useRouter();
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [target, setTarget] = useState('');
  const [busy, setBusy] = useState(false);
  const total = useMemo(() => buyers.reduce((n, b) => n + b.lines.length, 0), [buyers]);

  const toggle = (id: number) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const toggleBuyer = (b: DispatchBuyer) => setPicked((p) => {
    const ids = b.lines.filter((l) => l.supply === 'none').map((l) => l.id);
    const all = ids.length > 0 && ids.every((id) => p.has(id));
    const n = new Set(p);
    ids.forEach((id) => (all ? n.delete(id) : n.add(id)));
    return n;
  });

  async function addToExisting() {
    if (!target) return;
    setBusy(true);
    const res = await fetch(`/api/admin/tracking/china/${target}/add-items`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items: [...picked] }) });
    const j = await res.json().catch(() => ({}));
    if (res.ok) router.push(`/admin/tracking/china/${target}`);
    else { alert(j.error || 'Could not add the lines.'); setBusy(false); }
  }

  if (!total) return <p className="trk-empty">Nothing to show here.</p>;
  return (
    <>
      <div className="trk-buyers">
        {buyers.map((b) => {
          const unordered = b.lines.filter((l) => l.supply === 'none');
          return (
            <section key={b.key} className="trk-buyer card">
              <header>
                <h3>{b.customerId ? <Link href={`/admin/customers/${b.customerId}`}>{b.buyer}</Link> : b.buyer}{b.company && b.company !== b.buyer && <small> · {b.company}</small>}</h3>
                <span>{b.lines.length} {b.lines.length === 1 ? 'line' : 'lines'} · waiting since {day(b.oldest)}</span>
                {canEdit && unordered.length > 1 && <button type="button" className="trk-link-btn" onClick={() => toggleBuyer(b)}>Tick all not ordered</button>}
              </header>
              <ul>
                {b.lines.map((l, i) => (
                  <li key={l.id} className={`trk-line trk-line-${l.supply}`}>
                    {(i === 0 || b.lines[i - 1].orderId !== l.orderId) && <Link className="trk-line-order" href={`/admin/orders/${l.orderId}`}>Order #{l.orderId} · {day(l.orderDate)}</Link>}
                    <label className="trk-line-row">
                      {canEdit && <input type="checkbox" checked={picked.has(l.id)} onChange={() => toggle(l.id)} aria-label={`Choose ${l.description}`} />}
                      <span className="trk-line-main">
                        <strong>{l.description}</strong>
                        <span>{fmt(l.left)} to send{l.sent ? ` (of ${fmt(l.quantity)}, ${fmt(l.sent)} sent)` : ''}</span>
                      </span>
                      <span className={`trk-pill trk-supply-${l.supply}`}>{SUPPLY_LABEL[l.supply]}</span>
                    </label>
                    {l.sources.length > 0 && (
                      <div className="trk-line-sources">
                        {l.sources.map((s) => (
                          <Link key={s.chinaOrderId} href={`/admin/tracking/china/${s.chinaOrderId}`}>
                            {s.supplier} #{s.chinaOrderId} · {STAGE_LABEL[s.stage]}{s.expected && s.stage !== 'received' ? ` · due ${day(s.expected)}` : ''}{s.qty ? ` · ${fmt(s.qty)} pcs` : ''}
                          </Link>
                        ))}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>

      {canEdit && picked.size > 0 && (
        <div className="trk-bar" role="region" aria-label="Order chosen lines">
          <span><b>{picked.size}</b> {picked.size === 1 ? 'line' : 'lines'} chosen</span>
          <Link className="btn" href={`/admin/tracking/china/new?items=${[...picked].join(',')}`}>Order from a supplier</Link>
          {openOrders.length > 0 && (
            <span className="trk-bar-add">
              <select value={target} onChange={(e) => setTarget(e.target.value)} aria-label="Open China order">
                <option value="">Add to open China order…</option>
                {openOrders.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
              </select>
              <button type="button" className="btn-ghost" disabled={!target || busy} onClick={addToExisting}>{busy ? 'Adding…' : 'Add'}</button>
            </span>
          )}
          <button type="button" className="trk-link-btn" onClick={() => setPicked(new Set())}>Clear</button>
        </div>
      )}
    </>
  );
}

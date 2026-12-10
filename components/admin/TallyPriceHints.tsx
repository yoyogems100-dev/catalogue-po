'use client';

// Past Tally rates beside an order's prices: one small grey line under each
// price ("Last ₹0.092 · 17 Apr · 5,000 pcs  Use"), which opens to the recent
// rates for this customer and for others. A bar above the lines says which
// Tally name the customer is billed under (asked once, then remembered), or
// how to unlock Tally. Nothing here changes an order by itself: "Use" only
// fills the price box, which the team still saves.
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { LinePrices, PriceHit } from '@/lib/tally/price-history';

export type PriceQueryLine = { key: string; categoryId: number; shapeId: number | null; sizeMm: string | null; colorId: number | null; grade?: string | null };

type Reply = {
  gate: 'setup' | 'locked' | 'open';
  empty?: boolean;
  party?: string | null;
  linked?: boolean;
  suggestions?: string[];
  customers?: string[];
  asOf?: string;
  results?: Record<string, LinePrices>;
};

export function useTallyPrices(customerId: number | null, lines: PriceQueryLine[]) {
  const [reply, setReply] = useState<Reply | null>(null);
  const [loading, setLoading] = useState(false);
  const [tick, setTick] = useState(0);
  const body = useMemo(() => JSON.stringify({ customerId, lines }), [customerId, lines]);
  useEffect(() => {
    if (!lines.length) { setReply(null); return; }
    let live = true;
    setLoading(true);
    fetch('/api/admin/tally/prices', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => { if (live) setReply(data); })
      .catch(() => { if (live) setReply(null); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [body, tick, lines.length]);
  const refresh = useCallback(() => setTick((t) => t + 1), []);
  const setParty = useCallback(async (party: string) => {
    if (!customerId) return false;
    const r = await fetch('/api/admin/tally/prices', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ customerId, party }) });
    if (r.ok) setTick((t) => t + 1);
    return r.ok;
  }, [customerId]);
  return { reply, loading, refresh, setParty };
}

export function fmtRate(n: number): string {
  if (n >= 100) return `₹${Math.round(n).toLocaleString('en-IN')}`;
  if (n >= 1) return `₹${n.toFixed(2).replace(/\.00$/, '')}`;
  return `₹${n.toFixed(3).replace(/0+$/, '').replace(/\.$/, '')}`;
}
const thisYear = new Date().getFullYear();
function fmtDay(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', ...(d.getFullYear() === thisYear ? {} : { year: '2-digit' }) });
}
const qtyText = (h: PriceHit) => `${h.qty.toLocaleString('en-IN')} ${h.unit ? h.unit.toLowerCase() : 'pcs'}`;

/** The bar above an order's lines: which Tally name, or how to unlock. */
export function TallyPartyBar({ customerId, reply, loading, refresh, setParty }: ReturnType<typeof useTallyPrices> & { customerId: number | null }) {
  const [picking, setPicking] = useState(false);
  const [typed, setTyped] = useState('');
  const [saving, setSaving] = useState(false);
  if (!reply) return loading ? <p className="tph-bar tph-muted">Looking up past prices in Tally…</p> : null;
  if (reply.gate !== 'open') {
    return (
      <p className="tph-bar">
        <span aria-hidden="true">🔒</span> Past prices from Tally are locked.{' '}
        <a href="/admin/tally" target="_blank" rel="noopener">Unlock Tally</a>, then{' '}
        <button type="button" className="tph-link" onClick={refresh}>show prices</button>.
      </p>
    );
  }
  if (reply.empty) return <p className="tph-bar tph-muted">No Tally data synced yet.</p>;
  if (!customerId) return <p className="tph-bar tph-muted">Pick a customer to see what they paid before. Rates paid by everyone are shown below each line.</p>;

  const save = async (name: string) => {
    setSaving(true);
    const ok = await setParty(name);
    setSaving(false);
    if (ok) { setPicking(false); setTyped(''); }
  };
  const choices = reply.customers || [];
  const listId = `tph-parties-${customerId}`;
  if (picking || !reply.party) {
    return (
      <div className="tph-bar tph-pick">
        <span>{reply.party ? 'Billed in Tally as:' : 'Which Tally name is this customer billed under?'}</span>
        {(reply.suggestions || []).filter((s) => s !== reply.party).map((s) => (
          <button key={s} type="button" className="tph-chip" disabled={saving} onClick={() => save(s)}>{s}</button>
        ))}
        <span className="tph-search">
          <input list={listId} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Search Tally names" aria-label="Search Tally customer names" />
          <datalist id={listId}>{choices.map((c) => <option key={c} value={c} />)}</datalist>
          <button type="button" className="tph-chip" disabled={saving || !choices.includes(typed)} onClick={() => save(typed)}>Link</button>
        </span>
        {reply.party && <button type="button" className="tph-link" onClick={() => setPicking(false)}>Cancel</button>}
      </div>
    );
  }
  return (
    <p className="tph-bar">
      Past prices from Tally for <strong>{reply.party}</strong>
      {!reply.linked && <> <span className="tph-muted">(matched by name)</span></>}
      {reply.asOf && <span className="tph-muted"> · up to {fmtDay(reply.asOf)}</span>}
      {' · '}<button type="button" className="tph-link" onClick={() => setPicking(true)}>{reply.linked ? 'Change' : 'Not them?'}</button>
    </p>
  );
}

/** One line's hint, under its price box. `onUse` fills the price (omit where there is no box). */
export function TallyPriceHint({ prices, party, onUse }: { prices: LinePrices | undefined; party?: string | null; onUse?: (rate: number) => void }) {
  if (!prices) return null;
  const last = prices.mine[0];
  const r = prices.range;
  const rangeText = r ? (r.min === r.max ? `${fmtRate(r.min)}` : `${fmtRate(r.min)}–${fmtRate(r.max)}`) : '';
  if (!last && !prices.others.length) return <span className="tph-hint tph-muted">No Tally sales of this yet</span>;
  return (
    <span className="tph-wrap">
    <details className="tph-hint">
      <summary>
        {last ? (
          <>
            <span className="tph-label">Last</span> <strong>{fmtRate(last.rate)}</strong>
            <span className="tph-muted"> · {fmtDay(last.date)}{last.match === 'close' ? ' · similar' : ''}</span>
          </>
        ) : (
          <span className="tph-muted">{party ? 'New for them · ' : ''}others {rangeText}</span>
        )}
        {last && rangeText && <span className="tph-muted"> · others {rangeText}</span>}
      </summary>
      <div className="tph-pop" role="group" aria-label="Past Tally prices">
        {prices.mine.length > 0 && (
          <>
            <p className="tph-pop-head">{party || 'This customer'}</p>
            <ul>{prices.mine.map((h, n) => <Row key={`m${n}`} hit={h} onUse={onUse} />)}</ul>
          </>
        )}
        {prices.others.length > 0 && (
          <>
            <p className="tph-pop-head">Others{r ? ` · ${r.count} sale${r.count === 1 ? '' : 's'}, ${rangeText} per ${r.unit ? r.unit.toLowerCase() : 'pc'}` : ''}</p>
            <ul>{prices.others.map((h, n) => <Row key={`o${n}`} hit={h} showParty onUse={onUse} />)}</ul>
          </>
        )}
      </div>
    </details>
    {last && onUse && <button type="button" className="tph-use" onClick={() => onUse(last.rate)} aria-label={`Use last price ${fmtRate(last.rate)}`}>Use</button>}
    </span>
  );
}

function Row({ hit, showParty, onUse }: { hit: PriceHit; showParty?: boolean; onUse?: (rate: number) => void }) {
  return (
    <li>
      <span className="tph-row-main">
        <strong>{fmtRate(hit.rate)}</strong> · {fmtDay(hit.date)} · {qtyText(hit)}
        {showParty && <> · {hit.party}</>}
      </span>
      <span className="tph-row-item">{hit.item} · bill {hit.bill}{hit.match === 'close' ? ' · similar' : ''}</span>
      {onUse && <button type="button" className="tph-use" onClick={() => onUse(hit.rate)}>Use</button>}
    </li>
  );
}

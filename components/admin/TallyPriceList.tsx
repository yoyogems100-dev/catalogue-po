'use client';

// "Get price list" on Admin › New order: every line of the order with what
// this buyer paid before, what others paid, our cost, and a suggested rate
// with its reason (lib/tally/price-history suggestRate). The team edits any
// rate, then "Use these rates" puts them on the order lines (saved as each
// line's price when the order is created), or copies the list to send.
// Nothing is saved or sent from here.
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Suggestion } from '@/lib/tally/price-history';
import { fmtRate } from './TallyPriceHints';

export type PriceListLine = {
  key: string;
  /** "Green Nano · Oval 4x6" */
  label: string;
  note?: string | null;
  qty: number;
  categoryId: number;
  shapeId: number | null;
  sizeMm: string | null;
  colorId: number | null;
  grade?: string | null;
  rate?: number | null;
};

type Reply = {
  gate: 'setup' | 'locked' | 'open';
  empty?: boolean;
  party?: string | null;
  customers?: string[];
  asOf?: string;
  suggest?: Record<string, Suggestion>;
  also?: string[];
};

const ALSO_KEY = (party: string) => `yoyo_tally_also:${party}`;
const readAlso = (party: string): string[] => {
  try { const v = JSON.parse(localStorage.getItem(ALSO_KEY(party)) || '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []; } catch { return []; }
};
const writeAlso = (party: string, list: string[]) => { try { localStorage.setItem(ALSO_KEY(party), JSON.stringify(list)); } catch { /* private mode */ } };

const day = (iso: string) => {
  const d = new Date(`${iso}T00:00:00`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};
const num = (s: string) => { const n = Number(s.replace(/[₹,\s]/g, '')); return Number.isFinite(n) && n > 0 ? n : null; };
const plainRate = (n: number) => (n >= 1 ? n.toFixed(2).replace(/\.00$/, '') : String(Number(n.toFixed(4))));

/** What the suggested rate is based on, in a few words. */
const basisLabel = (s: Suggestion) => {
  switch (s.basis) {
    case 'theirs': return 'Their own rate';
    case 'linked': return `${(s.hit?.party || 'Linked name').slice(0, 16)}'s rate`;
    case 'others': return "Others' rate";
    case 'estimate': return 'Estimate';
    default: return 'No history';
  }
};

export default function TallyPriceList({ open, onClose, lines, customerId, customerName, onApply }: {
  open: boolean;
  onClose: () => void;
  lines: PriceListLine[];
  customerId: number | null;
  customerName?: string | null;
  onApply: (rates: Record<string, number | null>) => void;
}) {
  const [party, setParty] = useState<string>('');
  const [typedParty, setTypedParty] = useState('');
  const [also, setAlso] = useState<string[]>([]);
  const [typedAlso, setTypedAlso] = useState('');
  const [reply, setReply] = useState<Reply | null>(null);
  const [loading, setLoading] = useState(false);
  const [rates, setRates] = useState<Record<string, string>>({});
  const [copied, setCopied] = useState('');
  const [info, setInfo] = useState('');

  const body = useMemo(() => JSON.stringify({
    customerId, suggest: true, ...(party ? { party } : {}), also,
    lines: lines.map((l) => ({ key: l.key, categoryId: l.categoryId, shapeId: l.shapeId, sizeMm: l.sizeMm, colorId: l.colorId, grade: l.grade ?? null, qty: l.qty }))
  }), [customerId, party, also, lines]);

  useEffect(() => {
    if (!open || !lines.length) return;
    let live = true;
    setLoading(true);
    fetch('/api/admin/tally/prices', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: Reply | null) => {
        if (!live) return;
        setReply(data);
        // The first answer names the buyer's Tally party: bring back who was counted with them last time.
        if (data?.party && !party) { setParty(data.party); setAlso(readAlso(data.party)); }
      })
      .catch(() => { if (live) setReply(null); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [open, body, lines.length, party]);

  // A rate box starts at the line's own rate, else the suggestion. Typing wins.
  useEffect(() => {
    if (!reply?.suggest) return;
    setRates((cur) => {
      const next = { ...cur };
      for (const l of lines) {
        if (next[l.key] !== undefined) continue;
        const r = l.rate ?? reply.suggest?.[l.key]?.rate ?? null;
        if (r !== null) next[l.key] = plainRate(r);
      }
      return next;
    });
  }, [reply, lines]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  const choices = reply?.customers || [];
  const who = party || customerName || 'this buyer';

  const choosParty = (name: string) => { setParty(name); setAlso(readAlso(name)); setRates({}); setTypedParty(''); };
  const changeAlso = (list: string[]) => { setAlso(list); if (party) writeAlso(party, list); setRates({}); };

  const total = lines.reduce((t, l) => t + (num(rates[l.key] || '') ?? 0) * (l.qty || 0), 0);
  const listText = (withReasons: boolean) => {
    const today = new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
    const rows = lines.map((l, i) => {
      const r = num(rates[l.key] || '');
      const s = reply?.suggest?.[l.key];
      const base = `${i + 1}. ${l.label}${l.note ? ` (${l.note})` : ''} — ${l.qty ? `${l.qty.toLocaleString('en-IN')} pcs` : 'qty later'} — ${r !== null ? `₹${plainRate(r)}` : 'on request'}`;
      return withReasons && s ? `${base}\n   ${s.reason}${s.cost ? ` · cost ${s.cost.rate}` : ''}` : base;
    });
    const head = withReasons ? `Price workings — ${who} — ${today}` : `YOYO GEMS — Price list for ${who} — ${today}`;
    const foot = withReasons ? '' : '\nRates per piece. Price and availability confirmed on order. E. & O.E.';
    return [head, '', ...rows, foot].join('\n');
  };
  const copy = async (withReasons: boolean) => {
    try { await navigator.clipboard.writeText(listText(withReasons)); setCopied(withReasons ? 'workings' : 'list'); setTimeout(() => setCopied(''), 2000); }
    catch { setCopied('fail'); }
  };
  const apply = () => {
    const out: Record<string, number | null> = {};
    for (const l of lines) out[l.key] = num(rates[l.key] || '');
    onApply(out);
    onClose();
  };

  const locked = reply && reply.gate !== 'open';
  // On <body>: the order-lines card around the button would otherwise trap a fixed panel.
  return createPortal(
    <div className="pl-backdrop" onClick={onClose}>
      <div className="pl-dialog tpl-dialog" role="dialog" aria-modal="true" aria-labelledby="tpl-title" onClick={(e) => e.stopPropagation()}>
        <header className="pl-head">
          <h2 id="tpl-title">Price list</h2>
          <button type="button" className="pl-close" aria-label="Close" onClick={onClose}>×</button>
        </header>
        <div className="pl-body">
          {locked ? (
            <p className="tph-bar"><span aria-hidden="true">🔒</span><span>Past prices from Tally are locked. <a href="/admin/tally" target="_blank" rel="noopener">Unlock Tally</a>, then close this and tap Get price list again.</span></p>
          ) : reply?.empty ? (
            <p className="tph-bar tph-muted">No Tally data synced yet.</p>
          ) : (
            <>
              <div className="tpl-who">
                <label className="tpl-field">
                  <span>Prices for (Tally name)</span>
                  <span className="tpl-inline">
                    <input list="tpl-parties" value={typedParty || party} onChange={(e) => { setTypedParty(e.target.value); if (choices.includes(e.target.value)) choosParty(e.target.value); }}
                      placeholder="Search Tally customers" aria-label="Tally customer to price for" />
                    <datalist id="tpl-parties">{choices.map((c) => <option key={c} value={c} />)}</datalist>
                  </span>
                </label>
                <div className="tpl-field">
                  <span>Also count their other names</span>
                  <span className="tpl-inline tpl-chips">
                    {also.map((a) => (
                      <button key={a} type="button" className="tph-chip tpl-chip-on" onClick={() => changeAlso(also.filter((x) => x !== a))} aria-label={`Stop counting ${a}`}>{a} ×</button>
                    ))}
                    <input list="tpl-parties" value={typedAlso} onChange={(e) => {
                      const v = e.target.value; setTypedAlso(v);
                      if (choices.includes(v) && v !== party && !also.includes(v)) { changeAlso([...also, v]); setTypedAlso(''); }
                    }} placeholder="e.g. a second firm" aria-label="Another Tally name for the same buyer" />
                  </span>
                </div>
              </div>
              <p className="pl-hint">
                {loading ? 'Working out rates…' : <>Suggested from Tally{reply?.asOf ? <> up to {day(reply.asOf)}</> : null}. Their own last rate first (or one of their other names above), then our cost × their usual markup, then others’ bulk sales. Tap ⓘ to see how a rate was worked out. Edit any rate.</>}
              </p>
              <ol className="tpl-rows">
                {lines.map((l, i) => {
                  const s = reply?.suggest?.[l.key];
                  const last = s?.mine[0];
                  const other = s?.others[0];
                  return (
                    <li key={l.key} className={`tpl-row tpl-row--${s?.basis || 'none'}`}>
                      <span className="tpl-no">{i + 1}</span>
                      <div className="tpl-item">
                        <strong>{l.label}</strong>
                        <span>{l.qty ? `${l.qty.toLocaleString('en-IN')} pcs` : 'qty later'}{l.note ? ` · ${l.note}` : ''}</span>
                      </div>
                      <div className="tpl-facts">
                        <span><em>Last paid</em> {last ? <>{fmtRate(last.rate)} <small>{last.party !== party ? `${last.party.slice(0, 12)}, ` : ''}{day(last.date)}</small></> : <small>Never billed</small>}</span>
                        <span><em>Others</em> {other ? <>{fmtRate(other.rate)} <small>{other.party.slice(0, 18)}</small></> : '—'}</span>
                        <span><em>Cost</em> {s?.cost ? <>{s.cost.rate} <small>{s.cost.party.slice(0, 12)}</small></> : '—'}</span>
                      </div>
                      <div className="tpl-rate">
                        <span className="tpl-basis-row">
                          <span className={`tpl-basis tpl-basis--${s?.basis || 'none'}`}>{s ? basisLabel(s) : loading ? '…' : '—'}</span>
                          {s && <button type="button" className={`tpl-info${info === l.key ? ' is-open' : ''}`} aria-label="How this rate was worked out"
                            aria-expanded={info === l.key} onClick={(e) => { e.preventDefault(); setInfo((cur) => (cur === l.key ? '' : l.key)); }}>i</button>}
                          {s && <span className="tpl-tip" role="tooltip">{s.reason}</span>}
                        </span>
                        <span className="tpl-rate-box">₹<input inputMode="decimal" value={rates[l.key] ?? ''} placeholder="rate"
                          onChange={(e) => setRates((cur) => ({ ...cur, [l.key]: e.target.value }))} aria-label={`Rate for line ${i + 1}`} /></span>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </>
          )}
        </div>
        <footer className="pl-foot tpl-foot">
          <span className="tpl-total">{total > 0 ? <>Total ₹{Math.round(total).toLocaleString('en-IN')}</> : null}</span>
          <span className="tpl-actions">
            <button type="button" className="pl-link" disabled={!reply?.suggest} onClick={() => copy(false)}>{copied === 'list' ? 'Copied ✓' : 'Copy price list'}</button>
            <button type="button" className="pl-link" disabled={!reply?.suggest} onClick={() => copy(true)}>{copied === 'workings' ? 'Copied ✓' : 'Copy with reasons'}</button>
            <button type="button" className="po-add-line-btn" disabled={!reply?.suggest} onClick={apply}>Use these rates</button>
          </span>
        </footer>
        {copied === 'fail' && <p className="po-field-error" role="alert" style={{ margin: '0 16px 10px' }}>Couldn’t copy. Select the rates by hand.</p>}
      </div>
    </div>,
    document.body
  );
}

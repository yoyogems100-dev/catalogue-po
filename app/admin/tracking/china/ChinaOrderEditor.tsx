'use client';

import { useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CHINA_STATUS_LABEL, CURRENCIES, parsePasted, type ChinaStatus } from '@/lib/china-tracking';
import NewShipmentButton from '../NewShipmentButton';
import PdfPreviewDialog, { fetchPdf, type PdfPreviewFile } from '@/components/admin/PdfPreview';

export type EditorSupplier = { id: number; name: string; country: string | null; active: boolean };
export type Candidate = { id: number; buyer: string; orderId: number; description: string; left: number; linkedElsewhere: boolean };
export type EditorLink = { order_item_id: number; qty: number | null };
export type EditorLine = {
  key: string; id: number | null; description: string; quantity: number; unit: string; received_qty: number; rate: string; notes: string;
  category_id: number | null; shape_id: number | null; shape_size_id: number | null; color_id: number | null; links: EditorLink[];
};
export type EditorOrder = {
  id: number | null; supplier_id: number | null; ref: string; status: ChinaStatus; placed_on: string; expected_on: string;
  shipment_id: number | null; amount: string; currency: string; paid: boolean; notes: string;
};

const FLOW: ChinaStatus[] = ['placed', 'confirmed', 'ready', 'shipped', 'received'];
const fmt = (n: number) => n.toLocaleString('en-IN');
let seq = 0;
export const newKey = () => `n${++seq}`;

export default function ChinaOrderEditor({ initial, initialLines, suppliers, shipments, candidates, stageNote }: {
  initial: EditorOrder; initialLines: EditorLine[]; suppliers: EditorSupplier[]; shipments: { id: number; label: string }[];
  candidates: Candidate[]; stageNote?: string;
}) {
  const router = useRouter();
  const [o, setO] = useState(initial);
  const [lines, setLines] = useState(initialLines);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [linking, setLinking] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [find, setFind] = useState('');
  const [pasting, setPasting] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const boxRef = useRef<HTMLDivElement>(null);
  const [pdf, setPdf] = useState<PdfPreviewFile | null>(null);
  const [makingPdf, setMakingPdf] = useState(false);
  // What is saved, so the PDF is never made from unsaved edits.
  const savedState = useRef(JSON.stringify([initial, initialLines]));
  const isNew = o.id === null;
  const candById = useMemo(() => new Map(candidates.map((c) => [c.id, c])), [candidates]);

  const set = <K extends keyof EditorOrder>(k: K, v: EditorOrder[K]) => { setO((p) => ({ ...p, [k]: v })); setSaved(false); };
  const setLine = (key: string, patch: Partial<EditorLine>) => { setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l))); setSaved(false); };

  function setStatus(s: ChinaStatus) {
    set('status', s);
    if (s === 'received') setLines((ls) => ls.map((l) => (l.received_qty ? l : { ...l, received_qty: l.quantity })));
  }

  async function save() {
    setError('');
    if (!o.supplier_id) { setError('Choose the supplier.'); return; }
    setSaving(true);
    const body = {
      ...o, amount: o.amount, expected_on: o.expected_on || null,
      lines: lines.map((l) => ({ ...l, rate: l.rate, links: l.links }))
    };
    const res = await fetch(isNew ? '/api/admin/tracking/china' : `/api/admin/tracking/china/${o.id}`, {
      method: isNew ? 'POST' : 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    });
    const j = await res.json().catch(() => ({}));
    setSaving(false);
    if (isNew && j.id) { router.push(`/admin/tracking/china/${j.id}${j.error ? '?warn=lines' : ''}`); return; }
    if (!res.ok) { setError(j.error || 'Could not save. Please retry.'); return; }
    setSaved(true);
    savedState.current = JSON.stringify([o, lines]);
    router.refresh();
  }

  async function remove() {
    if (!o.id || !confirm('Delete this China order? Its links to buyer lines go with it.')) return;
    const res = await fetch(`/api/admin/tracking/china/${o.id}`, { method: 'DELETE' });
    if (res.ok) router.push('/admin/tracking?view=china'); else setError('Could not delete. Please retry.');
  }

  async function copyText() {
    const sup = suppliers.find((s) => s.id === o.supplier_id)?.name || '';
    const text = [`YOYO GEMS order${o.ref ? ` ${o.ref}` : ''}${sup ? ` – ${sup}` : ''}`, ...lines.filter((l) => l.description.trim()).map((l, i) => `${i + 1}. ${l.description} – ${fmt(l.quantity)}${l.unit ? ` ${l.unit}` : ' pcs'}${l.notes ? ` (${l.notes})` : ''}`)].join('\n');
    try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { prompt('Copy this text:', text); }
  }

  // The purchase order for the supplier, from what is saved (save first).
  async function openPdf() {
    if (!o.id) return;
    if (JSON.stringify([o, lines]) !== savedState.current) { setError('Save your changes first, then make the PDF.'); return; }
    setError(''); setMakingPdf(true);
    try {
      const f = await fetchPdf(`/api/admin/orders/${o.id}/pdf`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ for: 'supplier-order' }) });
      const sup = suppliers.find((x) => x.id === o.supplier_id)?.name;
      setPdf({ url: f.url, fileName: f.fileName, title: `Purchase order #${o.id}${sup ? ` · ${sup}` : ''}` });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The PDF could not be made. Please retry.');
    } finally {
      setMakingPdf(false);
    }
  }

  function addLine() {
    const line = blankLine();
    setLines((ls) => [...ls, line]); setSaved(false); setFind(''); setLinking(null);
    requestAnimationFrame(() => {
      const box = boxRef.current; if (!box) return;
      box.scrollTo({ top: box.scrollHeight, behavior: 'smooth' });
      box.querySelector<HTMLInputElement>(`input[data-key="${line.key}"]`)?.focus({ preventScroll: true });
    });
  }

  // Filter by stone text or linked buyer; numbering stays the real line number.
  const shown = useMemo(() => {
    const t = find.trim().toLowerCase();
    const all = lines.map((l, i) => ({ l, n: i + 1 }));
    if (!t) return all;
    return all.filter(({ l }) => `${l.description} ${l.notes} ${l.links.map((k) => { const c = candById.get(k.order_item_id); return c ? `${c.buyer} #${c.orderId}` : ''; }).join(' ')}`.toLowerCase().includes(t));
  }, [lines, find, candById]);

  const totalQty = lines.reduce((n, l) => n + (l.quantity || 0), 0);
  const linkedBuyers = [...new Set(lines.flatMap((l) => l.links.map((k) => candById.get(k.order_item_id)?.buyer).filter(Boolean)))];

  return (
    <div className="trk-editor">
      {!isNew && (
        <div className="trk-steps" role="group" aria-label="Status">
          {FLOW.map((s, i) => {
            const at = FLOW.indexOf(o.status);
            return <button key={s} type="button" onClick={() => setStatus(s)} className={o.status === 'cancelled' ? '' : i < at ? 'done' : i === at ? 'now' : ''} aria-pressed={o.status === s}>
              <span>{i + 1}</span>{CHINA_STATUS_LABEL[s]}
            </button>;
          })}
          {stageNote && <p className="trk-steps-note">{stageNote}</p>}
        </div>
      )}

      <section className="trk-form card">
        <SupplierPicker suppliers={suppliers} value={o.supplier_id} onChange={(id) => set('supplier_id', id)} />
        <div className="trk-grid">
          <label>Supplier’s ref / bill no.<input value={o.ref} onChange={(e) => set('ref', e.target.value)} placeholder="e.g. QX-1207" /></label>
          <label>Ordered on<input type="date" value={o.placed_on} onChange={(e) => set('placed_on', e.target.value)} /></label>
          <label>Expected in Jaipur<input type="date" value={o.expected_on} onChange={(e) => set('expected_on', e.target.value)} /></label>
          <label>Amount
            <span className="trk-money">
              <select value={o.currency} onChange={(e) => set('currency', e.target.value)} aria-label="Currency">{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select>
              <input inputMode="decimal" value={o.amount} onChange={(e) => set('amount', e.target.value)} placeholder="0" />
            </span>
          </label>
          <label className="trk-check"><input type="checkbox" checked={o.paid} onChange={(e) => set('paid', e.target.checked)} /> Paid to supplier</label>
          {!isNew && (
            <label>Shipment
              <span className="trk-money">
                <select value={o.shipment_id ?? ''} onChange={(e) => set('shipment_id', e.target.value ? Number(e.target.value) : null)}>
                  <option value="">Not in a shipment yet</option>
                  {shipments.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                </select>
              </span>
            </label>
          )}
        </div>
        {!isNew && o.shipment_id && <Link className="trk-small-link" href={`/admin/tracking/shipments/${o.shipment_id}`}>Open the shipment →</Link>}
        {!isNew && !o.shipment_id && <NewShipmentButton orderIds={[o.id!]} label="+ New shipment with this order" className="trk-link-btn" />}
        <label>Notes<textarea rows={2} value={o.notes} onChange={(e) => set('notes', e.target.value)} placeholder="Quality, packing, WeChat details…" /></label>
      </section>

      <section className="trk-section">
        <div className="trk-section-head">
          <h2>What was ordered <small>{lines.length} {lines.length === 1 ? 'line' : 'lines'} · {fmt(totalQty)} pcs</small></h2>
          <span className="trk-head-actions">
            {!isNew && <button type="button" className="trk-link-btn" onClick={() => void openPdf()} disabled={makingPdf}>{makingPdf ? 'Making PDF…' : 'PDF for supplier'}</button>}
            <button type="button" className="trk-link-btn" onClick={copyText}>{copied ? 'Copied ✓' : 'Copy for WeChat'}</button>
          </span>
        </div>
        {linkedBuyers.length > 0 && <p className="trk-for">For {linkedBuyers.join(', ')}</p>}
        {lines.length > 6 && (
          <input type="search" className="trk-line-find" value={find} onChange={(e) => setFind(e.target.value)}
            placeholder={`Find in ${lines.length} lines — stone or buyer`} aria-label="Find a line" />
        )}
        <div className="trk-elines-box" ref={boxRef}>
          <div className={`trk-ehead${isNew ? ' new' : ''}`} aria-hidden="true">
            <span>#</span><span>Stone</span><span>Qty</span><span>Unit</span><span>Rate</span>{!isNew && <span>Recd</span>}<span>Buyers</span><span />
          </div>
          <ul className="trk-elines">
            {shown.map(({ l, n }) => {
              const open = linking === l.key;
              const short = !isNew && l.received_qty > 0 && l.received_qty < l.quantity;
              return (
                <li key={l.key} className={`trk-eline${isNew ? ' new' : ''}${open ? ' open' : ''}`}>
                  <span className="trk-eline-n">{n}</span>
                  <input className="trk-eline-desc" data-key={l.key} value={l.description} onChange={(e) => setLine(l.key, { description: e.target.value })}
                    placeholder="Colour · shape size · stone" aria-label={`Line ${n} stone`} />
                  <input className="trk-num" inputMode="numeric" value={l.quantity || ''} placeholder="Qty" aria-label={`Line ${n} quantity`}
                    onChange={(e) => setLine(l.key, { quantity: Number(e.target.value.replace(/\D/g, '')) || 0 })}
                    onKeyDown={(e) => { if (e.key === 'Enter' && n === lines.length) { e.preventDefault(); addLine(); } }} />
                  <input className="trk-unit" value={l.unit} onChange={(e) => setLine(l.key, { unit: e.target.value })} placeholder="pcs" aria-label={`Line ${n} unit`} />
                  <input className="trk-num" inputMode="decimal" value={l.rate} onChange={(e) => setLine(l.key, { rate: e.target.value })} placeholder="Rate" aria-label={`Line ${n} rate`} />
                  {!isNew && <input className={`trk-num${short ? ' short' : ''}`} inputMode="numeric" value={l.received_qty || ''} placeholder="Recd" aria-label={`Line ${n} received`}
                    onChange={(e) => setLine(l.key, { received_qty: Number(e.target.value.replace(/\D/g, '')) || 0 })} />}
                  <button type="button" className={`trk-buyers-btn${l.links.length ? ' has' : ''}`} aria-expanded={open} onClick={() => setLinking(open ? null : l.key)}>
                    {l.links.length ? `${l.links.length} buyer${l.links.length === 1 ? '' : 's'}` : '+ Buyer'} <span aria-hidden="true">{open ? '▴' : '▾'}</span>
                  </button>
                  <button type="button" className="trk-x" aria-label={`Remove line ${n}`} onClick={() => { setLines((ls) => ls.filter((x) => x.key !== l.key)); setSaved(false); }}>×</button>
                  {open && (
                    <div className="trk-eline-more">
                      {l.links.length > 0 && <div className="trk-eline-links">
                        {l.links.map((k) => {
                          const c = candById.get(k.order_item_id);
                          return (
                            <span key={k.order_item_id} className="trk-linkchip">
                              <Link href={c ? `/admin/orders/${c.orderId}` : '#'}>{c ? `${c.buyer} · #${c.orderId}` : `Line ${k.order_item_id}`}</Link>
                              <input inputMode="numeric" aria-label="Pieces for this buyer" value={k.qty ?? ''} placeholder="pcs"
                                onChange={(e) => setLine(l.key, { links: l.links.map((x) => (x.order_item_id === k.order_item_id ? { ...x, qty: e.target.value ? Number(e.target.value.replace(/\D/g, '')) : null } : x)) })} />
                              <button type="button" aria-label="Unlink" onClick={() => setLine(l.key, { links: l.links.filter((x) => x.order_item_id !== k.order_item_id) })}>×</button>
                            </span>
                          );
                        })}
                      </div>}
                      <LinkPicker candidates={candidates} taken={new Set(l.links.map((k) => k.order_item_id))} hint={l.description}
                        onPick={(c) => setLine(l.key, { links: [...l.links, { order_item_id: c.id, qty: c.left || null }] })} />
                    </div>
                  )}
                </li>
              );
            })}
            {shown.length === 0 && <li className="trk-fine trk-eline-none">{lines.length ? `No line matches “${find}”.` : 'No lines yet. Add one, or paste a list.'}</li>}
          </ul>
        </div>
        <div className="trk-eline-actions">
          <button type="button" className="btn-ghost" onClick={addLine}>+ Add line</button>
          <button type="button" className="trk-link-btn" onClick={() => setPasting((p) => !p)}>{pasting ? 'Close paste' : 'Paste many lines'}</button>
        </div>
        {pasting && (
          <div className="trk-paste">
            <label>One stone per line, quantity at the end
              <textarea rows={5} value={pasteText} onChange={(e) => setPasteText(e.target.value)} placeholder={'Red round 2mm CZ – 5000\nGreen round 3mm CZ 2000 pcs\nWhite baguette 2x4, 1500'} />
            </label>
            <button type="button" className="btn" disabled={!pasteText.trim()} onClick={() => {
              const add = parsePasted(pasteText).map((p) => blankLine(p));
              setLines((ls) => [...ls.filter((l) => l.description.trim() || l.quantity), ...add]);
              setPasteText(''); setPasting(false); setSaved(false); setFind('');
              requestAnimationFrame(() => boxRef.current?.scrollTo({ top: boxRef.current.scrollHeight, behavior: 'smooth' }));
            }}>Add {parsePasted(pasteText).length || ''} lines</button>
          </div>
        )}
      </section>

      {error && <p className="trk-error" role="alert">{error}</p>}
      <PdfPreviewDialog file={pdf} onClose={() => { if (pdf) { const u = pdf.url; setTimeout(() => URL.revokeObjectURL(u), 10_000); } setPdf(null); }} />
      <div className="trk-save">
        <button type="button" className="btn" onClick={save} disabled={saving}>{saving ? 'Saving…' : isNew ? 'Save China order' : 'Save changes'}</button>
        {saved && <span role="status">Saved ✓</span>}
        {!isNew && o.status !== 'cancelled' && <button type="button" className="trk-link-btn" onClick={() => setStatus('cancelled')}>Mark cancelled</button>}
        {!isNew && <button type="button" className="btn-danger" onClick={remove}>Delete</button>}
      </div>
    </div>
  );
}

function blankLine(p: { description?: string; quantity?: number; unit?: string } = {}): EditorLine {
  return { key: newKey(), id: null, description: p.description || '', quantity: p.quantity || 0, unit: p.unit || '', received_qty: 0, rate: '', notes: '', category_id: null, shape_id: null, shape_size_id: null, color_id: null, links: [] };
}

function SupplierPicker({ suppliers, value, onChange }: { suppliers: EditorSupplier[]; value: number | null; onChange: (id: number | null) => void }) {
  const current = suppliers.find((s) => s.id === value) || null;
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(!current);
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return suppliers
      .filter((s) => (t ? s.name.toLowerCase().includes(t) : s.active))
      .sort((a, b) => Number(b.active) - Number(a.active) || (a.country === 'China' ? 0 : 1) - (b.country === 'China' ? 0 : 1) || a.name.localeCompare(b.name))
      .slice(0, 40);
  }, [q, suppliers]);
  if (!open && current) return (
    <div className="trk-supplier-chosen">
      <span>Supplier</span>
      <strong>{current.name}</strong>{current.country && <em>{current.country}</em>}
      <button type="button" className="trk-link-btn" onClick={() => setOpen(true)}>Change</button>
    </div>
  );
  return (
    <div className="trk-supplier-pick">
      <label>Supplier<input type="search" autoFocus={!current} value={q} onChange={(e) => setQ(e.target.value)} placeholder={suppliers.length ? `Search ${suppliers.length} suppliers` : 'No suppliers yet'} /></label>
      {suppliers.length === 0 && <p className="trk-fine">Use “+ Suppliers” on the tracking page to add them by hand, from Tally or from Excel.</p>}
      <ul role="listbox" aria-label="Suppliers">
        {list.map((s) => (
          <li key={s.id}><button type="button" role="option" aria-selected={s.id === value} onClick={() => { onChange(s.id); setOpen(false); setQ(''); }}>
            {s.name}{s.country && <em>{s.country}</em>}{!s.active && <em>closed</em>}
          </button></li>
        ))}
        {list.length === 0 && suppliers.length > 0 && <li className="trk-fine">No supplier matches “{q}”.</li>}
      </ul>
    </div>
  );
}

function LinkPicker({ candidates, taken, hint, onPick }: { candidates: Candidate[]; taken: Set<number>; hint: string; onPick: (c: Candidate) => void }) {
  const [q, setQ] = useState('');
  // Best guesses first: lines whose description shares the most words with this China line.
  const words = hint.toLowerCase().split(/[^a-z0-9.]+/).filter((w) => w.length > 1);
  const list = candidates
    .filter((c) => !taken.has(c.id))
    .filter((c) => !q.trim() || `${c.buyer} ${c.description} #${c.orderId}`.toLowerCase().includes(q.trim().toLowerCase()))
    .map((c) => ({ c, score: words.filter((w) => c.description.toLowerCase().includes(w)).length - (c.linkedElsewhere ? 0.5 : 0) }))
    .sort((a, b) => b.score - a.score || a.c.orderId - b.c.orderId)
    .slice(0, 25);
  return (
    <div className="trk-linkpick">
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search buyer, stone or #order" aria-label="Search buyer lines" />
      <ul>
        {list.map(({ c }) => (
          <li key={c.id}><button type="button" onClick={() => onPick(c)}>
            <strong>{c.buyer}</strong> · #{c.orderId}<span>{c.description} · {fmt(c.left)} to send{c.linkedElsewhere ? ' · already linked elsewhere' : ''}</span>
          </button></li>
        ))}
        {list.length === 0 && <li className="trk-fine">No open buyer lines match.</li>}
      </ul>
    </div>
  );
}

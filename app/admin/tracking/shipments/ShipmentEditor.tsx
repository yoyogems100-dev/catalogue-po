'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { SHIPMENT_MODE_LABEL, SHIPMENT_MODES, SHIPMENT_STATUS_LABEL, SHIPMENT_STATUSES, indiaToday, type ShipmentRow, type ShipmentStatus } from '@/lib/china-tracking';

export type ShipOrder = { id: number; supplier: string; ref: string | null; lines: number; qty: number; buyers: string[] };

export default function ShipmentEditor({ shipment, inside, available }: { shipment: ShipmentRow; inside: ShipOrder[]; available: ShipOrder[] }) {
  const router = useRouter();
  const [s, setS] = useState({
    label: shipment.label, mode: shipment.mode, forwarder: shipment.forwarder || '', tracking_no: shipment.tracking_no || '', status: shipment.status,
    shipped_on: shipment.shipped_on || '', eta: shipment.eta || '', arrived_on: shipment.arrived_on || '',
    boxes: shipment.boxes === null ? '' : String(shipment.boxes), weight_kg: shipment.weight_kg === null ? '' : String(shipment.weight_kg),
    cost: shipment.cost === null ? '' : String(shipment.cost), notes: shipment.notes || ''
  });
  const [add, setAdd] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const set = (k: keyof typeof s, v: string) => { setS((p) => ({ ...p, [k]: v })); setMsg(''); };

  function setStatus(st: ShipmentStatus) {
    setS((p) => ({
      ...p, status: st,
      shipped_on: st !== 'booked' && !p.shipped_on ? indiaToday() : p.shipped_on,
      arrived_on: (st === 'arrived' || st === 'received') && !p.arrived_on ? indiaToday() : p.arrived_on
    }));
    setMsg('');
  }

  async function patch(body: object) {
    setBusy(true); setMsg('');
    const res = await fetch(`/api/admin/tracking/shipments/${shipment.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setMsg(j.error || 'Could not save.'); return false; }
    setMsg('Saved ✓'); router.refresh(); return true;
  }
  const save = () => patch({ ...s, eta: s.eta || null, shipped_on: s.shipped_on || null, arrived_on: s.arrived_on || null, addOrders: [...add] }).then((ok) => ok && setAdd(new Set()));

  async function remove() {
    if (!confirm('Delete this shipment? Its China orders stay; they are just taken out of it.')) return;
    const res = await fetch(`/api/admin/tracking/shipments/${shipment.id}`, { method: 'DELETE' });
    if (res.ok) router.push('/admin/tracking?view=shipments'); else setMsg('Could not delete.');
  }

  const at = SHIPMENT_STATUSES.indexOf(s.status);
  const buyers = [...new Set(inside.flatMap((o) => o.buyers))];
  return (
    <div className="trk-editor">
      <div className="trk-steps" role="group" aria-label="Status">
        {SHIPMENT_STATUSES.map((st, i) => (
          <button key={st} type="button" onClick={() => setStatus(st)} className={i < at ? 'done' : i === at ? 'now' : ''} aria-pressed={s.status === st}><span>{i + 1}</span>{SHIPMENT_STATUS_LABEL[st]}</button>
        ))}
      </div>
      <section className="trk-form card">
        <div className="trk-grid">
          <label>Name<input value={s.label} onChange={(e) => set('label', e.target.value)} /></label>
          <label>How<select value={s.mode} onChange={(e) => set('mode', e.target.value)}>{SHIPMENT_MODES.map((m) => <option key={m} value={m}>{SHIPMENT_MODE_LABEL[m]}</option>)}</select></label>
          <label>Forwarder / courier<input value={s.forwarder} onChange={(e) => set('forwarder', e.target.value)} placeholder="e.g. CBS Parcel" /></label>
          <label>Tracking no.<input value={s.tracking_no} onChange={(e) => set('tracking_no', e.target.value)} /></label>
          <label>Shipped on<input type="date" value={s.shipped_on} onChange={(e) => set('shipped_on', e.target.value)} /></label>
          <label>ETA Jaipur<input type="date" value={s.eta} onChange={(e) => set('eta', e.target.value)} /></label>
          <label>Arrived on<input type="date" value={s.arrived_on} onChange={(e) => set('arrived_on', e.target.value)} /></label>
          <label>Boxes<input inputMode="numeric" value={s.boxes} onChange={(e) => set('boxes', e.target.value)} /></label>
          <label>Weight (kg)<input inputMode="decimal" value={s.weight_kg} onChange={(e) => set('weight_kg', e.target.value)} /></label>
          <label>Freight cost<input inputMode="decimal" value={s.cost} onChange={(e) => set('cost', e.target.value)} /></label>
        </div>
        <label>Notes<textarea rows={2} value={s.notes} onChange={(e) => set('notes', e.target.value)} /></label>
      </section>

      <section className="trk-section">
        <h2>China orders in this shipment <small>{inside.length}</small></h2>
        {buyers.length > 0 && <p className="trk-for">Goods for {buyers.join(', ')}</p>}
        {inside.length === 0 && <p className="trk-empty">None yet — tick orders below and save.</p>}
        <ul className="trk-shiplist">
          {inside.map((o) => (
            <li key={o.id} className="card">
              <Link href={`/admin/tracking/china/${o.id}`}><strong>{o.supplier}</strong> #{o.id}{o.ref ? ` · ${o.ref}` : ''}<span>{o.lines} lines · {o.qty.toLocaleString('en-IN')} pcs{o.buyers.length ? ` · for ${o.buyers.join(', ')}` : ''}</span></Link>
              <button type="button" className="trk-link-btn" disabled={busy} onClick={() => patch({ removeOrders: [o.id] })}>Take out</button>
            </li>
          ))}
        </ul>
        {available.length > 0 && <>
          <h3 className="trk-sub">Add open China orders</h3>
          <ul className="trk-shiplist">
            {available.map((o) => (
              <li key={o.id} className="card">
                <label className="trk-check">
                  <input type="checkbox" checked={add.has(o.id)} onChange={() => setAdd((p) => { const n = new Set(p); if (n.has(o.id)) n.delete(o.id); else n.add(o.id); return n; })} />
                  <span><strong>{o.supplier}</strong> #{o.id}{o.ref ? ` · ${o.ref}` : ''}<span>{o.lines} lines · {o.qty.toLocaleString('en-IN')} pcs{o.buyers.length ? ` · for ${o.buyers.join(', ')}` : ''}</span></span>
                </label>
              </li>
            ))}
          </ul>
        </>}
      </section>

      <div className="trk-save">
        <button type="button" className="btn" onClick={save} disabled={busy}>{busy ? 'Saving…' : add.size ? `Save and add ${add.size}` : 'Save changes'}</button>
        {msg && <span role="status">{msg}</span>}
        <button type="button" className="btn-danger" onClick={remove}>Delete</button>
      </div>
    </div>
  );
}

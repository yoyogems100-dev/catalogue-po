'use client';

import { createContext, useContext, useState } from 'react';
import { useRouter } from 'next/navigation';
import { CANCELLED_STATUS, milestoneLabel, statusChoices, type OrderStage } from '@/lib/order-milestones';
import { confirmAction, notify } from '@/components/admin/AdminDialogs';

// Tick several orders on the list, pick a status once, apply it to all of
// them. The ticks live here (client) while the rows stay server-rendered:
// the page wraps its tables in <OrderSelection> and drops <OrderSelectBox>
// into each row and card.

type Ctx = { selected: Set<number>; toggle: (id: number, on: boolean) => void; setMany: (ids: number[], on: boolean) => void };
const SelectionContext = createContext<Ctx | null>(null);

export function OrderSelection({ stages, children }: { stages: OrderStage[]; children: React.ReactNode }) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [chosen, setStatus] = useState('');
  const [busy, setBusy] = useState(false);

  function setMany(ids: number[], on: boolean) {
    setSelected((cur) => {
      const next = new Set(cur);
      ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
      return next;
    });
  }
  const toggle = (id: number, on: boolean) => setMany([id], on);

  async function apply(forced?: string) {
    const status = forced || chosen;
    if (!status || !selected.size || busy) return;
    const ids = [...selected];
    const label = milestoneLabel(status, stages);
    const n = ids.length;
    const archive = status === CANCELLED_STATUS.key;
    const ok = await confirmAction(archive
      ? `Cancel and archive ${n} ${n === 1 ? 'order' : 'orders'}? They leave the Orders list and its filters; find them under “Archived (cancelled)”.`
      : `Change ${n} ${n === 1 ? 'order' : 'orders'} to “${label}”?`, {
      label: archive ? 'Cancel & archive' : 'Change status',
      danger: status === CANCELLED_STATUS.key
    });
    if (!ok) return;
    setBusy(true);
    try {
      const res = await fetch('/api/admin/orders/bulk-status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids, status })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { notify(data.error || 'Could not change the status. Nothing was changed.'); return; }
      const parts = [`${data.updated.length} ${data.updated.length === 1 ? 'order' : 'orders'} now “${label}”.`];
      if (data.skipped?.length) parts.push(`Left unchanged (sent from Jaipur, step not used): #${data.skipped.join(', #')}.`);
      if (data.failed?.length) parts.push(`Not changed (not found or in the bin): #${data.failed.join(', #')}.`);
      notify(parts.join(' '), data.skipped?.length || data.failed?.length ? 'error' : 'ok');
      setSelected(new Set());
      setStatus('');
      router.refresh();
    } catch {
      notify('Connection failed. Please check the orders before retrying.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <SelectionContext.Provider value={{ selected, toggle, setMany }}>
      {children}
      {selected.size > 0 && <div aria-hidden="true" style={{ height: 110 }} />}
      {selected.size > 0 && (
        <div className="order-bulk-bar" role="region" aria-label="Change status of ticked orders">
          <strong>{selected.size} selected</strong>
          <select value={chosen} onChange={(e) => setStatus(e.target.value)} disabled={busy} aria-label="New status">
            <option value="">Set status to…</option>
            {statusChoices(stages).map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </select>
          <button type="button" className="btn" onClick={() => apply()} disabled={!chosen || busy}>{busy ? 'Saving…' : 'Apply'}</button>
          <button type="button" className="btn-danger" onClick={() => apply(CANCELLED_STATUS.key)} disabled={busy}>Cancel &amp; archive</button>
          <button type="button" className="btn-ghost" onClick={() => setSelected(new Set())} disabled={busy}>Clear</button>
        </div>
      )}
    </SelectionContext.Provider>
  );
}

export function OrderSelectBox({ orderId }: { orderId: number }) {
  const ctx = useContext(SelectionContext);
  if (!ctx) return null;
  return (
    <label className="order-select-box" title={`Select order ${orderId}`}>
      <input
        type="checkbox"
        checked={ctx.selected.has(orderId)}
        onChange={(e) => ctx.toggle(orderId, e.target.checked)}
        aria-label={`Select order ${orderId}`}
      />
    </label>
  );
}

/** Ticks or clears every order shown on this page of one table. */
export function OrderSelectAll({ orderIds, label = 'Select all' }: { orderIds: number[]; label?: string }) {
  const ctx = useContext(SelectionContext);
  if (!ctx || !orderIds.length) return null;
  const all = orderIds.every((id) => ctx.selected.has(id));
  const some = !all && orderIds.some((id) => ctx.selected.has(id));
  return (
    <label className="order-select-all">
      <input
        type="checkbox"
        checked={all}
        ref={(el) => { if (el) el.indeterminate = some; }}
        onChange={(e) => ctx.setMany(orderIds, e.target.checked)}
      />
      <span>{label}</span>
    </label>
  );
}

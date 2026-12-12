'use client';

import { useState } from 'react';
import { confirmAction } from '@/components/admin/AdminDialogs';
import { LINE_STATUSES, LINE_STATUS_LABEL, type LineStatus } from '@/lib/line-fulfilment';

export type BulkLine = {
  id: number;
  quantity: number;
  unitPrice: number | null;
  costPrice: number | null;
  supplierId: number | null;
  /** Rainbow strips and carat lines: quantity can't be set in plain pieces. */
  specialQty?: boolean;
};

const keep = '';

/**
 * One set of values applied to many lines of an order: the ticked lines, or
 * with none ticked, the lines the filters leave showing. Only the boxes that
 * are filled in change; everything else on each line stays as it is.
 */
export default function LineBulkUpdate({
  orderId,
  targets,
  scopeText,
  disabledReason,
  statusReady = false,
  onDone,
}: {
  orderId: number;
  targets: BulkLine[];
  scopeText: string;
  disabledReason?: string;
  /** Lines carry a status (the line-status migration has run). */
  statusReady?: boolean;
  onDone: (message: string, ok: boolean) => void;
}) {
  const [qty, setQty] = useState(keep);
  const [sent, setSent] = useState<'' | 'all' | 'none' | 'set'>(keep);
  const [sentValue, setSentValue] = useState('');
  const [check, setCheck] = useState<'' | 'on' | 'off'>(keep);
  const [status, setStatus] = useState<'' | LineStatus>(keep);
  const [sp, setSp] = useState('');
  const [cp, setCp] = useState('');
  const [saving, setSaving] = useState(false);

  const n = targets.length;
  const lineWord = `${n} line${n === 1 ? '' : 's'}`;
  const anything = qty !== '' || sent !== '' || check !== '' || status !== '' || sp.trim() !== '' || cp.trim() !== '';
  const priceOk = (v: string) => v.trim() === '' || /^\d+(\.\d+)?$/.test(v.trim());

  function reset() {
    setQty(keep); setSent(keep); setSentValue(''); setCheck(keep); setStatus(keep); setSp(''); setCp('');
  }

  // One tap on every chosen line: sent / not sent / dispatched / flag.
  const QUICK = {
    all: { ask: `Mark ${lineWord} as sent to the customer (fully sent)?`, label: 'Mark sent', body: { sentQty: 'all' }, done: `${lineWord} marked as sent.` },
    none: { ask: `Mark ${lineWord} as not sent?`, label: 'Mark not sent', body: { sentQty: 0 }, done: `${lineWord} marked as not sent.` },
    dispatched: { ask: `Mark ${lineWord} as dispatched from China?`, label: 'Mark dispatched', body: { lineStatus: 'dispatched' }, done: `${lineWord} marked as dispatched.` },
    flag: { ask: `Flag ${lineWord}?`, label: 'Flag', body: { needsCheck: true }, done: `${lineWord} flagged.` },
    unflag: { ask: `Remove the flag from ${lineWord}?`, label: 'Remove flag', body: { needsCheck: false }, done: `Flag removed from ${lineWord}.` }
  } as const;
  async function quickSent(kind: keyof typeof QUICK) {
    if (!n || saving) return;
    const q = QUICK[kind];
    if (!(await confirmAction(q.ask, { label: q.label }))) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/orders/${orderId}/prices`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fulfilment: { itemIds: targets.map((t) => t.id), ...q.body } })
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { onDone(d.error || 'Could not save. Review the lines and retry.', false); return; }
      onDone(q.done, true);
    } catch {
      onDone('Connection failed. Please check the lines before retrying.', false);
    } finally {
      setSaving(false);
    }
  }

  async function apply() {
    if (!n || !anything || saving) return;
    if (!priceOk(sp) || !priceOk(cp)) { onDone('Enter CP and SP as numbers, e.g. 12.5.', false); return; }
    if (sent === 'set' && !/^\d+$/.test(sentValue.trim())) { onDone('Enter how many were sent as a whole number.', false); return; }
    const qtyLines = qty !== '' ? targets.filter((t) => !t.specialQty) : [];
    const skippedQty = qty !== '' ? n - qtyLines.length : 0;
    const parts: string[] = [];
    if (qty !== '') parts.push(`quantity ${Number(qty).toLocaleString('en-IN')}`);
    if (sent === 'all') parts.push('all sent');
    if (sent === 'none') parts.push('nothing sent');
    if (sent === 'set') parts.push(`sent ${Number(sentValue).toLocaleString('en-IN')} (never more than a line's quantity)`);
    if (status) parts.push(`status “${LINE_STATUS_LABEL[status]}”`);
    if (check === 'on') parts.push('flag');
    if (check === 'off') parts.push('remove the flag');
    if (cp.trim()) parts.push(`CP ₹${cp.trim()}`);
    if (sp.trim()) parts.push(`SP ${sp.trim()}`);
    if (!(await confirmAction(`Update ${lineWord}: ${parts.join(', ')}?${skippedQty ? ` ${skippedQty} strip/carat line${skippedQty === 1 ? '' : 's'} keep their quantity.` : ''}`, { label: `Update ${lineWord}` }))) return;

    setSaving(true);
    const ids = targets.map((t) => t.id);
    try {
      // Quantity first: a sent amount is then capped at the new quantity.
      if (qtyLines.length) {
        const res = await fetch(`/api/admin/orders/${orderId}/edit`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ updates: qtyLines.map((t) => ({ id: t.id, quantity: Number(qty) })), removedIds: [], newItems: [] })
        });
        if (!res.ok) { const d = await res.json().catch(() => ({})); onDone(d.error || 'Quantities could not be saved. Nothing was changed.', false); return; }
      }
      if (sent !== '' || check !== '' || status !== '') {
        const res = await fetch(`/api/admin/orders/${orderId}/prices`, {
          method: 'PATCH', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fulfilment: {
            itemIds: ids,
            ...(sent === 'all' ? { sentQty: 'all' } : sent === 'none' ? { sentQty: 0 } : sent === 'set' ? { sentQty: Number(sentValue) } : {}),
            ...(check !== '' ? { needsCheck: check === 'on' } : {}),
            ...(status !== '' ? { lineStatus: status } : {})
          } })
        });
        if (!res.ok) { const d = await res.json().catch(() => ({})); onDone(d.error || 'Sent amounts could not be saved. Review the lines and retry.', false); return; }
      }
      if (sp.trim() || cp.trim()) {
        const res = await fetch(`/api/admin/orders/${orderId}/prices`, {
          method: 'PATCH', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ prices: targets.map((t) => ({
            itemId: t.id,
            unitPrice: sp.trim() || (t.unitPrice != null ? String(t.unitPrice) : ''),
            costPrice: cp.trim() || (t.costPrice != null ? String(t.costPrice) : ''),
            supplierId: t.supplierId
          })) })
        });
        if (!res.ok) { const d = await res.json().catch(() => ({})); onDone(d.error || 'CP or SP could not be saved. Review the lines and retry.', false); return; }
      }
      reset();
      onDone(`${lineWord} updated.${skippedQty ? ` ${skippedQty} strip/carat line${skippedQty === 1 ? '' : 's'} kept their quantity.` : ''}`, true);
    } catch {
      onDone('Connection failed. Please check the lines before retrying.', false);
    } finally {
      setSaving(false);
    }
  }

  const off = saving || !!disabledReason || !n;
  return (
    <div className="line-bulk" role="group" aria-label="Update lines">
      <span className="line-bulk-title">Update {scopeText}</span>
      <div className="line-bulk-quick">
        {statusReady && <button type="button" className="btn-ghost" disabled={off} onClick={() => quickSent('dispatched')}>Mark dispatched</button>}
        <button type="button" className="btn" disabled={off} onClick={() => quickSent('all')}>✓ Mark all sent</button>
        <button type="button" className="btn-ghost" disabled={off} onClick={() => quickSent('none')}>Mark not sent</button>
        <button type="button" className="btn-ghost" disabled={off} onClick={() => quickSent('flag')}>🚩 Flag</button>
        <button type="button" className="btn-ghost" disabled={off} onClick={() => quickSent('unflag')}>Remove flag</button>
      </div>
      <label><span>Qty</span>
        <input type="text" inputMode="numeric" value={qty} placeholder="Keep" disabled={off} onChange={(e) => setQty(e.target.value.replace(/\D/g, ''))} aria-label="Set quantity" />
      </label>
      <label><span>Sent</span>
        <select value={sent} disabled={off} onChange={(e) => setSent(e.target.value as typeof sent)} aria-label="Set amount sent">
          <option value="">Keep</option>
          <option value="all">All sent</option>
          <option value="none">None sent</option>
          <option value="set">Set amount…</option>
        </select>
      </label>
      {sent === 'set' && (
        <label><span>Sent qty</span>
          <input type="text" inputMode="numeric" value={sentValue} placeholder="0" disabled={off} onChange={(e) => setSentValue(e.target.value.replace(/\D/g, ''))} aria-label="Amount sent" />
        </label>
      )}
      {statusReady && (
        <label><span>Status</span>
          <select value={status} disabled={off} onChange={(e) => setStatus(e.target.value as typeof status)} aria-label="Set line status">
            <option value="">Keep</option>
            {LINE_STATUSES.map((s) => <option key={s} value={s}>{LINE_STATUS_LABEL[s]}</option>)}
          </select>
        </label>
      )}
      <label><span>Flag</span>
        <select value={check} disabled={off} onChange={(e) => setCheck(e.target.value as typeof check)} aria-label="Flag">
          <option value="">Keep</option>
          <option value="on">🚩 Flag</option>
          <option value="off">Remove</option>
        </select>
      </label>
      <label><span>CP (₹)</span>
        <input type="text" inputMode="decimal" value={cp} placeholder="Keep" disabled={off} onChange={(e) => setCp(e.target.value.replace(/[^\d.]/g, ''))} aria-label="Set cost price" />
      </label>
      <label><span>SP</span>
        <input type="text" inputMode="decimal" value={sp} placeholder="Keep" disabled={off} onChange={(e) => setSp(e.target.value.replace(/[^\d.]/g, ''))} aria-label="Set selling price" />
      </label>
      <button type="button" className="btn" disabled={off || !anything} onClick={apply}>{saving ? 'Saving…' : `Apply to ${lineWord}`}</button>
      <small>{disabledReason || 'Only the boxes you fill in change. Supplier is set with the picker above.'}</small>
    </div>
  );
}

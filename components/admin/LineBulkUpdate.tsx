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
 * with none ticked, the lines the filters leave showing. Sets their status;
 * "Sent to customer" also counts the full quantity as sent.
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
  const [status, setStatus] = useState<'' | LineStatus>(keep);
  const [saving, setSaving] = useState(false);

  const n = targets.length;
  const lineWord = `${n} line${n === 1 ? '' : 's'}`;
  const anything = !!status;

  function reset() {
    setStatus(keep);
  }

  // One tap on every chosen line.
  const QUICK = {
    dispatched: { ask: `Mark ${lineWord} as dispatched from China?`, label: 'Mark dispatched', body: { lineStatus: 'dispatched' }, done: `${lineWord} marked as dispatched.` }
  } as const;
  async function quickMark(kind: keyof typeof QUICK) {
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
    if (!n || !status || saving) return;
    if (!(await confirmAction(`Update ${lineWord}: status “${LINE_STATUS_LABEL[status]}”?`, { label: `Update ${lineWord}` }))) return;

    setSaving(true);
    try {
      const res = await fetch(`/api/admin/orders/${orderId}/prices`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fulfilment: {
          itemIds: targets.map((t) => t.id),
          lineStatus: status
        } })
      });
      if (!res.ok) { const d = await res.json().catch(() => ({})); onDone(d.error || 'The status could not be saved. Review the lines and retry.', false); return; }
      reset();
      onDone(`${lineWord} updated.`, true);
    } catch {
      onDone('Connection failed. Please check the lines before retrying.', false);
    } finally {
      setSaving(false);
    }
  }

  if (!statusReady) return null;
  const off = saving || !!disabledReason || !n;
  return (
    <div className="line-bulk" role="group" aria-label="Update lines">
      <span className="line-bulk-title">📦 Progress of {scopeText}</span>
      <label><span>Status</span>
        <select value={status} disabled={off} onChange={(e) => setStatus(e.target.value as typeof status)} aria-label="Set line status">
          <option value="">Keep</option>
          {LINE_STATUSES.map((s) => <option key={s} value={s}>{LINE_STATUS_LABEL[s]}</option>)}
        </select>
      </label>
      <button type="button" className="btn-ghost" disabled={off} onClick={() => quickMark('dispatched')}>Mark dispatched</button>
      <button type="button" className="btn" disabled={off || !anything} onClick={apply}>{saving ? 'Saving…' : `Apply to ${lineWord}`}</button>
      <small>{disabledReason || 'Saved straight away. “Sent to customer” counts the full quantity as sent.'}</small>
    </div>
  );
}

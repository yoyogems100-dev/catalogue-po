'use client';

import { useState } from 'react';
import { balanceOf, lineState, LINE_STATUSES, LINE_STATUS_LABEL, type LineStatus } from '@/lib/line-fulfilment';

const fmt = (n: number) => n.toLocaleString('en-IN');

/**
 * The line's status, a box for a part amount sent and "600 left" while part
 * sent. Choosing "Sent to customer" is how a line is marked fully sent. A
 * Flagged chip shows only on lines already flagged. Saves on its own.
 */
export default function LineFulfilment({
  itemId,
  quantity,
  initialSent,
  initialCheck,
  initialStatus = null,
  unit,
  compact = false,
  onSaved,
}: {
  itemId: number;
  quantity: number;
  initialSent: number;
  initialCheck: boolean;
  /** The line's own status; null hides the picker (before the migration). */
  initialStatus?: LineStatus | null;
  unit?: string | null;
  compact?: boolean;
  onSaved?: (sent: number, check: boolean) => void;
}) {
  const [sent, setSent] = useState(initialSent);
  const [draft, setDraft] = useState(String(initialSent || ''));
  const [check, setCheck] = useState(initialCheck);
  const [status, setStatus] = useState<LineStatus | null>(initialStatus);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function save(patch: { sentQty?: number; needsCheck?: boolean; lineStatus?: LineStatus }) {
    setSaving(true);
    setError('');
    try {
      const res = await fetch(`/api/admin/order-items/${itemId}/fulfilment`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not save');
      setSent(data.sentQty);
      setDraft(String(data.sentQty || ''));
      setCheck(data.needsCheck);
      if (data.lineStatus) setStatus(data.lineStatus);
      onSaved?.(data.sentQty, data.needsCheck);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save');
      setDraft(String(sent || ''));
    } finally {
      setSaving(false);
    }
  }

  function commit() {
    const v = draft.trim() === '' ? 0 : Number(draft);
    if (!Number.isSafeInteger(v) || v < 0) { setDraft(String(sent || '')); return; }
    const capped = quantity > 0 ? Math.min(v, quantity) : v;
    if (capped !== sent) save({ sentQty: capped });
    else setDraft(String(sent || ''));
  }

  const state = lineState(quantity, sent);
  const left = balanceOf(quantity, sent);
  const u = unit ? ` ${unit}` : '';
  return (
    <div className={`line-fulfil line-fulfil--${state}${compact ? ' line-fulfil--compact' : ''}${check ? ' is-flagged' : ''}`} aria-busy={saving || undefined}>
      {status && (
        <select
          className={`line-status line-status--${status}`}
          value={status}
          disabled={saving}
          onChange={(e) => save({ lineStatus: e.target.value as LineStatus })}
          aria-label="Line status"
        >
          {LINE_STATUSES.map((s) => <option key={s} value={s}>{LINE_STATUS_LABEL[s]}</option>)}
        </select>
      )}
      <label className="line-fulfil-sent">
        <span>Sent</span>
        <input
          type="text"
          inputMode="numeric"
          value={draft}
          placeholder="0"
          aria-label={`Amount sent, of ${fmt(quantity)}${u}`}
          onChange={(e) => setDraft(e.target.value.replace(/\D/g, ''))}
          onBlur={commit}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); (e.target as HTMLInputElement).blur(); } }}
          disabled={saving}
        />
      </label>
      {state === 'part' && <span className="line-fulfil-state">{fmt(left)}{u} left</span>}
      {/* No Flag button on every line any more; a line flagged earlier
          still shows it, and one tap clears it. */}
      {check && <button
        type="button"
        className="line-flag is-on"
        aria-pressed={check}
        disabled={saving}
        title="Flagged to check. Tap to clear the flag."
        onClick={() => save({ needsCheck: false })}
      >
        <span aria-hidden="true">🚩</span> Flagged ×
      </button>}
      {error && <span className="line-fulfil-error" role="alert">{error}</span>}
    </div>
  );
}

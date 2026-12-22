'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { STAGE_LABEL, type Stage } from '@/lib/china-tracking';
import { balanceOf, LINE_STATUS_LABEL, type LineStatus } from '@/lib/line-fulfilment';

/** One China order a line is linked to (from chinaSourcesForItems). */
export type DispatchSource = {
  chinaOrderId: number; supplier: string; ref: string | null; stage: Stage;
  qty: number | null; chinaQty: number; received: number; expected: string | null;
};

export type DispatchLine = {
  id: number;
  label: string;
  colorHex?: string | null;
  quantity: number;
  unit?: string | null;
  sent: number;
  status: LineStatus;
  china: DispatchSource[];
};

type Tab = 'all' | LineStatus | 'left';
const fmt = (n: number) => n.toLocaleString('en-IN');
const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/**
 * The order at a glance: how many lines are still placed, dispatched from
 * China or sent to the customer, what is left to send, and which China order
 * (supplier, stage, pieces) each line is linked to. Read-only.
 */
export default function DispatchSummaryDialog({ open, orderId, lines, onClose }: {
  open: boolean;
  orderId: number;
  lines: DispatchLine[];
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [tab, setTab] = useState<Tab>('all');

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) { setTab('all'); d.showModal(); }
    if (!open && d.open) d.close();
  }, [open]);

  const counts = useMemo(() => ({
    all: lines.length,
    placed: lines.filter((l) => l.status === 'placed').length,
    dispatched: lines.filter((l) => l.status === 'dispatched').length,
    sent: lines.filter((l) => l.status === 'sent').length,
    left: lines.filter((l) => balanceOf(l.quantity, l.sent) > 0).length
  }), [lines]);
  const linked = lines.filter((l) => l.china.length > 0).length;
  const shown = lines.filter((l) => tab === 'all' || (tab === 'left' ? balanceOf(l.quantity, l.sent) > 0 : l.status === tab));

  const tabs: { key: Tab; label: string }[] = [
    { key: 'all', label: 'All lines' },
    { key: 'placed', label: LINE_STATUS_LABEL.placed },
    { key: 'dispatched', label: LINE_STATUS_LABEL.dispatched },
    { key: 'sent', label: LINE_STATUS_LABEL.sent },
    { key: 'left', label: 'Left to send' }
  ];

  return (
    <dialog ref={ref} className="price-list-dialog dispatch-summary" aria-labelledby={titleId} onClose={onClose}>
      <header className="price-list-dialog-head">
        <h2 id={titleId}>Order #{orderId} · dispatch</h2>
        <button type="button" aria-label="Close" onClick={() => ref.current?.close()}>×</button>
      </header>
      <div className="price-list-dialog-body">
        <div className="dispatch-summary-tiles">
          <div className="ds-tile ds-tile--placed"><strong>{counts.placed}</strong><span>Placed</span></div>
          <div className="ds-tile ds-tile--dispatched"><strong>{counts.dispatched}</strong><span>Dispatched from China</span></div>
          <div className="ds-tile ds-tile--sent"><strong>{counts.sent}</strong><span>Sent to customer</span></div>
          <div className="ds-tile ds-tile--left"><strong>{counts.left}</strong><span>Lines left to send</span></div>
        </div>
        <p className="ds-fine">
          {fmt(lines.length)} line{lines.length === 1 ? '' : 's'} · {linked ? `${fmt(linked)} linked to a China order` : 'none linked to a China order yet'}
          {' · '}<Link href="/admin/tracking?view=china">China orders</Link>
        </p>
        <div className="ds-tabs" role="tablist" aria-label="Show lines">
          {tabs.map((t) => (
            <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} className={tab === t.key ? 'is-on' : ''}
              disabled={!counts[t.key] && tab !== t.key} onClick={() => setTab(t.key)}>
              {t.label} <b>{counts[t.key]}</b>
            </button>
          ))}
        </div>
        {shown.length === 0 ? (
          <p className="ds-empty">No lines here.</p>
        ) : (
          <ul className="ds-lines">
            {shown.map((l) => {
              const left = balanceOf(l.quantity, l.sent);
              const u = l.unit ? ` ${l.unit}` : ' pcs';
              return (
                <li key={l.id} className={`ds-line ds-line--${l.status}`}>
                  <div className="ds-line-head">
                    <span className="ds-line-name">
                      {l.colorHex && <i style={{ background: l.colorHex }} aria-hidden="true" />}
                      {l.label}
                    </span>
                    <span className={`ds-badge ds-badge--${l.status}`}>{LINE_STATUS_LABEL[l.status]}</span>
                  </div>
                  <div className="ds-line-qty">
                    <span>Ordered <b>{fmt(l.quantity)}</b>{u}</span>
                    <span>Sent <b>{fmt(l.sent)}</b></span>
                    <span className={left > 0 ? 'ds-left' : 'ds-done'}>{left > 0 ? <>Left <b>{fmt(left)}</b></> : 'All sent'}</span>
                  </div>
                  {l.china.length > 0 ? (
                    <ul className="ds-china">
                      {l.china.map((c, n) => (
                        <li key={`${c.chinaOrderId}-${n}`}>
                          <Link href={`/admin/tracking/china/${c.chinaOrderId}`}>China #{c.chinaOrderId}</Link>
                          {' · '}{c.supplier}{c.ref ? ` · ${c.ref}` : ''}
                          {' · '}<span className={`ds-stage ds-stage--${c.stage}`}>{STAGE_LABEL[c.stage]}</span>
                          {' · '}{fmt(c.qty ?? c.chinaQty)}{u}{c.received > 0 ? ` (${fmt(c.received)} received)` : ''}
                          {c.expected && c.stage !== 'received' && c.stage !== 'cancelled' ? ` · due ${day(c.expected)}` : ''}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="ds-china-none">No China order linked</p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </dialog>
  );
}

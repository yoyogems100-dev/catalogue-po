'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

/** Makes an empty shipment and opens it, so its details and orders can be filled in there. */
export default function NewShipmentButton({ orderIds = [], label = '+ Shipment', className = 'btn-ghost' }: { orderIds?: number[]; label?: string; className?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function create() {
    setBusy(true);
    const res = await fetch('/api/admin/tracking/shipments', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ orderIds }) });
    const j = await res.json().catch(() => ({}));
    if (res.ok && j.id) router.push(`/admin/tracking/shipments/${j.id}`);
    else { alert(j.error || 'Could not create the shipment.'); setBusy(false); }
  }
  return <button type="button" className={className} onClick={create} disabled={busy}>{busy ? 'Creating…' : label}</button>;
}

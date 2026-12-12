'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { notify } from '@/components/admin/AdminDialogs';

/**
 * A binned order still opens from links (customer page, notifications), but
 * its status can't be changed. Say so plainly and offer Restore here.
 */
export default function BinnedOrderBanner({ orderId, deletedAt }: { orderId: number; deletedAt: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const when = new Date(deletedAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });

  async function restore() {
    setBusy(true);
    try {
      const res = await fetch('/api/admin/bin/restore', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'orders', id: orderId }) });
      if (res.ok) router.refresh();
      else notify('Could not restore. Please retry.');
    } catch {
      notify('Connection failed. Please retry.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div role="status" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, justifyContent: 'space-between', background: '#f8e2e0', color: '#a3372c', border: '1px solid #e9c1bc', borderRadius: 8, padding: '10px 14px', margin: '10px 0 14px', fontSize: 14 }}>
      <span><strong>This order is in the Bin</strong> (moved {when}). Customers don&rsquo;t see it. Restore it to change its status.</span>
      <button type="button" className="btn-ghost" onClick={restore} disabled={busy}>{busy ? 'Restoring…' : 'Restore order'}</button>
    </div>
  );
}

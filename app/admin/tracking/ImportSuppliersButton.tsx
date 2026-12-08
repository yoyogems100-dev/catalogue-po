'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

export default function ImportSuppliersButton({ label = 'Import from Tally', className = 'btn', sub }: { label?: string; className?: string; sub?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  async function run() {
    setBusy(true); setMsg('');
    try {
      const res = await fetch('/api/admin/tracking/import-suppliers', { method: 'POST' });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Import failed.');
      setMsg(j.demo
        ? `Would add ${j.added}, ${j.updated} already there (${j.china} in China)${j.asOf ? ` · Tally data to ${j.asOf}` : ''}. Nothing saved in this preview.`
        : `${j.added} added, ${j.updated} already there (${j.china} in China)${j.asOf ? ` · Tally data to ${j.asOf}` : ''}.`);
      router.refresh();
    } catch (e) { setMsg(e instanceof Error ? e.message : 'Import failed.'); }
    setBusy(false);
  }
  return (
    <div className="trk-import">
      <button type="button" className={className} onClick={run} disabled={busy}>
        {busy ? 'Importing…' : label}{sub && !busy && <small>{sub}</small>}
      </button>
      {msg && <span role="status">{msg}</span>}
    </div>
  );
}

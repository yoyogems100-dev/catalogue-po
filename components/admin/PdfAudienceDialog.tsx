'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { fetchPdf, type PdfPreviewFile } from './PdfPreview';

export type AudienceSupplier = { id: number; name: string; lines: number };

/**
 * "Download for…": the order PDF as the customer gets it, or a supplier's
 * copy that names the supplier and leaves the customer out. Suppliers already
 * set on this order's lines are listed first.
 */
export default function PdfAudienceDialog({ open, orderId, suppliers, onClose, onCustomer, onSupplierPdf }: {
  open: boolean;
  orderId: number;
  suppliers: AudienceSupplier[];
  onClose: () => void;
  /** Saves the customer PDF already in the preview. */
  onCustomer: () => void;
  /** Shows the supplier's PDF in the preview, where it is checked, renamed and saved. */
  onSupplierPdf: (file: PdfPreviewFile) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [step, setStep] = useState<'choose' | 'supplier'>('choose');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) { setStep('choose'); setQ(''); setError(''); d.showModal(); }
    if (!open && d.open) d.close();
  }, [open]);

  const onOrder = suppliers.filter((s) => s.lines > 0);
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return suppliers.filter((s) => !t || s.name.toLowerCase().includes(t)).slice(0, t ? 40 : 12);
  }, [q, suppliers]);

  async function download(s: AudienceSupplier) {
    setBusy(s.id); setError('');
    try {
      const pdf = await fetchPdf(`/api/admin/orders/${orderId}/pdf`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ for: 'supplier', supplierId: s.id })
      });
      ref.current?.close();
      onSupplierPdf({ url: pdf.url, fileName: pdf.fileName, title: `Order #${orderId} · for ${s.name}` });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The PDF could not be made. Please retry.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <dialog ref={ref} className="price-list-dialog pdf-audience" aria-labelledby={titleId} onClose={onClose}>
      <header className="price-list-dialog-head">
        <h2 id={titleId}>{step === 'choose' ? 'Download the order PDF for' : 'Which supplier?'}</h2>
        <button type="button" aria-label="Close" onClick={() => ref.current?.close()}>×</button>
      </header>
      <div className="price-list-dialog-body">
        {step === 'choose' ? (
          <div className="pdf-audience-choices">
            <button type="button" className="pdf-audience-choice" onClick={() => { onCustomer(); ref.current?.close(); }}>
              <strong>Customer</strong>
              <span>The PDF shown in the preview: customer name, prices and status.</span>
            </button>
            <button type="button" className="pdf-audience-choice" onClick={() => setStep('supplier')}>
              <strong>Supplier</strong>
              <span>A purchase order with the supplier’s name. No customer name, no selling prices.</span>
            </button>
          </div>
        ) : (
          <div className="pdf-audience-suppliers">
            {onOrder.length > 0 && <p className="pdf-audience-fine">Only that supplier’s lines go on their PDF. A supplier with no lines on this order gets every line.</p>}
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${suppliers.length} suppliers`} aria-label="Search suppliers" autoFocus />
            <ul>
              {list.map((s) => (
                <li key={s.id}>
                  <button type="button" onClick={() => void download(s)} disabled={busy !== null}>
                    <strong>{s.name}</strong>
                    <span>{busy === s.id ? 'Making PDF…' : s.lines > 0 ? `${s.lines} line${s.lines === 1 ? '' : 's'} on this order` : 'All lines'}</span>
                  </button>
                </li>
              ))}
              {list.length === 0 && <li className="pdf-audience-fine">{suppliers.length ? `No supplier matches “${q}”.` : 'No suppliers saved yet. Add them under Suppliers.'}</li>}
            </ul>
            {error && <p role="alert" className="pdf-audience-error">{error}</p>}
          </div>
        )}
      </div>
      {step === 'supplier' && (
        <footer className="price-list-dialog-foot">
          <button type="button" className="btn-ghost" onClick={() => setStep('choose')}>Back</button>
        </footer>
      )}
    </dialog>
  );
}

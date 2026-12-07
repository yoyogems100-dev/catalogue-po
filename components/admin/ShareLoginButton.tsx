'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { loginMessage } from '@/lib/login-message';
import { buildWhatsAppUrl } from '@/lib/whatsapp';

// "Share login": opens a ready message with this buyer's purchase-order page
// link, login number and PIN. The team can change the words, then open it in
// WhatsApp (sent by them, from their own WhatsApp) or copy it.
export default function ShareLoginButton({ customerId, name, phone, className = 'btn-ghost admin-row-action' }: {
  customerId: number;
  name: string | null;
  phone: string | null;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  async function start() {
    setOpen(true); setProblem(''); setCopied(false); setText(''); setLoading(true);
    const res = await fetch(`/api/admin/customers/${customerId}/password`, { cache: 'no-store' }).catch(() => null);
    const data = await res?.json().catch(() => ({}));
    setLoading(false);
    let pin: string | null = null;
    if (!res?.ok) setProblem(data?.error || 'Could not load the PIN. Check your connection.');
    else if (!data.hasPassword) setProblem('No PIN is set for this customer yet. Set one on their page first.');
    else if (!data.viewable) setProblem('This PIN can’t be shown. Set a new one on their page first.');
    else pin = data.password;
    setText(loginMessage({ name, phone, pin }));
  }

  async function copy() {
    try { await navigator.clipboard.writeText(text); setCopied(true); } catch { setProblem('Copy failed -- select the text and copy it.'); }
  }

  if (!phone) return null;
  return <>
    <button type="button" className={className} onClick={start}>Share login</button>
    {open && createPortal(
      <div className="pl-backdrop" onClick={() => setOpen(false)}>
        <div className="pl-dialog ao-dialog" role="dialog" aria-modal="true" aria-labelledby={`sl-${customerId}`} onClick={(e) => e.stopPropagation()}>
          <header className="pl-head">
            <h2 id={`sl-${customerId}`}>Share login with {name || phone}</h2>
            <button type="button" className="pl-close" aria-label="Close" onClick={() => setOpen(false)}>×</button>
          </header>
          <div className="pl-body">
            {loading ? <p className="pl-hint">Loading their PIN…</p> : <>
              {problem && <p className="po-field-error" role="alert">{problem} <a href={`/admin/customers/${customerId}`}>Open customer</a></p>}
              <label className="po-block-label">
                Message (you can change it)
                <textarea rows={11} value={text} onChange={(e) => { setText(e.target.value); setCopied(false); }} />
              </label>
            </>}
          </div>
          <footer className="pl-foot">
            <button type="button" className="btn-ghost" onClick={copy} disabled={loading || !text}>{copied ? 'Copied' : 'Copy'}</button>
            <a className={`btn${loading || !text ? ' is-disabled' : ''}`} href={text ? buildWhatsAppUrl(phone, text) : undefined}
              target="_blank" rel="noopener noreferrer" aria-disabled={loading || !text} onClick={() => setOpen(false)}>Open in WhatsApp</a>
          </footer>
        </div>
      </div>,
      document.body
    )}
  </>;
}

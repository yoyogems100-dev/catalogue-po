'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { displayWhatsapp, waNumber, welcomeText, type Lead, type ReplySettings } from '@/lib/site/leads';
import type { LeadCustomer } from '@/lib/site/lead-customers';
import { PO_LOGIN_URL } from '@/lib/login-message';

type Result = { existed: boolean; pinCreated: boolean; customer: LeadCustomer & { phone: string }; pin: string | null; warning?: string };

// "Add as customer" for a catalogue request: shows whether the number is
// already a customer, adds them (with a random 4-digit PIN) if not, then
// drafts the welcome message -- catalogue link, purchase-order login and PIN --
// to send from the team's own WhatsApp. Nothing is sent automatically.
export default function AddCustomerDialog({ lead, match, reply, onClose, onAdded, onSent }: {
  lead: Lead;
  match: LeadCustomer | null;
  reply: ReplySettings;
  onClose: () => void;
  onAdded: (phone: string, customer: LeadCustomer) => void;
  onSent: () => void;
}) {
  const [name, setName] = useState(lead.name);
  const [company, setCompany] = useState(lead.business_city);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [result, setResult] = useState<Result | null>(null);
  const [text, setText] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function go() {
    setBusy(true); setProblem('');
    try {
      const res = await fetch(`/api/admin/site/leads/${lead.id}/customer`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, company })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Something went wrong -- try again.');
      const r = data as Result;
      setResult(r);
      onAdded(r.customer.phone, { id: r.customer.id, name: r.customer.name, company: r.customer.company, hasPin: !!r.pin || r.customer.hasPin, deleted: false });
      setText(welcomeText(reply.welcome_message, { ...lead, name: r.customer.name || lead.name }, reply.catalogue_link,
        { loginLink: PO_LOGIN_URL, phone: r.customer.phone, pin: r.pin }));
    } catch (e: any) {
      setProblem(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    try { await navigator.clipboard.writeText(text); setCopied(true); } catch { setProblem('Copy failed -- select the text and copy it.'); }
  }

  const who = result?.customer.name || match?.name || lead.name;
  const status = !result ? null
    : result.warning ? result.warning
    : result.existed
      ? result.pinCreated ? `${who} was already a customer. A new 4-digit PIN was made for them.` : `${who} is already a customer. Their current PIN is used${result.pin ? '' : ' -- but it can’t be shown, so set a new one on their page'}.`
      : `${who} is added as a customer with a 4-digit PIN.`;

  return createPortal(
    <div className="pl-backdrop" onClick={onClose}>
      <div className="pl-dialog ao-dialog" role="dialog" aria-modal="true" aria-labelledby={`ac-${lead.id}`} onClick={(e) => e.stopPropagation()}>
        <header className="pl-head">
          <h2 id={`ac-${lead.id}`}>{result ? 'Send catalogue & login' : match ? 'Already a customer' : 'Add as customer'}</h2>
          <button type="button" className="pl-close" aria-label="Close" onClick={onClose}>×</button>
        </header>
        <div className="pl-body lead-onboard">
          {!result ? <>
            <p className={`lead-onboard-check${match ? ' is-existing' : ''}`}>
              <strong>{displayWhatsapp(lead.whatsapp)}</strong>{' '}
              {match
                ? match.deleted
                  ? <>belongs to a deleted customer. Restore them from the <a href="/admin/bin">Bin</a> first.</>
                  : <>is already a customer: <a href={`/admin/customers/${match.id}`}>{match.name || match.company || `#${match.id}`}</a>.{' '}
                    {match.hasPin ? 'Their existing PIN will be used.' : 'They have no PIN yet -- one will be made.'}</>
                : <>is not a customer yet.</>}
            </p>
            {!match && <>
              <label className="po-block-label">Name<input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></label>
              <label className="po-block-label">Business &amp; city<input value={company} maxLength={120} onChange={(e) => setCompany(e.target.value)} /></label>
              <p className="pl-hint">A random 4-digit PIN is made for them. {lead.category_names.length ? 'The categories they asked for are saved as their interests.' : ''}</p>
            </>}
          </> : <>
            <p className="lead-onboard-check is-done" role="status">
              {status}{' '}<a href={`/admin/customers/${result.customer.id}`}>Open customer</a>
            </p>
            {result.pin && <p className="lead-onboard-login">Login number <strong>{result.customer.phone}</strong> · PIN <strong>{result.pin}</strong></p>}
            {!reply.catalogue_link && <p className="pl-hint">No catalogue link is saved yet, so that line is left out. Add it under “Reply message”.</p>}
            <label className="po-block-label">
              Message (you can change it)
              <textarea rows={12} value={text} onChange={(e) => { setText(e.target.value); setCopied(false); }} />
            </label>
          </>}
          {problem && <p className="po-field-error" role="alert">{problem}</p>}
        </div>
        <footer className="pl-foot">
          {!result ? <>
            <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
            <button type="button" className="btn" onClick={go} disabled={busy || !!match?.deleted || (!match && name.trim().length < 2)}>
              {busy ? 'Working…' : match ? 'Get login message' : 'Add customer & make PIN'}
            </button>
          </> : <>
            <button type="button" className="btn-ghost" onClick={copy} disabled={!text}>{copied ? 'Copied' : 'Copy'}</button>
            <a className={`btn${text ? '' : ' is-disabled'}`} href={text ? `https://wa.me/${waNumber(lead.whatsapp)}?text=${encodeURIComponent(text)}` : undefined}
              target="_blank" rel="noopener noreferrer" onClick={() => { onSent(); onClose(); }}>Open in WhatsApp</a>
          </>}
        </footer>
      </div>
    </div>,
    document.body
  );
}

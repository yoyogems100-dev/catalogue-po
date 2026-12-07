'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { DEFAULT_LOGIN_MESSAGE, LOGIN_MESSAGE_MAX, LOGIN_MESSAGE_PLACEHOLDERS, loginMessage } from '@/lib/login-message';
import { buildWhatsAppUrl } from '@/lib/whatsapp';

// "Share login": opens a ready message with this buyer's purchase-order page
// link, login number and PIN, made from the saved template. The team can
// change the words for this one message, or edit the template for everyone
// (Edit template), then open it in WhatsApp (sent by them) or copy it.
export default function ShareLoginButton({ customerId, name, phone, className = 'btn-ghost admin-row-action' }: {
  customerId: number;
  name: string | null;
  phone: string | null;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [pin, setPin] = useState<string | null>(null);
  const [template, setTemplate] = useState(DEFAULT_LOGIN_MESSAGE);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState('');
  const [note, setNote] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  async function start() {
    setOpen(true); setEditing(false); setProblem(''); setNote(''); setCopied(false); setText(''); setLoading(true);
    const [pwRes, tplRes] = await Promise.all([
      fetch(`/api/admin/customers/${customerId}/password`, { cache: 'no-store' }).catch(() => null),
      fetch('/api/admin/login-message', { cache: 'no-store' }).catch(() => null)
    ]);
    const data = await pwRes?.json().catch(() => ({}));
    const tpl = await tplRes?.json().catch(() => ({}));
    setLoading(false);
    let nextPin: string | null = null;
    if (!pwRes?.ok) setProblem(data?.error || 'Could not load the PIN. Check your connection.');
    else if (!data.hasPassword) setProblem('No PIN is set for this customer yet. Set one on their page first.');
    else if (!data.viewable) setProblem('This PIN can’t be shown. Set a new one on their page first.');
    else nextPin = data.password;
    const nextTemplate = tplRes?.ok && typeof tpl?.template === 'string' ? tpl.template : DEFAULT_LOGIN_MESSAGE;
    setPin(nextPin); setTemplate(nextTemplate);
    setText(loginMessage({ name, phone, pin: nextPin }, nextTemplate));
  }

  async function saveTemplate(value: string) {
    setSaving(true); setNote('');
    const res = await fetch('/api/admin/login-message', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ template: value })
    }).catch(() => null);
    const data = await res?.json().catch(() => ({}));
    setSaving(false);
    if (!res?.ok) { setNote(data?.error || 'Could not save the template. Please try again.'); return; }
    setTemplate(data.template); setEditing(false); setCopied(false);
    setText(loginMessage({ name, phone, pin }, data.template));
    setNote(data.isDefault ? 'Back to the default template.' : 'Template saved. It is used for every customer from now on.');
  }

  async function copy() {
    try { await navigator.clipboard.writeText(text); setCopied(true); } catch { setProblem('Copy failed -- select the text and copy it.'); }
  }

  if (!phone) return null;
  const busy = loading || !text;
  return <>
    <button type="button" className={className} onClick={start}>Share login</button>
    {open && createPortal(
      <div className="pl-backdrop" onClick={() => setOpen(false)}>
        <div className="pl-dialog ao-dialog" role="dialog" aria-modal="true" aria-labelledby={`sl-${customerId}`} onClick={(e) => e.stopPropagation()}>
          <header className="pl-head">
            <h2 id={`sl-${customerId}`}>{editing ? 'Edit login message template' : `Share login with ${name || phone}`}</h2>
            <button type="button" className="pl-close" aria-label="Close" onClick={() => setOpen(false)}>×</button>
          </header>
          {editing ? <>
            <div className="pl-body">
              <p className="pl-hint">
                Used for every customer. Placeholders: {LOGIN_MESSAGE_PLACEHOLDERS.map((p, i) => <span key={p.token}>{i ? ', ' : ''}<code>{p.token}</code> {p.meaning}</span>)}.
                {' '}Text in <code>[ ]</code> shows only when its placeholder has a value, e.g. <code>Hi[ {'{name}'} ji],</code>
              </p>
              <label className="po-block-label">
                Template
                <textarea rows={12} value={draft} maxLength={LOGIN_MESSAGE_MAX} onChange={(e) => setDraft(e.target.value)} />
              </label>
              <p className="pl-hint">Preview for {name || phone}:</p>
              <pre className="share-login-preview">{loginMessage({ name, phone, pin }, draft)}</pre>
              {note && <p className="po-field-error" role="alert">{note}</p>}
            </div>
            <footer className="pl-foot">
              <button type="button" className="btn-ghost" onClick={() => setDraft(DEFAULT_LOGIN_MESSAGE)} disabled={saving}>Reset to default</button>
              <button type="button" className="btn-ghost" onClick={() => { setEditing(false); setNote(''); }} disabled={saving}>Cancel</button>
              <button type="button" className="btn" onClick={() => saveTemplate(draft)} disabled={saving || !draft.trim()}>{saving ? 'Saving…' : 'Save template'}</button>
            </footer>
          </> : <>
            <div className="pl-body">
              {loading ? <p className="pl-hint">Loading their PIN…</p> : <>
                {problem && <p className="po-field-error" role="alert">{problem} <a href={`/admin/customers/${customerId}`}>Open customer</a></p>}
                {note && <p className="pl-hint" role="status">{note}</p>}
                <label className="po-block-label">
                  Message (change it for this customer, or edit the template for everyone)
                  <textarea rows={11} value={text} onChange={(e) => { setText(e.target.value); setCopied(false); }} />
                </label>
              </>}
            </div>
            <footer className="pl-foot">
              <button type="button" className="btn-ghost" onClick={() => { setDraft(template); setNote(''); setEditing(true); }} disabled={loading}>Edit template</button>
              <button type="button" className="btn-ghost" onClick={copy} disabled={busy}>{copied ? 'Copied' : 'Copy'}</button>
              <a className={`btn${busy ? ' is-disabled' : ''}`} href={text ? buildWhatsAppUrl(phone, text) : undefined}
                target="_blank" rel="noopener noreferrer" aria-disabled={busy} onClick={() => setOpen(false)}>Open in WhatsApp</a>
            </footer>
          </>}
        </div>
      </div>,
      document.body
    )}
  </>;
}

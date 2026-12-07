'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

type Category = { id: number; num: number; name: string; slug: string | null };

/**
 * "+ Add category" from the admin order builder's Category list: makes a new
 * category with the typed name (same as Admin › Categories › Add), so an order
 * never has to wait for the catalogue. A name that already exists is picked
 * instead of being made twice.
 */
export default function AddCategoryDialog({ typed, existing, onClose, onAdded }: {
  typed: string;
  existing: Category[];
  onClose: () => void;
  /** The new (or matching) category, for the builder to add and pick. */
  onAdded: (category: Category, created: boolean) => void;
}) {
  const [name, setName] = useState(typed);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const clean = name.replace(/\s+/g, ' ').trim();
  const match = existing.find((c) => c.name.trim().toLowerCase() === clean.toLowerCase());

  async function create() {
    if (!clean) { setError('Type a name for the new category.'); return; }
    if (match) { onAdded(match, false); return; }
    setBusy(true); setError('');
    const res = await fetch('/api/categories', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: clean })
    }).catch(() => null);
    const data = await res?.json().catch(() => ({}));
    if (!res?.ok || !data?.id) { setBusy(false); setError(data?.error || 'Could not add the category. Please try again.'); return; }
    onAdded(data as Category, true);
  }

  return createPortal(
    <div className="pl-backdrop" onClick={onClose}>
      <div className="pl-dialog ao-dialog" role="dialog" aria-modal="true" aria-labelledby="ac-title" onClick={(e) => e.stopPropagation()}>
        <header className="pl-head">
          <h2 id="ac-title">Add a category</h2>
          <button type="button" className="pl-close" aria-label="Close" onClick={onClose}>×</button>
        </header>
        <form className="pl-body" onSubmit={(e) => { e.preventDefault(); create(); }}>
          <label className="po-block-label">
            Category name
            <input autoFocus value={name} maxLength={120} placeholder="e.g. Glass Beads" onChange={(e) => { setName(e.target.value); setError(''); }} />
          </label>
          {match
            ? <p className="pl-hint">“{match.name}” is already a category — it will be picked instead.</p>
            : <p className="pl-hint">Next you can add its shapes, sizes and colours here. Photos, pricing and the rest can be set later in Admin › Categories.</p>}
          {error && <p className="po-field-error" role="alert">{error}</p>}
          <button type="submit" className="btn" disabled={busy || !clean} style={{ marginTop: 8 }}>
            {busy ? 'Adding…' : match ? `Pick ${match.name}` : 'Add category'}
          </button>
        </form>
        <footer className="pl-foot">
          <span className="ao-foot-note">A new category is added to the catalogue for every buyer.</span>
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
        </footer>
      </div>
    </div>,
    document.body
  );
}

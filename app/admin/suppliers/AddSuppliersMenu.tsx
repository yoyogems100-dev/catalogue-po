'use client';

import { useEffect, useRef, useState } from 'react';
import SupplierCreateForm from './SupplierCreateForm';
import BulkImportButton from '@/components/admin/BulkImportButton';
import ImportSuppliersButton from '../tracking/ImportSuppliersButton';
import './add-suppliers-menu.css';

// One small "+ Suppliers" button with the three ways to add them, instead of
// a banner. Every route only adds: nobody already on file is changed or removed.
export default function AddSuppliersMenu({ categories, label = '+ Suppliers', stay = false, demo = false, hint }: {
  categories: { id: number; name: string; slug?: string | null }[];
  label?: string;
  /** Stay on this page after adding one by hand. */
  stay?: boolean;
  /** Local preview: anything that would write to the live database is switched off. */
  demo?: boolean;
  /** Small note under the menu items, e.g. "Not synced with Tally yet". */
  hint?: string;
}) {
  const [open, setOpen] = useState(false);
  const [toLeft, setToLeft] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      const t = e.target as Node;
      // Dialogs opened from the menu live inside it, so clicks there don't close it.
      if (box.current && !box.current.contains(t) && !document.querySelector('dialog[open]')) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('dialog[open]')) setOpen(false); };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc); };
  }, [open]);

  return (
    <div className="sup-menu" ref={box}>
      <button type="button" className="btn-ghost sup-menu-btn" aria-expanded={open} aria-haspopup="true" onClick={() => {
        // Open toward whichever side has room, so it never runs off a phone screen.
        const r = box.current?.getBoundingClientRect();
        setToLeft(Boolean(r && r.right < 290));
        setOpen((o) => !o);
      }}>
        {label} <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <div className={`sup-menu-pop${toLeft ? ' left' : ''}`} role="menu">
          {demo ? (
            <>
              <button type="button" className="sup-menu-item" disabled>Add manually<small>Off in this preview</small></button>
              <ImportSuppliersButton label="Import from Tally" className="sup-menu-item" sub="Check what would be added" />
              <button type="button" className="sup-menu-item" disabled>Import from Excel<small>Off in this preview</small></button>
            </>
          ) : (
            <>
              <SupplierCreateForm categories={categories} triggerLabel="Add manually" triggerClassName="sup-menu-item" stay={stay} onDone={() => setOpen(false)} />
              <ImportSuppliersButton label="Import from Tally" className="sup-menu-item" sub="China, India & Sundry Creditors" />
              <BulkImportButton entity="suppliers" label="Import from Excel" className="sup-menu-item" />
            </>
          )}
          <p className="sup-menu-note">{hint ? `${hint} · ` : ''}Only adds — suppliers already on your list are skipped.</p>
        </div>
      )}
    </div>
  );
}

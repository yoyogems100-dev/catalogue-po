'use client';

import { useEffect, useRef, useState } from 'react';
import { isFiltered, lineFilterChoices, NO_LINE_FILTER, type FilterLine, type LineFilter } from '@/lib/line-filter';
import { isLineStatus, LINE_STATUS_LABEL } from '@/lib/line-fulfilment';

type Choice<V> = { value: V; label: string; count: number };

/**
 * One filter as a tick list: pick several values (e.g. three colours). Nothing
 * ticked means all. Changes apply as you tick, so the lines below follow.
 */
function PickList<V extends string | number>({ title, choices, picked, onChange }: { title: string; choices: Choice<V>[]; picked: V[]; onChange: (next: V[]) => void }) {
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | TouchEvent) => { if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('touchstart', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('touchstart', close); document.removeEventListener('keydown', esc); };
  }, [open]);
  const toggle = (v: V) => onChange(picked.includes(v) ? picked.filter((x) => x !== v) : [...picked, v]);
  const names = choices.filter((c) => picked.includes(c.value)).map((c) => c.label);
  const summary = !picked.length ? 'All' : picked.length === 1 ? names[0] || '1 chosen' : `${picked.length} chosen`;
  return (
    <div ref={boxRef} className={`line-filter-pick${picked.length ? ' is-set' : ''}`}>
      <span>{title}</span>
      <button type="button" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span>{summary}</span><span aria-hidden="true">▾</span>
      </button>
      {open && (
        <div className="line-filter-menu" role="listbox" aria-multiselectable="true" aria-label={title}>
          {choices.map((c) => (
            <label key={String(c.value)} role="option" aria-selected={picked.includes(c.value)}>
              <input type="checkbox" checked={picked.includes(c.value)} onChange={() => toggle(c.value)} />
              <span>{c.label}</span><small>{c.count}</small>
            </label>
          ))}
          <div className="line-filter-menu-foot">
            <button type="button" className="link-button" onClick={() => onChange(choices.map((c) => c.value))}>Tick all</button>
            {picked.length > 0 && <button type="button" className="link-button" onClick={() => onChange([])}>Clear</button>}
            <button type="button" className="btn" onClick={() => setOpen(false)}>Done</button>
          </div>
        </div>
      )}
    </div>
  );
}

// Filters for an order's lines (category, shape, size, colour, supplier).
// Each list shows only what is in this order, with how many lines have it,
// and hides itself when every line is the same. Several values can be ticked
// in each. Used with the supplier picker and "Update lines", which apply to
// just the lines left showing.
export default function LineFilterBar({
  lines,
  filter,
  onChange,
  supplierName,
  matchCount
}: {
  lines: FilterLine[];
  filter: LineFilter;
  onChange: (next: LineFilter) => void;
  supplierName: (id: number) => string;
  matchCount: number;
}) {
  if (lines.length < 2) return null;
  const c = lineFilterChoices(lines, filter);
  const set = (patch: Partial<LineFilter>) => onChange({ ...filter, ...patch });
  const show = (n: number, key: keyof LineFilter) => n > 1 || filter[key].length > 0;
  const supplierChoices: Choice<number | 'none'>[] = [
    ...(c.noSupplier > 0 || filter.supplier.includes('none') ? [{ value: 'none' as const, label: 'Not assigned', count: c.noSupplier }] : []),
    ...c.supplier.map((s) => ({ ...s, label: supplierName(s.value) })).sort((a, b) => a.label.localeCompare(b.label))
  ];
  const active = isFiltered(filter);
  const statusChoices = c.status.map((s) => ({ ...s, label: isLineStatus(s.value) ? LINE_STATUS_LABEL[s.value] : s.value }));
  const anyList = show(statusChoices.length, 'status') || show(c.flag.length, 'flag') || show(c.category.length, 'category') || show(c.shape.length, 'shape') || show(c.size.length, 'size') || show(c.color.length, 'color') || show(supplierChoices.length, 'supplier');
  if (!anyList) return null;

  return (
    <div className="line-filter" role="group" aria-label="Filter lines">
      <span className="line-filter-title">Filter lines <small>— tick one or more in each list</small></span>
      {show(statusChoices.length, 'status') && <PickList title="Line status" choices={statusChoices} picked={filter.status} onChange={(status) => set({ status })} />}
      {show(c.flag.length, 'flag') && <PickList title="Flag" choices={c.flag} picked={filter.flag} onChange={(flag) => set({ flag })} />}
      {show(supplierChoices.length, 'supplier') && <PickList title="Supplier" choices={supplierChoices} picked={filter.supplier} onChange={(supplier) => set({ supplier })} />}
      {show(c.category.length, 'category') && <PickList title="Category" choices={c.category} picked={filter.category} onChange={(category) => set({ category })} />}
      {show(c.shape.length, 'shape') && <PickList title="Shape" choices={c.shape} picked={filter.shape} onChange={(shape) => set({ shape })} />}
      {show(c.size.length, 'size') && <PickList title="Size" choices={c.size.map((o) => ({ ...o, label: `${o.label} mm` }))} picked={filter.size} onChange={(size) => set({ size })} />}
      {show(c.color.length, 'color') && <PickList title="Colour" choices={c.color} picked={filter.color} onChange={(color) => set({ color })} />}
      {active && (
        <p className="line-filter-summary" aria-live="polite">
          <strong>{matchCount}</strong> of {lines.length} lines match
          <button type="button" className="link-button" onClick={() => onChange(NO_LINE_FILTER)}>Clear filters</button>
        </p>
      )}
    </div>
  );
}

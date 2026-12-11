'use client';

import { isFiltered, lineFilterChoices, NO_LINE_FILTER, type FilterLine, type LineFilter } from '@/lib/line-filter';

// Filters for an order's lines (category, shape, size, colour, supplier).
// Each list shows only what is in this order, with how many lines have it,
// and hides itself when every line is the same. Used with a supplier picker
// that applies to just the lines left showing.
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
  const num = (v: string) => (v === 'all' ? 'all' : Number(v));
  const show = (n: number, key: keyof LineFilter) => n > 1 || filter[key] !== 'all';
  const supplierChoices = c.supplier.map((s) => ({ ...s, label: supplierName(s.value) })).sort((a, b) => a.label.localeCompare(b.label));
  const supplierKinds = supplierChoices.length + (c.noSupplier ? 1 : 0);
  const active = isFiltered(filter);
  const anyList = show(c.category.length, 'category') || show(c.shape.length, 'shape') || show(c.size.length, 'size') || show(c.color.length, 'color') || show(supplierKinds, 'supplier');
  if (!anyList) return null;

  return (
    <div className="line-filter" role="group" aria-label="Filter lines">
      <span className="line-filter-title">Filter lines</span>
      {show(c.category.length, 'category') && (
        <label className={filter.category !== 'all' ? 'is-set' : undefined}>
          <span>Category</span>
          <select value={filter.category} onChange={(e) => set({ category: num(e.target.value) })}>
            <option value="all">All</option>
            {c.category.map((o) => <option key={o.value} value={o.value}>{o.label} ({o.count})</option>)}
          </select>
        </label>
      )}
      {show(c.shape.length, 'shape') && (
        <label className={filter.shape !== 'all' ? 'is-set' : undefined}>
          <span>Shape</span>
          <select value={filter.shape} onChange={(e) => set({ shape: num(e.target.value) })}>
            <option value="all">All</option>
            {c.shape.map((o) => <option key={o.value} value={o.value}>{o.label} ({o.count})</option>)}
          </select>
        </label>
      )}
      {show(c.size.length, 'size') && (
        <label className={filter.size !== 'all' ? 'is-set' : undefined}>
          <span>Size</span>
          <select value={filter.size} onChange={(e) => set({ size: e.target.value })}>
            <option value="all">All</option>
            {c.size.map((o) => <option key={o.value} value={o.value}>{o.label} mm ({o.count})</option>)}
          </select>
        </label>
      )}
      {show(c.color.length, 'color') && (
        <label className={filter.color !== 'all' ? 'is-set' : undefined}>
          <span>Colour</span>
          <select value={filter.color} onChange={(e) => set({ color: num(e.target.value) })}>
            <option value="all">All</option>
            {c.color.map((o) => <option key={o.value} value={o.value}>{o.label} ({o.count})</option>)}
          </select>
        </label>
      )}
      {show(supplierKinds, 'supplier') && (
        <label className={filter.supplier !== 'all' ? 'is-set' : undefined}>
          <span>Supplier</span>
          <select value={filter.supplier} onChange={(e) => set({ supplier: e.target.value === 'all' || e.target.value === 'none' ? e.target.value : Number(e.target.value) })}>
            <option value="all">All</option>
            {(c.noSupplier > 0 || filter.supplier === 'none') && <option value="none">Not assigned ({c.noSupplier})</option>}
            {supplierChoices.map((o) => <option key={o.value} value={o.value}>{o.label} ({o.count})</option>)}
          </select>
        </label>
      )}
      {active && (
        <p className="line-filter-summary" aria-live="polite">
          <strong>{matchCount}</strong> of {lines.length} lines match
          <button type="button" className="link-button" onClick={() => onChange(NO_LINE_FILTER)}>Clear filters</button>
        </p>
      )}
    </div>
  );
}

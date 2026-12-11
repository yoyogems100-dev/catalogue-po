// Narrowing an order's lines by category, shape, size, colour or supplier, so
// a supplier can be set on just the matching lines. Pure -- shared by the
// admin order page, the new-order builder and the tests.

export type FilterLine = {
  categoryId: number;
  categoryName: string;
  shapeId: number | null;
  shapeName: string;
  sizeMm: string;
  colorId: number | null;
  colorName: string;
  supplierId: number | null;
};

/** 'none' on supplier means lines with no supplier yet. */
export type LineFilter = {
  category: number | 'all';
  shape: number | 'all';
  size: string | 'all';
  color: number | 'all';
  supplier: number | 'none' | 'all';
};

export type FilterKey = keyof LineFilter;

export const NO_LINE_FILTER: LineFilter = { category: 'all', shape: 'all', size: 'all', color: 'all', supplier: 'all' };

export function isFiltered(f: LineFilter): boolean {
  return f.category !== 'all' || f.shape !== 'all' || f.size !== 'all' || f.color !== 'all' || f.supplier !== 'all';
}

function keep(line: FilterLine, f: LineFilter, skip?: FilterKey): boolean {
  if (skip !== 'category' && f.category !== 'all' && line.categoryId !== f.category) return false;
  if (skip !== 'shape' && f.shape !== 'all' && line.shapeId !== f.shape) return false;
  if (skip !== 'size' && f.size !== 'all' && line.sizeMm !== f.size) return false;
  if (skip !== 'color' && f.color !== 'all' && line.colorId !== f.color) return false;
  if (skip !== 'supplier' && f.supplier !== 'all') {
    if (f.supplier === 'none' ? !!line.supplierId : line.supplierId !== f.supplier) return false;
  }
  return true;
}

export function matchesLineFilter(line: FilterLine, f: LineFilter): boolean {
  return keep(line, f);
}

function sizeOrder(a: string, b: string) {
  const na = parseFloat(a), nb = parseFloat(b);
  if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
  return a.localeCompare(b, undefined, { numeric: true });
}

export type FilterChoices = {
  category: { value: number; label: string; count: number }[];
  shape: { value: number; label: string; count: number }[];
  size: { value: string; label: string; count: number }[];
  color: { value: number; label: string; count: number }[];
  /** Supplier ids on the lines (names come from the caller), plus how many lines have none. */
  supplier: { value: number; count: number }[];
  noSupplier: number;
};

// Each list holds only values found in lines that pass the *other* filters,
// so a pick never leads to an empty list. The value already chosen always
// stays in its own list, so it can be seen and changed back.
export function lineFilterChoices(lines: FilterLine[], f: LineFilter): FilterChoices {
  const tally = <V,>(key: FilterKey, value: (l: FilterLine) => V | null | undefined, label: (l: FilterLine) => string) => {
    const map = new Map<V, { value: V; label: string; count: number }>();
    for (const l of lines) {
      if (!keep(l, f, key)) continue;
      const v = value(l);
      if (v === null || v === undefined || v === '') continue;
      const cur = map.get(v);
      if (cur) cur.count++;
      else map.set(v, { value: v, label: label(l), count: 1 });
    }
    return [...map.values()];
  };
  const byLabel = <T extends { label: string }>(list: T[]) => list.sort((a, b) => a.label.localeCompare(b.label));
  const supplierLines = lines.filter((l) => keep(l, f, 'supplier'));
  const supplierCounts = new Map<number, number>();
  for (const l of supplierLines) if (l.supplierId) supplierCounts.set(l.supplierId, (supplierCounts.get(l.supplierId) || 0) + 1);
  return {
    category: byLabel(tally('category', (l) => l.categoryId, (l) => l.categoryName)),
    shape: byLabel(tally('shape', (l) => l.shapeId, (l) => l.shapeName)),
    size: tally('size', (l) => l.sizeMm, (l) => l.sizeMm).sort((a, b) => sizeOrder(a.value, b.value)),
    color: byLabel(tally('color', (l) => l.colorId, (l) => l.colorName)),
    supplier: [...supplierCounts.entries()].map(([value, count]) => ({ value, count })),
    noSupplier: supplierLines.filter((l) => !l.supplierId).length
  };
}

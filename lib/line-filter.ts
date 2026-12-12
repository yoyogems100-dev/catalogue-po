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
  /** The line's own status, when the order page knows it. */
  lineStatus?: string | null;
  needsCheck?: boolean;
};

/**
 * Each list holds the values picked (several allowed); an empty list means
 * "all". 'none' among suppliers means lines with no supplier yet.
 */
export type LineFilter = {
  category: number[];
  shape: number[];
  size: string[];
  color: number[];
  supplier: (number | 'none')[];
  status: string[];
  flag: ('flagged' | 'unflagged')[];
};

export type FilterKey = keyof LineFilter;

export const NO_LINE_FILTER: LineFilter = { category: [], shape: [], size: [], color: [], supplier: [], status: [], flag: [] };

export function isFiltered(f: LineFilter): boolean {
  return f.category.length > 0 || f.shape.length > 0 || f.size.length > 0 || f.color.length > 0 || f.supplier.length > 0 || f.status.length > 0 || f.flag.length > 0;
}

function keep(line: FilterLine, f: LineFilter, skip?: FilterKey): boolean {
  if (skip !== 'category' && f.category.length && !f.category.includes(line.categoryId)) return false;
  if (skip !== 'shape' && f.shape.length && !(line.shapeId !== null && f.shape.includes(line.shapeId))) return false;
  if (skip !== 'size' && f.size.length && !f.size.includes(line.sizeMm)) return false;
  if (skip !== 'color' && f.color.length && !(line.colorId !== null && f.color.includes(line.colorId))) return false;
  if (skip !== 'supplier' && f.supplier.length) {
    if (!(line.supplierId ? f.supplier.includes(line.supplierId) : f.supplier.includes('none'))) return false;
  }
  if (skip !== 'status' && f.status.length && !f.status.includes(line.lineStatus || 'placed')) return false;
  if (skip !== 'flag' && f.flag.length && !f.flag.includes(line.needsCheck ? 'flagged' : 'unflagged')) return false;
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
  /** Line status values present (only when lines carry a status). */
  status: { value: string; count: number }[];
  flag: { value: 'flagged' | 'unflagged'; label: string; count: number }[];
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
    noSupplier: supplierLines.filter((l) => !l.supplierId).length,
    status: (() => {
      const order = ['placed', 'dispatched', 'sent'];
      const counts = new Map<string, number>();
      for (const l of lines) if (l.lineStatus !== undefined && l.lineStatus !== null && keep(l, f, 'status')) counts.set(l.lineStatus, (counts.get(l.lineStatus) || 0) + 1);
      return [...counts.entries()].map(([value, count]) => ({ value, count })).sort((a, b) => order.indexOf(a.value) - order.indexOf(b.value));
    })(),
    flag: (() => {
      const on = lines.filter((l) => l.needsCheck !== undefined && keep(l, f, 'flag'));
      const flagged = on.filter((l) => l.needsCheck).length;
      return [
        ...(flagged ? [{ value: 'flagged' as const, label: '🚩 Flagged', count: flagged }] : []),
        ...(on.length - flagged ? [{ value: 'unflagged' as const, label: 'Not flagged', count: on.length - flagged }] : [])
      ];
    })()
  };
}

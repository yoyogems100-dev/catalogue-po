import { sameSizeKey } from './size-label';

/**
 * "Change ticked lines" in the admin order editor: one shape, size, colour or
 * quantity put on many lines at once. Pure, so the order page and the tests
 * share it. Nothing here saves: the order page stages the result in its edit
 * state and "Save changes" saves it like any hand edit.
 */
export type BulkOptions = {
  shapes: { id: number; name: string }[];
  colors: { id: number; name: string; hex: string | null }[];
  sizes: { id: number; shapeId: number; sizeMm: string }[];
};

export type BulkTarget = {
  id: number;
  /** The line's category as it stands, a move while editing included. */
  categoryId: number;
  shapeId: number | null;
  sizeId: number | null;
  colorId: number | null;
  /** Strip/drill composers keep their own shape, size and colour. */
  fixedPick: boolean;
  /** Moissanite: one fixed colour. */
  fixedColor: boolean;
  /** Strips and carat lines: quantity isn't plain pieces. */
  fixedQty: boolean;
};

export type BulkChange = { qty?: number; shapeId?: number; sizeMm?: string; colorId?: number };

const sizeOrder = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true });

/**
 * What the panel offers. Shapes and colours: only those every changeable line's
 * category has, so a pick fits all of them. Sizes: those at least one line can
 * take (with the chosen shape, or else its own shape); lines without it are
 * skipped and named.
 */
export function bulkChoices(targets: BulkTarget[], optionsFor: (categoryId: number) => BulkOptions | undefined, shapeId?: number) {
  const pickable = targets.filter((t) => !t.fixedPick);
  const cats = [...new Set(pickable.map((t) => t.categoryId))];
  const opts = cats.map((c) => optionsFor(c));
  const loading = opts.some((o) => !o);
  const ready = opts.filter(Boolean) as BulkOptions[];
  const intersect = <T extends { id: number }>(lists: T[][]) =>
    lists.length ? lists[0].filter((x) => lists.every((l) => l.some((y) => y.id === x.id))) : [];
  const shapes = intersect(ready.map((o) => o.shapes));
  const colorCats = [...new Set(pickable.filter((t) => !t.fixedColor).map((t) => t.categoryId))];
  const colors = intersect(colorCats.map((c) => optionsFor(c)?.colors || []));
  const seen = new Map<string, string>();
  for (const t of pickable) {
    const o = optionsFor(t.categoryId);
    const shape = shapeId ?? t.shapeId;
    if (!o || !shape) continue;
    for (const s of o.sizes) if (s.shapeId === shape && !seen.has(sameSizeKey(s.sizeMm))) seen.set(sameSizeKey(s.sizeMm), s.sizeMm);
  }
  const sizes = [...seen.values()].sort(sizeOrder);
  return { shapes, colors, sizes, loading, pickableCount: pickable.length, mixedCategories: cats.length > 1 };
}

export type BulkLineResult = { id: number; qty?: number; shapeId?: number; sizeId?: number | null; colorId?: number; skipped: string[] };

/**
 * Each line's new values. A new shape keeps the line's size where that shape
 * has the same size; else the size is cleared (null) for the team to choose,
 * which the save step then asks for.
 */
export function applyBulkChange(
  targets: BulkTarget[],
  change: BulkChange,
  optionsFor: (categoryId: number) => BulkOptions | undefined,
  currentSizeMm: (sizeId: number | null, categoryId: number) => string | null
): BulkLineResult[] {
  return targets.map((t) => {
    const out: BulkLineResult = { id: t.id, skipped: [] };
    if (change.qty !== undefined) {
      if (t.fixedQty) out.skipped.push('quantity (strips/carats)'); else out.qty = change.qty;
    }
    const wantsPick = change.shapeId !== undefined || change.sizeMm !== undefined || change.colorId !== undefined;
    if (!wantsPick) return out;
    if (t.fixedPick) { out.skipped.push('shape, size and colour (special line)'); return out; }
    const o = optionsFor(t.categoryId);
    if (!o) { out.skipped.push('shape, size and colour (still loading)'); return out; }
    let shape = t.shapeId;
    if (change.shapeId !== undefined) {
      if (o.shapes.some((s) => s.id === change.shapeId)) { shape = change.shapeId; out.shapeId = shape; }
      else out.skipped.push('shape');
    }
    const sizeWanted = change.sizeMm ?? (out.shapeId !== undefined ? currentSizeMm(t.sizeId, t.categoryId) : null);
    if (sizeWanted && shape) {
      const hit = o.sizes.find((s) => s.shapeId === shape && sameSizeKey(s.sizeMm) === sameSizeKey(sizeWanted));
      if (hit) { if (hit.id !== t.sizeId || out.shapeId !== undefined) out.sizeId = hit.id; }
      else if (change.sizeMm !== undefined) out.skipped.push(`size ${change.sizeMm}`);
      else out.sizeId = null;
    } else if (out.shapeId !== undefined) out.sizeId = null;
    if (change.colorId !== undefined) {
      if (t.fixedColor) out.skipped.push('colour (fixed)');
      else if (o.colors.some((c) => c.id === change.colorId)) out.colorId = change.colorId;
      else out.skipped.push('colour');
    }
    return out;
  });
}

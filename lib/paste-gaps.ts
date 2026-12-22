// What a pasted list asks for that its stone doesn't list yet, so the team can
// add it to the category from the paste check (owner, 2026-12-22: Cushion
// Elongated 8x12 on a 7A list, which 7A didn't carry). Only ever adds links.
import type { CatalogueMap, MapSize } from './catalogue-map';
import { offersAllShapeSizes } from './link-order-sizes';
import type { PasteResolved, PasteRow } from './paste-order';
import { resolveSizes, sortSizes } from './quick-order';
import { sizeFitsShape } from './shape-size-fit';
import { sameSizeKey, shapeSizeLabel, sizeDims, sizeGeometry } from './size-label';

export type PasteGap =
  | { key: string; categoryId: number; kind: 'size'; shapeId: number; sizeMm: string; newShape: boolean; label: string }
  | { key: string; categoryId: number; kind: 'shape'; shapeId: number; label: string }
  | { key: string; categoryId: number; kind: 'color'; colorId: number; label: string };

/** The size as the catalogue would write it: "9" under Asscher is 9x9, "10x10" under Round is 10. */
function catalogueSize(shapeName: string, text: string): string | null {
  const dims = sizeDims(text);
  // No stone is 50 mm or more: "110" is 1.10 mm in shorthand, too unsure to create.
  if (!dims || dims.length > 3 || dims.some((d) => d <= 0 || d >= 50)) return null;
  const even = dims.every((d) => d === dims[0]);
  const geometry = sizeGeometry(shapeName);
  if (even && geometry === 'round') return String(dims[0]);
  if (dims.length === 1) return geometry === 'square' ? `${dims[0]}x${dims[0]}` : geometry === 'round' ? String(dims[0]) : null;
  return sizeFitsShape(shapeName, text) ? dims.join('x') : null;
}

export function pasteGaps(rows: PasteRow[], resolved: PasteResolved[], map: CatalogueMap): PasteGap[] {
  const out = new Map<string, PasteGap>();
  rows.forEach((row, i) => {
    const r = resolved[i];
    const cat = map.categories.find((c) => c.id === r?.categoryId);
    if (!cat || r.ownPage || !offersAllShapeSizes(cat.id)) return;
    const h = row.hints;
    if (r.missing.includes('colour') && h.colorIds.length && !h.colorIds.some((id) => cat.colorIds.includes(id))) {
      // One name kept as several colours: the one most stones carry.
      const uses = (id: number) => map.categories.filter((c) => c.colorIds.includes(id)).length;
      const names = new Set(h.colorIds.map((id) => map.colors.find((c) => c.id === id)?.name.trim().toLowerCase()));
      const colorId = [...h.colorIds].sort((a, b) => uses(b) - uses(a))[0];
      const label = map.colors.find((c) => c.id === colorId)?.name;
      if (names.size === 1 && label) out.set(`${cat.id}:c${colorId}`, { key: `${cat.id}:c${colorId}`, categoryId: cat.id, kind: 'color', colorId, label });
    }
    const shapeId = r.shapeId ?? (h.shapeIds.length === 1 ? h.shapeIds[0] : null);
    const shape = map.shapes.find((s) => s.id === shapeId);
    if (!shape || r.sizeId) return;
    const newShape = !cat.shapeIds.includes(shape.id);
    const sizeMm = h.sizeText ? catalogueSize(shape.name, h.sizeText) : null;
    if (sizeMm) {
      const linked = sortSizes(map.sizes.filter((s) => s.shapeId === shape.id && cat.sizeIds.includes(s.id)).map((s) => ({ id: s.id, shape_id: s.shapeId, size_mm: s.sizeMm })));
      if (!newShape && 'sizes' in resolveSizes(linked, sizeMm)) return;
      const key = `${cat.id}:s${shape.id}:${sameSizeKey(sizeMm)}`;
      out.set(key, { key, categoryId: cat.id, kind: 'size', shapeId: shape.id, sizeMm, newShape, label: `${shape.name} ${sizeGeometry(shape.name) === 'other' ? sizeMm.replace(/x/g, ' x ') : shapeSizeLabel(shape.name, sizeMm)}` });
    } else if (newShape) out.set(`${cat.id}:s${shape.id}`, { key: `${cat.id}:s${shape.id}`, categoryId: cat.id, kind: 'shape', shapeId: shape.id, label: shape.name });
  });
  // Colours last: they start unticked.
  return [...out.values()].sort((a, b) => Number(a.kind === 'color') - Number(b.kind === 'color'));
}

/** What to send to /api/admin/categories/[id]/add-option for one gap. */
export const gapRequest = (g: PasteGap) =>
  g.kind === 'size' ? { kind: 'size', shapeId: g.shapeId, sizeMm: g.sizeMm } : { kind: g.kind, id: g.kind === 'color' ? g.colorId : g.shapeId };

/** The map once a gap has been added, so the list reads again without a reload. `id` is what the server linked. */
export function withGapAdded(map: CatalogueMap, g: PasteGap, id: number): CatalogueMap {
  const plus = (list: number[], x: number) => (list.includes(x) ? list : [...list, x]);
  const sizes: MapSize[] = g.kind === 'size' && !map.sizes.some((s) => s.id === id) ? [...map.sizes, { id, shapeId: g.shapeId, sizeMm: g.sizeMm }] : map.sizes;
  return {
    ...map, sizes,
    categories: map.categories.map((c) => (c.id !== g.categoryId ? c : {
      ...c,
      colorIds: g.kind === 'color' ? plus(c.colorIds, id) : c.colorIds,
      shapeIds: g.kind === 'color' ? c.shapeIds : plus(c.shapeIds, g.shapeId),
      sizeIds: g.kind === 'size' ? plus(c.sizeIds, id) : c.sizeIds,
    })),
  };
}

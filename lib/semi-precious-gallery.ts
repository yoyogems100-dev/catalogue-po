// The logic behind the Semi Precious Beads photo page (/semiprecious, public),
// kept apart from the React so it can be tested: which photo stands for each
// stone in a shape, what a set of filters leaves on screen, how it is grouped,
// and how the filters ride in the page address so a link reopens the same view.

export type GalleryShape = { id: number; name: string; sizes: string[]; icon: string | null };
/** A stone (material) and its pattern swatch, the admin's material photo. */
export type GalleryStone = { id: number; name: string; swatch: string | null };
/** thumb: a small copy for the grid (Supabase image resize); url: the full photo. */
export type GalleryPhoto = { id: number; url: string; thumb: string; shapeId: number; stoneId: number };

export type ViewMode = 'shape' | 'stone';
export type GalleryState = { stones: number[]; shape: number | null; view: ViewMode | null; q: string };
export const EMPTY_STATE: GalleryState = { stones: [], shape: null, view: null, q: '' };

/** One photo per stone in each shape (owner, 2026-12-16): the first one in the
 *  admin's photo order stands for that stone there. Input must already be in
 *  that order. */
export function onePerStoneAndShape<T extends { shapeId: number; stoneId: number }>(photos: T[]): T[] {
  const seen = new Set<string>();
  return photos.filter((p) => {
    const key = `${p.shapeId}:${p.stoneId}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export const sizeText = (sizes: string[]) => sizes.map((s) => `${s} mm`).join(', ');

export function stonesMatching(stones: GalleryStone[], q: string): GalleryStone[] {
  const t = q.trim().toLowerCase();
  if (!t) return stones;
  const words = t.split(/\s+/);
  return stones.filter((s) => words.every((w) => s.name.toLowerCase().includes(w)));
}

/** The stones the photos are narrowed to: the picked ones, or, with none
 *  picked, whatever the search matches. null = every stone. */
export function activeStoneIds(state: GalleryState, stones: GalleryStone[]): Set<number> | null {
  if (state.stones.length) return new Set(state.stones);
  if (state.q.trim()) return new Set(stonesMatching(stones, state.q).map((s) => s.id));
  return null;
}

export function photosForStones(photos: GalleryPhoto[], ids: Set<number> | null): GalleryPhoto[] {
  return ids ? photos.filter((p) => ids.has(p.stoneId)) : photos;
}

export function visiblePhotos(photos: GalleryPhoto[], state: GalleryState, stones: GalleryStone[]): GalleryPhoto[] {
  const byStone = photosForStones(photos, activeStoneIds(state, stones));
  return state.shape === null ? byStone : byStone.filter((p) => p.shapeId === state.shape);
}

/** Picked stones read best side by side (stone first); otherwise by shape.
 *  An explicit choice always wins. */
export function effectiveView(state: GalleryState): ViewMode {
  return state.view ?? (state.stones.length ? 'stone' : 'shape');
}

export type PhotoGroup = { kind: ViewMode; id: number; items: GalleryPhoto[] };

/** Groups in a fixed order: shapes in catalogue order; stones in the order
 *  they were picked, then catalogue order. Empty groups are left out. */
export function groupPhotos(photos: GalleryPhoto[], view: ViewMode, shapes: GalleryShape[], stones: GalleryStone[], picked: number[] = []): PhotoGroup[] {
  if (view === 'shape') {
    return shapes
      .map((s) => ({ kind: 'shape' as const, id: s.id, items: photos.filter((p) => p.shapeId === s.id) }))
      .filter((g) => g.items.length);
  }
  const shapeRank = new Map(shapes.map((s, i) => [s.id, i]));
  const order = [...picked, ...stones.map((s) => s.id).filter((id) => !picked.includes(id))];
  return order
    .map((id) => ({
      kind: 'stone' as const,
      id,
      items: photos.filter((p) => p.stoneId === id).sort((a, b) => (shapeRank.get(a.shapeId) ?? 0) - (shapeRank.get(b.shapeId) ?? 0))
    }))
    .filter((g) => g.items.length);
}

/** stone id -> how many shapes it comes in. */
export function shapeCountByStone(photos: GalleryPhoto[]): Map<number, number> {
  const m = new Map<number, number>();
  for (const p of photos) m.set(p.stoneId, (m.get(p.stoneId) || 0) + 1);
  return m;
}

// ---- The address: ?stones=311,312&shape=95&view=stone&q=agate ----

export function readState(search: string, stones: GalleryStone[], shapes: GalleryShape[]): GalleryState {
  const params = new URLSearchParams(search);
  const stoneIds = new Set(stones.map((s) => s.id));
  const picked = [...new Set((params.get('stones') || '').split(',').map((v) => Number(v)).filter((n) => stoneIds.has(n)))];
  const shapeId = Number(params.get('shape'));
  const view = params.get('view');
  return {
    stones: picked,
    shape: shapes.some((s) => s.id === shapeId) ? shapeId : null,
    view: view === 'shape' || view === 'stone' ? view : null,
    q: (params.get('q') || '').slice(0, 60)
  };
}

export function writeState(state: GalleryState): string {
  const params = new URLSearchParams();
  if (state.stones.length) params.set('stones', state.stones.join(','));
  if (state.shape !== null) params.set('shape', String(state.shape));
  if (state.view) params.set('view', state.view);
  if (state.q.trim()) params.set('q', state.q.trim());
  const s = params.toString();
  return s ? `?${s}` : '';
}

/** The WhatsApp text for a set of picked stones, or the page in general. */
export function enquiryText(picked: GalleryStone[]): string {
  return picked.length
    ? `Hi YOYO GEMS, from your Semi Precious Beads photos I am interested in: ${picked.map((s) => s.name).join(', ')}. Please share price and availability.`
    : 'Hi YOYO GEMS, I am looking at your Semi Precious Beads photos.';
}

export function photoEnquiryText(stone: string, shape: GalleryShape | undefined, photoId: number): string {
  const size = shape?.sizes.length ? ` ${sizeText(shape.sizes)}` : '';
  return `Hi YOYO GEMS, from your Semi Precious Beads photos: ${stone}, ${shape?.name ?? ''}${size} (photo ${photoId}). Please share price and availability.`;
}

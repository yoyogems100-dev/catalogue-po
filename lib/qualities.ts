// Which qualities (grades) a category's order form offers -- Ruby Corundum
// 5A / 7A, or A, AA, 3A, 4A, 5A, 7A for another stone -- edited per category
// in Admin > category (the Quality bar) and stored as one JSON map in
// settings, { categoryId: ["5A", "7A"] }, so a new category needs no
// migration. A category with no list has no Quality field. The chosen
// quality rides on the order line as order_specs { kind: 'grade', grade }.

export const QUALITIES_SETTING_KEY = 'category_qualities';
export const QUALITY_MAX_LENGTH = 12;
export const MAX_QUALITIES = 16;

/** Offered as one-tap chips in admin, with any quality already in use. */
export const SUGGESTED_QUALITIES = ['A', 'AA', '3A', '4A', '5A', '6A', '7A', '8A'];

export type CategoryQualities = Record<number, string[]>;

const RUBY_CORUNDUM_CATEGORY_ID = 2;
// Until the owner saves a list for a category, these apply (what the order
// form offered before qualities were editable).
const BUILT_IN: CategoryQualities = { [RUBY_CORUNDUM_CATEGORY_ID]: ['5A', '7A'] };

/** One category's list as saved: trimmed, each once, in the order given. */
export function normalizeQualities(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: string[] = [];
  for (const value of raw) {
    if (typeof value !== 'string') return undefined;
    const quality = value.replace(/\s+/g, ' ').trim();
    if (!quality) continue;
    if (quality.length > QUALITY_MAX_LENGTH) return undefined;
    if (!out.some((q) => q.toLowerCase() === quality.toLowerCase())) out.push(quality);
  }
  return out.length > MAX_QUALITIES ? undefined : out;
}

/** The saved map with the built-in lists for categories never saved. */
export function parseCategoryQualities(value: string | null | undefined): CategoryQualities {
  const out: CategoryQualities = { ...BUILT_IN };
  if (!value) return out;
  let raw: unknown;
  try { raw = JSON.parse(value); } catch { return out; }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [key, list] of Object.entries(raw as Record<string, unknown>)) {
    const id = Number(key);
    const qualities = normalizeQualities(list);
    if (Number.isSafeInteger(id) && id > 0 && qualities) out[id] = qualities;
  }
  return out;
}

export function qualitiesFor(all: CategoryQualities | null | undefined, categoryId: number): string[] {
  return (all ?? BUILT_IN)[categoryId] || [];
}

/** Suggestions first, then any other quality some category already uses. */
export function knownQualities(all: CategoryQualities): string[] {
  const out = [...SUGGESTED_QUALITIES];
  for (const list of Object.values(all)) for (const q of list) if (!out.some((o) => o.toLowerCase() === q.toLowerCase())) out.push(q);
  return out;
}

// A shape/cut can carry its own list that replaces its category's -- Nano's
// "Green OSP HW" offers 3A / AA while other Nano cuts have no Quality field.
// Stored as { categoryId: { shapeId: ["3A", "AA"] } }; the first quality is
// the one the order form starts on.
export const SHAPE_QUALITIES_SETTING_KEY = 'shape_qualities';

export type ShapeQualities = Record<number, Record<number, string[]>>;

export function parseShapeQualities(value: string | null | undefined): ShapeQualities {
  const out: ShapeQualities = {};
  if (!value) return out;
  let raw: unknown;
  try { raw = JSON.parse(value); } catch { return out; }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [catKey, byShape] of Object.entries(raw as Record<string, unknown>)) {
    const categoryId = Number(catKey);
    if (!Number.isSafeInteger(categoryId) || categoryId < 1 || !byShape || typeof byShape !== 'object' || Array.isArray(byShape)) continue;
    for (const [shapeKey, list] of Object.entries(byShape as Record<string, unknown>)) {
      const shapeId = Number(shapeKey);
      const qualities = normalizeQualities(list);
      if (Number.isSafeInteger(shapeId) && shapeId > 0 && qualities?.length) (out[categoryId] ||= {})[shapeId] = qualities;
    }
  }
  return out;
}

/** The qualities one order line can carry: its shape/cut's own list, else its category's. */
export function lineQualities(category: CategoryQualities | null | undefined, shapes: ShapeQualities | null | undefined, categoryId: number, shapeId: number): string[] {
  return shapes?.[categoryId]?.[shapeId] ?? qualitiesFor(category, categoryId);
}

/**
 * What the Quality field offers for the shapes/cuts picked so far: the picked
 * shapes' own lists when any has one, else the category's. `start` is the
 * quality to pre-select for a shape's own list (its first).
 */
export function pickQualities(category: CategoryQualities | null | undefined, shapes: ShapeQualities | null | undefined, categoryId: number, shapeIds: number[]): { grades: string[]; start: string } {
  const own: string[] = [];
  for (const id of shapeIds) for (const q of shapes?.[categoryId]?.[id] || []) if (!own.includes(q)) own.push(q);
  return own.length ? { grades: own, start: own[0] } : { grades: qualitiesFor(category, categoryId), start: '' };
}

// Types within a category (owner, 2026-12-12): Ruby Corundum is TSP, OSP,
// Chatam, Pota or Glass Filled; Nano is TSP or OSP. They used to be separate
// category cards; now the buyer picks one on the order form, starting on the
// first (the default). Stored like qualities, { categoryId: ["TSP", "OSP"] }
// in settings, edited on the category's admin workspace; the chosen type rides
// on the order line as order_specs.type.
export const TYPES_SETTING_KEY = 'category_types';
export const RUBY_TYPES = ['TSP', 'OSP', 'Chatam', 'Pota', 'Glass Filled'];
export const NANO_TYPES = ['TSP', 'OSP'];
const BUILT_IN_TYPES: CategoryQualities = { [RUBY_CORUNDUM_CATEGORY_ID]: RUBY_TYPES, 3: NANO_TYPES };

/** The saved map with the built-in lists for categories never saved. */
export function parseCategoryTypes(value: string | null | undefined): CategoryQualities {
  const out: CategoryQualities = { ...BUILT_IN_TYPES };
  if (!value) return out;
  let raw: unknown;
  try { raw = JSON.parse(value); } catch { return out; }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [key, list] of Object.entries(raw as Record<string, unknown>)) {
    const id = Number(key);
    const types = normalizeQualities(list);
    if (Number.isSafeInteger(id) && id > 0 && types) out[id] = types;
  }
  return out;
}

/** A category's types, default first; empty when it has none. */
export function typesFor(all: CategoryQualities | null | undefined, categoryId: number): string[] {
  return (all ?? BUILT_IN_TYPES)[categoryId] || [];
}

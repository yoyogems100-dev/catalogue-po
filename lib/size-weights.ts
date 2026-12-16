// Weight choices per size (Swiss HHW): a size can come in several lots, each
// with its own weight of 1000 pcs in grams, e.g. 1.20 mm in 6.3 / 7.56 / 8 /
// 8.45 gm (from Tally). Kept per category and size in
// category_shape_sizes.weight_options; the buyer picks one and it is saved on
// the line as order_specs {kind:'grade', weight}.

/** "4.200" -> "4.2", "8.00" -> "8"; null for anything that isn't a positive weight. */
export function normalWeight(value: unknown): string | null {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value.trim().replace(/\s*(gm|g|gms)$/i, '')) : NaN;
  if (!Number.isFinite(n) || n <= 0 || n > 100000) return null;
  return String(Number(n.toFixed(3)));
}

/** A clean, sorted, de-duplicated list of weights from whatever the database or a form gave. */
export function weightList(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  const out = [...new Set(values.map(normalWeight).filter((w): w is string => !!w))];
  return out.sort((a, b) => Number(a) - Number(b));
}

/** "8.45 gm / 1000 pcs" */
export function weightText(weight: string): string {
  return `${weight} gm / 1000 pcs`;
}

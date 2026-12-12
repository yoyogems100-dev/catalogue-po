/**
 * "Change by %" on the Pricing page: raise or lower whole price columns at
 * once (Crushed Ice A, B and C by 25%, say). Works on the cells as typed, so
 * nothing is stored until the admin saves. Empty cells ("–") stay empty.
 */
export type PriceRounding = 'exact' | 'whole';

/** One price changed by `percent` (25 = +25%, -10 = -10%). */
export function adjustPrice(price: number, percent: number, rounding: PriceRounding = 'exact'): number {
  const raw = price * (1 + percent / 100);
  const out = rounding === 'whole' ? Math.round(raw) : Math.round(raw * 100) / 100;
  return Math.max(0, out);
}

/** A percent the admin typed, or null when it isn't a usable number. */
export function parsePercent(text: string): number | null {
  const t = text.trim().replace(/%$/, '').trim();
  if (!/^[+-]?\d+(\.\d+)?$/.test(t)) return null;
  const n = Number(t);
  return n === 0 || n <= -100 || n > 1000 ? null : n;
}

/**
 * The typed grid with the chosen columns changed. `cells[row][column]` are
 * the strings in the inputs; anything that isn't a number is left alone.
 */
export function adjustColumns(cells: string[][], columns: Iterable<number>, percent: number, rounding: PriceRounding = 'exact'): string[][] {
  const pick = new Set(columns);
  return cells.map((row) => row.map((v, ci) => {
    if (!pick.has(ci) || v.trim() === '') return v;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? String(adjustPrice(n, percent, rounding)) : v;
  }));
}

/**
 * "Change by %" on the Pricing page and the download's "Round prices":
 * raise or lower whole price columns at once (Crushed Ice A, B and C by 25%,
 * say), and round prices for printing. Rounding always goes UP, never down
 * (owner's rule): 21.25 becomes 21.5 or 22, never 21.
 */
export type PriceRounding = 'exact' | 'half' | 'whole';

export const ROUNDING_OPTIONS: { value: PriceRounding; label: string }[] = [
  { value: 'whole', label: 'Up to ₹1 (21.25 → 22)' },
  { value: 'half', label: 'Up to ₹0.50 (21.25 → 21.5)' },
  { value: 'exact', label: 'As is, paise kept (21.25)' }
];

export function parseRounding(v: unknown): PriceRounding {
  return v === 'half' || v === 'whole' ? v : 'exact';
}

/** A price rounded up to the next ₹0.50 or ₹1 (a price already there stays). */
export function roundPriceUp(price: number, rounding: PriceRounding): number {
  const paise = Math.round(price * 100) / 100;
  if (rounding === 'exact') return paise;
  const step = rounding === 'half' ? 0.5 : 1;
  // The tiny allowance keeps 22.000000001 (float noise) at 22.
  return Math.ceil(paise / step - 1e-9) * step;
}

/** One price changed by `percent` (25 = +25%, -10 = -10%), then rounded up. */
export function adjustPrice(price: number, percent: number, rounding: PriceRounding = 'exact'): number {
  return Math.max(0, roundPriceUp(price * (1 + percent / 100), rounding));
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

/** A grid of prices (rows × columns, null = no price) rounded up. */
export function roundMatrixUp(prices: (number | null)[][], rounding: PriceRounding): (number | null)[][] {
  return prices.map((row) => row.map((p) => (p === null ? null : roundPriceUp(p, rounding))));
}

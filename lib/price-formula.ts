import { rmbToInr, roundUpPaise } from '@/lib/price-currency';
import { ROUNDING_OPTIONS, roundPriceUp, type PriceRounding } from '@/lib/price-adjust';

/**
 * How an RMB category's rupee price is worked out, when it isn't simply
 * RMB x the shared multiplier:
 *
 *   ((cost in RMB x rate) + carrying cost) + profit %
 *
 * Carrying cost goes by the stone's longest side in mm, always taking the
 * upper size: 3.5x4.5 pays the 5 mm cost. Anything under the first row pays
 * the first row's (3 mm pays the 4 mm cost); past the last row, the last row's. Saved per
 * category in settings.rmb_price_formulas, which buyers can't read.
 * recompute_rmb_prices() in the database follows the same rules.
 */
/** `whole` (only stored when on): selling prices round up to whole rupees. */
export type PriceFormula = { rate: number; profit: number; carrying: [number, number][]; whole?: true };

export const PRICE_FORMULAS_KEY = 'rmb_price_formulas';

const num = (v: unknown) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN);

/** A formula typed in admin or read from settings; a sentence when it's wrong. */
export function parseFormula(v: any): PriceFormula | { error: string } {
  const rate = num(v?.rate), profit = num(v?.profit);
  if (!(rate > 0 && rate < 1000)) return { error: 'Enter what ¥1 costs, e.g. 15.5.' };
  if (!(profit >= 0 && profit <= 1000)) return { error: 'Enter the profit as a percent, e.g. 20.' };
  const carrying: [number, number][] = [];
  for (const row of Array.isArray(v?.carrying) ? v.carrying : []) {
    const mm = num(row?.[0]), cost = num(row?.[1]);
    if (!(mm > 0 && mm <= 1000) || !(cost >= 0 && cost < 100000)) return { error: 'Each carrying cost needs a size in mm and a cost.' };
    if (carrying.some(([m]) => m === mm)) return { error: `${mm} mm is in the carrying cost table twice.` };
    carrying.push([mm, cost]);
  }
  if (carrying.length > 200) return { error: 'Keep the carrying cost table under 200 sizes.' };
  return { rate, profit, carrying: carrying.sort((a, b) => a[0] - b[0]), ...(v?.whole === true ? { whole: true as const } : {}) };
}

/** Every category's saved formula, from the settings value. */
export function parseFormulas(value: string | null | undefined): Record<number, PriceFormula> {
  const out: Record<number, PriceFormula> = {};
  try {
    for (const [id, raw] of Object.entries(JSON.parse(value || '{}') || {})) {
      const f = parseFormula(raw);
      if (Number(id) > 0 && !('error' in f)) out[Number(id)] = f;
    }
  } catch { /* unreadable: no formulas */ }
  return out;
}

/** "15x20" -> 20, "7x3x2" -> 7, "4.50" -> 4.5. */
export function longestSide(sizeMm: string): number {
  return Math.max(0, ...(sizeMm.match(/\d+(?:\.\d+)?/g) || []).map(Number));
}

export function carryingCost(sizeMm: string, carrying: [number, number][]): number {
  const mm = longestSide(sizeMm);
  if (!carrying.length || !mm) return 0;
  return (carrying.find(([row]) => row >= mm) || carrying[carrying.length - 1])[1];
}

/**
 * A customer's copy worked out afresh from the supplier RMB costs with its own
 * rate, profit and rounding, keyed "sizeId:groupId" like the cells on
 * Admin > Pricing. Prices with no RMB cost are left out.
 */
export function customerCells(
  prices: { shapeSizeId: number; groupId: number; priceRmb?: number | null }[],
  sizeOf: Map<number, string>, formula: PriceFormula, rounding: PriceRounding
): Record<string, string> {
  return Object.fromEntries(prices.filter((p) => p.priceRmb != null).map((p) => [
    `${p.shapeSizeId}:${p.groupId}`,
    String(roundPriceUp(rupeePrice(p.priceRmb!, sizeOf.get(p.shapeSizeId) || '', formula, 0), rounding))
  ]));
}

/** The rupee price, rounded up to 2 decimals (or whole rupees, if the formula says so); without a formula, RMB x multiplier. */
export function rupeePrice(rmb: number, sizeMm: string, formula: PriceFormula | null, multiplier: number): number {
  if (!formula) return rmbToInr(rmb, multiplier);
  const price = roundUpPaise((rmb * formula.rate + carryingCost(sizeMm, formula.carrying)) * (1 + formula.profit / 100));
  return formula.whole ? Math.ceil(price) : price;
}

/** What one stone costs in rupees, before any profit. */
export function landedCost(rmb: number, sizeMm: string, formula: PriceFormula | null, multiplier: number): number {
  return formula ? rmb * formula.rate + carryingCost(sizeMm, formula.carrying) : rmb * multiplier;
}

/** Rupees and percent a price makes over its cost; null when either is missing. */
export function profitOn(price: number, cost: number): { rupees: number; percent: number } | null {
  return price >= 0 && cost > 0 ? { rupees: price - cost, percent: (price / cost - 1) * 100 } : null;
}

export type ListProfit = { percent: number; rounding: PriceRounding | null; exact: boolean };

/**
 * The profit a set of prices was made with. Only prices are stored for a
 * customer, so look for the whole-number percent that gives those prices back
 * (`exact`; up to 1 in 10 may have been changed by hand). Failing that, the
 * overall profit: all prices together against all costs together.
 */
export function listProfit(pairs: { price: number; cost: number }[], usualPercent = 0): ListProfit | null {
  const priced = pairs.filter((p) => p.price > 0 && p.cost > 0);
  if (!priced.length) return null;
  const total = (k: 'price' | 'cost') => priced.reduce((sum, p) => sum + p[k], 0);
  const average = (total('price') / total('cost') - 1) * 100;

  let best: { percent: number; rounding: PriceRounding; hits: number } | null = null;
  // Rounding up only ever adds, so the percent used is near or below the average.
  const near: number[] = [];
  for (let p = Math.max(0, Math.floor(average) - 25); p <= Math.ceil(average) + 5; p++) near.push(p);
  // Small lists can fit several percents: the category's own wins, then round numbers.
  const rank = (p: number) => (p === usualPercent ? 0 : p % 10 === 0 ? 1 : p % 5 === 0 ? 2 : 3);
  near.sort((a, b) => rank(a) - rank(b) || Math.abs(a - average) - Math.abs(b - average));
  for (const { value: rounding } of ROUNDING_OPTIONS) {
    for (const percent of near) {
      const hits = priced.filter((p) => Math.abs(roundPriceUp(roundUpPaise(p.cost * (1 + percent / 100)), rounding) - p.price) < 0.005).length;
      if (!best || hits > best.hits) best = { percent, rounding, hits };
    }
  }
  if (best && best.hits >= priced.length * 0.9) return { percent: best.percent, rounding: best.rounding, exact: true };
  return { percent: Math.round(average * 10) / 10, rounding: null, exact: false };
}

/** The least any price in a list makes over its cost, as a whole percent (rounded down, so "50%+" is always true). */
export function lowestProfit(pairs: { price: number; cost: number }[]): number | null {
  const all = pairs.flatMap((p) => (p.price > 0 ? [profitOn(p.price, p.cost)?.percent ?? []].flat() : []));
  return all.length ? Math.floor(Math.min(...all) + 1e-6) : null;
}

/**
 * Price currency per category. Most categories are priced in rupees. A
 * category priced in RMB keeps the supplier's RMB price (shape_size_prices.
 * price_rmb) and its rupee price is RMB x the admin multiplier
 * (settings.rmb_inr_multiplier), kept in price_inr by recompute_rmb_prices()
 * so everything that reads rupee prices keeps working.
 */

export type PriceCurrency = 'INR' | 'RMB';

export const RMB_MULTIPLIER_KEY = 'rmb_inr_multiplier';
export const DEFAULT_RMB_MULTIPLIER = 16;

export const CURRENCY_SIGN: Record<PriceCurrency, string> = { INR: '₹', RMB: '¥' };

export function parseCurrency(v: unknown): PriceCurrency {
  return v === 'RMB' ? 'RMB' : 'INR';
}

/** "16", " 16.5 " -> number; anything not a positive number -> null. */
export function parseMultiplier(v: unknown): number | null {
  const n = typeof v === 'number' ? v : Number(String(v ?? '').trim());
  return Number.isFinite(n) && n > 0 && n < 1000 ? n : null;
}

/** RMB -> rupees, kept to 4 decimals (small stones cost fractions of a rupee). */
export function rmbToInr(rmb: number, multiplier: number): number {
  return Math.round(rmb * multiplier * 10000) / 10000;
}

/** Rupees -> RMB, for a category switched from rupee to RMB pricing. */
export function inrToRmb(inr: number, multiplier: number): number {
  return Math.round((inr / multiplier) * 10000) / 10000;
}

/**
 * A price for print: up to 2 decimals from 1 up, up to 4 below 1 (RMB and
 * rupee prices of small stones run to fractions), and 2 decimals throughout
 * when `paise` says the table has any fractional price, so columns line up.
 */
export function formatPrice(n: number, paise = false): string {
  const small = Math.abs(n) < 1 && !Number.isInteger(n);
  return n.toLocaleString('en-IN', {
    minimumFractionDigits: paise ? 2 : 0,
    maximumFractionDigits: small ? 4 : 2
  });
}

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

/** Rupee prices have at most 2 decimals, always rounded up: 0.8556 -> 0.86. */
export function roundUpPaise(inr: number): number {
  // Trimmed first, so 334.2 held as 334.20000000000005 doesn't gain a paisa.
  return Math.ceil(Number((inr * 100).toFixed(6))) / 100;
}

/** RMB -> rupees. */
export function rmbToInr(rmb: number, multiplier: number): number {
  return roundUpPaise(rmb * multiplier);
}

/** Rupees -> RMB, for a category switched from rupee to RMB pricing. */
export function inrToRmb(inr: number, multiplier: number): number {
  return Math.round((inr / multiplier) * 10000) / 10000;
}

/**
 * A price for print. Rupees: at most 2 decimals, rounded up. RMB is the
 * supplier's own cost, so below 1 it keeps up to 4 decimals. 2 decimals
 * throughout when `paise` says the table has any fractional price, so columns line up.
 */
export function formatPrice(n: number, paise = false, currency: PriceCurrency = 'INR'): string {
  const small = currency === 'RMB' && Math.abs(n) < 1 && !Number.isInteger(n);
  return (currency === 'INR' ? roundUpPaise(n) : n).toLocaleString('en-IN', {
    minimumFractionDigits: paise ? 2 : 0,
    maximumFractionDigits: small ? 4 : 2
  });
}

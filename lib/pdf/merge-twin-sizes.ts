import { normalizeSize } from '../price-filter';
import type { PriceListRow } from './PriceListPdfDocument';

/** "3.0" and "3x3" are one size. Every measurement counts: 3x2x1.25 is not 3x2x1.5. */
function sizeKey(sizeMm: string): string {
  const key = normalizeSize(sizeMm);
  return key.includes('x') ? key : `${key}x${key}`;
}

/** Of two spellings, the one that matches the rest of a sheet: "3x3" over "3.0", "1.50" over "1.5". */
function clearer(a: string, b: string): string {
  if (/x/i.test(a) !== /x/i.test(b)) return /x/i.test(a) ? a : b;
  return b.length > a.length ? b : a;
}

/**
 * One size saved under two spellings (1.5 and 1.50, 3.0 and 3x3: past orders
 * use both) prints as one row. Only when every price is the same: twins priced
 * differently both stay, so the difference is seen and never hidden.
 */
export function mergeTwinSizes(rows: PriceListRow[]): PriceListRow[] {
  const out: PriceListRow[] = [];
  const at = new Map<string, number>();
  for (const row of rows) {
    const prices = Object.entries(row.prices).filter(([, p]) => p !== null).sort(([a], [b]) => Number(a) - Number(b));
    const key = `${sizeKey(row.sizeMm)}|${JSON.stringify(prices)}`;
    const i = at.get(key);
    if (i === undefined) { at.set(key, out.length); out.push(row); }
    else out[i] = { ...out[i], sizeMm: clearer(out[i].sizeMm, row.sizeMm) };
  }
  return out;
}

import type { Bill } from './types';

export type Goods = { key: 'cz' | 'emerald'; label: string; description: string; hsn: string; unit: string; rate: string };

/** What the bills are usually made for. Emerald has no usual rate, so it starts blank. */
export const GOODS: Goods[] = [
  { key: 'cz', label: 'Cubic Zirconia', description: 'Cubic Zirconia & Synthetic Stones', hsn: '71049900', unit: 'GM', rate: '6' },
  { key: 'emerald', label: 'Emerald', description: 'Emerald Cut & Polished', hsn: '71039130', unit: 'CT', rate: '' }
];

/** The goods a description names. CZ wins, as "Cubic Zirconia Emerald Cut" is a CZ in emerald shape. */
export function goodsOf(description: string): Goods | null {
  const d = description.toLowerCase();
  if (/cubic\s+zirconia|synthetic|\bcz\b/.test(d)) return GOODS[0];
  return /^\s*emeralds?\b/.test(d) ? GOODS[1] : null;
}

type Line = { description: string; hsn: string; qty: string; rate: string; unit: string; disc: string };

/**
 * The line after its description changes. Moving to other goods brings their HSN code, and the unit and rate from this
 * customer's last bill for them (else the usual ones); the old quantity is dropped. Any other edit leaves the rest alone.
 */
export function withDescription(line: Line, description: string, bills: Bill[], partyId: number | null): Line {
  const goods = goodsOf(description);
  const next = { ...line, description };
  if (!goods || goods === goodsOf(line.description) || line.hsn.trim() === goods.hsn) return next;
  let last: { date: string; no: number; unit: string; rate: number } | null = null;
  if (partyId != null) for (const b of bills) {
    if (b.partyId !== partyId || b.cancelled) continue;
    const l = b.lines.find((x) => goodsOf(x.description) === goods);
    if (l && (!last || b.date > last.date || (b.date === last.date && b.invoiceNo > last.no))) last = { date: b.date, no: b.invoiceNo, unit: l.unit, rate: l.rate };
  }
  return { ...next, hsn: goods.hsn, qty: '', unit: last?.unit || goods.unit, rate: last ? String(last.rate) : goods.rate };
}

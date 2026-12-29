// GST bill maker (Admin > GST bills): the arithmetic of YOYO GEMS' tax
// invoices, as the owner's Excel bill book does it (one sheet per bill):
//   Amount     = Quantity x Rate (less Disc %), per line
//   Taxable    = sum of line amounts
//   IGST       = Taxable x rate            (buyer outside Rajasthan)
//   CGST, SGST = Taxable x rate/2 each     (buyer in Rajasthan, state code 08)
//   Rounded off brings the bill to a whole rupee.
// The owner usually starts from the bill amount ("make it 2,50,000") and the
// quantity -- or the rate -- is worked backwards to fit; `solveForTarget`.

export type TaxKind = 'igst' | 'cgst_sgst';

export type BillLine = {
  description: string;
  hsn: string;
  qty: number;
  rate: number;
  unit: string;
  /** Discount, per cent. 0 for none. */
  disc: number;
};

export type BillTotals = {
  lineAmounts: number[];
  totalQty: number;
  taxable: number;
  /** IGST, or CGST and SGST (each half the rate). */
  igst: number;
  cgst: number;
  sgst: number;
  tax: number;
  roundOff: number;
  total: number;
};

/** Our own state: Rajasthan. */
export const HOME_STATE_CODE = '08';

/** Rounds to `d` decimals the way a person expects (1.005 -> 1.01), not binary-float style. */
export function roundTo(n: number, d = 2): number {
  if (!Number.isFinite(n)) return 0;
  const f = 10 ** d;
  return Math.round(Number((Math.abs(n) * f).toFixed(6))) / f * Math.sign(n) || 0;
}
export const round2 = (n: number) => roundTo(n, 2);

export function lineAmount(l: Pick<BillLine, 'qty' | 'rate' | 'disc'>): number {
  return round2((Number(l.qty) || 0) * (Number(l.rate) || 0) * (1 - (Number(l.disc) || 0) / 100));
}

/**
 * The bill's figures. `roundOff` left out (or null) rounds to the nearest
 * rupee; a number keeps that round-off as typed (older Excel bills were
 * rounded by hand, sometimes by more than 50 paise).
 */
export function billTotals(lines: Pick<BillLine, 'qty' | 'rate' | 'disc'>[], taxRate: number, kind: TaxKind, roundOff?: number | null): BillTotals {
  const lineAmounts = lines.map(lineAmount);
  const taxable = round2(lineAmounts.reduce((a, b) => a + b, 0));
  const totalQty = roundTo(lines.reduce((a, l) => a + (Number(l.qty) || 0), 0), 4);
  let igst = 0, cgst = 0, sgst = 0;
  if (kind === 'igst') igst = round2(taxable * taxRate / 100);
  else { cgst = round2(taxable * taxRate / 200); sgst = cgst; }
  const tax = round2(igst + cgst + sgst);
  const exact = round2(taxable + tax);
  if (roundOff != null && Number.isFinite(roundOff)) {
    return { lineAmounts, totalQty, taxable, igst, cgst, sgst, tax, roundOff: round2(roundOff), total: round2(exact + roundOff) };
  }
  const total = Math.round(exact);
  return { lineAmounts, totalQty, taxable, igst, cgst, sgst, tax, roundOff: round2(total - exact), total };
}

/** Decimal places of a typed number: 5166.3 -> 1, 16.5301 -> 4. */
export function decimalsOf(n: number): number {
  if (!Number.isFinite(n)) return 0;
  const s = String(n);
  if (s.includes('e')) return 6;
  const i = s.indexOf('.');
  return i < 0 ? 0 : s.length - i - 1;
}

/** Units counted in whole pieces: their quantity has no decimals. */
export function isPieceUnit(unit: string): boolean {
  return /^(pcs?|pieces?|nos?|no\.?|pkt|packets?)$/i.test(unit.trim());
}

export type SolveInput = {
  /** The amount to reach. */
  target: number;
  /** 'total': the bill total incl. GST (whole rupees). 'taxable': the taxable value. */
  basis: 'total' | 'taxable';
  /** What may change to fit: the quantity (rate kept) or the rate (quantity kept). */
  adjust: 'qty' | 'rate';
  lines: BillLine[];
  /** The line that changes; the others stay as they are. */
  index: number;
  taxRate: number;
  kind: TaxKind;
  /** Decimals the quantity may have. Default: 0 for pieces, else the fewest of 2, 3, 4 that fits. */
  qtyDecimals?: number;
};

export type SolveResult =
  | { ok: true; error?: undefined; line: BillLine; totals: BillTotals; /** True when the rate had to move too. */ rateChanged: boolean; qtyChanged: boolean }
  | { ok: false; error: string };

/**
 * Works the chosen line's quantity (or rate) backwards from the bill amount.
 * The answer is the one nearest the exact figure that makes the bill come out
 * at the target: the rounded total for 'total', the taxable value to the
 * paisa for 'taxable'. If the quantity alone can't hit it (whole pieces, or
 * too few decimals), the rate moves by paise too, and the result says so.
 */
export function solveForTarget(input: SolveInput): SolveResult {
  const { basis, adjust, index, taxRate, kind } = input;
  const target = basis === 'total' ? Math.round(input.target) : round2(input.target);
  const base = input.lines[index];
  if (!base) return { ok: false, error: 'Pick the line to work out.' };
  if (!(target > 0)) return { ok: false, error: 'Type the bill amount.' };
  const discF = 1 - (Number(base.disc) || 0) / 100;
  if (!(discF > 0)) return { ok: false, error: 'The discount must be under 100%.' };

  const others = input.lines.reduce((a, l, i) => (i === index ? a : a + lineAmount(l)), 0);
  const factor = basis === 'total' ? 1 + taxRate / 100 : 1;
  const wantAmount = target / factor - others;
  if (!(wantAmount > 0)) return { ok: false, error: 'The other lines already come to more than this amount.' };

  const fits = (line: BillLine) => {
    const totals = billTotals(input.lines.map((l, i) => (i === index ? line : l)), taxRate, kind);
    const ok = basis === 'total' ? totals.total === target : totals.taxable === target;
    return ok ? totals : null;
  };
  // Nearest candidates first, around the exact value, at `d` decimals.
  const search = (exact: number, d: number, make: (v: number) => BillLine, span = 60) => {
    const step = 10 ** -d;
    const start = roundTo(exact, d);
    for (let k = 0; k <= span; k++) {
      for (const v of k === 0 ? [start] : [roundTo(start + k * step, d), roundTo(start - k * step, d)]) {
        if (!(v > 0)) continue;
        const line = make(v);
        const totals = fits(line);
        if (totals) return { line, totals };
      }
    }
    return null;
  };

  const pieces = isPieceUnit(base.unit);
  if (adjust === 'qty') {
    if (!(base.rate > 0)) return { ok: false, error: 'Type the rate first, or choose to work out the rate.' };
    const exactQty = wantAmount / (base.rate * discF);
    const tries = input.qtyDecimals != null ? [input.qtyDecimals] : pieces ? [0] : [2, 3, 4];
    for (const d of tries) {
      const hit = search(exactQty, d, (q) => ({ ...base, qty: q }));
      if (hit) return { ok: true, ...hit, rateChanged: false, qtyChanged: hit.line.qty !== base.qty };
    }
    // The quantity can't land on it (e.g. whole pieces at a big rate): keep the
    // nearest quantity and move the rate by paise.
    const q = Math.max(roundTo(exactQty, tries[tries.length - 1]), 10 ** -tries[tries.length - 1]);
    for (const d of [2, 3, 4]) {
      const hit = search(wantAmount / (q * discF), d, (r) => ({ ...base, qty: q, rate: r }));
      if (hit) return { ok: true, ...hit, rateChanged: hit.line.rate !== base.rate, qtyChanged: q !== base.qty };
    }
    return { ok: false, error: 'Could not reach that amount exactly. Try another rate or allow more decimals.' };
  }

  if (!(base.qty > 0)) return { ok: false, error: 'Type the quantity first, or choose to work out the quantity.' };
  const exactRate = wantAmount / (base.qty * discF);
  for (const d of [2, 3, 4]) {
    const hit = search(exactRate, d, (r) => ({ ...base, rate: r }));
    if (hit) return { ok: true, ...hit, rateChanged: hit.line.rate !== base.rate, qtyChanged: false };
  }
  return { ok: false, error: 'Could not reach that amount exactly with this quantity.' };
}

/** CGST + SGST for a Rajasthan buyer (GSTIN 08..., or an unregistered buyer in Rajasthan), else IGST. */
export function taxKindFor(gstin: string, address = ''): TaxKind {
  const code = stateCodeOf(gstin);
  if (code) return code === HOME_STATE_CODE ? 'cgst_sgst' : 'igst';
  return /rajasthan|jaipur|jodhpur|ajmer|kishangarh|udaipur|kota\b|bikaner|alwar|bhilwara|sikar/i.test(address) ? 'cgst_sgst' : 'igst';
}

/** The two-digit state code a GSTIN starts with, or '' for none / unregistered. */
export function stateCodeOf(gstin: string): string {
  const m = /^\s*(\d{2})[A-Z]{5}\d{4}[A-Z]/i.exec(gstin || '');
  return m ? m[1] : '';
}

/** Cleans a typed GSTIN: capitals, no spaces; "unregistered" and the like become ''. */
export function cleanGstin(raw: string): string {
  const s = String(raw || '').replace(/^\s*gstin\s*(no\.?)?\s*[:.-]*\s*/i, '').replace(/\s+/g, '').toUpperCase();
  if (!s || /^UN-?REG/i.test(s) || /^N\.?A\.?$/.test(s) || s === '-') return '';
  return s;
}

/** Indian financial year of a date: 2026-12-15 -> '2026-27', 2027-03-31 -> '2026-27'. */
export function financialYear(isoDate: string): string {
  const [y, m] = isoDate.split('-').map(Number);
  const start = m >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function below100(n: number): string {
  return n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? ' ' + ONES[n % 10] : ''}`;
}
function below1000(n: number): string {
  const h = Math.floor(n / 100), r = n % 100;
  return [h ? `${ONES[h]} Hundred` : '', r ? below100(r) : ''].filter(Boolean).join(' ');
}

/** A whole number in Indian words: 3,10,75 -> "Three Lakh Ten Thousand Seventy Five". */
export function numberInWords(n: number): string {
  n = Math.floor(Math.abs(n));
  if (n === 0) return 'Zero';
  const parts: string[] = [];
  const crore = Math.floor(n / 1e7);
  if (crore) parts.push(`${numberInWords(crore)} Crore`);
  n %= 1e7;
  const lakh = Math.floor(n / 1e5); n %= 1e5;
  const thousand = Math.floor(n / 1e3); n %= 1e3;
  if (lakh) parts.push(`${below100(lakh)} Lakh`);
  if (thousand) parts.push(`${below100(thousand)} Thousand`);
  if (n) parts.push(below1000(n));
  return parts.join(' ');
}

/** "One Lakh Forty Six Thousand Two Hundred Ninety Rupees Only" -- the bill total line (as on bill 283). */
export function amountInWords(total: number): string {
  return `${numberInWords(Math.round(total))} Rupees Only`;
}

/** "Three Hundred Sixty Four Rupees and Eighty One Paise" -- the tax line (as on bill 283). */
export function rupeesPaiseInWords(amount: number): string {
  const paisa = Math.round(round2(amount) * 100);
  const r = Math.floor(paisa / 100), p = paisa % 100;
  return `${numberInWords(r)} Rupees${p ? ` and ${numberInWords(p)} Paise` : ''}`;
}

/** 0.25 -> "0.250%", 3 -> "3.000%" (the bill book prints three decimals). */
export function percentText(rate: number): string {
  return `${rate.toFixed(3)}%`;
}

/** Amount with two decimals and no grouping, as the bill book prints: 30997.80. */
export function money(n: number): string {
  return round2(n).toFixed(2);
}

/** A quantity as typed, at least two decimals: 5166.3 -> "5166.30", 16.5301 stays. */
export function qtyText(n: number): string {
  return Number(n).toFixed(Math.max(2, Math.min(4, decimalsOf(n))));
}

/** A rate: 6 -> "6.0", 7000 -> "7000.00" as the bill book shows small and big rates. */
export function rateText(n: number): string {
  const d = decimalsOf(n);
  return Number(n).toFixed(d > 0 ? Math.min(4, Math.max(2, d)) : n < 100 ? 1 : 2);
}

// ---- PDF file names: "283- Gold Prince (GST-E)", as the owner names them.

const NAME_PREFIX = /^(m\/?s\.?|shree|shri|sri|messrs\.?)\s+/i;
const NAME_NOISE = new Set(['pvt', 'pvt.', 'private', 'ltd', 'ltd.', 'limited', 'llp', 'india', 'industry', 'industries', 'jewel', 'jewels',
  'jeweller', 'jewellers', 'jewellery', 'jewelry', 'jewelers', 'gems', 'gem', 'exports', 'export', 'impex', 'co', 'co.', 'company', 'and', '&', 'the',
  'enterprises', 'enterprise', 'international', 'intl', 'corporation', 'corp']);

/** A short customer name for file names: "GOLDPRINCE JEWEL INDUSTRY INDIA PVT LTD" -> "Goldprince". Edit it once per customer. */
export function shortNameFor(name: string): string {
  const title = (w: string) => w.toLowerCase().replace(/(^|[-(])\w/g, (c) => c.toUpperCase());
  const words = name.replace(/\s+/g, ' ').trim().replace(NAME_PREFIX, '').split(' ').filter(Boolean);
  const kept = words.filter((w) => !NAME_NOISE.has(w.toLowerCase()));
  return (kept.length ? kept : words).slice(0, 2).map(title).join(' ');
}

/** Characters a file name can't hold, and the .pdf ending, taken out. */
export function cleanFileName(raw: string): string {
  return String(raw ?? '').replace(/\.pdf$/i, '').replace(/[\u0000-\u001f\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+/, '').slice(0, 120);
}

/** "283- Gold Prince (GST-E)", or "40- Gold Prince (Challan)" (without .pdf). */
export function billFileName(invoiceNo: number | string, short: string, tag = 'GST-E'): string {
  return cleanFileName(`${invoiceNo}- ${short || (tag === 'GST-E' ? 'Bill' : tag)} (${tag})`);
}

/** The customer part of a file name in that pattern, or '' when it doesn't follow it. */
export function fileShortOf(fileName: string): string {
  return /^\d+\s*-\s*(.+?)\s*\((?:GST|Challan)[^)]*\)\s*$/i.exec(cleanFileName(fileName))?.[1]?.trim() || '';
}

/** Keeps a typed file name in step with a new invoice number: "283- X" -> "284- X". */
export function renumberFileName(fileName: string, invoiceNo: number | string): string {
  return /^\d+\s*-/.test(fileName) ? fileName.replace(/^\d+/, String(invoiceNo)) : fileName;
}

// Reads the owner's Excel bill book ("YOYO 1-4-26 TO 31-3-27.xlsx"): one
// sheet per bill, all laid out the same way (rows below). Works on an
// ExcelJS workbook in the browser or in tests; nothing here touches the database.
//   A3 seller name, A4:A8 seller lines   D3 "Invoice No. 282"   F4 date
//   D6/F6 .. D14/F14 the reference boxes (Delivery Note, Mode/Terms of Payment, ...)
//   A10 buyer name, A11:A14 address and "GSTIN:..", A15 "E -Mail:-"
//   rows 17-24: B description, C HSN, D qty, E rate, F per, G disc %, H amount;
//               then IGST or CGST+SGST rows (formula "=(H17+H18)*0.25%"), "Rounded off"
//   "Total" row: H = bill total. Below: Bank Details, Declaration, footer lines.
import { billTotals, cleanGstin, financialYear, round2, roundTo, taxKindFor, type BillLine, type TaxKind } from './calc';
import type { DocKind } from './doc';
import { EMPTY_SELLER, type BillRefs, type BillSeller, type ImportedBill } from './types';

type CellLike = { value: unknown };
export type SheetLike = { name: string; getCell(address: string): CellLike };

function formulaOf(v: unknown): string {
  if (v && typeof v === 'object' && 'formula' in v && typeof (v as { formula: unknown }).formula === 'string') return (v as { formula: string }).formula;
  return '';
}

/** A cell's shown value: formula results, rich text and dates flattened. */
function valueOf(v: unknown): unknown {
  if (v == null) return null;
  if (v instanceof Date) return v;
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if ('result' in o) return valueOf(o.result);
    if ('formula' in o || 'sharedFormula' in o) return null;
    if (Array.isArray(o.richText)) return (o.richText as { text: string }[]).map((t) => t.text).join('');
    if ('text' in o) return String(o.text);
    if ('error' in o) return null;
  }
  return v;
}

const text = (s: SheetLike, a: string) => {
  const v = valueOf(s.getCell(a).value);
  if (v == null) return '';
  if (v instanceof Date) return isoDate(v);
  return String(v).replace(/\s+/g, ' ').trim();
};
const num = (s: SheetLike, a: string): number | null => {
  const v = valueOf(s.getCell(a).value);
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim())) return Number(v);
  return null;
};

function isoDate(d: Date): string {
  // Excel dates arrive as UTC midnight.
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

/** 15/12/2026, 15.12.26, 2026-12-15 -> 2026-12-15. */
export function parseDate(raw: unknown): string {
  if (raw instanceof Date) return isoDate(raw);
  const s = String(raw ?? '').trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/.exec(s);
  if (m) {
    const y = m[3].length === 2 ? `20${m[3]}` : m[3];
    return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  }
  return '';
}

const REF_CELLS: [keyof BillRefs, string][] = [
  ['deliveryNote', 'D6'], ['paymentTerms', 'F6'], ['supplierRef', 'D8'], ['otherRefs', 'F8'],
  ['buyerOrderNo', 'D10'], ['buyerOrderDate', 'F10'], ['dispatchDocNo', 'D12'], ['deliveryNoteDate', 'F12'],
  ['dispatchThrough', 'D14'], ['destination', 'F14']
];

/** One bill sheet, or null when the sheet isn't a bill (no invoice number / no lines). */
export function parseBillSheet(s: SheetLike): ImportedBill | null {
  const invoiceNo = Number(/(\d+)/.exec(text(s, 'D3'))?.[1] || NaN);
  if (!Number.isFinite(invoiceNo)) return null;
  const date = parseDate(valueOf(s.getCell('F4').value));
  if (!date) return null;

  // Buyer block.
  let gstin = '';
  const address: string[] = [];
  let mailLine = '';
  for (const r of [11, 12, 13, 14]) {
    const t = text(s, `A${r}`);
    if (!t) continue;
    if (/^gstin/i.test(t)) gstin = cleanGstin(t);
    else if (/^e\s*-?\s*mail/i.test(t)) { if (/@/.test(t)) mailLine = t; }
    else address.push(t);
  }
  const mail = (mailLine || text(s, 'A15')).replace(/^e\s*-?\s*mail\s*[:\-\s]*/i, '').trim();
  const name = text(s, 'A10');

  // Lines, tax rows, round-off, total.
  const lines: BillLine[] = [];
  let kind: TaxKind | null = null;
  let taxRate: number | null = null;
  let roundOff = 0;
  let total: number | null = null;
  for (let r = 17; r <= 40; r++) {
    const label = text(s, `B${r}`);
    if (/^total$/i.test(label)) { total = num(s, `H${r}`); break; }
    const tax = /^(IGST|CGST|SGST)\b/i.exec(label);
    if (tax) {
      kind = tax[1].toUpperCase() === 'IGST' ? 'igst' : 'cgst_sgst';
      const pct = /\*\s*([\d.]+)\s*%/.exec(formulaOf(s.getCell(`H${r}`).value));
      if (pct) taxRate = Number(pct[1]) * (kind === 'igst' ? 1 : 2);
      continue;
    }
    if (/^round/i.test(label)) { roundOff = num(s, `H${r}`) ?? 0; continue; }
    const qty = num(s, `D${r}`);
    const rate = num(s, `E${r}`);
    if (label && qty != null && rate != null) {
      lines.push({
        description: label,
        hsn: text(s, `C${r}`),
        qty: roundTo(qty, 4),
        rate: roundTo(rate, 4),
        unit: text(s, `F${r}`),
        disc: num(s, `G${r}`) ?? 0
      });
    }
  }
  if (!lines.length) return null;
  // The tax summary's rate cell when the tax row had no formula.
  if (taxRate == null) {
    const d29 = num(s, 'D29');
    if (d29 != null && d29 > 0 && d29 < 1) taxRate = roundTo(d29 * 100 * (kind === 'cgst_sgst' ? 2 : 1), 4);
  }
  const addressText = address.join('\n');
  kind ??= taxKindFor(gstin, addressText);

  const rate = taxRate ?? 0.25;
  const bookTotal = total != null ? Math.round(total) : 0;

  const refs: BillRefs = {};
  for (const [k, a] of REF_CELLS) {
    const t = text(s, a);
    if (t) refs[k] = t;
  }
  return {
    sheet: s.name,
    fy: financialYear(date),
    invoiceNo,
    date,
    buyer: { name, address: addressText, gstin, email: /@/.test(mail) ? mail : '' },
    lines,
    taxKind: kind,
    taxRate: rate,
    roundOff: fitRoundOff(lines, rate, kind, round2(roundOff), bookTotal),
    total: bookTotal,
    refs
  };
}

/**
 * The round-off that makes the bill add up to the book's printed whole-rupee total.
 * Excel keeps unrounded amounts behind the cells, and some "Rounded off" cells are
 * typed or blank, so the sheet's own round-off can be a few paise (or more) out:
 * e.g. a ₹50,000 bill whose sheet says 0.03 where 0.31 is needed. The printed total
 * is what the customer got, so it wins; a gap of a rupee or more is left alone
 * (that bill is wrong in some other way and shows up when checked).
 */
export function fitRoundOff(lines: Pick<BillLine, 'qty' | 'rate' | 'disc'>[], taxRate: number, kind: TaxKind, sheetRoundOff: number, bookTotal: number): number {
  if (!(bookTotal > 0)) return sheetRoundOff;
  const exact = billTotals(lines, taxRate, kind, 0).total;
  const fitted = round2(bookTotal - exact);
  return Math.abs(fitted - sheetRoundOff) < 1 ? fitted : sheetRoundOff;
}

/** YOYO GEMS' own details as the (latest) bill sheet prints them. */
export function parseSeller(s: SheetLike): BillSeller {
  const name = text(s, 'A3') || EMPTY_SELLER.name;
  const headerLines = [4, 5, 6, 7, 8].map((r) => text(s, `A${r}`)).filter(Boolean).join('\n');
  const bank: string[] = [];
  const declaration: string[] = [];
  const footer: string[] = [];
  let signFor = '';
  let part: 'none' | 'bank' | 'decl' | 'foot' = 'none';
  for (let r = 26; r <= 50; r++) {
    const a = text(s, `A${r}`);
    for (const c of ['D', 'E', 'F', 'G']) {
      const t = text(s, `${c}${r}`);
      if (!signFor && /^for\s/i.test(t)) signFor = t;
    }
    if (/^bank details/i.test(a)) { part = 'bank'; continue; }
    if (/^declaration/i.test(a)) part = 'decl';
    else if (part === 'decl' && /computer generated|^yoyo/i.test(a)) part = 'foot';
    if (!a) continue;
    if (part === 'bank') bank.push(a);
    else if (part === 'decl') declaration.push(a);
    else if (part === 'foot') footer.push(a);
  }
  return {
    name,
    headerLines: headerLines || EMPTY_SELLER.headerLines,
    bankLines: bank.join('\n'),
    signFor: signFor || EMPTY_SELLER.signFor,
    declaration: declaration.join(' ') || EMPTY_SELLER.declaration,
    footerLines: footer.join('\n') || EMPTY_SELLER.footerLines
  };
}

/** Delivery challans share the bill sheet's layout; D3 ("Challan No. 11") or the title tells them apart. */
function sheetKind(s: SheetLike): DocKind {
  return /challan/i.test(`${text(s, 'D3')} ${text(s, 'A1')}`) ? 'challan' : 'bill';
}

/** Every bill (or challan) in the book, plus the seller details from its last sheet. Sheets of the other kind are skipped, so numbers never mix. */
export function parseBillBook(sheets: SheetLike[], kind: DocKind = 'bill'): { bills: ImportedBill[]; seller: BillSeller | null; skipped: string[] } {
  const bills: ImportedBill[] = [];
  const skipped: string[] = [];
  let lastSheet: SheetLike | null = null;
  for (const s of sheets) {
    const b = sheetKind(s) === kind ? parseBillSheet(s) : null;
    if (b) { bills.push(b); lastSheet = s; } else skipped.push(s.name);
  }
  return { bills, seller: lastSheet ? parseSeller(lastSheet) : null, skipped };
}

/** How customers are told apart: their GSTIN, else their name without spaces or punctuation. */
export function partyKey(b: { name: string; gstin: string }): string {
  const g = cleanGstin(b.gstin);
  if (/^\d{2}[A-Z]{5}\d{4}[A-Z]/.test(g)) return `G:${g.slice(0, 15)}`;
  return `N:${b.name.toUpperCase().replace(/[^A-Z0-9]+/g, '')}`;
}

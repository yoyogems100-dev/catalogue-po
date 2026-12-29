// Checks what the bill form sends before it is saved. The server works the
// amounts out again from the lines (billTotals); totals typed in the browser
// are never trusted.
import { billTotals, cleanFileName, cleanGstin, fileShortOf, financialYear, roundTo, type BillLine, type BillTotals, type TaxKind } from './calc';
import { DOC, type DocKind } from './doc';
import { REF_FIELDS, type BillBuyer, type BillRefs, type BillSeller, type PartyDefaults } from './types';

export type BillInput = {
  id?: number | null;
  invoiceNo: number;
  date: string;
  partyId?: number | null;
  buyer: BillBuyer;
  lines: BillLine[];
  taxKind: TaxKind;
  taxRate: number;
  /** null: round to the nearest rupee. */
  roundOff: number | null;
  refs: BillRefs;
  /** PDF file name; '' = the usual pattern. */
  fileName?: string;
};

export type CleanBill = Omit<BillInput, 'roundOff'> & { fy: string; totals: BillTotals; roundOff: number | null };

const str = (v: unknown, max = 300) => String(v ?? '').replace(/\r/g, '').trim().slice(0, max);
const n = (v: unknown) => (typeof v === 'number' ? v : Number(String(v ?? '').replace(/,/g, '')));

export function cleanBuyer(b: Partial<BillBuyer> | undefined): BillBuyer {
  return {
    name: str(b?.name, 160).replace(/\s+/g, ' '),
    address: str(b?.address, 600).split('\n').map((l) => l.trim()).filter(Boolean).join('\n'),
    gstin: cleanGstin(str(b?.gstin, 40)),
    email: str(b?.email, 160)
  };
}

export function cleanLine(l: Partial<BillLine> | undefined): BillLine {
  return {
    description: str(l?.description, 200),
    hsn: str(l?.hsn, 20),
    qty: roundTo(n(l?.qty) || 0, 4),
    rate: roundTo(n(l?.rate) || 0, 4),
    unit: str(l?.unit, 20),
    disc: roundTo(n(l?.disc) || 0, 2)
  };
}

export function cleanRefs(r: BillRefs | undefined): BillRefs {
  const out: BillRefs = {};
  for (const { key } of REF_FIELDS) {
    const v = str(r?.[key], 120);
    if (v) out[key] = v;
  }
  return out;
}

export function cleanSeller(s: Partial<BillSeller> | undefined): BillSeller {
  return {
    name: str(s?.name, 160),
    headerLines: str(s?.headerLines, 800),
    bankLines: str(s?.bankLines, 800),
    signFor: str(s?.signFor, 160),
    declaration: str(s?.declaration, 600),
    footerLines: str(s?.footerLines, 600)
  };
}

/** The cleaned bill, or the first thing wrong with it in words for the form. */
export function checkBill(input: BillInput, kind: DocKind = 'bill'): { ok: true; error?: undefined; bill: CleanBill } | { ok: false; error: string; bill?: undefined } {
  const W = DOC[kind];
  const invoiceNo = Math.trunc(n(input.invoiceNo));
  if (!(invoiceNo > 0)) return { ok: false, error: `Type the ${W.numberWord}.` };
  const date = str(input.date, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) return { ok: false, error: `Pick the ${W.one} date.` };
  const buyer = cleanBuyer(input.buyer);
  if (!buyer.name) return { ok: false, error: 'Choose the customer or type their name.' };
  const lines = (Array.isArray(input.lines) ? input.lines : []).map(cleanLine).filter((l) => l.description || l.qty || l.rate);
  if (!lines.length) return { ok: false, error: 'Add at least one line.' };
  if (lines.length > 8) return { ok: false, error: `A ${W.one} can have up to 8 lines.` };
  for (const [i, l] of lines.entries()) {
    if (!l.description) return { ok: false, error: `Line ${i + 1}: type the description.` };
    if (!(l.qty > 0) || !(l.rate > 0)) return { ok: false, error: `Line ${i + 1}: quantity and rate must be more than 0.` };
    if (l.disc < 0 || l.disc >= 100) return { ok: false, error: `Line ${i + 1}: discount must be 0 to 99%.` };
  }
  const taxKind: TaxKind = input.taxKind === 'cgst_sgst' ? 'cgst_sgst' : 'igst';
  const taxRate = roundTo(n(input.taxRate), 4);
  if (!(taxRate >= 0 && taxRate <= 28)) return { ok: false, error: 'The GST rate must be between 0 and 28%.' };
  const ro = input.roundOff == null || String(input.roundOff).trim() === '' ? null : roundTo(n(input.roundOff), 2);
  if (ro != null && (!Number.isFinite(ro) || Math.abs(ro) >= 10)) return { ok: false, error: 'Rounded off must be under ₹10 either way.' };
  const totals = billTotals(lines, taxRate, taxKind, ro);
  if (Math.abs(totals.total - Math.round(totals.total)) > 0.001) return { ok: false, error: 'The total must be whole rupees. Clear Rounded off to work it out.' };
  return {
    ok: true,
    bill: {
      id: input.id && n(input.id) > 0 ? Math.trunc(n(input.id)) : null,
      invoiceNo, date, fy: financialYear(date),
      partyId: input.partyId && n(input.partyId) > 0 ? Math.trunc(n(input.partyId)) : null,
      buyer, lines, taxKind, taxRate, roundOff: ro, refs: cleanRefs(input.refs), fileName: cleanFileName(input.fileName || ''), totals
    }
  };
}

/** What the customer's next bill starts from: this bill's first line and tax. */
/** A customer's saved defaults, as typed in the customer editor. */
export function cleanDefaults(d: Partial<PartyDefaults> | undefined): PartyDefaults {
  const out: PartyDefaults = {};
  if (!d) return out;
  if (str(d.description, 200)) out.description = str(d.description, 200);
  if (str(d.hsn, 20)) out.hsn = str(d.hsn, 20);
  if (str(d.unit, 12)) out.unit = str(d.unit, 12);
  if (n(d.rate) > 0) out.rate = roundTo(n(d.rate), 4);
  if (n(d.taxRate) >= 0 && n(d.taxRate) <= 28 && d.taxRate != null && String(d.taxRate) !== '') out.taxRate = roundTo(n(d.taxRate), 4);
  if (d.taxKind === 'igst' || d.taxKind === 'cgst_sgst') out.taxKind = d.taxKind;
  const short = cleanFileName(d.fileShort || '').slice(0, 60);
  if (short) out.fileShort = short;
  return out;
}

export function defaultsFrom(b: { lines: BillLine[]; taxKind: TaxKind; taxRate: number; fileName?: string }, before: PartyDefaults = {}): PartyDefaults {
  const l = b.lines[0];
  const fileShort = fileShortOf(b.fileName || '') || before.fileShort;
  return {
    ...(l ? { description: l.description, hsn: l.hsn, unit: l.unit, rate: l.rate, taxRate: b.taxRate, taxKind: b.taxKind } : {}),
    ...(fileShort ? { fileShort } : {})
  };
}

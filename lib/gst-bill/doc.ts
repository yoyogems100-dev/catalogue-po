// The two papers made by the bill maker: the GST tax invoice (Admin > GST bills)
// and the delivery challan (Admin > Delivery challans). Same form, customers and
// arithmetic; each has its own table, number series, wording and printed details.
import { EMPTY_SELLER, type BillRefs, type BillSeller } from './types';

export type DocKind = 'bill' | 'challan';

/** Anything that isn't plainly a challan is a bill. */
export const docKind = (v: unknown): DocKind => (v === 'challan' ? 'challan' : 'bill');

export const DOC = {
  bill: {
    table: 'gst_bills', settingsKey: 'seller',
    page: 'GST bills', intro: 'Make tax invoices in your bill book\u2019s layout. Type the bill amount and the quantity is worked out.',
    one: 'bill', many: 'bills', One: 'Bill', Many: 'Bills', numberLabel: 'Invoice No.', numberWord: 'invoice number', stepTitle: 'Invoice & date',
    pdfTitle: 'Tax Invoice', fileTag: 'GST-E', migration: '20261218100000_gst_bills.sql',
    book: 'Excel bill book', bookExample: 'YOYO 1-4-26 TO 31-3-27.xlsx'
  },
  challan: {
    table: 'gst_challans', settingsKey: 'challan_seller',
    page: 'Delivery challans', intro: 'Make delivery challans in your own challan layout, for goods sent before the GST bill.',
    one: 'challan', many: 'challans', One: 'Challan', Many: 'Challans', numberLabel: 'Challan No.', numberWord: 'challan number', stepTitle: 'Challan & date',
    pdfTitle: 'DELIVERY CHALLAN', fileTag: 'Challan', migration: '20261229100000_gst_challans.sql',
    book: 'Excel challan file', bookExample: 'delivery chalan.xlsx'
  }
} as const;

const CHALLAN_DECLARATION = 'Declaration: We declare that this delivery challan shows the actual price of the Services/goods described and that all particulars are true and correct.';
const CHALLAN_FOOTER = 'This is a Computer Generated Delivery Challan | E-Invoice for GST Invoice will be sent within 30 Days\nYOYO GEMS- Importers Of Gold Quality Cubic Zirconia And Synthetic Stones';

/** Most challans go to Goldprince, so a new one opens with them selected (any other customer can still be picked). Bills open blank. */
export function startParty<P extends { name: string }>(parties: P[], kind: DocKind): P | null {
  return kind === 'challan' ? parties.find((p) => /^gold\s*prince\b/i.test(p.name.trim())) || null : null;
}

/** Boxes typed by hand stay when the customer changes; ones filled from the previous customer go. */
export function refsForNewCustomer(now: BillRefs, filled: BillRefs, next: BillRefs): BillRefs {
  const typed = Object.entries(now).filter(([k, v]) => v && v !== filled[k as keyof BillRefs]);
  return { ...next, ...Object.fromEntries(typed) };
}

/** Until challan details are saved: the GST bill's name, address and bank lines, with the challan's own declaration and footer. */
export function challanSellerFrom(bill: BillSeller | null): BillSeller {
  return { ...(bill || EMPTY_SELLER), declaration: CHALLAN_DECLARATION, footerLines: CHALLAN_FOOTER };
}

import type { BillLine, TaxKind } from './calc';

/** The buyer as printed on one bill (a copy: editing the customer later leaves old bills alone). */
export type BillBuyer = {
  name: string;
  /** Address lines, one per line of the box. */
  address: string;
  /** '' when unregistered. */
  gstin: string;
  email: string;
};

/** The boxes on the right of the bill header; blank ones print empty. */
export type BillRefs = {
  deliveryNote?: string;
  paymentTerms?: string;
  supplierRef?: string;
  otherRefs?: string;
  buyerOrderNo?: string;
  buyerOrderDate?: string;
  dispatchDocNo?: string;
  deliveryNoteDate?: string;
  dispatchThrough?: string;
  destination?: string;
  termsOfDelivery?: string;
};

export const REF_FIELDS: { key: keyof BillRefs; label: string }[] = [
  { key: 'deliveryNote', label: 'Delivery Note' },
  { key: 'paymentTerms', label: 'Mode/Terms of Payment' },
  { key: 'supplierRef', label: "Supplier's Ref." },
  { key: 'otherRefs', label: 'Other Reference(s)' },
  { key: 'buyerOrderNo', label: "Buyer's Order No." },
  { key: 'buyerOrderDate', label: 'Dated' },
  { key: 'dispatchDocNo', label: 'Dispatch Doc. No.' },
  { key: 'deliveryNoteDate', label: 'Delivery Note Date' },
  { key: 'dispatchThrough', label: 'Dispatch through' },
  { key: 'destination', label: 'Destination' },
  { key: 'termsOfDelivery', label: 'Terms of Delivery' }
];

/** YOYO GEMS' own details printed on every bill. Kept in the database (gst_bill_settings), not in code. */
export type BillSeller = {
  name: string;
  /** Address and other header lines under the name (GSTIN, e-mail, MSME), one per line. */
  headerLines: string;
  /** Lines of the "Bank Details:" box (holder, account, IFSC, branch, PAN), one per line. */
  bankLines: string;
  /** "For Yoyo Gems and Jewellers" over the signature. */
  signFor: string;
  declaration: string;
  /** The last two centred lines. */
  footerLines: string;
};

export const EMPTY_SELLER: BillSeller = {
  name: 'YOYO GEMS AND JEWELLERS',
  headerLines: 'S-53/54, JANTA COLONY\nJAIPUR-302004\nGSTIN :08BBSPJ2927H1ZB',
  bankLines: '',
  signFor: 'For Yoyo Gems and Jewellers',
  declaration: 'Declaration: We declare that this invoice shows the actual price of the Services/goods described and that all particulars are true and correct.',
  footerLines: 'This is a Computer Generated Invoice'
};

/** What a customer's next bill starts from: their last bill's goods and tax. */
export type PartyDefaults = {
  description?: string;
  hsn?: string;
  unit?: string;
  rate?: number;
  taxRate?: number;
  taxKind?: TaxKind;
  /** Their name as used in PDF file names: "Gold Prince" in "283- Gold Prince (GST-E)". */
  fileShort?: string;
};

/** Someone from Admin > Customers (the ordering side), offered when making a bill for them the first time. */
export type BillContact = { customerId: string; name: string; person: string; address: string; email: string; phone: string };

export type Party = BillBuyer & {
  id: number;
  defaults: PartyDefaults;
  /** Their row in Admin > Customers, when linked. */
  customerId?: string | null;
  /** That customer's phone (shown in the search; not printed on bills). */
  phone?: string;
  billCount?: number;
  lastBill?: string | null;
};

export type Bill = {
  id: number;
  fy: string;
  invoiceNo: number;
  /** YYYY-MM-DD */
  date: string;
  partyId: number | null;
  buyer: BillBuyer;
  lines: BillLine[];
  taxKind: TaxKind;
  /** Per cent: 0.25 means 0.25%. For CGST+SGST, the two together. */
  taxRate: number;
  roundOff: number;
  total: number;
  refs: BillRefs;
  /** PDF file name without .pdf; '' = the usual "283- Name (GST-E)". */
  fileName: string;
  seller: BillSeller;
  source: 'app' | 'excel';
  cancelled: boolean;
};

/** One bill as read from the Excel bill book, before it has a customer id. */
export type ImportedBill = Omit<Bill, 'id' | 'partyId' | 'seller' | 'source' | 'cancelled' | 'fileName'> & { sheet: string };

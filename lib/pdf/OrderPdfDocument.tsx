import {specText,type OrderSpecs} from '../order-specs';
import { Document, Page, Text, View, Image, StyleSheet } from '@react-pdf/renderer';
import { PDF_BRAND_TAGLINE } from './brand';
import { PageWatermark } from './PageWatermark';

export type PdfItem = {
  orderSpecs?: OrderSpecs;
  /** The buyer's note on this line ("Radiant cut required"). */
  note?: string | null;
  categoryName: string;
  shapeName: string;
  sizeMm: string;
  colorName: string;
  /** The colour's reference photo as a JPEG data URL, printed beside its name. */
  colorPhoto?: string | null;
  quantity: number;
  /** "lines" for Semi Precious Beads; absent means pieces (printed bare, as before). */
  qtyUnit?: string | null;
  unitPrice: number | null;
  requestType: string;
  /** A free-text line ("Red round 3 mm CZ"), printed in one wide Item column. */
  description?: string | null;
};

/**
 * The copy for a supplier: the supplier is named where the customer would be,
 * and the buyer, their prices, status, packets and order note are all left
 * out. Prices shown are the supplier's own rates, when entered.
 */
export type PdfSupplier = { name: string; company?: string | null; phone?: string | null; address?: string | null };

/** A weighed packet: "Oval 6x8 mm", "12 materials · 96 lines", "14.2 ct". */
export type PdfPacket = { label: string; detail: string; weight: string };

export type PdfOrderData = {
  orderId: number;
  statusLabel: string;
  requestType: string;
  createdAt: string;
  customerName: string | null;
  customerPhone: string | null;
  customerCompany: string | null;
  comment: string | null;
  items: PdfItem[];
  packets?: PdfPacket[];
  contactWhatsapp: string | null;
  contactLocation: string | null;
  logoUrl: string;
  /** Renders as "Invoice" instead of the usual Order Summary/Quotation title --
      used only once every line already has a selling price (enforced by the
      invoice API route, not here). Cost price never appears in this document
      either way -- it's an internal-only field, never sent to the customer. */
  isInvoice?: boolean;
  /** Set for the supplier copy (see PdfSupplier). */
  supplier?: PdfSupplier | null;
  /** The reference printed under the title; default "Order #<id>". */
  refLabel?: string;
  /** Currency of unitPrice: INR (default, "Rs."), RMB or USD. */
  currency?: string;
};

const styles = StyleSheet.create({
  // paddingBottom clears the fixed footer (bottom: 30, about 36pt tall), so
  // the last row on a full page ends above it instead of running under it.
  page: { padding: 40, paddingBottom: 84, fontSize: 10, fontFamily: 'Helvetica', color: '#3A3F44' },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    borderBottomWidth: 2,
    borderBottomColor: '#9C7A25',
    borderBottomStyle: 'solid',
    paddingBottom: 14,
    marginBottom: 18
  },
  brandBlock: { width: 260 },
  brandLogo: { width: 205, height: 58, objectFit: 'contain', objectPosition: 'left center' },
  brand: { fontSize: 20, color: '#1B3A6B', fontFamily: 'Helvetica-Bold', letterSpacing: 1 },
  tagline: { fontSize: 8.5, color: '#756e5c', marginTop: 2 },
  docType: { fontSize: 14, color: '#9C7A25', fontFamily: 'Helvetica-Bold', textAlign: 'right' },
  docMeta: { fontSize: 9, color: '#756e5c', textAlign: 'right', marginTop: 2 },
  metaGrid: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 20 },
  metaBlock: { flexDirection: 'column', maxWidth: '48%' },
  metaLabel: { fontSize: 7.5, color: '#9C7A25', letterSpacing: 0.5, marginBottom: 3 },
  metaValue: { fontSize: 10.5, color: '#12233F', marginBottom: 2 },
  table: { marginTop: 4 },
  tableHeaderRow: { flexDirection: 'row', backgroundColor: '#12233F', paddingVertical: 7, paddingHorizontal: 6 },
  tableHeaderCell: { color: '#fff', fontSize: 8.5, fontFamily: 'Helvetica-Bold' },
  tableRow: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: '#e4ddc9',
    borderBottomStyle: 'solid',
    paddingVertical: 7,
    paddingHorizontal: 6
  },
  cell: { fontSize: 9.5 },
  totalsBlock: { marginTop: 14, alignItems: 'flex-end' },
  grandTotalRow: {
    flexDirection: 'row',
    width: 220,
    justifyContent: 'space-between',
    paddingTop: 8,
    marginTop: 4,
    borderTopWidth: 1,
    borderTopColor: '#12233F',
    borderTopStyle: 'solid'
  },
  grandTotalLabel: { fontSize: 11, color: '#12233F', fontFamily: 'Helvetica-Bold' },
  grandTotalValue: { fontSize: 11, color: '#12233F', fontFamily: 'Helvetica-Bold' },
  colorCell: { flexDirection: 'row', alignItems: 'flex-start', paddingRight: 4 },
  colorPhoto: { width: 22, height: 22, marginTop: -4, marginRight: 4, borderRadius: 3 },
  comment: { marginTop: 16, fontSize: 9.5, color: '#3A3F44' },
  packetsTitle: { marginTop: 18, marginBottom: 4, fontSize: 8.5, color: '#9C7A25', fontFamily: 'Helvetica-Bold', letterSpacing: 0.5 },
  packetRow: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: '#e4ddc9', borderBottomStyle: 'solid', paddingVertical: 6, paddingHorizontal: 6 },
  footer: {
    position: 'absolute',
    bottom: 30,
    left: 40,
    right: 40,
    fontSize: 8,
    color: '#756e5c',
    textAlign: 'center',
    borderTopWidth: 1,
    borderTopColor: '#e4ddc9',
    borderTopStyle: 'solid',
    paddingTop: 8
  }
});

const COLS_NO_PRICE = { type: 0.1, category: 0.22, shape: 0.2, size: 0.13, color: 0.17, qty: 0.18 };
const COLS_WITH_PRICE = { type: 0.08, category: 0.16, shape: 0.14, size: 0.1, color: 0.13, qty: 0.12, price: 0.13, total: 0.14 };

// The default Helvetica PDF font has no glyph for the Rupee sign (U+20B9) --
// it renders as a broken/superscript character instead. "Rs." is the plain
// ASCII fallback every PDF viewer renders correctly.
function money(n: number, currency = 'INR') {
  const prefix = currency === 'RMB' ? 'RMB' : currency === 'USD' ? 'USD' : 'Rs.';
  return `${prefix} ${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

const COLS_DESC_NO_PRICE = { n: 0.06, item: 0.74, qty: 0.2 };
const COLS_DESC_WITH_PRICE = { n: 0.06, item: 0.5, qty: 0.14, price: 0.14, total: 0.16 };

export default function OrderPdfDocument({ data }: { data: PdfOrderData }) {
  const supplier = data.supplier || null;
  const cur = data.currency || 'INR';
  const descLayout = data.items.some((i) => i.description);
  const hasPricing = data.items.some((i) => i.unitPrice != null);
  const allPriced = data.items.every(i => i.unitPrice != null);
  const grandTotal = hasPricing ? data.items.reduce((sum, i) => sum + (i.unitPrice || 0) * i.quantity, 0) : null;
  const distinctTypes = new Set(data.items.map((i) => i.requestType));
  // Every line is a purchase now (QUOTATIONS_ENABLED), so a Type column would
  // only ever say "Order". It appears only on an older order that still has a
  // quotation line; otherwise its width goes to the category column.
  const showType = data.items.some((i) => i.requestType === 'Request Quotation');
  const base: Record<string, number> = hasPricing ? COLS_WITH_PRICE : COLS_NO_PRICE;
  const cols: Record<string, number> = showType ? base : { ...base, type: 0, category: base.category + base.type };
  const dcols: Record<string, number> = hasPricing ? COLS_DESC_WITH_PRICE : COLS_DESC_NO_PRICE;
  const docTitle = supplier
    ? 'Purchase Order'
    : data.isInvoice
    ? 'Invoice'
    : distinctTypes.size > 1
      ? 'Order Summary & Quotation'
      : data.requestType === 'Request Quotation'
      ? 'Quotation'
      : 'Order Summary';

  return (
    <Document>
      <Page size="A4" style={styles.page}>
        <PageWatermark />
        <View style={styles.headerRow}>
          <View>
            {data.logoUrl ? <Image src={data.logoUrl} style={styles.brandLogo} /> : <Text style={styles.brand}>YOYO GEMS</Text>}
            <Text style={styles.tagline}>{PDF_BRAND_TAGLINE}</Text>
          </View>
          <View>
            <Text style={styles.docType}>{docTitle}</Text>
            <Text style={styles.docMeta}>{data.refLabel || `Order #${data.orderId}`}</Text>
            <Text style={styles.docMeta}>
              {new Date(data.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
            </Text>
          </View>
        </View>

        {supplier ? (
          <View style={styles.metaGrid}>
            <View style={styles.metaBlock}>
              <Text style={styles.metaLabel}>SUPPLIER</Text>
              <Text style={styles.metaValue}>{supplier.name}</Text>
              {supplier.company && supplier.company.toLowerCase() !== supplier.name.toLowerCase() && <Text style={styles.metaValue}>{supplier.company}</Text>}
              {supplier.address && <Text style={styles.metaValue}>{supplier.address}</Text>}
              {supplier.phone && <Text style={styles.metaValue}>{supplier.phone}</Text>}
            </View>
            <View style={styles.metaBlock}>
              <Text style={styles.metaLabel}>ORDERED BY</Text>
              <Text style={styles.metaValue}>YOYO GEMS</Text>
              {data.contactLocation && <Text style={styles.metaValue}>{data.contactLocation}</Text>}
              {data.contactWhatsapp && <Text style={styles.metaValue}>WhatsApp: {data.contactWhatsapp}</Text>}
            </View>
          </View>
        ) : (
        <View style={styles.metaGrid}>
          <View style={styles.metaBlock}>
            <Text style={styles.metaLabel}>CUSTOMER</Text>
            <Text style={styles.metaValue}>{data.customerName || 'N/A'}</Text>
            {data.customerCompany && <Text style={styles.metaValue}>{data.customerCompany}</Text>}
            {data.customerPhone && <Text style={styles.metaValue}>{data.customerPhone}</Text>}
          </View>
          <View style={styles.metaBlock}>
            <Text style={styles.metaLabel}>STATUS</Text>
            <Text style={styles.metaValue}>{data.statusLabel}</Text>
          </View>
        </View>
        )}

        {descLayout ? (
          <View style={styles.table}>
            <View style={styles.tableHeaderRow}>
              <Text style={[styles.tableHeaderCell, { width: `${dcols.n * 100}%` }]}>#</Text>
              <Text style={[styles.tableHeaderCell, { width: `${dcols.item * 100}%` }]}>Item</Text>
              <Text style={[styles.tableHeaderCell, { width: `${dcols.qty * 100}%`, textAlign: 'right' }]}>Qty</Text>
              {hasPricing && <Text style={[styles.tableHeaderCell, { width: `${dcols.price * 100}%`, textAlign: 'right' }]}>Rate</Text>}
              {hasPricing && <Text style={[styles.tableHeaderCell, { width: `${dcols.total * 100}%`, textAlign: 'right' }]}>Total</Text>}
            </View>
            {data.items.map((item, i) => (
              <View key={i} style={styles.tableRow} wrap={false}>
                <Text style={[styles.cell, { width: `${dcols.n * 100}%` }]}>{i + 1}</Text>
                <View style={[styles.colorCell, { width: `${dcols.item * 100}%` }]}>
                  {item.colorPhoto && <Image src={item.colorPhoto} style={styles.colorPhoto} />}
                  <Text style={[styles.cell, { flex: 1 }]}>{item.description}{item.note ? `\nNote: ${item.note}` : ''}</Text>
                </View>
                <Text style={[styles.cell, { width: `${dcols.qty * 100}%`, textAlign: 'right' }]}>{item.quantity === 0 ? 'To confirm' : `${item.quantity.toLocaleString('en-IN')}${item.qtyUnit ? ` ${item.qtyUnit}` : ''}`}</Text>
                {hasPricing && <Text style={[styles.cell, { width: `${dcols.price * 100}%`, textAlign: 'right' }]}>{item.unitPrice != null ? money(item.unitPrice, cur) : '-'}</Text>}
                {hasPricing && <Text style={[styles.cell, { width: `${dcols.total * 100}%`, textAlign: 'right' }]}>{item.unitPrice != null ? money(item.unitPrice * item.quantity, cur) : '-'}</Text>}
              </View>
            ))}
          </View>
        ) : (
        <View style={styles.table}>
          <View style={styles.tableHeaderRow}>
            {showType && <Text style={[styles.tableHeaderCell, { width: `${cols.type * 100}%` }]}>Type</Text>}
            <Text style={[styles.tableHeaderCell, { width: `${cols.category * 100}%` }]}>Category</Text>
            <Text style={[styles.tableHeaderCell, { width: `${cols.shape * 100}%` }]}>Shape/Cut / options</Text>
            <Text style={[styles.tableHeaderCell, { width: `${cols.size * 100}%` }]}>Size</Text>
            <Text style={[styles.tableHeaderCell, { width: `${cols.color * 100}%` }]}>Color</Text>
            <Text style={[styles.tableHeaderCell, { width: `${cols.qty * 100}%`, textAlign: 'right' }]}>Qty</Text>
            {hasPricing && <Text style={[styles.tableHeaderCell, { width: `${cols.price * 100}%`, textAlign: 'right' }]}>Price</Text>}
            {hasPricing && <Text style={[styles.tableHeaderCell, { width: `${cols.total * 100}%`, textAlign: 'right' }]}>Total</Text>}
          </View>
          {data.items.map((item, i) => (
            <View key={i} style={styles.tableRow} wrap={false}>
              {showType && <Text style={[styles.cell, { width: `${cols.type * 100}%` }]}>{item.requestType === 'Request Quotation' ? 'RQ' : 'Order'}</Text>}
              <Text style={[styles.cell, { width: `${cols.category * 100}%` }]}>{item.categoryName}</Text>
              <Text style={[styles.cell, { width: `${cols.shape * 100}%` }]}>{item.shapeName}{item.orderSpecs ? `\n${specText(item.orderSpecs,item.quantity)}` : ""}{item.note ? `\nNote: ${item.note}` : ""}</Text>
              <Text style={[styles.cell, { width: `${cols.size * 100}%` }]}>{item.sizeMm} mm</Text>
              {item.colorPhoto ? (
                <View style={[styles.colorCell, { width: `${cols.color * 100}%` }]}>
                  <Image src={item.colorPhoto} style={styles.colorPhoto} />
                  <Text style={[styles.cell, { flex: 1 }]}>{item.colorName}</Text>
                </View>
              ) : (
                <Text style={[styles.cell, { width: `${cols.color * 100}%` }]}>{item.colorName}</Text>
              )}
              <Text style={[styles.cell, { width: `${cols.qty * 100}%`, textAlign: 'right' }]}>{item.quantity === 0 ? 'To confirm' : `${item.quantity.toLocaleString('en-IN')}${item.qtyUnit ? ` ${item.qtyUnit}` : ''}`}</Text>
              {hasPricing && (
                <Text style={[styles.cell, { width: `${cols.price * 100}%`, textAlign: 'right' }]}>
                  {item.unitPrice != null ? money(item.unitPrice, cur) : '-'}
                </Text>
              )}
              {hasPricing && (
                <Text style={[styles.cell, { width: `${cols.total * 100}%`, textAlign: 'right' }]}>
                  {item.unitPrice != null ? money(item.unitPrice * item.quantity, cur) : '-'}
                </Text>
              )}
            </View>
          ))}
        </View>
        )}

        {hasPricing && grandTotal !== null && (
          <View style={styles.totalsBlock}>
            <View style={styles.grandTotalRow}>
              <Text style={styles.grandTotalLabel}>{allPriced ? 'Total' : 'Priced lines subtotal'}</Text>
              <Text style={styles.grandTotalValue}>{money(grandTotal, cur)}</Text>
            </View>
          </View>
        )}

        {!supplier && data.packets && data.packets.length > 0 && (
          <View wrap={false}>
            <Text style={styles.packetsTitle}>PACKETS</Text>
            {data.packets.map((p, i) => (
              <View key={i} style={styles.packetRow}>
                <Text style={[styles.cell, { width: '40%', fontFamily: 'Helvetica-Bold' }]}>{p.label}</Text>
                <Text style={[styles.cell, { width: '40%' }]}>{p.detail}</Text>
                <Text style={[styles.cell, { width: '20%', textAlign: 'right' }]}>{p.weight}</Text>
              </View>
            ))}
          </View>
        )}

        {data.comment && <Text style={styles.comment}>Note: {data.comment}</Text>}

        {/* Only explain the subtotal when one was actually printed. With no
            line priced at all there is no totals block, and this sentence used
            to dangle beneath the table referring to a subtotal that was not
            on the page. */}
        {supplier ? (
          <Text style={styles.comment}>Please confirm availability, rate and delivery date.</Text>
        ) : !allPriced && (
          <Text style={styles.comment}>
            {hasPricing
              ? 'Unpriced lines are excluded from the subtotal. Pricing to be confirmed.'
              : 'Pricing to be confirmed.'}
          </Text>
        )}
        <Text style={styles.footer} fixed>
          {['Gaurav Jain', data.contactLocation, data.contactWhatsapp ? `WhatsApp: ${data.contactWhatsapp}` : null].filter(Boolean).join('   ·   ')}
          {'\n'}This is a computer-generated document from YOYO GEMS.
        </Text>
      </Page>
    </Document>
  );
}

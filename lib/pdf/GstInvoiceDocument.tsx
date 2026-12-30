import React from 'react';
import { Document, Font, Page, StyleSheet, Text, View } from '@react-pdf/renderer';
import { amountInWords, billTotals, money, percentText, qtyText, rateText, round2, roundTo, rupeesPaiseInWords } from '@/lib/gst-bill/calc';
import { DOC, type DocKind } from '@/lib/gst-bill/doc';
import type { Bill } from '@/lib/gst-bill/types';
import type { Style } from '@react-pdf/types';

// The tax invoice exactly as the owner's Excel bill book lays it out (see
// a sample tax invoice PDF): one bordered box, seller and buyer on the
// left, the reference boxes on the right, the goods table with IGST or
// CGST/SGST and "Rounded off" under the lines, the HSN tax summary, amounts in
// words, bank details and signature. Built in the browser (Admin > GST bills).

// Words are never split with a hyphen ("Ser-vices").
Font.registerHyphenationCallback((word) => [word]);

const B = 0.75; // border width
const C = '#000';
// Column widths of the bill book's A..H columns.
const COLS = [5.43, 32.57, 11.57, 8.71, 7.71, 6.86, 7.29, 9.57];
const SUM = COLS.reduce((a, b) => a + b, 0);
const w = (from: number, to = from) => `${(COLS.slice(from, to + 1).reduce((a, b) => a + b, 0) / SUM) * 100}%`;
const LEFT = w(0, 2);
const RIGHT_A = w(3, 4);
const RIGHT_B = w(5, 7);

const styles = (regular: string, bold: string, italic: string, size: number) => StyleSheet.create({
  page: { paddingTop: 36, paddingBottom: 36, paddingHorizontal: 40, fontFamily: regular, fontSize: size, color: C },
  box: { borderWidth: B, borderColor: C },
  title: { fontSize: 13, textAlign: 'center', paddingVertical: 6, borderBottomWidth: B, borderColor: C },
  band: { flexDirection: 'row', borderBottomWidth: B, borderColor: C },
  left: { width: LEFT, borderRightWidth: B, borderColor: C, padding: 3 },
  right: { width: `${100 - parseFloat(LEFT)}%` },
  pair: { flexDirection: 'row', flexGrow: 1, borderBottomWidth: B, borderColor: C },
  pairLast: { flexDirection: 'row', flexGrow: 1 },
  cellA: { width: `${(parseFloat(RIGHT_A) / (100 - parseFloat(LEFT))) * 100}%`, borderRightWidth: B, borderColor: C, padding: 3 },
  cellB: { flexGrow: 1, padding: 3 },
  line: { marginBottom: 1.5 },
  bold: { fontFamily: bold },
  italic: { fontFamily: italic },
  row: { flexDirection: 'row' },
  th: { borderRightWidth: B, borderBottomWidth: B, borderColor: C, padding: 2.5, textAlign: 'center' },
  td: { borderRightWidth: B, borderColor: C, paddingHorizontal: 2.5, paddingVertical: 2 },
  num: { textAlign: 'right' },
  center: { textAlign: 'center' },
  words: { padding: 3, borderBottomWidth: B, borderColor: C },
  mono: { fontFamily: 'Courier', fontSize: 8.6 }
});
const billStyles = styles('Helvetica', 'Helvetica-Bold', 'Helvetica-Oblique', 8.6);
/** The challan is set in Times, as in the owner's Excel challan. */
const challanStyles = styles('Times-Roman', 'Times-Bold', 'Times-Italic', 9.4);

const ddmmyyyy = (iso: string) => {
  const [y, m, d] = iso.split('-');
  return d && m && y ? `${d}/${m}/${y}` : iso;
};

/** One row of the goods table: 8 cells, borders down the columns only. */
function GoodsRow({ cells, style, cellStyle, s = billStyles }: { s?: typeof billStyles; cells: (string | React.ReactNode)[]; style?: Style; cellStyle?: (i: number) => Style | undefined }) {
  return (
    <View style={[s.row, style || {}]} wrap={false}>
      {cells.map((c, i) => (
        <View key={i} style={[s.td, { width: w(i) }, i === 7 ? { borderRightWidth: 0 } : {}, cellStyle?.(i) || {}]}>
          {typeof c === 'string' ? <Text style={[i >= 3 && i !== 5 ? s.num : i === 0 || i === 5 ? s.center : {}]}>{c}</Text> : c}
        </View>
      ))}
    </View>
  );
}

/** The challan prints weights to 3 decimals and rates to 2 (700.100 @ 250.00). */
const fixed = (n: number, least: number) => { const t = String(roundTo(n, 4)); return Number(n).toFixed(Math.max(least, t.includes('.') ? t.split('.')[1].length : 0)); };

export default function GstInvoiceDocument({ bill, kind = 'bill' }: { bill: Bill; kind?: DocKind }) {
  const W = DOC[kind];
  const challan = kind === 'challan';
  const s = challan ? challanStyles : billStyles;
  const qty = challan ? (n: number) => fixed(n, 3) : qtyText;
  const rate = challan ? (n: number) => fixed(n, 2) : rateText;
  const t = billTotals(bill.lines, bill.taxRate, bill.taxKind, bill.roundOff);
  const seller = bill.seller;
  const r = bill.refs || {};
  const igst = bill.taxKind === 'igst';
  const half = roundTo(bill.taxRate / 2, 4);
  // Taxable value and tax per HSN code, for the summary under the table.
  const byHsn = new Map<string, number>();
  bill.lines.forEach((l, i) => byHsn.set(l.hsn, round2((byHsn.get(l.hsn) || 0) + t.lineAmounts[i])));
  const hsnRows = [...byHsn.entries()].map(([hsn, taxable]) => {
    const one = igst ? round2(taxable * bill.taxRate / 100) : round2(taxable * bill.taxRate / 200);
    return { hsn, taxable, a: one, b: igst ? 0 : one, total: igst ? one : round2(one * 2) };
  });
  // Single-HSN bills show the bill's own tax figures, so the summary always matches the table.
  if (hsnRows.length === 1) Object.assign(hsnRows[0], { taxable: t.taxable, a: igst ? t.igst : t.cgst, b: t.sgst, total: t.tax });

  const pair = (aLabel: string, aValue: string | undefined, bLabel: string, bValue: string | undefined, last = false) => (
    <View style={last ? s.pairLast : s.pair}>
      <View style={s.cellA}><Text>{aLabel}</Text>{aValue ? <Text style={s.bold}>{aValue}</Text> : null}</View>
      <View style={s.cellB}><Text>{bLabel}</Text>{bValue ? <Text style={s.bold}>{bValue}</Text> : null}</View>
    </View>
  );
  const sellerLines = seller.headerLines.split('\n').filter(Boolean);
  const buyerLines = bill.buyer.address.split('\n').filter(Boolean);
  const blank = Math.max(0, 5 - bill.lines.length);

  const taxCells = (label: string, amount: number) => ['', <Text key="l" style={[s.italic, { textAlign: 'center' }]}>{label}</Text>, '', '', '', '', '', money(amount)];

  return (
    <Document title={`${challan ? 'Delivery Challan' : 'Invoice'} ${bill.invoiceNo} - ${bill.buyer.name}`} author={seller.name} creator="YOYO GEMS admin">
      <Page size="A4" style={s.page}>
        <View style={s.box}>
          <Text style={[s.title, challan ? { fontFamily: 'Times-Bold', fontSize: 20 } : {}]}>{W.pdfTitle}</Text>

          {/* Seller | Invoice No., Dated, Delivery Note, Terms, Refs */}
          <View style={s.band}>
            <View style={s.left}>
              <Text style={[s.line, s.bold]}>{seller.name}</Text>
              {sellerLines.map((l, i) => <Text key={i} style={s.line}>{l}</Text>)}
            </View>
            <View style={s.right}>
              <View style={s.pair}>
                <View style={s.cellA}><Text>{W.numberLabel} <Text style={s.bold}>{bill.invoiceNo}</Text></Text></View>
                <View style={s.cellB}><Text>Dated:</Text><Text style={s.bold}>{ddmmyyyy(bill.date)}</Text></View>
              </View>
              {pair('Delivery Note', r.deliveryNote, 'Mode/Terms of Payment', r.paymentTerms)}
              {pair("Supplier's Ref.", r.supplierRef, 'Other Reference(s)', r.otherRefs, true)}
            </View>
          </View>

          {/* Buyer | Order No., Dispatch, Destination, Terms of Delivery */}
          <View style={s.band}>
            <View style={s.left}>
              <Text style={s.line}>BUYER</Text>
              <Text style={[s.line, s.bold]}>{bill.buyer.name}</Text>
              {buyerLines.map((l, i) => <Text key={i} style={s.line}>{l}</Text>)}
              <Text style={[s.line, { marginTop: 4 }]}>GSTIN:{bill.buyer.gstin || 'UNREGISTERED'}</Text>
              <Text style={s.line}>E -Mail:-{bill.buyer.email ? ` ${bill.buyer.email}` : ''}</Text>
            </View>
            <View style={s.right}>
              {pair("Buyer's Order No.", r.buyerOrderNo, 'Dated', r.buyerOrderDate)}
              {pair('Dispatch Doc. No.', r.dispatchDocNo, 'Delivery Note Date', r.deliveryNoteDate)}
              {pair('Dispatch through', r.dispatchThrough, 'Destination', r.destination)}
              <View style={[s.cellB, { flexGrow: 0 }]}><Text>Terms of Delivery{r.termsOfDelivery ? ': ' : ''}{r.termsOfDelivery ? <Text style={s.bold}>{r.termsOfDelivery}</Text> : null}</Text></View>
            </View>
          </View>

          {/* Goods */}
          <View style={s.row}>
            {['SI NO', 'Description of Goods', 'HSN/SAC', 'Quantity', 'Rate', 'Per', 'Disc %', 'Amount'].map((h, i) => (
              <Text key={h} style={[s.th, { width: w(i), fontSize: i === 0 ? 6.5 : 8.6 }, i === 7 ? { borderRightWidth: 0 } : {}]}>{h}</Text>
            ))}
          </View>
          {bill.lines.map((l, i) => (
            <GoodsRow s={s} key={i} cells={[String(i + 1), <Text key="d" style={s.center}>{l.description}</Text>, <Text key="h" style={s.center}>{l.hsn}</Text>, qty(l.qty), rate(l.rate), l.unit, l.disc ? String(l.disc) : '', money(t.lineAmounts[i])]} />
          ))}
          {Array.from({ length: blank }, (_, i) => <GoodsRow s={s} key={`b${i}`} cells={['', ' ', '', '', '', '', '', '']} />)}
          {igst ? <GoodsRow s={s} cells={taxCells('IGST', t.igst)} /> : <><GoodsRow s={s} cells={taxCells('CGST', t.cgst)} /><GoodsRow s={s} cells={taxCells('SGST', t.sgst)} /></>}
          <GoodsRow s={s} cells={taxCells('Rounded off', t.roundOff)} />
          <GoodsRow s={s} cells={[' ', '', '', '', '', '', '', '']} />
          <GoodsRow
            s={s}
            style={{ borderTopWidth: B, borderBottomWidth: B, borderColor: C }}
            cells={['', <Text key="t" style={s.center}>Total</Text>, '', qty(t.totalQty), '', '', '', <Text key="a" style={[s.num, s.bold]}>{money(t.total)}</Text>]}
          />
          <View style={[s.row, { justifyContent: 'flex-end', borderBottomWidth: B, borderColor: C }]}>
            <Text style={{ padding: 2.5 }}>E.& O.E.</Text>
          </View>

          {/* Tax summary */}
          <View style={[s.row, { borderBottomWidth: B, borderColor: C }]}>
            <View style={[s.td, { width: w(0, 1), paddingVertical: 3 }]}><Text>Amount Chargeable (in words): {amountInWords(t.total)}</Text></View>
            <View style={[s.td, { width: w(2), justifyContent: 'center' }]}><Text style={s.center}>Taxable Value</Text></View>
            <View style={{ width: w(3, 6), borderRightWidth: B, borderColor: C }}>
              {igst ? (
                <>
                  <Text style={[s.center, { borderBottomWidth: B, borderColor: C, padding: 2 }]}>IGST</Text>
                  <View style={s.row}>
                    <Text style={[s.center, { width: '50%', padding: 2, borderRightWidth: B, borderColor: C }]}>Rate</Text>
                    <Text style={[s.center, { width: '50%', padding: 2 }]}>Amount</Text>
                  </View>
                </>
              ) : (
                <View style={s.row}>
                  {['Central Tax', 'State Tax'].map((h, i) => (
                    <View key={h} style={{ width: '50%', borderRightWidth: i === 0 ? B : 0, borderColor: C }}>
                      <Text style={[s.center, { borderBottomWidth: B, borderColor: C, padding: 2 }]}>{h}</Text>
                      <View style={s.row}>
                        <Text style={[s.center, { width: '50%', padding: 2, borderRightWidth: B, borderColor: C }]}>Rate</Text>
                        <Text style={[s.center, { width: '50%', padding: 2 }]}>Amount</Text>
                      </View>
                    </View>
                  ))}
                </View>
              )}
            </View>
            <View style={{ width: w(7), justifyContent: 'center' }}><Text style={s.center}>Total</Text><Text style={s.center}>Tax</Text></View>
          </View>
          {[{ hsn: 'HSN /SAC', taxable: t.taxable, a: igst ? t.igst : t.cgst, b: t.sgst, total: t.tax, rate: true }, ...hsnRows.map((h) => ({ ...h, rate: false }))].map((h, i) => (
            <View key={i} style={[s.row, { borderBottomWidth: B, borderColor: C }]}>
              <View style={[s.td, { width: w(0, 1) }]}><Text style={s.center}>{h.hsn}</Text></View>
              <View style={[s.td, { width: w(2) }]}><Text style={s.num}>{money(h.taxable)}</Text></View>
              {igst ? (
                <>
                  <View style={[s.td, { width: w(3, 4) }]}><Text style={s.center}>{h.rate ? percentText(bill.taxRate) : ''}</Text></View>
                  <View style={[s.td, { width: w(5, 6) }]}><Text style={s.num}>{money(h.a)}</Text></View>
                </>
              ) : (
                <>
                  <View style={[s.td, { width: w(3) }]}><Text style={s.center}>{h.rate ? percentText(half) : ''}</Text></View>
                  <View style={[s.td, { width: w(4) }]}><Text style={s.num}>{money(h.a)}</Text></View>
                  <View style={[s.td, { width: w(5) }]}><Text style={s.center}>{h.rate ? percentText(half) : ''}</Text></View>
                  <View style={[s.td, { width: w(6) }]}><Text style={s.num}>{money(h.b)}</Text></View>
                </>
              )}
              <View style={[s.td, { width: w(7), borderRightWidth: 0 }]}><Text style={s.num}>{money(h.total)}</Text></View>
            </View>
          ))}
          <Text style={s.words}>Tax Amount (in words) :- {rupeesPaiseInWords(t.tax)}</Text>

          {/* Bank details and signature */}
          <View style={[s.row, { borderBottomWidth: B, borderColor: C }]}>
            <View style={{ width: LEFT }}>
              <Text style={{ paddingHorizontal: 3, paddingTop: 2 }}>Bank Details:</Text>
              <View style={{ borderTopWidth: B, borderRightWidth: B, borderColor: C, padding: 3 }}>
                {(seller.bankLines || ' ').split('\n').map((l, i) => <Text key={i} style={s.line}>{l}</Text>)}
              </View>
            </View>
            <View style={{ flexGrow: 1, justifyContent: 'flex-end', paddingTop: 16 }}>
              <View style={{ borderTopWidth: B, borderLeftWidth: B, borderColor: C, marginLeft: 22, paddingTop: 26, paddingRight: 3, paddingBottom: 1, alignItems: 'flex-end' }}>
                <Text style={[s.italic, { paddingRight: 30 }]}>{seller.signFor}</Text>
                <Text style={{ textAlign: 'right', marginTop: 3 }}>Authorised Signatory</Text>
              </View>
            </View>
          </View>
          <View style={[s.row, { borderBottomWidth: B, borderColor: C }]}>
            <Text style={{ width: LEFT, padding: 3, borderRightWidth: B, borderColor: C, fontSize: 8 }}>{seller.declaration}</Text>
          </View>
          <View style={{ paddingVertical: 3 }}>
            {seller.footerLines.split('\n').filter(Boolean).map((l, i) => (
              <Text key={i} style={[s.center, i > 0 && !challan ? s.mono : { fontSize: challan ? 9 : 8 }]}>{l}</Text>
            ))}
          </View>
        </View>
        {bill.cancelled ? <Text style={{ position: 'absolute', top: 360, left: 0, right: 0, textAlign: 'center', fontSize: 64, color: '#c0392b', opacity: 0.35, transform: 'rotate(-30deg)' }}>CANCELLED</Text> : null}
      </Page>
    </Document>
  );
}

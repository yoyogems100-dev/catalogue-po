import { Document, Page, Text, View, Image, StyleSheet } from '@react-pdf/renderer';
import { PDF_BRAND_TAGLINE } from './brand';
import { priceUnitLabel } from '../price-unit';
import { printDate } from '../price-list-options';
import { PageWatermark } from './PageWatermark';

export type PriceListGroup = { id: number; name: string; colors?: string[] };
export type PriceListRow = { sizeMm: string; prices: Record<number, number | null> }; // groupId -> INR price
export type PriceListShapeSection = { shapeName: string; rows: PriceListRow[] };

export type PriceListData = {
  categoryName: string;
  generatedAt: string;
  groups: PriceListGroup[];
  /** False when the list covers a single shape: a table headed "Round" under
      a document already naming the category tells the reader nothing. */
  showShapeHeadings?: boolean;
  sections: PriceListShapeSection[];
  /** What one price buys -- "piece" for most categories, "strip" for Rainbow
      Corundum. Null falls back to "piece". */
  priceUnit?: string | null;
  logoUrl: string;
  contactWhatsapp: string | null;
  contactLocation: string | null;
  /** Who this copy is for, printed as PREPARED FOR. */
  customerName?: string | null;
  /** The date to print (YYYY-MM-DD); else the day it was generated. */
  date?: string | null;
};

const styles = StyleSheet.create({
  page: { padding: 32, fontSize: 8.5, fontFamily: 'Helvetica', color: '#3A3F44' },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 2,
    borderBottomColor: '#9C7A25',
    borderBottomStyle: 'solid',
    paddingBottom: 12,
    marginBottom: 14
  },
  brandBlock: { width: 230 },
  logo: { width: 190, height: 54, objectFit: 'contain', objectPosition: 'left center' },
  tagline: { marginTop: 2, fontSize: 7, color: '#756e5c', letterSpacing: 0.15 },
  docType: { fontSize: 15, color: '#9C7A25', fontFamily: 'Helvetica-Bold', textAlign: 'right' },
  docMeta: { fontSize: 8.5, color: '#756e5c', textAlign: 'right', marginTop: 2 },
  metaBar: {
    flexDirection: 'row', justifyContent: 'space-between', backgroundColor: '#F3EFE4',
    paddingVertical: 6, paddingHorizontal: 10, marginBottom: 16
  },
  metaLabel: { fontSize: 7.5, color: '#6B5A3E', letterSpacing: 0.4 },
  metaValue: { fontSize: 9, color: '#12233F', fontFamily: 'Helvetica-Bold', marginTop: 1 },
  colorLegend: { marginBottom: 10, borderWidth: 0.8, borderColor: '#d8cfb7', borderStyle: 'solid' },
  colorLegendTitle: { paddingVertical: 5, paddingHorizontal: 8, backgroundColor: '#12233F', color: '#fff', fontSize: 7.5, fontFamily: 'Helvetica-Bold', letterSpacing: 0.4 },
  colorLegendGrid: { flexDirection: 'row', flexWrap: 'wrap', paddingVertical: 3, paddingHorizontal: 5 },
  colorLegendItem: { width: '50%', paddingVertical: 3, paddingHorizontal: 4, flexDirection: 'row' },
  colorLegendGroup: { width: 82, fontSize: 7, color: '#9C7A25', fontFamily: 'Helvetica-Bold' },
  colorLegendNames: { flex: 1, fontSize: 6.8, color: '#3A3F44', lineHeight: 1.25 },
  shapeHeading: {
    fontSize: 11, color: '#12233F', fontFamily: 'Helvetica-Bold', marginTop: 14, marginBottom: 6,
    borderLeftWidth: 3, borderLeftColor: '#9C7A25', borderLeftStyle: 'solid', paddingLeft: 6
  },
  tableHeaderRow: { flexDirection: 'row', backgroundColor: '#12233F', paddingVertical: 5 },
  tableHeaderCell: { color: '#fff', fontSize: 7, fontFamily: 'Helvetica-Bold', textAlign: 'center' },
  tableRow: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: '#e4ddc9', borderBottomStyle: 'solid', paddingVertical: 4 },
  tableRowAlt: { backgroundColor: '#FAF8F3' },
  sizeCell: { fontSize: 8, fontFamily: 'Helvetica-Bold', color: '#12233F', textAlign: 'center' },
  priceCell: { textAlign: 'center' },
  priceInr: { fontSize: 7.5, color: '#9C7A25', fontFamily: 'Helvetica-Bold' },
  dash: { fontSize: 7.5, color: '#c9c2ac', textAlign: 'center' },
  comment: { marginTop: 18, fontSize: 9.5, color: '#756e5c' },
  footer: {
    position: 'absolute', bottom: 20, left: 32, right: 32, fontSize: 7.5, color: '#756e5c',
    textAlign: 'center', borderTopWidth: 1, borderTopColor: '#e4ddc9', borderTopStyle: 'solid', paddingTop: 6
  }
});

// Bare numbers: the currency is stated once in the meta bar, so repeating a
// symbol in every cell of a whole page of prices only adds noise. (When one is
// needed it is "Rs." not "₹" -- the default Helvetica PDF font has no glyph for
// the Rupee sign (U+20B9) and renders it as a broken/superscript character.)
function money(n: number | null, paise = false) {
  if (n === null) return null;
  return n.toLocaleString('en-IN', { minimumFractionDigits: paise ? 2 : 0, maximumFractionDigits: 2 });
}

// Rows a table can hold and still fit on one landscape page beneath the
// masthead, the meta bar and the colour legend. A longer table is cut into
// chunks of this size, each one an unbreakable block carrying its own column
// header, so a table that runs past page one keeps its headings instead of
// continuing as three unlabelled columns of numbers.
//
// The chunking also avoids a react-pdf trap: a wrap={false} block TALLER than
// the page made it squeeze the whole page to fit, collapsing the masthead onto
// the rule and printing every meta label on top of its own value.
const ROWS_PER_PAGE = 16;

function chunkRows(rows: PriceListRow[]): PriceListRow[][] {
  if (rows.length <= ROWS_PER_PAGE) return [rows];
  const chunks: PriceListRow[][] = [];
  for (let i = 0; i < rows.length; i += ROWS_PER_PAGE) chunks.push(rows.slice(i, i + ROWS_PER_PAGE));
  return chunks;
}

/** One category's pages, so several can share one document (the all-categories download). */
export function PriceListPdfPage({ data }: { data: PriceListData }) {
  // A single price column stretched to 88% of a landscape page put one number
  // adrift in the middle of it. Two columns split evenly instead.
  const sizeColW = data.groups.length <= 1 ? 50 : 12;
  const groupColW = data.groups.length > 0 ? (100 - sizeColW) / data.groups.length : 0;
  // When any price has paise, every price shows two decimals (1.00, 1.10,
  // 0.75) so the column lines up instead of mixing 1, 1.1 and 0.75.
  const paise = data.sections.some((sec) => sec.rows.some((r) => Object.values(r.prices).some((v) => v !== null && !Number.isInteger(v))));

  return (
      <Page size="A4" orientation="landscape" style={styles.page}>
        <PageWatermark landscape />
        <View style={styles.headerRow}>
          <View style={styles.brandBlock}>
            {data.logoUrl ? <Image src={data.logoUrl} style={styles.logo} /> : <Text style={styles.docType}>YOYO GEMS</Text>}
            <Text style={styles.tagline}>{PDF_BRAND_TAGLINE}</Text>
          </View>
          <View>
            <Text style={styles.docType}>Price List</Text>
            <Text style={styles.docMeta}>
              {data.date ? printDate(data.date) : `Generated ${new Date(data.generatedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}`}
            </Text>
          </View>
        </View>

        <View style={styles.metaBar}>
          <View>
            <Text style={styles.metaLabel}>CATEGORY</Text>
            <Text style={styles.metaValue}>{data.categoryName}</Text>
          </View>
          {data.customerName ? (
            <View>
              <Text style={styles.metaLabel}>PREPARED FOR</Text>
              <Text style={styles.metaValue}>{data.customerName}</Text>
            </View>
          ) : null}
          <View>
            <Text style={styles.metaLabel}>CURRENCY</Text>
            <Text style={styles.metaValue}>INR (Rs.) per {priceUnitLabel(data.priceUnit)}</Text>
          </View>
        </View>

        {data.groups.some((g) => (g.colors?.length || 0) > 0) && <View style={styles.colorLegend} wrap={false}>
          <Text style={styles.colorLegendTitle}>CURRENTLY AVAILABLE COLORS ({data.groups.reduce((count, group) => count + (group.colors?.length || 0), 0)})</Text>
          <View style={styles.colorLegendGrid}>
            {data.groups.map((group) => (
              <View key={group.id} style={styles.colorLegendItem}>
                {/* With one column there is no group to name -- repeating
                    "Price" beside the colours it covers says nothing. */}
                {data.groups.length > 1 && <Text style={styles.colorLegendGroup}>{group.name}</Text>}
                <Text style={styles.colorLegendNames}>{(group.colors || []).join(', ')}</Text>
              </View>
            ))}
          </View>
        </View>}

        {/* A category with no price saved yet used to export a header and an
            expanse of blank paper, which reads as a broken download. */}
        {data.sections.length === 0 && (
          <Text style={styles.comment}>No prices have been saved for this category yet.</Text>
        )}

        {data.sections.map((section, si) =>
          chunkRows(section.rows).map((rows, ci) => (
            <View key={`${si}-${ci}`} wrap={false}>
              {/* The shape is named once, over the first chunk -- a repeated
                  "Round" on each continuation page would read as a new shape. */}
              {data.showShapeHeadings !== false && ci === 0 && <Text style={styles.shapeHeading}>{section.shapeName}</Text>}
              <View style={styles.tableHeaderRow}>
                <Text style={[styles.tableHeaderCell, { width: `${sizeColW}%` }]}>Size (mm)</Text>
                {data.groups.map((g) => (
                  <Text key={g.id} style={[styles.tableHeaderCell, { width: `${groupColW}%` }]}>{g.name}</Text>
                ))}
              </View>
              {rows.map((row, ri) => (
                <View key={ri} style={[styles.tableRow, ri % 2 === 1 ? styles.tableRowAlt : {}]}>
                  <Text style={[styles.sizeCell, { width: `${sizeColW}%` }]}>{row.sizeMm}</Text>
                  {data.groups.map((g) => {
                    const price = row.prices[g.id] ?? null;
                    return (
                      <View key={g.id} style={[styles.priceCell, { width: `${groupColW}%` }]}>
                        {price === null ? (
                          <Text style={styles.dash}>--</Text>
                        ) : (
                          <Text style={styles.priceInr}>{money(price, paise)}</Text>
                        )}
                      </View>
                    );
                  })}
                </View>
              ))}
            </View>
          ))
        )}

        <Text style={styles.footer}>
          {[data.contactLocation, data.contactWhatsapp ? `WhatsApp: ${data.contactWhatsapp}` : null].filter(Boolean).join('   ·   ')}
          {'\n'}Prices are indicative and subject to change without notice. This is a computer-generated document from YOYO GEMS.
        </Text>
      </Page>
  );
}

export default function PriceListPdfDocument({ data }: { data: PriceListData }) {
  return (
    <Document>
      <PriceListPdfPage data={data} />
    </Document>
  );
}

import path from 'node:path';
import { Document, Page, Text, View, Image, StyleSheet, Font } from '@react-pdf/renderer';
import { CURRENCY_SIGN, formatPrice, type PriceCurrency } from '../price-currency';
import { PDF_BRAND_TAGLINE, PRICE_LIST_STATEMENT } from './brand';
import { priceUnitLabel } from '../price-unit';
import { printDate } from '../price-list-options';
import { PageWatermark } from './PageWatermark';
import { mergeTwinSizes } from './merge-twin-sizes';
import { PAIRS_FROM_ROWS, splitByColour } from './split-by-colour';
import { packStones, STONE_CELL, STONES_PER_ROW, type PriceListColorStones } from './pack-stones';

export type PriceListGroup = { id: number; name: string; colors?: string[] };
export type PriceListRow = { sizeMm: string; prices: Record<number, number | null> }; // groupId -> INR price
export type PriceListShapeSection = { shapeName: string; rows: PriceListRow[]; image?: string | null }; // image: data URL, beside the table

/** Each colour once: a stone in that colour, with its code. */
export type PriceListColorChart = { color: string; image: string }[];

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
  /** Which prices the table holds; shown only as ₹ / ¥ beside each price. */
  currency?: PriceCurrency;
  logoUrl: string;
  contactWhatsapp: string | null;
  contactLocation: string | null;
  /** Who this copy is for, printed as PREPARED FOR. */
  customerName?: string | null;
  /** The date to print (YYYY-MM-DD); else the day it was generated. */
  date?: string | null;
  /** Printed as a last page of reference photos. */
  colorChart?: PriceListColorChart | null;
  /** Printed under the table, in place of the list of colour names. */
  colorStones?: PriceListColorStones | null;
};

// Helvetica has no Rupee sign (U+20B9), so the sign alone is set in Geist --
// the watermark typeface, already traced into every /api route.
const SIGN_FONT = 'PriceSign';
Font.register({ family: SIGN_FONT, src: path.join(process.cwd(), 'assets/fonts/Geist-Regular.ttf') });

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
  photoRow: { flexDirection: 'row' },
  shapePhoto: { width: 54, height: 54, marginTop: 14, marginRight: 12, objectFit: 'contain' },
  photoTable: { flex: 1 },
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
  priceSign: { fontFamily: SIGN_FONT, fontSize: 7 },
  dash: { fontSize: 7.5, color: '#c9c2ac', textAlign: 'center' },
  comment: { marginTop: 18, fontSize: 9.5, color: '#756e5c' },
  chartGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  chartNote: { fontSize: 9, color: '#3A3F44', marginBottom: 10, lineHeight: 1.35 },
  chartCell: { width: '12.5%', alignItems: 'center', marginBottom: 10 },
  chartStone: { width: 88, height: 88, borderRadius: 44 },
  chartCode: { fontSize: 8.5, color: '#12233F', fontFamily: 'Helvetica-Bold', marginTop: 2 },
  stoneRow: { flexDirection: 'row', marginBottom: 4 },
  stoneGroupName: { fontSize: 7.5, color: '#9C7A25', fontFamily: 'Helvetica-Bold', borderBottomWidth: 0.8, borderBottomColor: '#d8cfb7', borderBottomStyle: 'solid', paddingBottom: 2, marginBottom: 4, marginRight: 6 },
  stoneCell: { alignItems: 'center', marginBottom: 2 },
  stoneImage: { width: 42, height: 42, borderRadius: 21 },
  stoneCode: { fontSize: 7.5, color: '#12233F', fontFamily: 'Helvetica-Bold', marginTop: 2 },
  stoneName: { fontSize: 6.2, color: '#3A3F44', textAlign: 'center', marginTop: 1 },
  statement: { position: 'absolute', bottom: 9, left: 32, right: 32, fontSize: 6.5, color: '#756e5c', textAlign: 'center' },
  footer: {
    position: 'absolute', bottom: 20, left: 32, right: 32, fontSize: 7.5, color: '#756e5c',
    textAlign: 'center', borderTopWidth: 1, borderTopColor: '#e4ddc9', borderTopStyle: 'solid', paddingTop: 6
  }
});

// Each price carries its sign (₹ or ¥) instead of a "Currency" line in the
// meta bar -- the owner's call: the sign alone says which it is.
function money(n: number | null, paise = false, currency: PriceCurrency = 'INR') {
  if (n === null) return null;
  return formatPrice(n, paise, currency);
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

// The first table shares page one with the masthead and colour key, so its
// first block is shorter -- a full 16-row block left page one holding only
// the key, then a page break.
const FIRST_PAGE_ROWS = 9;
const FIRST_PAGE_ROWS_NO_LEGEND = 12;

function chunkRows(rows: PriceListRow[], first = ROWS_PER_PAGE): PriceListRow[][] {
  if (rows.length <= first) return [rows];
  const chunks: PriceListRow[][] = [rows.slice(0, first)];
  for (let i = first; i < rows.length; i += ROWS_PER_PAGE) chunks.push(rows.slice(i, i + ROWS_PER_PAGE));
  return chunks;
}

const PAIRS_PER_LINE = 5;

export function pairLines(rows: PriceListRow[], perLine = PAIRS_PER_LINE): (PriceListRow | null)[][] {
  const height = Math.ceil(rows.length / perLine);
  return Array.from({ length: height }, (_, r) => Array.from({ length: perLine }, (_, c) => rows[c * height + r] ?? null));
}

function Masthead({ data, title }: { data: PriceListData; title: string }) {
  return (
    <View style={styles.headerRow}>
      <View style={styles.brandBlock}>
        {data.logoUrl ? <Image src={data.logoUrl} style={styles.logo} /> : <Text style={styles.docType}>YOYO GEMS</Text>}
        <Text style={styles.tagline}>{PDF_BRAND_TAGLINE}</Text>
      </View>
      <View>
        <Text style={styles.docType}>{title}</Text>
        <Text style={styles.docMeta}>
          {data.date ? printDate(data.date) : `Generated ${new Date(data.generatedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}`}
        </Text>
      </View>
    </View>
  );
}

function PageFooter({ data }: { data: PriceListData }) {
  return (
    <Text style={styles.footer}>
      {[data.contactLocation, data.contactWhatsapp ? `WhatsApp: ${data.contactWhatsapp}` : null].filter(Boolean).join('   ·   ')}
      {'\n'}Prices are indicative and subject to change without notice.
    </Text>
  );
}

function ColorStones({ groups }: { groups: PriceListColorStones }) {
  return (
    <View>
      <Text style={styles.shapeHeading}>Colours by price group</Text>
      {packStones(groups).map((row) => (
        <View key={row[0].name} style={styles.stoneRow} wrap={false}>
          {row.map((g) => (
            <View key={g.name} style={{ width: STONE_CELL * Math.min(g.stones.length, STONES_PER_ROW) }}>
              <Text style={styles.stoneGroupName}>{g.name}</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                {g.stones.map((s) => {
                  // "F-01 China Red" prints as its code over its name.
                  const [, code, name] = s.color.match(/^([A-Z]-\d+)\s+(.+)$/) || [null, s.color, ''];
                  return (
                    <View key={s.color} style={[styles.stoneCell, { width: STONE_CELL }]}>
                      {s.image ? <Image src={s.image} style={styles.stoneImage} /> : <View style={styles.stoneImage} />}
                      <Text style={styles.stoneCode}>{code}</Text>
                      <Text style={[styles.stoneName, { width: STONE_CELL - 4 }]}>{name}</Text>
                    </View>
                  );
                })}
              </View>
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

function ColorChartPage({ data, chart }: { data: PriceListData; chart: PriceListColorChart }) {
  return (
    <Page size="A4" orientation="landscape" style={styles.page}>
      <PageWatermark landscape />
      <Text style={styles.statement} fixed>{PRICE_LIST_STATEMENT}</Text>
      <Masthead data={data} title={`${data.categoryName} Colour Reference`} />
      <Text style={styles.chartNote}>
        Colour reference for all {data.categoryName} shapes{data.sections.length > 1 ? `: ${data.sections.map((section) => section.shapeName).join(', ')}.` : '.'}
      </Text>
      <View style={styles.chartGrid}>
        {chart.map((stone) => (
          <View key={stone.color} style={styles.chartCell} wrap={false}>
            <Image src={stone.image} style={styles.chartStone} />
            <Text style={styles.chartCode}>{stone.color}</Text>
          </View>
        ))}
      </View>
      <PageFooter data={data} />
    </Page>
  );
}

/** One category's pages, so several can share one document (the all-categories download). */
export function PriceListPdfPage({ data: list }: { data: PriceListData }) {
  const data = splitByColour({ ...list, sections: list.sections.map((sec) => ({ ...sec, rows: mergeTwinSizes(sec.rows) })) });
  // A single price column stretched to 88% of a landscape page put one number
  // adrift in the middle of it. Two columns split evenly instead.
  const sizeColW = data.groups.length <= 1 ? 50 : 12;
  const groupColW = data.groups.length > 0 ? (100 - sizeColW) / data.groups.length : 0;
  // When any price has paise, every price shows two decimals (1.00, 1.10,
  // 0.75) so the column lines up instead of mixing 1, 1.1 and 0.75.
  const sign = CURRENCY_SIGN[data.currency || 'INR'];
  const paise = data.sections.some((sec) => sec.rows.some((r) => Object.values(r.prices).some((v) => v !== null && !Number.isInteger(v))));
  // Shape photos are only drawn in this layout, so a short list with photos uses it too.
  const pairs = data.groups.length === 1 && (data.sections.some((sec) => sec.image) || data.sections.reduce((n, sec) => n + sec.rows.length, 0) >= PAIRS_FROM_ROWS);
  // The key says which colours each column covers. When some column has none
  // linked (Nano's grades and shades), a key of the few that do reads as if
  // the others weren't available, and the headings already name every colour.
  const legend = !data.colorStones && data.groups.length > 0 && data.groups.every((g) => (g.colors?.length || 0) > 0);
  const pairColW = 100 / PAIRS_PER_LINE / 2;

  return (
    <>
      <Page size="A4" orientation="landscape" style={styles.page}>
        <PageWatermark landscape />
        <Text style={styles.statement} fixed>{PRICE_LIST_STATEMENT}</Text>
        <Masthead data={data} title="Price List" />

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
            <Text style={styles.metaLabel}>PRICE PER</Text>
            <Text style={styles.metaValue}>{priceUnitLabel(data.priceUnit).replace(/^./, (c) => c.toUpperCase())}</Text>
          </View>
        </View>

        {legend && <View style={styles.colorLegend} wrap={false}>
          <Text style={styles.colorLegendTitle}>CURRENTLY AVAILABLE COLORS ({data.groups.reduce((count, group) => count + (group.colors?.length || 0), 0)})</Text>
          <View style={styles.colorLegendGrid}>
            {data.groups.filter((group) => (group.colors?.length || 0) > 0).map((group) => (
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

        {pairs && data.sections.map((section, si) => (
          <View key={si} wrap={false} style={section.image ? styles.photoRow : {}}>
            {section.image ? <Image src={section.image} style={styles.shapePhoto} /> : null}
            <View style={section.image ? styles.photoTable : {}}>
            {data.showShapeHeadings !== false && <Text style={styles.shapeHeading}>{section.shapeName}</Text>}
            <View style={styles.tableHeaderRow}>
              {Array.from({ length: Math.min(PAIRS_PER_LINE, section.rows.length) }, (_, c) => [
                <Text key={`s${c}`} style={[styles.tableHeaderCell, { width: `${pairColW}%` }]}>Size (mm)</Text>,
                <Text key={`p${c}`} style={[styles.tableHeaderCell, { width: `${pairColW}%` }]}>{data.groups[0].name}</Text>
              ])}
            </View>
            {pairLines(section.rows).map((line, ri) => (
              <View key={ri} style={[styles.tableRow, ri % 2 === 1 ? styles.tableRowAlt : {}]}>
                {line.map((row, c) => {
                  const price = row?.prices[data.groups[0].id] ?? null;
                  return [
                    <Text key={`s${c}`} style={[styles.sizeCell, { width: `${pairColW}%` }]}>{row?.sizeMm || ''}</Text>,
                    <View key={`p${c}`} style={[styles.priceCell, { width: `${pairColW}%` }]}>
                      {price === null ? null : <Text style={styles.priceInr}><Text style={styles.priceSign}>{sign}</Text>{money(price, paise, data.currency)}</Text>}
                    </View>
                  ];
                })}
              </View>
            ))}
            </View>
          </View>
        ))}

        {!pairs && data.sections.map((section, si) =>
          chunkRows(section.rows, si > 0 ? ROWS_PER_PAGE : legend ? FIRST_PAGE_ROWS : FIRST_PAGE_ROWS_NO_LEGEND).map((rows, ci) => (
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
                          <Text style={styles.priceInr}><Text style={styles.priceSign}>{sign}</Text>{money(price, paise, data.currency)}</Text>
                        )}
                      </View>
                    );
                  })}
                </View>
              ))}
            </View>
          ))
        )}

        {data.colorStones ? <ColorStones groups={data.colorStones} /> : null}

        <PageFooter data={data} />
      </Page>
      {data.colorChart ? <ColorChartPage data={data} chart={data.colorChart} /> : null}
    </>
  );
}

export default function PriceListPdfDocument({ data }: { data: PriceListData }) {
  return (
    <Document>
      <PriceListPdfPage data={data} />
    </Document>
  );
}

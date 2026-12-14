import { Document, Page, Text, View, Image, StyleSheet } from '@react-pdf/renderer';
import { PDF_BRAND_TAGLINE } from './brand';
import { IVORY } from './ivory';
import { PageWatermark } from './PageWatermark';
import { BODY_H, CONTENT_W, HEAD_H, PAD, TILE_H, TILE_W, colourChart, layoutCuts, type CutsPdfSection } from './cuts-layout';

export type CutsPdfData = { title: string; sections: CutsPdfSection[]; logoUrl: string | null };

const INK = '#12233F', NAVY = '#1B3A6B', GOLD = '#9C7A25', GREY = '#6b6451', LINE = '#e2d9c3';
const CODE_W = 74;

const css = StyleSheet.create({
  page: { paddingTop: PAD, paddingHorizontal: PAD, paddingBottom: 50, backgroundColor: IVORY, color: INK, fontFamily: 'Helvetica', fontSize: 8 },
  masthead: { height: 50, marginBottom: 12, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: GOLD },
  logo: { width: 140, height: 40, objectFit: 'contain', objectPosition: 'left center' },
  mastTitle: { fontFamily: 'Times-Roman', fontSize: 13, color: NAVY },
  footer: { position: 'absolute', left: PAD, right: PAD, bottom: 20, paddingTop: 7, borderTopWidth: 0.6, borderTopColor: LINE, flexDirection: 'row', justifyContent: 'space-between', color: GREY, fontSize: 7 },
  cutHead: { height: HEAD_H, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', paddingBottom: 6 },
  cutName: { fontFamily: 'Times-Roman', fontSize: 23, color: NAVY },
  count: { fontSize: 8, color: GOLD, letterSpacing: 0.6, paddingBottom: 3 },
  row: { flexDirection: 'row' },
  tile: { width: TILE_W, height: TILE_H, alignItems: 'center' },
  stone: { width: TILE_W - 4, height: TILE_W - 4 },
  code: { marginTop: -5, fontFamily: 'Helvetica-Bold', fontSize: 9, color: INK, letterSpacing: 0.3 },
  cover: { flex: 1, alignItems: 'center', paddingTop: 34 },
  coverLogo: { width: 250, height: 72, objectFit: 'contain' },
  coverTitle: { marginTop: 44, fontFamily: 'Times-Roman', fontSize: 56, color: NAVY, letterSpacing: 2 },
  coverSub: { marginTop: 6, fontFamily: 'Times-Italic', fontSize: 19, color: GOLD },
  coverStones: { marginTop: 34, width: CONTENT_W, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center' },
  coverCut: { marginTop: -6, marginBottom: 12, fontFamily: 'Times-Roman', fontSize: 12, color: INK, textAlign: 'center' },
  chartRow: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 0.5, borderBottomColor: LINE },
  chartCode: { width: CODE_W, fontFamily: 'Helvetica-Bold', fontSize: 8.5 },
  chartCut: { flex: 1, textAlign: 'center', fontFamily: 'Times-Roman', fontSize: 10, color: NAVY },
  chartCell: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  note: { marginTop: 9, fontSize: 7.5, color: GREY }
});

function Footer() {
  return (
    <View style={css.footer} fixed>
      <Text>YOYO GEMS · Jaipur · WhatsApp +91 90799 14601 · www.yoyogems.co.in</Text>
      <Text render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`} />
    </View>
  );
}

function Masthead({ data }: { data: CutsPdfData }) {
  return (
    <View style={css.masthead}>
      {data.logoUrl ? <Image src={data.logoUrl} style={css.logo} /> : <Text style={css.mastTitle}>YOYO GEMS</Text>}
      <Text style={css.mastTitle}>{data.title} Cuts & Colours</Text>
    </View>
  );
}

// The watermark is last on each page so it also lies over the stones, whose
// pictures are made from the clean, unmarked originals.
export default function CutsPdfDocument({ data }: { data: CutsPdfData }) {
  const { sections } = data;
  const coverSize = sections.length <= 4 ? 190 : 168;
  // Neighbouring cuts show different colours on the cover.
  const coverStones = sections.slice(0, 9).map((s, i) => ({ cut: s.cut, image: s.stones[Math.floor(((i * 0.38 + 0.2) % 1) * s.stones.length)].image }));
  return (
    <Document title={`${data.title} Cuts & Colours`} author="YOYO GEMS">
      <Page size="A4" style={css.page}>
        <View style={css.cover}>
          {data.logoUrl && <Image src={data.logoUrl} style={css.coverLogo} />}
          <Text style={css.coverTitle}>{data.title}</Text>
          <Text style={css.coverSub}>Cuts & Colours</Text>
          <View style={css.coverStones}>
            {coverStones.map((s) => (
              <View key={s.cut} style={{ width: coverSize, alignItems: 'center' }}>
                <Image src={s.image} style={{ width: coverSize - 8, height: coverSize - 8 }} />
                <Text style={css.coverCut}>{s.cut}</Text>
              </View>
            ))}
          </View>
        </View>
        <Text style={{ textAlign: 'center', color: GREY, fontSize: 8.5 }}>{PDF_BRAND_TAGLINE}</Text>
        <Footer />
        <PageWatermark />
      </Page>

      {layoutCuts(sections).map((blocks, i) => (
        <Page key={`cuts-${i}`} size="A4" style={css.page}>
          <Masthead data={data} />
          {blocks.map((b) => (
            <View key={b.cut} wrap={false}>
              <View style={css.cutHead}>
                <Text style={css.cutName}>{b.cut}</Text>
                <Text style={css.count}>{b.continued ? 'continued' : `${b.total} ${b.total === 1 ? 'colour' : 'colours'}`}</Text>
              </View>
              {b.rows.map((row, r) => (
                <View key={r} style={css.row}>
                  {row.map((s, c) => (
                    <View key={c} style={css.tile}>
                      <Image src={s.image} style={css.stone} />
                      <Text style={css.code}>{s.code}</Text>
                    </View>
                  ))}
                </View>
              ))}
            </View>
          ))}
          <Footer />
          <PageWatermark />
        </Page>
      ))}

      {sections.length > 1 && colourChart(sections).map((table, i) => {
        const rowH = Math.min(50, Math.floor((BODY_H - 90) / table.rows.length));
        return (
          <Page key={`chart-${i}`} size="A4" style={css.page}>
            <Masthead data={data} />
            <View style={css.cutHead}><Text style={css.cutName}>Colour chart</Text></View>
            <View style={[css.chartRow, { height: 30, borderBottomColor: GOLD, borderBottomWidth: 1 }]}>
              <Text style={css.chartCode}>Colour code</Text>
              {table.cuts.map((cut) => <Text key={cut} style={css.chartCut}>{cut}</Text>)}
            </View>
            {table.rows.map((row) => (
              <View key={row.code} style={[css.chartRow, { height: rowH }]}>
                <Text style={css.chartCode}>{row.code}</Text>
                {row.thumbs.map((t, c) => <View key={c} style={css.chartCell}>{t && <Image src={t} style={{ width: rowH - 2, height: rowH - 2 }} />}</View>)}
              </View>
            ))}
            <Text style={css.note}>A blank space means there is no photo of that colour here. Please ask us. Colours can look different on screen and in print.</Text>
            <Footer />
            <PageWatermark />
          </Page>
        );
      })}
    </Document>
  );
}

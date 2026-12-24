import path from 'path';
import { Document, Font, Page, Text, View, Image, StyleSheet } from '@react-pdf/renderer';
import { PDF_BRAND_TAGLINE } from './brand';
import { IVORY } from './ivory';
import { PageWatermark } from './PageWatermark';
import { CONTENT_W, COVER_H, COVER_LABEL_H, COVER_MAX, HEAD_H, OTHER_HEAD_H, PAD, coverGrid, layoutCuts, otherTileH, tileH, tileW, type CutsPdfSection, type OtherColours } from './cuts-layout';

/** `colours` is how many colours the category has; every cut is made in all of them. */
export type CutsPdfData = {
  title: string; colours: number; sections: CutsPdfSection[]; logoUrl: string | null;
  /** A PDF of one cut: no cover, and its missing colours come from here. */
  single?: { others: OtherColours | null };
};

const INK = '#12233F', NAVY = '#1B3A6B', GOLD = '#9C7A25', GREY = '#6b6451', LINE = '#e2d9c3';
// The brand's heading face. next.config.js ships assets/fonts with the API routes.
const SERIF = 'Playfair Display';
Font.register({ family: SERIF, src: path.join(process.cwd(), 'assets/fonts/PlayfairDisplay-SemiBold.ttf') });

const css = StyleSheet.create({
  page: { paddingTop: PAD, paddingHorizontal: PAD, paddingBottom: 50, backgroundColor: IVORY, color: INK, fontFamily: 'Helvetica', fontSize: 8 },
  masthead: { height: 50, marginBottom: 12, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: GOLD },
  logo: { width: 140, height: 40, objectFit: 'contain', objectPosition: 'left center' },
  mastTitle: { fontFamily: SERIF, fontSize: 13, color: NAVY },
  footer: { position: 'absolute', left: PAD, right: PAD, bottom: 20, paddingTop: 7, borderTopWidth: 0.6, borderTopColor: LINE, flexDirection: 'row', justifyContent: 'space-between', color: GREY, fontSize: 7 },
  cutHead: { height: HEAD_H, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', paddingBottom: 6 },
  cutName: { fontFamily: SERIF, fontSize: 21, color: NAVY },
  count: { fontSize: 8, color: GOLD, letterSpacing: 0.6, paddingBottom: 3 },
  row: { flexDirection: 'row' },
  code: { marginTop: -3, fontFamily: 'Helvetica-Bold', fontSize: 9, color: INK, letterSpacing: 0.3 },
  other: { height: OTHER_HEAD_H, paddingTop: 9, fontSize: 8, color: GREY },
  otherCode: { marginTop: -1, fontFamily: 'Helvetica-Bold', fontSize: 6.8, color: INK },
  coverLogo: { width: 250, height: 72, objectFit: 'contain' },
  coverTitle: { marginTop: 22, fontFamily: SERIF, fontSize: 50, color: NAVY, letterSpacing: 2 },
  coverSub: { marginTop: 4, fontFamily: 'Times-Italic', fontSize: 19, color: GOLD },
  coverCount: { marginTop: 7, fontSize: 8.5, color: GREY, letterSpacing: 0.6 },
  coverStones: { marginTop: 20, height: COVER_H, width: CONTENT_W, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignContent: 'center' },
  coverCut: { height: COVER_LABEL_H, paddingTop: 2, fontFamily: SERIF, color: INK, textAlign: 'center' },
  coverFoot: { position: 'absolute', left: PAD, right: PAD, bottom: 50, textAlign: 'center', color: GREY }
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
  const shown = sections.slice(0, COVER_MAX);
  const grid = coverGrid(shown.length);
  // Neighbouring cuts show different colours on the cover.
  const coverStones = shown.map((s, i) => ({ cut: s.cut, image: s.stones[Math.floor(((i * 0.38 + 0.2) % 1) * s.stones.length)].image }));
  const pages = data.single ? layoutCuts(sections, [data.single.others]) : layoutCuts(sections);
  return (
    <Document title={data.single ? `${data.title} ${sections[0].cut}` : `${data.title} Cuts & Colours`} author="YOYO GEMS">
      {!data.single && <Page size="A4" style={css.page}>
        <View style={{ alignItems: 'center', paddingTop: 14 }} wrap={false}>
          {data.logoUrl && <Image src={data.logoUrl} style={css.coverLogo} />}
          <Text style={css.coverTitle}>{data.title}</Text>
          <Text style={css.coverSub}>Cuts & Colours</Text>
          <Text style={css.coverCount}>Every cut available in all {data.colours} {data.title} colours</Text>
          <View style={css.coverStones}>
            {coverStones.map((s) => (
              <View key={s.cut} style={{ width: Math.floor(CONTENT_W / grid.cols), alignItems: 'center' }}>
                <Image src={s.image} style={{ width: grid.size, height: grid.size }} />
                <Text style={[css.coverCut, { fontSize: grid.size > 150 ? 13 : 10.5 }]}>{s.cut}</Text>
              </View>
            ))}
          </View>
        </View>
        <View style={css.coverFoot}>
          <Text style={{ fontSize: 8.5 }}>{PDF_BRAND_TAGLINE}</Text>
          <Text style={{ marginTop: 5, fontSize: 7 }}>Colours can look different on screen and in print.</Text>
        </View>
        <Footer />
        <PageWatermark />
      </Page>}

      {pages.map((blocks, i) => (
        <Page key={`cuts-${i}`} size="A4" style={css.page}>
          <Masthead data={data} />
          {blocks.map((b) => (
            <View key={b.cut} wrap={false}>
              <View style={css.cutHead}>
                <Text style={css.cutName}>{b.cut}</Text>
                <Text style={css.count}>{b.continued ? 'continued' : `Available in all ${data.colours} ${data.title} colours`}</Text>
              </View>
              {b.rows.map((row, r) => (
                <View key={r} style={css.row}>
                  {row.map((s, c) => (
                    <View key={c} style={{ width: tileW(b.cols), height: tileH(b.cols), alignItems: 'center' }}>
                      <Image src={s.image} style={{ width: tileW(b.cols) - 4, height: tileW(b.cols) - 4 }} />
                      <Text style={css.code}>{s.code}</Text>
                    </View>
                  ))}
                </View>
              ))}
              {b.others && <Text style={css.other}>More {data.title} colours for {b.cut}. These stones are shown in {b.others.shownIn}, for colour only.</Text>}
              {b.otherRows.map((row, r) => (
                <View key={`other-${r}`} style={css.row}>
                  {row.map((s) => (
                    <View key={s.code} style={{ width: tileW(b.otherCols), height: otherTileH(b.otherCols), alignItems: 'center' }}>
                      <Image src={s.thumb} style={{ width: tileW(b.otherCols) - 4, height: tileW(b.otherCols) - 4 }} />
                      <Text style={css.otherCode}>{s.code}</Text>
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
    </Document>
  );
}

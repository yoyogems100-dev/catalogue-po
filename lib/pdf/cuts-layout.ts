// Page layout of the cuts & colours PDF, in points on A4. Kept apart from the
// document so it can be tested without the PDF library.

export type CutsPdfStone = { code: string; image: string; thumb: string };
export type CutsPdfSection = { cut: string; stones: CutsPdfStone[] };

export const PAD = 34;
export const CONTENT_W = 595 - PAD * 2;
export const HEAD_H = 46;
/** A4 less the padding, masthead and footer. */
export const BODY_H = 842 - PAD - 50 - 62;
export const tileW = (cols: number) => CONTENT_W / cols;
export const tileH = (cols: number) => tileW(cols) + 18;

const rowsOf = <T>(list: T[], size: number): T[][] => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

/** Colours this cut has no photo of, as small stones of the cut that shows the most colours. */
export type OtherColours = { shownIn: string; stones: CutsPdfStone[] };
export type CutsBlock = { cut: string; continued: boolean; cols: number; rows: CutsPdfStone[][]; others: OtherColours | null; otherCols: number; otherRows: CutsPdfStone[][] };

export const OTHER_COLS = 9;
export const OTHER_HEAD_H = 26;
export const otherTileH = (cols: number) => tileW(cols) + 13;

const othersH = (count: number, cols: number) => (count ? OTHER_HEAD_H + Math.ceil(count / cols) * otherTileH(cols) : 0);
/** Height of a cut: its heading, its stones and its row of other colours. */
export const blockH = (count: number, cols: number, others = 0, otherCols = OTHER_COLS) => HEAD_H + Math.ceil(count / cols) * tileH(cols) + othersH(others, otherCols);

/** For each cut, the codes it has no photo of, taken from the cut with the most colours (the colour chart). */
export function otherColours(sections: CutsPdfSection[]): (OtherColours | null)[] {
  const codes = (s: CutsPdfSection) => new Set(s.stones.map((x) => x.code));
  // "Round" is the plain cut, so it is the one to show a colour in when it has them all.
  const chart = [...sections].sort((a, b) => codes(b).size - codes(a).size || Number(b.cut === 'Round') - Number(a.cut === 'Round'))[0];
  return sections.map((s) => {
    const have = codes(s);
    const stones = s === chart ? [] : chart.stones.filter((x, i, all) => !have.has(x.code) && all.findIndex((y) => y.code === x.code) === i);
    return stones.length ? { shownIn: chart.cut, stones } : null;
  });
}

/**
 * A cut is kept whole on one page, its other colours included: four stones to
 * a row, or five or six when it has many. A short cut fills the space left on
 * an earlier page, and a page that would still be half empty prints its stones
 * larger. Only a cut too long for any page runs on to the next.
 * `extra` is each cut's other colours, when not to be taken from `sections`.
 */
export function layoutCuts(sections: CutsPdfSection[], extra: (OtherColours | null)[] = otherColours(sections)): CutsBlock[][] {
  type Part = { cut: string; continued: boolean; cols: number; stones: CutsPdfStone[]; others: OtherColours | null };
  const pages: { left: number; parts: Part[] }[] = [];
  const height = (p: Part, cols = p.cols) => blockH(p.stones.length, cols, p.others?.stones.length);
  const place = (part: Part, whole: boolean) => {
    const need = height(part);
    let page = whole ? pages.find((p) => p.left >= need) : undefined;
    if (!page) pages.push(page = { left: BODY_H, parts: [] });
    page.parts.push(part);
    page.left -= need;
  };
  sections.forEach(({ cut, stones }, n) => {
    if (!stones.length) return;
    const others = extra[n];
    const cols = [4, 5, 6].find((c) => blockH(stones.length, c, others?.stones.length) <= BODY_H);
    if (cols) return place({ cut, continued: false, cols, stones, others }, true);
    rowsOf(stones, Math.floor((BODY_H - HEAD_H) / tileH(5)) * 5).forEach((list, i) => place({ cut, continued: i > 0, cols: 5, stones: list, others: null }, false));
    if (others) place({ cut, continued: true, cols: 5, stones: [], others }, true);
  });
  return pages.map(({ parts }) => {
    // Three to a row, unless that leaves one stone alone under a full row.
    const roomy = parts.every((p) => p.cols === 4 && !p.continued && !(p.stones.length > 3 && p.stones.length % 3 === 1)) && parts.reduce((h, p) => h + height(p, 3), 0) <= BODY_H;
    return parts.map(({ stones, ...p }) => {
      const cols = roomy ? 3 : p.cols, others = p.others?.stones || [];
      const otherCols = parts.length === 1 && !roomy ? [6, 7, 8].find((c) => blockH(stones.length, cols, others.length, c) <= BODY_H) || OTHER_COLS : OTHER_COLS;
      return { ...p, cols, rows: rowsOf(stones, cols), otherCols, otherRows: rowsOf(others, otherCols) };
    });
  });
}

/** Room for the cover's stones, below the title and above the tagline. */
export const COVER_H = 410;
export const COVER_LABEL_H = 26;
export const COVER_MAX = 20;

/** Stones per row and stone width that fit every cut on the one cover page. */
export function coverGrid(count: number): { cols: number; size: number } {
  return [1, 2, 3, 4, 5].map((cols) => ({ cols, size: Math.floor(Math.min(CONTENT_W / cols, COVER_H / Math.ceil(count / cols) - COVER_LABEL_H, 200)) }))
    .reduce((best, g) => (g.size > best.size ? g : best));
}

// Page layout of the cuts & colours PDF, in points on A4. Kept apart from the
// document so it can be tested without the PDF library.

export type CutsPdfStone = { code: string; image: string; thumb: string };
export type CutsPdfSection = { cut: string; stones: CutsPdfStone[] };

export const PAD = 34;
export const CONTENT_W = 595 - PAD * 2;
export const COLS = 4;
export const TILE_W = CONTENT_W / COLS;
export const TILE_H = TILE_W + 18;
export const HEAD_H = 46;
/** A4 less the padding, masthead and footer. */
export const BODY_H = 842 - PAD - 50 - 62;

const rowsOf = <T>(list: T[], size: number): T[][] => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

type Block = { cut: string; total: number; continued: boolean; rows: CutsPdfStone[][] };

/** Cuts run on down the page; a heading never sits without a row of stones under it. */
export function layoutCuts(sections: CutsPdfSection[]): Block[][] {
  const pages: Block[][] = [[]];
  let left = BODY_H;
  for (const section of sections) {
    let rows = rowsOf(section.stones, COLS);
    const whole = HEAD_H + rows.length * TILE_H;
    // A cut that fits on one page is kept on one page.
    if (whole > left && whole <= BODY_H && pages[pages.length - 1].length) { pages.push([]); left = BODY_H; }
    let continued = false;
    while (rows.length) {
      const fit = Math.floor((left - HEAD_H) / TILE_H);
      if (fit < 1) { pages.push([]); left = BODY_H; continue; }
      const now = rows.slice(0, fit);
      pages[pages.length - 1].push({ cut: section.cut, total: section.stones.length, continued, rows: now });
      left -= HEAD_H + now.length * TILE_H;
      rows = rows.slice(fit);
      continued = true;
    }
  }
  return pages.filter((p) => p.length);
}

/** One row per code, one column per cut (several tables when there are many cuts). */
export function colourChart(sections: CutsPdfSection[]) {
  const codes = [...new Set(sections.flatMap((s) => s.stones.map((x) => x.code)))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  return rowsOf(sections, 8).flatMap((cuts) => {
    const rows = codes.filter((code) => cuts.some((s) => s.stones.some((x) => x.code === code)))
      .map((code) => ({ code, thumbs: cuts.map((s) => s.stones.find((x) => x.code === code)?.thumb || null) }));
    return rowsOf(rows, 24).map((part) => ({ cuts: cuts.map((s) => s.cut), rows: part }));
  });
}

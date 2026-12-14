// Page layout of the cuts & colours PDF, in points on A4. Kept apart from the
// document so it can be tested without the PDF library.

export type CutsPdfStone = { code: string; image: string };
export type CutsPdfSection = { cut: string; stones: CutsPdfStone[] };

export const PAD = 34;
export const CONTENT_W = 595 - PAD * 2;
export const HEAD_H = 46;
/** A4 less the padding, masthead and footer. */
export const BODY_H = 842 - PAD - 50 - 62;
export const tileW = (cols: number) => CONTENT_W / cols;
export const tileH = (cols: number) => tileW(cols) + 18;

const rowsOf = <T>(list: T[], size: number): T[][] => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

export type CutsBlock = { cut: string; total: number; continued: boolean; cols: number; rows: CutsPdfStone[][] };

export const blockH = (count: number, cols: number) => HEAD_H + Math.ceil(count / cols) * tileH(cols);

/**
 * A cut is kept whole on one page: four stones to a row, or five or six when
 * it has many colours. A short cut fills the space left on an earlier page,
 * and a page that would still be half empty prints its stones larger. Only a
 * cut too long for any page runs on to the next.
 */
export function layoutCuts(sections: CutsPdfSection[]): CutsBlock[][] {
  type Part = { cut: string; total: number; continued: boolean; cols: number; stones: CutsPdfStone[] };
  const pages: { left: number; parts: Part[] }[] = [];
  for (const { cut, stones } of sections) {
    const total = stones.length;
    if (!total) continue;
    const cols = [4, 5, 6].find((c) => blockH(total, c) <= BODY_H);
    const perPage = cols ? total : Math.floor((BODY_H - HEAD_H) / tileH(5)) * 5;
    rowsOf(stones, perPage).forEach((list, i) => {
      const part = { cut, total, continued: i > 0, cols: cols || 5, stones: list };
      const need = blockH(list.length, part.cols);
      let page = cols ? pages.find((p) => p.left >= need) : undefined;
      if (!page) pages.push(page = { left: BODY_H, parts: [] });
      page.parts.push(part);
      page.left -= need;
    });
  }
  return pages.map(({ parts }) => {
    const roomy = parts.every((p) => p.cols === 4 && !p.continued) && parts.reduce((h, p) => h + blockH(p.stones.length, 3), 0) <= BODY_H;
    return parts.map(({ stones, ...p }) => { const cols = roomy ? 3 : p.cols; return { ...p, cols, rows: rowsOf(stones, cols) }; });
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

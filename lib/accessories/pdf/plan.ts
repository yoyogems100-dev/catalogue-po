// Page plan for the Accessories PDF catalogue (Admin > Accessories > Download PDF).
// Pure layout maths, shared by the browser download and the test script: which
// category starts on which page, how its styles split over pages, and where the
// contents / index / colour-finder rows fall. Ported from the first hand-built
// catalogue (final edit/_tools/pdfcat/build_pdf.py), so measurements are in PDF
// points with y counted UP from the bottom of an A4 page, as there.
import { effectiveCatalogue, effectiveSections, type AccessoryCatalogue, type AccessoryOverrides, type EffectiveRange, type EffectiveStyle } from '../overrides';

export const W = 595.28, H = 841.89, MX = 36;
// 5 photos a row (user, 2026-12-07): most categories of up to 20 colours fit on one page, and a phone
// scrolls through ~40% fewer pages; photos are still ~64 css px wide on a phone screen.
// Since 2026-12-12 the admin picks 3, 4 or 5 photos a row in the Download PDF dialog (5 stays the default).
export const GUT = 10;
export type Cols = 3 | 4 | 5;
export const COL_CHOICES: Cols[] = [3, 4, 5];
/** Tile sizes for a number of photos a row. TILE_H leaves room under each photo for the swatch bar,
 *  the colour name (up to 2 lines) and the style code -- sized to stay readable on a phone screen. */
export function geom(cols: Cols = 5) {
  const TW = (W - 2 * MX - (cols - 1) * GUT) / cols, IMG = TW, TILE_H = IMG + 50, RH = TILE_H + 6;
  // Two small categories share a header row side by side when their photos fit in half the page.
  let small = 0;
  while ((small + 1) * TW + small * GUT <= HALF_X - 6) small++;
  return { COLS: cols, TW, IMG, TILE_H, RH, SMALL: Math.min(2, small) };
}
export type Geom = ReturnType<typeof geom>;
// HB is the category header band: compact (was 196, then 140; 112 since 2026-12-09 with the colour count moved
// onto the code line) so a category of 5-8 styles leaves room for the next one to start below it.
export const HB = 112, PAD = 14, BOT = 50, GAP = 16, CONT_TOP = H - 66;
export const IDX_TOP = H - 118, IDX_BOT = 60, SEC_H = 30;
/** Contents row heights to try: one line each -- photo, code, name, colour dots, count, page (was two lines, 7 pages). */
export const ROW_HS = [22, 21, 20, 19, 18];
/** Room above the first index rows for the two-column "Jump to a look" list and the tip line (the index is also the Contents page). */
export const JUMP_ROW = 15;
export const jumpH = (looks: number) => 24 + Math.ceil(looks / 2) * JUMP_ROW + 30;
export const GRID_TOP0 = H - 150, GRID_TOPN = H - 106;
/** Colour finder row heights to try, tallest first. */
export const GRID_ROWS = [15.2, 14.8, 14.4, 14, 13.6, 13.2];

export type PdfSection = { id: string; name: string; sub: string; cats: EffectiveRange[] };
export type PdfOptions = {
  title: string;
  subtitle: string;
  preparedFor: string;
  index: boolean;
  finder: boolean;
  howToOrder: boolean;
  whatsapp: string;
  edition: string;
  /** Photos a row on the category pages (default 5). */
  cols?: Cols;
};

// ---- colour families for the finder grid and the "x solid · y multicolour" line ----
export const FIND: [string, string, string | null][] = [
  ['yellow', 'Yellow & Gold', '#E9C23A'], ['red', 'Red & Orange', '#D2452F'], ['pink', 'Pink & Berry', '#E58FB6'],
  ['purple', 'Lilac & Violet', '#9A7FCF'], ['blue', 'Blue & Teal', '#3F86C4'], ['green', 'Green & Olive', '#4E9A55'],
  ['brown', 'Brown & Tan', '#8A5A35'], ['neutral', 'Neutral & Pearl', '#D9D2C2'], ['dark', 'Navy & Black', '#1F2A44'],
  ['multi', 'Multicolour & Patterns', null]
];
export const FNAME: Record<string, string> = Object.fromEntries(FIND.map(([k, n]) => [k, n]));
// The page stores families as display names ("Navy & Dark") or raw keys ("orange").
const FKEY: Record<string, string> = {
  'Yellow & Gold': 'yellow', 'Pink & Berry': 'pink', 'Lilac & Violet': 'purple', 'Blue & Teal': 'blue', 'Green & Olive': 'green',
  'Red & Orange': 'red', 'Brown & Tan': 'brown', 'Neutral & Pearl': 'neutral', 'Navy & Dark': 'dark',
  orange: 'red', white: 'neutral', beige: 'neutral', grey: 'neutral', silver: 'neutral', black: 'dark', gold: 'yellow', multi: 'multi'
};
const MULTI = new Set(['Multicolour', 'Two-tone', 'Space-dyed', 'Pattern', 'Banded']);
const KEYS = new Set(FIND.map(([k]) => k));

export function fams(p: EffectiveStyle): Set<string> {
  const s = new Set(p.families.map((f) => FKEY[f] || f).filter((k) => KEYS.has(k)));
  if (MULTI.has(p.style) || s.size > 2) s.add('multi');
  return s;
}

/**
 * 1-3 colours for a style's dot. Colours the page has no shade for come through as
 * #cccccc; they are dropped when a real one exists, else `fallback` (the swatch's own
 * middle colour, measured when the photos load) is used. A solid style shows one colour.
 */
export function dotsOf(p: EffectiveStyle, fallback?: string): string[] {
  let r = (p.dots || []).map((h) => h.trim().toUpperCase()).filter((h) => /^#[0-9A-F]{6}$/.test(h));
  const known = r.filter((h) => h !== '#CCCCCC');
  if (known.length) r = known;
  else if (fallback) r = [fallback];
  if (p.style === 'Solid') r = r.slice(0, 1);
  return r.length ? r.slice(0, 3) : ['#CCCCCC'];
}

export function styleSummary(ps: EffectiveStyle[]) {
  const solid = ps.filter((p) => !fams(p).has('multi')).length, multi = ps.length - solid;
  return [solid ? `${solid} solid` : '', multi ? `${multi} multicolour & pattern` : ''].filter(Boolean).join(' · ');
}
export const coloursWord = (n: number) => `${n} colour${n === 1 ? '' : 's'}`;

// ---- the plan ----
/** `x0`: tiles start this far right of the left margin (the right half of a side-by-side pair). */
export type TileOp = { kind: 'tiles'; cat: string; styles: EffectiveStyle[]; ytop: number; x0?: number };
/** `half`: 0 = left, 1 = right -- two small categories (1-2 styles each) share one header row. */
export type CatOp = { kind: 'head'; cat: string; T: number; half?: 0 | 1 } | { kind: 'cont'; cat: string } | TileOp;
/** Where the right half of a side-by-side pair starts, measured from the left margin. */
export const HALF_X = W / 2 + 6 - MX;
export type CatPage = { sec: PdfSection; ops: CatOp[] };
export type ListItem = { kind: 'sec'; sec: PdfSection } | { kind: 'cat'; cat: EffectiveRange };

export type Plan = {
  sections: PdfSection[];
  byCat: Map<string, EffectiveStyle[]>;
  order: string[];
  secOf: Map<string, PdfSection>;
  rangeOf: Map<string, EffectiveRange>;
  catPages: CatPage[];
  indexPages: ListItem[][];
  gridPages: ListItem[][];
  /** Tile sizes used (3, 4 or 5 photos a row). */
  g: Geom;
  /** Row height the Contents list and the Colour finder were laid out with (see `fewest`). */
  rowH: number;
  gridRow: number;
  /** Page number of each destination: index (the Contents page), finder, order, cat:<id>, sec:<id>. */
  pg: Record<string, number>;
  total: number;
  styleCount: number;
};

/**
 * `sections` are the chosen shop sections, each with its chosen categories in
 * page order; `styles` every style that should print. Categories with no
 * styles left are dropped, then empty sections.
 */
export function planCatalogue(sectionsIn: PdfSection[], styles: EffectiveStyle[], opt: Pick<PdfOptions, 'index' | 'finder' | 'howToOrder' | 'cols'>): Plan {
  const g = geom(opt.cols || 5), { COLS, TILE_H, RH, SMALL } = g;
  const byCat = new Map<string, EffectiveStyle[]>();
  for (const s of styles) { const l = byCat.get(s.cat); if (l) l.push(s); else byCat.set(s.cat, [s]); }
  const sections: PdfSection[] = sectionsIn
    .map((s) => ({ ...s, cats: s.cats.filter((c) => byCat.get(c.id)?.length) }))
    .filter((s) => s.cats.length);
  const rangeOf = new Map(sections.flatMap((s) => s.cats.map((c) => [c.id, c] as const)));
  // Tiles to print: a one-style range adds its extra views (lock, design close-ups) after it.
  const tiles = new Map([...byCat].map(([id, l]) => [id, l.length === 1 && l[0].pdfMore?.length
    ? [l[0], ...l[0].pdfMore.map((m) => ({ ...l[0], pdfThumb: m.thumb, name: m.label, swatch: '' }))] : l]));
  const nrows = (cid: string) => Math.ceil(tiles.get(cid)!.length / COLS);
  const rowsFit = (T: number) => { const room = T - HB - PAD - TILE_H - BOT; return room < 0 ? 0 : Math.floor(room / RH) + 1; };
  const CONT_ROWS = Math.floor((CONT_TOP - TILE_H - BOT) / RH) + 1;

  // Categories share a page when there is room: one starts below the previous if it
  // fits whole; otherwise a later one from the same section that fits whole is pulled
  // up; otherwise it starts there anyway when at least one row fits, and carries on
  // over the page -- never a page left mostly empty. A section starts on the page in progress when its
  // first category's header and two rows (or all of it) fit there; otherwise on a new page. (Until 2026-12-09
  // every section started a new page, which left pages holding one stray row of 3 photos.)
  const catPages: CatPage[] = [];
  let page: CatPage | null = null, T = H;
  for (const s of sections) {
    const queue = s.cats.map((c) => c.id), final: string[] = [];
    if (!page || T >= H || rowsFit(T) < Math.min(2, nrows(queue[0]))) { page = { sec: s, ops: [] }; catPages.push(page); T = H; }
    else page.sec = s; // the page is mostly the new section: its footer names that one
    while (queue.length) {
      let cid = queue[0];
      if (T < H) {
        const room = rowsFit(T);
        if (room < nrows(cid)) {
          const alt = queue.slice(1).find((q) => nrows(q) <= room);
          if (alt) { queue.splice(queue.indexOf(alt), 1); queue.unshift(alt); cid = alt; }
          else if (room < 1) { page = { sec: s, ops: [] }; catPages.push(page); T = H; }
        }
      }
      queue.shift(); final.push(cid);
      // A category of 1-2 styles shares its header row with the next small one in the section,
      // side by side, instead of each taking a full-width band over a mostly empty row.
      const mate = SMALL && tiles.get(cid)!.length <= SMALL ? queue.find((q) => tiles.get(q)!.length <= SMALL) : undefined;
      if (mate) {
        queue.splice(queue.indexOf(mate), 1); final.push(mate);
        const ytop = T - HB - PAD;
        page.ops.push({ kind: 'head', cat: cid, T, half: 0 }, { kind: 'head', cat: mate, T, half: 1 },
          { kind: 'tiles', cat: cid, styles: tiles.get(cid)!, ytop }, { kind: 'tiles', cat: mate, styles: tiles.get(mate)!, ytop, x0: HALF_X });
        T = ytop - TILE_H - GAP;
        continue;
      }
      const ps = tiles.get(cid)!; const k = Math.min(rowsFit(T), nrows(cid)) * COLS;
      page.ops.push({ kind: 'head', cat: cid, T });
      const ytop = T - HB - PAD;
      page.ops.push({ kind: 'tiles', cat: cid, styles: ps.slice(0, k), ytop });
      let lastTop = ytop - (Math.ceil(k / COLS) - 1) * RH;
      let rest = ps.slice(k);
      while (rest.length) {
        page = { sec: s, ops: [] }; catPages.push(page);
        const chunk = rest.slice(0, CONT_ROWS * COLS); rest = rest.slice(CONT_ROWS * COLS);
        page.ops.push({ kind: 'cont', cat: cid }, { kind: 'tiles', cat: cid, styles: chunk, ytop: CONT_TOP });
        lastTop = CONT_TOP - (Math.ceil(chunk.length / COLS) - 1) * RH;
      }
      T = lastTop - TILE_H - GAP;
    }
    s.cats = final.map((id) => rangeOf.get(id)!);
  }
  const order = sections.flatMap((s) => s.cats.map((c) => c.id));
  const secOf = new Map(sections.flatMap((s) => s.cats.map((c) => [c.id, s] as const)));

  // The Contents list and the Colour finder each try a few row heights, tallest first, and keep the
  // one that needs the fewest pages -- so a couple of left-over lines never get a page of their own.
  const paginate = (top0: number, topN: number, bot: number, secH: number, rowH: number) => {
    const pages: ListItem[][] = []; let y = top0, cur: ListItem[] = [];
    for (const s of sections) {
      if (y - secH - rowH < bot) { pages.push(cur); cur = []; y = topN; }
      cur.push({ kind: 'sec', sec: s }); y -= secH;
      for (const c of s.cats) {
        if (y - rowH < bot) { pages.push(cur); cur = []; y = topN; }
        cur.push({ kind: 'cat', cat: c }); y -= rowH;
      }
    }
    pages.push(cur); return pages;
  };
  const fewest = (heights: number[], run: (h: number) => ListItem[][]) => {
    let best = { h: heights[0], pages: run(heights[0]) };
    for (const h of heights.slice(1)) { const p = run(h); if (p.length < best.pages.length) best = { h, pages: p }; }
    return best;
  };
  const idx = fewest(ROW_HS, (h) => paginate(IDX_TOP - jumpH(sections.length), H - 70, IDX_BOT, SEC_H, h));
  const grid = fewest(GRID_ROWS, (h) => paginate(GRID_TOP0, GRID_TOPN, 60, h + 4, h));
  const indexPages = idx.pages, gridPages = grid.pages;

  const pg: Record<string, number> = { cover: 1 };
  let n = 2;
  if (opt.index) { pg.index = n; n += indexPages.length; }
  // The colour finder goes after the products, so a buyer reaches photos within a few pages.
  catPages.forEach((p, i) => { for (const op of p.ops) if (op.kind === 'head') pg[`cat:${op.cat}`] = n + i; });
  n += catPages.length;
  if (opt.finder) { pg.finder = n; n += gridPages.length; }
  if (opt.howToOrder) pg.order = n++;
  for (const s of sections) pg[`sec:${s.id}`] = pg[`cat:${s.cats[0].id}`];

  return { sections, byCat, order, secOf, rangeOf, catPages, indexPages, gridPages, g, rowH: idx.h, gridRow: grid.h, pg, total: n - 1, styleCount: order.reduce((a, id) => a + byCat.get(id)!.length, 0) };
}

/** Every picture the PDF needs, so the caller can load them before drawing. */
export function picturesOf(plan: Plan) {
  const covers = new Set<string>(), thumbs = new Set<string>(), swatches = new Set<string>();
  for (const id of plan.order) {
    const r = plan.rangeOf.get(id)!;
    const cv = coverOf(r, plan.byCat.get(id));
    if (cv) covers.add(cv);
    for (const s of plan.byCat.get(id)!) { const t = s.pdfThumb || s.thumb; if (t) thumbs.add(t); if (s.swatch) swatches.add(s.swatch); for (const m of s.pdfMore || []) thumbs.add(m.thumb); }
  }
  return { covers: [...covers], thumbs: [...thumbs], swatches: [...swatches] };
}

// Two categories print a real group shot instead of the page's card picture
// (white-balanced only; chosen for the first PDF catalogue).
const COVER_OVERRIDE: Record<string, string> = { y95: '/po/pdf/cover-y95.jpg', y16: '/po/pdf/cover-y16.jpg' };
// These categories' site cover is a group shot of several pieces, which shrinks to specks in
// the PDF's small cover box. The PDF shows the first style's own photo instead, like the rest.
const GROUP_COVERS = new Set(['mesh', 'cord', 'y94', 'y67', 'y12m', 'y31g', 'y31b', 'y87', 'y80', 'y74', 'y81', 'y40', 'y35', 'y62', 'y12r', 'y89', 'y88', 'y93', 'y68', 'y26']);
export const coverOf = (r: EffectiveRange, styles?: EffectiveStyle[]) =>
  COVER_OVERRIDE[r.id] || (GROUP_COVERS.has(r.id) && styles?.[0]?.thumb) || r.cover || '';

export const waLink = (num: string, text?: string) => `https://wa.me/${num}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
export const prettyPhone = (num: string) => (/^91\d{10}$/.test(num) ? `+91 ${num.slice(2, 7)} ${num.slice(7)}` : `+${num}`);

/**
 * What prints for a choice of categories: the shop sections as buyers see them
 * (with the owner's saved edits), keeping only the picked categories. Hidden and
 * deleted ranges/styles never print; out-of-stock styles only when asked.
 */
export function pdfSelection(cat: AccessoryCatalogue, ov: AccessoryOverrides, picked: Set<string>, includeOut: boolean) {
  const { ranges, styles } = effectiveCatalogue(ov, cat);
  const rangeById = new Map(ranges.map((r) => [r.id, r]));
  const sections: PdfSection[] = effectiveSections(ov.sections, cat).map((g) => ({
    id: g.id, name: g.name, sub: g.sub,
    cats: g.cats.map((id) => rangeById.get(id)).filter((r): r is EffectiveRange => !!r && picked.has(r.id) && !r.hidden && !r.deleted)
  }));
  const keep = styles
    .filter((s) => !s.hidden && !s.deleted && !s.rangeHidden && (includeOut || !s.out));
  return { sections, styles: keep };
}

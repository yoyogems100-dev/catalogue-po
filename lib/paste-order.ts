// "Paste your list": reads an order the way buyers already write one -- a
// WhatsApp message, a notebook list, or rows copied out of Excel / Numbers --
// and matches every line to a stone, colour, shape, size and quantity in the
// catalogue (owner, 2026-10-17). Nothing is guessed: a line that could be two
// things, or is missing something, is returned with the choices to pick from.
//
//   Blue Nano #114 Pear          <- sets the stone, colour and shape
//   4x6 1000                     <- one line each, carrying them down
//   5 X 7 - 2000 pcs
//   Oval 4x6 1,000               <- a new shape keeps the colour
//
// Copied spreadsheet rows (tab separated, with a header row naming ITEM /
// SHAPE / SIZE / QUANTITY) are read column by column; blank cells carry down
// from the row above, as they do in the team's order sheets.
import type { CatalogueMap, MapCategory } from './catalogue-map';
import { resolveSizes, sortSizes, type QuickSize } from './quick-order';

export type PasteHints = {
  /** Colours named on the line (or carried down), any of which it could be. */
  colorIds: number[];
  shapeIds: number[];
  /** Categories named by a word in their name ("cz", "nano"); null when none was. */
  categoryIds: number[] | null;
  sizeText: string | null;
  qty: number | null;
  grade: string | null;
  /** Words that matched nothing: kept as the line's note. */
  note: string;
  /** An item or shape name that matched nothing in the catalogue ("rodolite"). */
  unknown: string;
  /** The stone is only suggested by the colour's name ("Ruby"), so it gives way when it can't be right. */
  stoneFromColour?: boolean;
  /** The stone is a heading over the whole list ("7A" on its first line). */
  stoneFromHeading?: boolean;
  /** Why the quantity is left to choose, when one was written ("20 pcs" beside two colours). */
  qtyNote?: string;
};

export type PasteRow = { key: string; line: number; raw: string; block: number; hints: PasteHints };
/** A line after the list that sets something for every line ("7a white", "Each 100 pcs"). */
export type PasteApplied = { raw: string; colorIds: number[]; categoryIds: number[] | null; grade: string | null; qty: number | null };
export type PasteParse = {
  rows: PasteRow[];
  ignored: string[];
  /** Lines read as applying to every line that didn't say it itself. */
  applied?: PasteApplied[];
  /** Lines after the list with words that aren't an order ("Proper 7A", "Quality"): kept for the order note. */
  remarks?: string[];
};

export type PasteField = 'stone' | 'colour' | 'shape' | 'size' | 'quantity' | 'quality';
/** What the buyer chose for a row in the review. */
export type PastePick = Partial<{ categoryId: number; colorId: number; shapeId: number; sizeId: number; qty: number; grade: string }>;

export type PasteResolved = {
  categoryId: number | null;
  colorId: number | null;
  shapeId: number | null;
  sizeId: number | null;
  qty: number | null;
  grade: string | null;
  missing: PasteField[];
  /** Why a field is missing, in words ("No 9x11 mm — nearest: 8x10, 10x12"). */
  problem: string | null;
  /** A category ordered on its own page (Rainbow strips, drilled stones, Moissanite carats). */
  ownPage: boolean;
  categoryChoices: number[];
  colorChoices: number[];
  shapeChoices: number[];
  sizeChoices: number[];
  gradeChoices: string[];
};

export type ResolveContext = {
  /** Qualities offered for a category + shape (Ruby Corundum 5A / 7A); empty for none. */
  qualities?: (categoryId: number, shapeId: number) => string[];
  /** The buyer's usual quality for a category, if they have one. */
  preferredGrade?: (categoryId: number) => string | null;
  /** Categories that can't be ordered from a pasted list. */
  ownPage?: (categoryId: number) => boolean;
  /** The colour a category's order form fixes (Swiss: White), if any. */
  fixedColor?: (categoryId: number) => number | null;
  /** The buyer's usual stone for a colour ("White -> 5A Quality CZ"), if any. */
  preferredCategory?: (colorId: number) => number | null;
};

// ---------------------------------------------------------------------------
// Words

// A list of targets is tried in order: "sq" is a Square if the catalogue has
// one, else the SQ-Princess (the shape order #30's "Sq 6mm" was entered as).
const SHAPE_ALIASES: Record<string, string | string[]> = {
  octo: 'octagon', octa: 'octagon', oct: 'octagon',
  buguette: 'baguette', baguatte: 'baguette', bagutte: 'baguette', bagette: 'baguette', baguett: 'baguette', bag: 'baguette',
  trangle: 'triangle', triangel: 'triangle', tringle: 'triangle',
  tapper: 'tapered baguette', taper: 'tapered baguette', tapered: 'tapered baguette',
  trilliant: 'trillion', trilion: 'trillion',
  marquis: 'marquise', marquees: 'marquise', mq: 'marquise',
  rd: 'round', rnd: 'round',
  princes: 'princess', sq: ['square', 'sq princess'], square: ['sq princess'], sqr: ['square', 'sq princess'], cush: 'cushion', cushon: 'cushion',
  // The team's own short forms, as in Tally item names (owner, 2026-12-10).
  hs: 'heart', ps: 'pear', os: 'oval', ms: 'marquise', baget: 'baguette', tri: 'trillion',
  hart: 'heart', ovel: 'oval', peer: 'pear', pan: 'pear', paan: 'pear',
  'square princess': 'sq princess',
  emerald: 'emerald cut', emarald: 'emerald cut', radient: 'radiant', checkers: 'checker',
  // A buyer's order sheet, 2026-12-22 ("as" is read only where a shape goes: see readAs).
  ov: 'oval', 'long cushion': 'cushion elongated', '8 diagram': 'eight diagram',
  cobochon: 'cabochon', cabachon: 'cabochon', cabochan: 'cabochon', cab: 'cabochon', cabs: 'cabochon',
};

// Words in category names that don't tell one stone from another.
const CATEGORY_STOPWORDS = new Set(['stones', 'stone', 'quality', 'high', 'density', 'the', 'and', 'of', 'cut', '&', 'glass', 'synthetic', 'ring']);
const CATEGORY_ALIASES: Record<string, string> = { swiss: 'swiz', crush: 'crushed', labgrown: 'lab', corundam: 'corundum', zircon: 'cz' };
// Filler that is never worth keeping as a note.
const NOTE_STOPWORDS = new Set(['pcs', 'pc', 'pieces', 'piece', 'nos', 'no', 'each', 'mm', 'size', 'sizes', 'qty', 'quantity', 'x', 'and', 'of', 'the', 'in', 'colour', 'color', 'shape', 'stone', 'stones', 'item', 'sr', 'pls', 'please', 'need', 'required', 'want', 'order', 'total', 'also', '-', 'ct']);

// "Ruby3#" is "Ruby #3": a word run straight into a number is two words
// ("G01" is "G 01"), but a letter between numbers stays: "5x7" is a size.
// A dot is a decimal point only between digits ("g.white" is "g white"), and a
// quality run into a word is two words ("7awhite" is "7a white").
const words = (s: string) => s.toLowerCase().replace(/(?<!\d)\.|\.(?!\d)/g, ' ').replace(/(?<![0-9a-z])([1-9]a\+?)(?=[a-z]{3,})/g, '$1 ')
  .replace(/(?<![0-9.])([a-z]+)(?=\d)/g, '$1 ').replace(/#/g, ' ').replace(/[^a-z0-9.]+/g, ' ').trim().split(/\s+/).filter(Boolean)
  .map((w) => w.replace(/^\.+|\.+$/g, '')).filter(Boolean);
const keyOf = (tokens: string[]) => [...tokens].sort().join(' ');
const isNumeric = (t: string) => /^\d/.test(t);

type Dict = { colors: Map<string, number[]>; shapes: Map<string, number[]>; categoryWords: Map<string, number[]>; maxLen: number; wordAlias: Map<string, string>; categoryColors: Map<number, number[]>;
  /** Names with their spaces taken out: "gwhite", "sqprincess", "sugar loaf" -> "sugarloaf". */
  flatColors: Map<string, number[]>; flatShapes: Map<string, number[]>;
  /** A colour's number with only some of its words: "nano 114", "g 1" (for "G-01 D-China Red"). Tried after exact names. */
  partColors: Map<string, number[]>; colorWords: Map<number, string[]>;
  /** Longer words of shape names, and every word that is known as it stands: for one-letter slips ("cusion"). */
  shapeWords: Set<string>; knownWords: Set<string>;
  /** Categories named only by a colour and a shape ("White Round"): their words say nothing about the stone. */
  plainCategories: Set<number> };

const dictCache = new WeakMap<CatalogueMap, Dict>();
const GRADE_TOKEN = /^(?:[1-9]a\+?|a{2,4})$/;

function dictFor(map: CatalogueMap): Dict {
  const cached = dictCache.get(map);
  if (cached) return cached;
  const add = (m: Map<string, number[]>, key: string, id: number) => {
    const list = m.get(key);
    if (!list) m.set(key, [id]); else if (!list.includes(id)) list.push(id);
  };
  const colors = new Map<string, number[]>();
  const shapes = new Map<string, number[]>();
  const flatColors = new Map<string, number[]>();
  const flatShapes = new Map<string, number[]>();
  const partColors = new Map<string, number[]>();
  const colorWords = new Map<number, string[]>();
  const categoryWords = new Map<string, number[]>();
  let maxLen = 1;
  for (const c of map.colors) {
    const t = words(c.name);
    if (!t.length) continue;
    maxLen = Math.max(maxLen, t.length);
    add(colors, keyOf(t), c.id);
    add(flatColors, t.join(''), c.id);
    colorWords.set(c.id, t);
    // Its number with any of its other words: "Blue Nano #114" is also "nano 114";
    // a code in front ("G-01 D-China Red") is also "g 01" and "g 1".
    const n = t.findIndex((w) => /^\d+$/.test(w));
    if (n >= 0) {
      // The word the number belongs to ("nano" in "Nano #114", "g" in "G-01")
      // always comes with it, so "white 40" is not the G-40 White D.
      const anchor = t[n > 0 ? n - 1 : n + 1];
      const others = t.filter((_, i) => i !== n).slice(0, 6);
      const nums = [...new Set([t[n], String(Number(t[n]))])];
      for (let mask = 1; mask < 1 << others.length; mask++) {
        const pick = others.filter((_, i) => mask & (1 << i));
        if (anchor === undefined || !pick.includes(anchor)) continue;
        for (const num of nums) add(partColors, keyOf([...pick, num]), c.id);
      }
    }
  }
  const shapeByName = new Map<string, number[]>();
  for (const s of map.shapes) {
    const t = words(s.name);
    if (!t.length) continue;
    maxLen = Math.max(maxLen, t.length);
    add(shapes, keyOf(t), s.id);
    add(flatShapes, t.join(''), s.id);
    const name = t.join(' ');
    shapeByName.set(name, [...(shapeByName.get(name) || []), s.id]);
    // "Emerald Cut" is often just "emerald"; "Oval Cabochon (Pota)" just "oval cabochon".
    const short = t.filter((w) => w !== 'cut' && w !== 'shape' && !/^\(/.test(w));
    if (short.length && short.length < t.length) { add(shapes, keyOf(short), s.id); add(flatShapes, short.join(''), s.id); }
  }
  // A word that is itself a shape's name keeps meaning that shape.
  const realNames = new Set(shapes.keys());
  const wordAlias = new Map<string, string>();
  for (const [alias, target] of Object.entries(SHAPE_ALIASES)) {
    const targets = Array.isArray(target) ? target : [target];
    const ids = targets.map((t) => shapeByName.get(t)).find(Boolean);
    if (ids && !realNames.has(keyOf(words(alias)))) ids.forEach((id) => { add(shapes, keyOf(words(alias)), id); add(flatShapes, words(alias).join(''), id); });
    // A one-word spelling stands in inside longer names: "octo step cut" is the Octagon Step Cut.
    if (targets.length === 1 && !targets[0].includes(' ')) wordAlias.set(alias, targets[0]);
  }
  for (const cat of map.categories) {
    // "4A" in "4A Quality CZ" names that stone as well as a quality.
    const named = words(cat.name).filter((w) => !CATEGORY_STOPWORDS.has(w) && (!isNumeric(w) || GRADE_TOKEN.test(w)));
    for (const w of named) add(categoryWords, w, cat.id);
    // "colouredcz", "rubycorundum": the stone's words typed as one.
    if (named.length > 1) add(categoryWords, named.join(''), cat.id);
  }
  for (const [alias, target] of Object.entries(CATEGORY_ALIASES)) {
    const ids = categoryWords.get(target);
    if (ids) ids.forEach((id) => add(categoryWords, alias, id));
  }
  const shapeWords = new Set([...shapeByName.keys()].flatMap((n) => n.split(' ')).filter((w) => w.length >= 5 && !isNumeric(w)));
  const colourWords = new Set([...colorWords.values()].flat());
  const allShapeWords = new Set([...shapeByName.keys()].flatMap((n) => n.split(' ')));
  const knownWords = new Set([...allShapeWords, ...colourWords, ...categoryWords.keys(), ...Object.keys(SHAPE_ALIASES).flatMap(words), ...NOTE_STOPWORDS, ...FUZZY_IGNORE, ...CATEGORY_STOPWORDS]);
  const plainCategories = new Set(map.categories.filter((c) => {
    const t = words(c.name);
    return t.length > 1 && t.some((w) => colourWords.has(w)) && t.some((w) => shapes.has(w)) && t.every((w) => colors.has(w) || shapes.has(w));
  }).map((c) => c.id));
  const categoryColors = new Map(map.categories.map((c) => [c.id, c.colorIds] as [number, number[]]));
  const dict = { colors, shapes, categoryWords, maxLen: Math.min(maxLen, 6), wordAlias, categoryColors, flatColors, flatShapes, partColors, colorWords, shapeWords, knownWords, plainCategories };
  dictCache.set(map, dict);
  return dict;
}

/** One letter missing, extra, wrong, or two swapped: "cusion" / cushion, "daigram" / diagram. */
function oneSlip(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
  return a.length < b.length ? a.slice(i) === b.slice(i + 1) : a.slice(i + 1) === b.slice(i);
}

/** A misspelt shape word, when only one shape word is that close; anything known, or the start of a known word, is left alone. */
function fixShapeWord(w: string, dict: Dict): string {
  if (w.length < 5 || !/^[a-z]+$/.test(w) || dict.knownWords.has(w)) return w;
  if ([...dict.knownWords].some((k) => k.startsWith(w))) return w;
  const near = [...dict.shapeWords].filter((k) => k[0] === w[0] && oneSlip(w, k));
  return near.length === 1 ? near[0] : w;
}

/** "AS" is the Asscher in a shape column, or opening a line before a size or cut ("As 8x8", "AS PRINCESS 13*13"); elsewhere it is just "as". */
const readAs = (text: string, shapeCell: boolean) =>
  text.replace(shapeCell ? /^\s*as\b/i : /^\s*as\b(?=\s+(?:princess\b|cut\b|\d+(?:\.\d+)?\s*(?:mm|[x×*])))/i, 'asscher');

// ---------------------------------------------------------------------------
// One line (or cell group) into what it names

type Segment = {
  colorIds: number[];
  shapeIds: number[];
  categoryIds: number[] | null;
  grade: string | null;
  sizes: string[];
  qty: number | null;
  /** Words and numbers that matched nothing. */
  rest: string[];
  /** The stone came from the colour's own words, not from a stone written on the line. */
  stoneFromColour?: boolean;
  /** Unknown words before the first number: the item's name, not a remark. */
  lead: string[];
  ints?: number[];
  decimals?: string[];
};

/** "1,000" -> "1000", "4 X 6" -> "4x6", "5 mm" -> "5mm", "500 pcs" -> "500pcs", "2k" -> "2000pcs". */
export function normalizeLine(raw: string): string {
  let s = raw.toLowerCase().replace(/[×*]/g, 'x');
  s = s.replace(/(\d),(?=\d{2},\d{3}\b)/g, '$1').replace(/(\d),(?=\d{3}\b)/g, '$1');
  s = s.replace(/(\d)\s*mm\b/g, '$1mm');
  for (let i = 0; i < 3; i++) s = s.replace(/(\d+(?:\.\d+)?)(?:mm)?\s*x\s*(?=\d)/g, '$1x');
  s = s.replace(/(\d+(?:\.\d+)?)\s*k\b/g, (_, n) => `${Math.round(Number(n) * 1000)}pcs`);
  s = s.replace(/(\d)\s*(?:pcs|pc|pieces|piece|pecs|pec|pcz|pis|psc|pics|nos|no)\b\.?/g, '$1pcs');
  return s;
}

const SIZE_TOKEN = /^\d+(?:\.\d+)?(?:x\d+(?:\.\d+)?)+(?:mm)?$|^\d+(?:\.\d+)?mm$/;
// Words that say nothing about which colour or shape is meant.
const FUZZY_IGNORE = new Set([...NOTE_STOPWORDS, 'one', 'two', 'three', 'with', 'hole', 'holes', 'per', 'for', 'cut', 'cuts', 'type', 'new', 'old', 'same', 'as', 'sample', 'last', 'time', 'sent']);

function readSegment(text: string, dict: Dict): Segment {
  const tokens = words(normalizeLine(text)).map((t) => fixShapeWord(t, dict));
  const seg: Segment = { colorIds: [], shapeIds: [], categoryIds: null, grade: null, sizes: [], qty: null, rest: [], lead: [] };
  const used = new Array(tokens.length).fill(false);
  // Stones named inside a colour's words: "Ruby #3" is the Ruby (Corundum) #3,
  // not the Coloured CZ one, unless the line names a stone of its own.
  let colourStones: number[] = [];
  // "Round 10 white 20 ps": beside another shape, "ps" after a count is pieces, not a Pear.
  const last = tokens.length - 1;
  if (last > 0 && tokens[last] === 'ps' && /^\d+$/.test(tokens[last - 1])
    && tokens.slice(0, last - 1).some((t, i, a) => dict.shapes.has(t) || (i > 0 && dict.shapes.has(keyOf([a[i - 1], t]))))) {
    tokens.splice(last - 1, 2, `${tokens[last - 1]}pcs`);
    used.pop();
  }
  // Longest run of words naming a colour or a shape, in any word order
  // ("checker round" is the Round Checker; "nano blue 114" is Blue Nano #114).
  for (let i = 0; i < tokens.length; i++) {
    if (used[i]) continue;
    for (let len = Math.min(dict.maxLen, tokens.length - i); len >= 1; len--) {
      const run = tokens.slice(i, i + len);
      if (run.some((_, j) => used[i + j]) || !run.some((t) => !isNumeric(t))) continue;
      const k = keyOf(run);
      const plural = len === 1 && run[0].length > 3 && run[0].endsWith('s') ? run[0].slice(0, -1) : null;
      const spelled = len > 1 ? keyOf(run.map((t) => dict.wordAlias.get(t) || t)) : k;
      // Spaces never matter: "G white" / "Gwhite", "sq princess" / "sqprincess".
      const flat = run.join('');
      const colorHit = dict.colors.get(k) || dict.flatColors.get(flat) || (len > 1 && run.some(isNumeric) ? dict.partColors.get(k) : undefined);
      const shapeHit = dict.shapes.get(k) || (plural ? dict.shapes.get(plural) : undefined) || (spelled !== k ? dict.shapes.get(spelled) : undefined)
        || dict.flatShapes.get(flat) || (plural ? dict.flatShapes.get(plural) : undefined);
      if (!colorHit && !shapeHit) continue;
      if (colorHit) colorHit.forEach((id) => { if (!seg.colorIds.includes(id)) seg.colorIds.push(id); });
      if (colorHit) {
        // The colour's own words, so "Rubyred" names the ruby stone as "ruby red" does.
        const named = [...new Set([...run, ...colorHit.flatMap((id) => dict.colorWords.get(id) || [])])];
        for (const t of named) {
          const stones = (dict.categoryWords.get(t) || []).filter((cid) => !dict.plainCategories.has(cid) && colorHit.some((id) => dict.categoryColors.get(cid)?.includes(id)));
          stones.forEach((cid) => { if (!colourStones.includes(cid)) colourStones.push(cid); });
        }
      }
      if (shapeHit) shapeHit.forEach((id) => { if (!seg.shapeIds.includes(id)) seg.shapeIds.push(id); });
      for (let j = 0; j < len; j++) used[i + j] = true;
      break;
    }
  }
  const catHits: number[][] = [];
  const ints: number[] = [];
  const decimals: string[] = [];
  let seenNumber = false;
  tokens.forEach((t, i) => {
    if (isNumeric(t)) seenNumber = true;
    if (used[i]) return;
    if (SIZE_TOKEN.test(t)) { seg.sizes.push(t.replace(/mm$/, '')); return; }
    if (/^\d+pcs$/.test(t)) { seg.qty = Number(t.replace('pcs', '')); return; }
    if (/^\d+$/.test(t)) { ints.push(Number(t)); return; }
    if (/^\d+\.\d+$/.test(t)) { decimals.push(t); return; }
    const cats = dict.categoryWords.get(t);
    if (GRADE_TOKEN.test(t)) { seg.grade = t.toUpperCase(); if (cats) catHits.push(cats); return; }
    if (cats) { catHits.push(cats); return; }
    seg.rest.push(t);
    // Unknown words before the numbers are the item's name ("Aqua 8x4.5 50");
    // words after them are a remark ("4x6 1000 for hand setting").
    if (!seenNumber && !FUZZY_IGNORE.has(t) && t.length >= 3) seg.lead.push(t);
  });
  if (catHits.length) {
    // "coloured cz" -> the categories named by both words, else by either.
    const both = catHits.reduce((acc, ids) => acc.filter((id) => ids.includes(id)));
    seg.categoryIds = both.length ? both : [...new Set(catHits.flat())];
  } else if (colourStones.length) { seg.categoryIds = colourStones; seg.stoneFromColour = true; }
  seg.ints = ints;
  seg.decimals = decimals;
  return seg;
}

/** Free text: the last whole number is the quantity (unless "pcs" marked one), a decimal or "mm" number the size. */
function settleNumbers(seg: Segment) {
  const ints = seg.ints || [], decimals = seg.decimals || [];
  if (seg.qty === null && ints.length && (seg.sizes.length || decimals.length || ints.length > 1)) seg.qty = ints.pop()!;
  else if (seg.qty === null && ints.length === 1 && !seg.sizes.length && ints[0] >= 50) seg.qty = ints.pop()!;
  if (!seg.sizes.length && decimals.length) seg.sizes.push(decimals.shift()!);
  if (!seg.sizes.length && ints.length && ints[0] < 50) seg.sizes.push(String(ints.shift()!));
  ints.forEach((n) => seg.rest.push(String(n)));
  decimals.forEach((d) => seg.rest.push(d));
  seg.ints = []; seg.decimals = [];
}

/** Names that hold every typed word as the start of one of their words: "aqua" -> Aqua Blue, "checker" -> Round Checker. */
function namesStartingWith(list: { id: number; name: string }[], lead: string[]): number[] {
  if (!lead.length) return [];
  return list.filter((x) => {
    const ws = words(x.name);
    return lead.every((l) => ws.some((w) => w.startsWith(l)));
  }).map((x) => x.id);
}

function mergeSegments(a: Segment, b: Segment): Segment {
  const uniq = (x: number[], y: number[]) => [...new Set([...x, ...y])];
  return {
    colorIds: uniq(a.colorIds, b.colorIds), shapeIds: uniq(a.shapeIds, b.shapeIds),
    categoryIds: a.categoryIds && b.categoryIds ? (a.categoryIds.filter((id) => b.categoryIds!.includes(id)).length ? a.categoryIds.filter((id) => b.categoryIds!.includes(id)) : uniq(a.categoryIds, b.categoryIds)) : a.categoryIds || b.categoryIds,
    stoneFromColour: (!a.categoryIds || !!a.stoneFromColour) && (!b.categoryIds || !!b.stoneFromColour),
    grade: a.grade || b.grade, sizes: [...a.sizes, ...b.sizes], qty: a.qty ?? b.qty,
    rest: [...a.rest, ...b.rest], lead: [...a.lead, ...b.lead],
    ints: [...(a.ints || []), ...(b.ints || [])], decimals: [...(a.decimals || []), ...(b.decimals || [])],
  };
}

// ---------------------------------------------------------------------------
// The whole paste

type Columns = { item: number[]; shape: number[]; size: number; qty: number; note: number; ignore: number[] };

function headerColumns(cells: string[]): Columns | null {
  const cols: Columns = { item: [], shape: [], size: -1, qty: -1, note: -1, ignore: [] };
  cells.forEach((c, i) => {
    const h = c.trim().toLowerCase().replace(/[^a-z ]/g, '').trim();
    if (!h) return;
    // The first SIZE / QUANTITY column wins: some sheets keep a second,
    // working copy of the table to the right.
    // The first heading is often copied without its first letters ("APE").
    if (i === 0 && /^(hape|ape)$/.test(h)) cols.shape.push(i);
    else if (/^(item|items|colou?rs?|stone|material|description|product|name of item)$/.test(h)) cols.item.push(i);
    else if (/^(shapes?|cuts?|shapecut|shape cut)$/.test(h)) cols.shape.push(i);
    else if (/^(size|sizes|size mm|mm)$/.test(h) && cols.size < 0) cols.size = i;
    else if (/^(quantity|qty|pcs|pc|pis|ps|pieces?|nos)$/.test(h) && cols.qty < 0) cols.qty = i;
    else if (/^(remark|remarks|note|notes|comment)$/.test(h) && cols.note < 0) cols.note = i;
    else cols.ignore.push(i);
  });
  return (cols.size >= 0 && cols.qty >= 0) || (cols.item.length && (cols.size >= 0 || cols.qty >= 0)) ? cols : null;
}

/** "100 Pcs Each" -> 100; anything else in the cell is a remark. */
function qtyCell(text: string): { qty: number | null; rest: string[] } {
  const t = words(normalizeLine(text.replace(/(\d)\s*ps\b/gi, '$1 pcs')));
  const m = t[0]?.match(/^(\d+)(?:pcs)?$/);
  return m ? { qty: Number(m[1]), rest: t.slice(1) } : { qty: null, rest: t };
}

type Entry = { text: string; raw: string; index: number; part: number; parts: number; qtyNote?: string };

const HEADING_WORDS = /^\s*(?:s\.?\s*no\.?\s+)?(?:(?:sh)?ape|item|stone|colou?r|cut|size|qty|quantity|pcs|pis|ps|pieces?)(?:\s+(?:shape|item|stone|colou?r|cut|size|mm|qty|quantity|pcs|pis|ps|pieces?|remarks?))+\s*$/i;
const SPLIT_QTY = /\d+(?:\s*(?:pcs|pc|pis|ps))?(?:\s*\+\s*\d+(?:\s*(?:pcs|pc|pis|ps))?)+/i;

/**
 * One line ordering several colours is a line for each: "GREEN , YELLOW" with
 * "30+30 pcs" is 30 Green and 30 Yellow. One plain quantity beside two colours
 * could be each or in all, so it is left to choose (unless it says "each").
 */
function splitColours(raw: string, index: number, dict: Dict): Entry[] {
  const whole: Entry = { text: raw, raw, index, part: 0, parts: 1 };
  if (!/\d/.test(raw)) return [whole];
  const sum = raw.match(SPLIT_QTY);
  const counts = sum ? sum[0].split('+').map((n) => parseInt(n.trim(), 10)) : [];
  const isColour = (text: string) => {
    const t = words(text);
    return !!t.length && !t.every(isNumeric) && !!(dict.colors.get(keyOf(t)) || dict.flatColors.get(t.join('')) || (t.length > 1 && t.some(isNumeric) && dict.partColors.get(keyOf(t))));
  };
  // The quantity is never part of a colour: "RUBY 5+5+5" is not the Ruby #5.
  const pieces = raw.match(/\d[\d,]*\s*(?:pcs|pc|pieces?|pis|ps)\b/i);
  const qtyAt = sum ? sum.index! : pieces ? pieces.index! : raw.length;
  // Walk the separators; a colour runs up to one on its left and on from it on its right.
  let found: { start: number; end: number; names: string[] } | null = null;
  for (const m of raw.matchAll(/\s*(?:,|&|\+|\/|\band\b)\s*/gi)) {
    if (m.index! >= qtyAt) break;
    const slash = m[0].trim() === '/';
    if (slash && counts.length < 2) continue;
    const right = m.index! + m[0].length;
    const after = [...raw.slice(right, qtyAt).split(/[\t,&+\/]/)[0].matchAll(/\S+/g)].slice(0, 4);
    const next = after.map((_, i) => after.length - i).map((n) => after[n - 1].index! + after[n - 1][0].length)
      .map((end) => raw.slice(right, right + end)).find(isColour);
    if (!next) continue;
    if (found && found.end === m.index) { found.names.push(next); found.end = right + next.length; continue; }
    if (found) return [whole];
    const left = raw.slice(0, m.index!);
    const cell = Math.max(...['\t', ',', '&', '+', '/'].map((c) => left.lastIndexOf(c))) + 1;
    const before = [...left.slice(cell).matchAll(/\S+/g)].slice(-4);
    const start = before.map((w) => cell + w.index!).find((at) => isColour(left.slice(at)));
    if (start === undefined) continue;
    found = { start, end: right + next.length, names: [left.slice(start), next] };
  }
  // "Ruby, Red" is one colour's own name.
  if (found && isColour(found.names.join(' '))) found = null;
  if (!found) return sum ? [{ ...whole, text: raw.replace(SPLIT_QTY, ''), qtyNote: `“${sum[0].trim()}” — how many pieces?` }] : [whole];
  const { start, end, names } = found;
  const matched = counts.length === names.length;
  const each = !counts.length && /\b(each|every)\b/i.test(raw);
  return names.map((name, part) => {
    let text = `${raw.slice(0, start)}${name}${raw.slice(end)}`;
    if (sum) text = text.replace(sum[0], matched ? `${counts[part]} pcs` : '');
    return {
      text, raw, index, part, parts: names.length,
      qtyNote: matched || each ? undefined : sum ? `“${sum[0].trim()}” for ${names.length} colours — how many of this one?` : `One quantity for ${names.length} colours — how many of this one?`,
    };
  });
}

/** Reads a pasted list into rows. Lines that name things but no size or quantity carry down to the lines below. */
/**
 * A numbered list -- a bill book's S. No. column ("1 Green Nano Oval 4x6
 * 5000", "2. ...", "3) ...") -- loses its numbers, so they aren't read as a
 * size or kept as a note. Only a run counting up from 1 or 2, one by one,
 * over at least three lines, is taken as numbering.
 */
export function stripSerialNumbers(lines: string[]): string[] {
  const rx = /^\s*(\d{1,3})\s*[.):-]?\s+(?=[a-zA-Z#])/;
  const filled = lines.filter((l) => l.trim() && !l.includes('\t'));
  const numbered = filled.map((l) => l.match(rx)).filter((m): m is RegExpMatchArray => !!m).map((m) => Number(m[1]));
  if (numbered.length < 3 || numbered.length < filled.length * 0.6 || numbered[0] > 2) return lines;
  if (!numbered.every((n, i) => i === 0 || n === numbered[i - 1] + 1)) return lines;
  return lines.map((l) => (l.includes('\t') ? l : l.replace(rx, '')));
}

export function parsePastedList(text: string, map: CatalogueMap): PasteParse {
  const dict = dictFor(map);
  const lines = stripSerialNumbers(text.replace(/\r\n?/g, '\n').split('\n'));
  const rows: PasteRow[] = [];
  const ignored: string[] = [];
  const ctx = { colorIds: [] as number[], shapeIds: [] as number[], categoryIds: null as number[] | null, grade: null as string | null, note: '', unknown: '', stoneFromColour: false, stoneFromHeading: false };
  let block = 0;
  // Lines that set something rather than order something ("7a white",
  // "Each 100 pcs"). Those after the last order line apply to every line.
  type Setting = PasteApplied & { index: number; forAll: boolean; leftover: boolean };
  const settings: Setting[] = [];
  let lastRowIndex = -1;
  let defaultQty: number | null = null;
  // Plain words after such a line: a remark for the order, unless more lines follow.
  let pendingPlain: { index: number; raw: string }[] = [];
  const footerOpen = () => rows.length > 0 && settings.some((x) => x.index > lastRowIndex);
  // The headings may sit under a title line or two ("7A", a buyer's name).
  const top = lines.map((l, i) => i).filter((i) => lines[i].trim()).slice(0, 6);
  let headerIndex = top.find((i) => lines[i].includes('\t') && headerColumns(lines[i].split('\t'))) ?? -1;
  const sheet = headerIndex >= 0 ? headerColumns(lines[headerIndex].split('\t')) : null;
  // Headings pasted as plain words (a table copied through WhatsApp) order nothing.
  if (!sheet) headerIndex = top.find((i) => HEADING_WORDS.test(lines[i])) ?? -1;
  // A stone alone on a line ("7A") is the stone of every line under it, until another is named.
  let listStone: number[] | null = null;
  // The colours of a line split by colour, for lines under it that name none.
  let splitIds: number[] = [];

  lines.flatMap((raw, index): Entry[] => (!raw.trim() || index === headerIndex ? [] : splitColours(raw, index, dict)))
    .forEach(({ text: line, raw, index, part, parts, qtyNote }) => {
    const columns = index > headerIndex ? sheet : null;
    if (part === 0) {
      if (splitIds.length) ctx.colorIds = splitIds;
      splitIds = [];
    }
    let seg: Segment;
    let noteCell = '';
    // Unknown words in the colour/item part and in the shape part.
    let itemLead: string[] = [];
    let shapeLead: string[] = [];
    let flagged = false;
    if (columns) {
      const cells = line.split('\t');
      const at = (i: number) => (i >= 0 ? cells[i] || '' : '');
      const item = readSegment(columns.item.map(at).join(' '), dict);
      const shape = readSegment(readAs(columns.shape.map(at).join(' '), true), dict);
      itemLead = item.rest.filter((w) => !FUZZY_IGNORE.has(w) && w.length >= 3 && !isNumeric(w));
      shapeLead = shape.rest.filter((w) => !FUZZY_IGNORE.has(w) && w.length >= 3 && !isNumeric(w));
      seg = mergeSegments(item, shape);
      const q = qtyCell(at(columns.qty));
      const sizeText = at(columns.size).trim();
      const strayNumbers = seg.sizes.length || (seg.ints || []).length || (seg.decimals || []).length;
      if (q.qty !== null || !strayNumbers) {
        if (sizeText) seg.sizes = [normalizeLine(sizeText).replace(/\s+/g, '').replace(/mm$/, '')];
        seg.qty = q.qty;
        seg.rest.push(...q.rest);
        (seg.ints || []).forEach((n) => seg.rest.push(String(n)));
        (seg.decimals || []).forEach((d) => seg.rest.push(d));
      } else {
        // A row typed one column off ("Gold CZ | 1.10mm | 15000" under
        // ITEM | SHAPE | SIZE): read its numbers as free text instead.
        seg = mergeSegments(seg, readSegment(`${sizeText} ${at(columns.qty)}`, dict));
        seg.sizes = seg.sizes.filter(Boolean);
        settleNumbers(seg);
      }
      noteCell = at(columns.note).trim();
      // Something order-like outside the columns read (an extra block typed
      // beside the table) is reported rather than dropped.
      const outside = columns.ignore.map(at).join(' ');
      if (/\d\s*[x×*]\s*\d/i.test(outside)) { ignored.push(columns.ignore.map(at).filter((c) => c.trim()).join('  ')); flagged = true; }
    } else {
      seg = readSegment(readAs(line, false), dict);
      settleNumbers(seg);
      itemLead = seg.lead;
    }
    // One plain number beside several colours: each, or in all? Left to choose.
    if (qtyNote) seg.qty = null;

    // An item or shape we couldn't name exactly: look for names that start
    // with its words, and never let the row above's colour/shape stand in.
    let unknown = '';
    let dropColour = false, dropShape = false;
    if (!seg.colorIds.length && itemLead.length) {
      const colours = namesStartingWith(map.colors, itemLead);
      const shapes = columns ? [] : namesStartingWith(map.shapes, itemLead);
      if (colours.length) seg.colorIds = colours;
      if (shapes.length && !seg.shapeIds.length) seg.shapeIds = shapes;
      // A word that is part of a shape's name ("square princess") is not an
      // unknown item: the colour from above still holds.
      if (!colours.length && !shapes.length) {
        unknown = itemLead.join(' ');
        // An unknown word where the shape goes ("Pan 3x4" under "Ruby #3" and
        // "Octo 5x7") stands for a shape: keep the colour, not the shape above.
        // Beside a known shape it is the item, i.e. the colour.
        if (!columns && !seg.shapeIds.length && ctx.colorIds.length) dropShape = true;
        else dropColour = true;
      }
    }
    if (!seg.shapeIds.length && shapeLead.length) {
      const shapes = namesStartingWith(map.shapes, shapeLead);
      if (shapes.length) seg.shapeIds = shapes;
      else { dropShape = true; unknown = [unknown, shapeLead.join(' ')].filter(Boolean).join(' '); }
    }
    // Beside a shape that was read, "princess" ("OV PRINCESS") is its cut: kept as the line's note.
    const extraCut = !unknown && seg.shapeIds.length ? seg.rest.filter((w) => dict.shapeWords.has(w)) : [];
    const nameWords = new Set([...itemLead, ...shapeLead].filter((w) => !extraCut.includes(w)));
    const restNote = seg.rest.filter((w) => !NOTE_STOPWORDS.has(w) && !nameWords.has(w)).join(' ');
    const own = [noteCell, restNote].filter(Boolean).join(' · ');
    const noNumbers = !seg.sizes.length && seg.qty === null;
    // A quantity on a line of its own ("Each 100 pcs"): for the lines that have none.
    // With "each"/"all" (or before any line) it is for every line; else for the block above.
    if (!columns && !seg.sizes.length && seg.qty !== null && !seg.colorIds.length && !seg.shapeIds.length && !seg.categoryIds && !itemLead.length) {
      const forAll = !rows.length || /\b(each|all|every|har|sab|sabhi)\b/i.test(raw);
      const lacking = rows.filter((r) => r.hints.qty === null && !r.hints.qtyNote && (forAll || r.block === block));
      if (forAll || lacking.length) {
        lacking.forEach((r) => { r.hints.qty = seg.qty; });
        if (forAll) defaultQty = seg.qty;
        settings.push({ index, raw: raw.trim(), colorIds: [], categoryIds: null, grade: null, qty: seg.qty, forAll, leftover: !!own });
        return;
      }
    }
    // A line of plain words under a row ("for hand setting") is that block's
    // note, not a new item -- unless its words name a colour, shape or stone.
    if (noNumbers && !columns && rows.length && !seg.colorIds.length && !seg.shapeIds.length && !seg.categoryIds) {
      const words = [own, unknown].filter(Boolean).join(' ');
      if (words && footerOpen()) { pendingPlain.push({ index, raw: raw.trim() }); return; }
      if (words) {
        const last = rows[rows.length - 1];
        ctx.note = [ctx.note, words].filter(Boolean).join(' · ');
        rows.filter((r) => r.block === last.block).forEach((r) => { r.hints.note = [r.hints.note, words].filter(Boolean).join(' · '); });
      }
      return;
    }
    if (dropColour) { ctx.colorIds = []; if (!seg.categoryIds) { ctx.categoryIds = listStone; ctx.stoneFromHeading = !!listStone; } }
    if (dropShape) ctx.shapeIds = [];

    const namesSomething = !!(seg.colorIds.length || seg.shapeIds.length || seg.categoryIds || itemLead.length || shapeLead.length);
    if (seg.categoryIds || seg.colorIds.length) ctx.stoneFromColour = !!seg.stoneFromColour;
    const ownStone = !!seg.categoryIds && !seg.stoneFromColour;
    if (ownStone && noNumbers && !seg.colorIds.length && !seg.shapeIds.length) listStone = seg.categoryIds;
    if (ownStone) ctx.stoneFromHeading = listStone === seg.categoryIds;
    else if (seg.colorIds.length && listStone) {
      seg.categoryIds = listStone;
      ctx.stoneFromColour = false;
      ctx.stoneFromHeading = true;
    } else if (seg.colorIds.length) ctx.stoneFromHeading = false;
    if (parts > 1) splitIds = [...new Set([...splitIds, ...seg.colorIds])];
    if (seg.colorIds.length) { ctx.colorIds = seg.colorIds; ctx.categoryIds = seg.categoryIds; }
    else if (seg.categoryIds) {
      // A new stone named without a colour: colours (and shapes) carried from
      // above only stay if that stone has them.
      const named = map.categories.filter((c) => seg.categoryIds!.includes(c.id));
      ctx.categoryIds = seg.categoryIds;
      ctx.colorIds = ctx.colorIds.filter((id) => named.some((c) => c.colorIds.includes(id)));
      if (!seg.shapeIds.length) ctx.shapeIds = ctx.shapeIds.filter((id) => named.some((c) => c.shapeIds.includes(id)));
    }
    if (seg.shapeIds.length) ctx.shapeIds = seg.shapeIds;
    if (seg.grade) ctx.grade = seg.grade;
    if (namesSomething) { block++; ctx.note = ''; ctx.unknown = unknown; }

    if (noNumbers) {
      if (namesSomething) {
        if (own) ctx.note = own;
        if (!columns) settings.push({ index, raw: raw.trim(), colorIds: seg.colorIds, categoryIds: seg.categoryIds, grade: seg.grade, qty: null, forAll: true, leftover: !!(own || unknown) });
        return;
      }
      if (rows.length && !flagged) ignored.push(raw.trim().replace(/\t+/g, '  '));
      return;
    }
    // A remark in a sheet's note column, or words on a row, hold for the rest of its block.
    if (own) ctx.note = [ctx.note, own].filter((v, i, a) => v && a.indexOf(v) === i).join(' · ');
    if (pendingPlain.length) {
      ctx.note = [ctx.note, ...pendingPlain.map((p) => p.raw)].filter(Boolean).join(' · ');
      pendingPlain = [];
    }
    lastRowIndex = index;
    const sizes = seg.sizes.length ? seg.sizes : [null];
    sizes.forEach((sizeText, i) => {
      rows.push({
        key: parts > 1 ? `${index}-c${part}-${i}` : `${index}-${i}`,
        line: index + 1,
        raw: raw.trim().replace(/\t+/g, '  '),
        block,
        hints: {
          colorIds: ctx.colorIds, shapeIds: ctx.shapeIds, categoryIds: ctx.categoryIds,
          sizeText, qty: seg.qty ?? (qtyNote ? null : defaultQty), grade: seg.grade || ctx.grade, note: ctx.note, unknown: ctx.unknown,
          ...(ctx.categoryIds && ctx.stoneFromColour ? { stoneFromColour: true } : {}), ...(ctx.categoryIds && ctx.stoneFromHeading ? { stoneFromHeading: true } : {}), ...(qtyNote ? { qtyNote } : {}),
        },
      });
    });
  });

  // Lines after the list that name a stone, colour or quality fill it in on
  // every line that didn't say ("7a white" under a list of shapes and sizes).
  const applied: PasteApplied[] = [];
  const remarks: { index: number; raw: string }[] = [];
  for (const x of settings) {
    const footer = rows.length > 0 && x.index > lastRowIndex;
    if (x.qty !== null) {
      if (x.forAll) applied.push({ raw: x.raw, colorIds: [], categoryIds: null, grade: null, qty: x.qty });
      if (x.leftover) remarks.push(x);
      continue;
    }
    if (!footer) continue;
    let filled = false;
    for (const r of rows) {
      if (!r.hints.colorIds.length && x.colorIds.length) { r.hints.colorIds = x.colorIds; filled = true; }
      if (!r.hints.categoryIds && x.categoryIds) { r.hints.categoryIds = x.categoryIds; filled = true; }
      if (!r.hints.grade && x.grade) { r.hints.grade = x.grade; filled = true; }
    }
    if (filled || x.colorIds.length || x.categoryIds || x.grade) applied.push({ raw: x.raw, colorIds: x.colorIds, categoryIds: x.categoryIds, grade: x.grade, qty: null });
    if (x.leftover) remarks.push(x);
  }
  if (rows.length) remarks.push(...pendingPlain);
  return { rows, ignored, applied, remarks: remarks.sort((a, b) => a.index - b.index).map((x) => x.raw) };
}

// ---------------------------------------------------------------------------
// Matching a row to the catalogue

const quick = (map: CatalogueMap, cat: MapCategory, shapeId: number): QuickSize[] => {
  const ids = new Set(cat.sizeIds);
  return sortSizes(map.sizes.filter((s) => s.shapeId === shapeId && ids.has(s.id)).map((s) => ({ id: s.id, shape_id: s.shapeId, size_mm: s.sizeMm })));
};
const sizeFits = (map: CatalogueMap, cat: MapCategory, shapeIds: number[], sizeText: string) =>
  (shapeIds.length ? shapeIds : cat.shapeIds).some((sid) => 'sizes' in resolveSizes(quick(map, cat, sid), sizeText));

/** "No stone has Octagon Princess in Green — choose one". */
function noStoneText(map: CatalogueMap, shapeIds: number[], colorIds: number[]): string {
  const names = (list: { id: number; name: string }[], ids: number[]) => [...new Set(list.filter((x) => ids.includes(x.id)).map((x) => x.name))];
  const shape = names(map.shapes, shapeIds), colour = names(map.colors, colorIds);
  return shape.length === 1 && colour.length === 1 ? `No stone has ${shape[0]} in ${colour[0]} — choose one` : 'No stone has all of this — choose one';
}

/** One row against the catalogue, with the buyer's picks applied. `prefer` is the stone the rows above settled on. */
export function resolveRow(row: PasteRow, pick: PastePick, map: CatalogueMap, ctx: ResolveContext = {}, prefer: number | null = null): PasteResolved {
  const h = row.hints;
  const out: PasteResolved = {
    categoryId: null, colorId: null, shapeId: null, sizeId: null, qty: pick.qty ?? h.qty, grade: null,
    missing: [], problem: null, ownPage: false,
    categoryChoices: [], colorChoices: [], shapeChoices: [], sizeChoices: [], gradeChoices: [],
  };
  const shapeHint = pick.shapeId ? [pick.shapeId] : h.shapeIds;
  const colorHint = pick.colorId ? [pick.colorId] : h.colorIds;

  // Stone
  let cats = map.categories;
  if (pick.categoryId) cats = cats.filter((c) => c.id === pick.categoryId);
  else {
    if (colorHint.length) cats = cats.filter((c) => colorHint.some((id) => c.colorIds.includes(id)));
    if (shapeHint.length) cats = cats.filter((c) => shapeHint.some((id) => c.shapeIds.includes(id)));
    if (h.categoryIds) {
      const said = cats.filter((c) => h.categoryIds!.includes(c.id));
      // "Ruby" suggests the Ruby Corundum, but not in a shape it isn't cut in.
      if (said.length || !h.stoneFromColour) cats = said;
    }
    if (cats.length > 1 && h.sizeText) {
      const fit = cats.filter((c) => sizeFits(map, c, shapeHint.filter((id) => c.shapeIds.includes(id)), h.sizeText!));
      if (fit.length) cats = fit;
    }
  }
  const named = !!(h.categoryIds || colorHint.length || shapeHint.length);
  let cat: MapCategory | undefined;
  // Still two stones: one whose name is written on the line wins ("Green Nano
  // Oval 4x6" -- the colour Green Nano is in Nano and Coloured CZ, but "nano"
  // names the stone Nano).
  if (cats.length > 1 && !pick.categoryId) {
    const said = new Set(words(row.raw));
    const plain = dictFor(map).plainCategories;
    const byName = cats.filter((c) => plain.has(c.id) ? ` ${words(row.raw).join(' ')} `.includes(` ${words(c.name).join(' ')} `) : words(c.name).some((w) => !CATEGORY_STOPWORDS.has(w) && !isNumeric(w) && w.length > 2 && said.has(w)));
    if (byName.length === 1) cats = byName;
  }
  if (cats.length === 1) cat = cats[0];
  else if (cats.length > 1 && prefer && cats.some((c) => c.id === prefer)) cat = cats.find((c) => c.id === prefer);
  else if (cats.length > 1 && ctx.preferredCategory) {
    const usual = colorHint.map((id) => ctx.preferredCategory!(id)).find((id) => id && cats.some((c) => c.id === id));
    if (usual) cat = cats.find((c) => c.id === usual);
  }
  // The list's heading named the stone ("7A"): keep it, and ask for the part it doesn't have.
  if (!cat && !cats.length && h.stoneFromHeading && h.categoryIds?.length === 1) cat = map.categories.find((c) => c.id === h.categoryIds![0]);
  // A stone someone named or chose outright: what it lacks is asked for, never swapped for what it has.
  const chosen = !!pick.categoryId || !!h.stoneFromHeading;
  if (cat && chosen) {
    const lacks = (list: { id: number; name: string }[], ids: number[], has: number[]) =>
      ids.length && !ids.some((id) => has.includes(id)) ? list.find((x) => x.id === ids[0])?.name : undefined;
    const gaps = [lacks(map.colors, colorHint, cat.colorIds), lacks(map.shapes, shapeHint, cat.shapeIds)].filter(Boolean);
    if (gaps.length) out.problem = `${cat.name} has no ${gaps.join(' or ')} — choose another`;
  }
  if (!cat) {
    out.missing.push('stone');
    out.categoryChoices = (cats.length > 1 ? cats : !named ? map.categories
      : map.categories.filter((c) => (h.categoryIds?.includes(c.id)) || colorHint.some((id) => c.colorIds.includes(id)))).map((c) => c.id);
    if (!out.categoryChoices.length) out.categoryChoices = map.categories.map((c) => c.id);
    out.problem = cats.length > 1 ? 'Which stone?' : named ? noStoneText(map, shapeHint, colorHint) : 'Choose the stone';
  } else {
    out.categoryId = cat.id;
    out.ownPage = !!ctx.ownPage?.(cat.id);
  }

  if (cat) {
    // Colour
    const colours = colorHint.filter((id) => cat!.colorIds.includes(id));
    const fixed = ctx.fixedColor?.(cat.id) ?? null;
    if (colours.length === 1) out.colorId = colours[0];
    else if (!colours.length && cat.colorIds.length === 1 && !(chosen && colorHint.length)) out.colorId = cat.colorIds[0];
    else if (!colours.length && fixed && !(chosen && colorHint.length) && cat.colorIds.includes(fixed)) out.colorId = fixed;
    else {
      out.missing.push('colour');
      out.colorChoices = colours.length > 1 ? colours : cat.colorIds;
    }
    // Shape
    const shapesHere = shapeHint.filter((id) => cat!.shapeIds.includes(id));
    if (shapesHere.length === 1) out.shapeId = shapesHere[0];
    else if (shapesHere.length > 1 && h.sizeText) {
      const fit = shapesHere.filter((id) => 'sizes' in resolveSizes(quick(map, cat!, id), h.sizeText!));
      if (fit.length === 1) out.shapeId = fit[0];
    } else if (!shapesHere.length && cat.shapeIds.length === 1 && !(chosen && shapeHint.length)) out.shapeId = cat.shapeIds[0];
    else if (!shapesHere.length && !h.unknown && !(chosen && shapeHint.length) && h.sizeText && /^\d+(?:\.\d+)?$/.test(h.sizeText)) {
      // "1.10 20000" with no shape written: one number is a round size.
      const round = cat.shapeIds.find((id) => map.shapes.find((s) => s.id === id)?.name.trim().toLowerCase() === 'round');
      if (round && 'sizes' in resolveSizes(quick(map, cat, round), h.sizeText)) out.shapeId = round;
    }
    if (!out.shapeId) {
      out.missing.push('shape');
      out.shapeChoices = shapesHere.length > 1 ? shapesHere : cat.shapeIds;
    }
    // Size
    if (out.shapeId) {
      const list = quick(map, cat, out.shapeId);
      out.sizeChoices = list.map((s) => s.id);
      if (pick.sizeId && list.some((s) => s.id === pick.sizeId)) out.sizeId = pick.sizeId;
      else if (h.sizeText) {
        const r = resolveSizes(list, h.sizeText);
        if ('sizes' in r) out.sizeId = r.sizes[0].id;
        else out.problem = out.problem || r.error;
      } else if (list.length === 1) out.sizeId = list[0].id;
      if (!out.sizeId) out.missing.push('size');
    }
    // Quality
    if (out.shapeId) {
      const grades = ctx.qualities?.(cat.id, out.shapeId) || [];
      out.gradeChoices = grades;
      if (grades.length) {
        const preferred = ctx.preferredGrade?.(cat.id) || null;
        out.grade = [pick.grade, h.grade, preferred, grades.length === 1 ? grades[0] : null].find((g) => g && grades.includes(g)) || null;
      }
    }
  }
  if (!out.qty || out.qty <= 0 || !Number.isSafeInteger(out.qty) || out.qty > 2147483647) { out.qty = null; out.missing.push('quantity'); if (h.qtyNote) out.problem = out.problem || h.qtyNote; }
  if (h.unknown && out.missing.some((f) => f === 'stone' || f === 'colour' || f === 'shape')) out.problem = `Not in the catalogue as written: “${h.unknown}”`;
  return out;
}

/** Every row in order; a row's stone, when left open, follows the stone of the rows above it. */
export function resolveAll(rows: PasteRow[], picks: Record<string, PastePick>, map: CatalogueMap, ctx: ResolveContext = {}): PasteResolved[] {
  let prefer: number | null = null;
  return rows.map((row) => {
    const r = resolveRow(row, picks[row.key] || {}, map, ctx, prefer);
    if (r.categoryId) prefer = r.categoryId;
    return r;
  });
}

export const isReady = (r: PasteResolved) => r.missing.length === 0 && !r.ownPage;

/** A pasted line, named, ready to become an order line. */
export type PastedLine = {
  categoryId: number; categoryName: string;
  shapeId: number; shapeName: string;
  sizeId: number; sizeMm: string;
  colorId: number; colorName: string; colorHex: string | null; colorRefPhotoUrl: string | null;
  qty: number; grade: string | null; note: string;
  shapeRefPhotoUrl?: string | null; shapeIconKey?: string | null; qtyUnit?: string | null;
};

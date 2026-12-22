// "Check prices": type one stone or paste a whole list, and see for every line
// what this customer paid, what others paid, our cost and the stock in hand.
//
// Works on the Tally item names themselves (not the website catalogue), all in
// the browser: a name and a typed line are both read into the same parts --
// words, shapes, size, quality -- so "Ruby pear 6x8" finds "Rtsp Ps 6*8" and
// "white round 1.2" finds "Wrd 1.20mm 6star Gq". Names that read the same
// ("WRD 1.20 6 STAR GQ" / "Wrd 1.20mm 6star Gq") are one stone here.
//
// Nothing is guessed silently: when a line fits several kinds the row says so
// and lists them, and a line with a word we can't read gets no rate.
import { stripSerialNumbers } from '../paste-order';
import { NOT_STOCK } from './inventory';
import { isChinaGroup } from './china';
import { roundUpRate } from './price-history';
import { editWithin1, isCustomerParty, isRmbParty, type TallyIndex } from './query';

/* ---------------- reading a name or a line ---------------- */

const SHAPE: Record<string, string> = {
  rd: 'round', round: 'round', rnd: 'round', ps: 'pear', pear: 'pear', peer: 'pear', paan: 'pear', pan: 'pear',
  os: 'oval', oval: 'oval', ovel: 'oval', mq: 'marquise', ms: 'marquise', marquise: 'marquise', marquis: 'marquise', marquees: 'marquise',
  hs: 'heart', heart: 'heart', hart: 'heart', sq: 'square', sqr: 'square', square: 'square',
  octo: 'octagon', oct: 'octagon', octa: 'octagon', octagon: 'octagon', sqocto: 'sqocto',
  baget: 'baguette', baguette: 'baguette', bagette: 'baguette', buguette: 'baguette', baguatte: 'baguette', baguett: 'baguette',
  taper: 'taper', tapper: 'taper', tapered: 'taper', tri: 'trillion', trillion: 'trillion', trilion: 'trillion', trilliant: 'trillion',
  triangle: 'triangle', trangle: 'triangle', cushion: 'cushion', cuhion: 'cushion', cush: 'cushion', cushon: 'cushion', princess: 'princess',
  asscher: 'asscher', kite: 'kite', lily: 'lily', shield: 'shield', sheild: 'shield', arrow: 'arrow', arror: 'arrow',
  star: 'star', clover: 'clover', leafclover: 'clover', halfmoon: 'halfmoon', hexagon: 'hexagon', rosecut: 'rosecut', rhombus: 'rhombus'
};
const WORD: Record<string, string> = {
  neno: 'nano', cheker: 'checker', checkers: 'checker', chekerboard: 'checker', checkerboard: 'checker', pota: 'cab', cabochon: 'cab', cabs: 'cab',
  mozonite: 'moissanite', mozanite: 'moissanite', moissnatie: 'moissanite', corroundom: 'corundum', corroundum: 'corundum', corondum: 'corundum', corundam: 'corundum',
  champange: 'champagne', amethist: 'amethyst', voilet: 'violet', purefrom: 'pureform', millinium: 'millennium', millinnium: 'millennium', colour: 'color',
  solitare: 'solitaire', wht: 'white', grn: 'green', holes: 'hole', drill: 'hole', drilled: 'hole'
};
/** Say nothing about which stone it is, on either side. */
const WEAK = new Set(['cz', 'cubic', 'zirconia', 'stone', 'stones', 'synthetic', 'color', 'cut', 'step', 'ice', 'crush', 'crushed', 'tsp', 'corundum', 'quality', 'mm', 'a', 'no', 'red']);
const FILLER = new Set(['pcs', 'pc', 'piece', 'pieces', 'nos', 'qty', 'quantity', 'size', 'sizes', 'shape', 'item', 'items', 'each', 'and', 'of', 'the', 'in', 'x', 'pls', 'plz', 'please', 'need', 'want', 'required', 'order', 'total', 'also', 'sr', 'price', 'rate', 'rates', 'for', 'ct', 'cts', 'me', 'send', 'hi', 'hello', 'ji', 'sir', 'bhai', 'list', 'to', 'kg', 'per', 'only', 'urgent', 'is', 'what']);
const GRADES: [RegExp, string][] = [
  [/\b([1-9])\s*star(?:\s*sq\b)?/g, ' $1star '], [/\b3ab\s*\+/g, ' 3ab+ '],
  [/\b([1-9])a\s*(?:\+|plus\b)/g, ' $1a+ '], [/\b([1-9])a\b(?!\+)/g, ' $1a '],
  [/\baaaa\b/g, ' 4a '], [/\baaa\b/g, ' 3a '], [/\baa\s*(?:\+|plus\b)/g, ' 2a+ '], [/\baa\b/g, ' 2a ']
];
const GRADE = /^(?:[1-9]star|[1-9]a\+?|3ab\+|gq|hw|hhw|excellent|premium|solitaire)$/;

export type Read = {
  words: string[];
  shapes: string[];
  /** One key whichever way round it is written; "5x5" and "5" are the same size. */
  size: string | null;
  grades: string[];
  qty: number | null;
  /** Said a shape itself (a lone size with none is taken as round). */
  ownShape: boolean;
};

const plain = (n: string) => String(Number(n));
function sizeOf(parts: string[]): string {
  const n = parts.map(Number).sort((a, b) => a - b);
  return n.every((x) => x === n[0]) ? String(n[0]) : n.join('x');
}

/** `codes`: colour numbers known to Tally ("#113"), given when reading a typed line, whose last whole number is a quantity. */
export function readName(raw: string, codes?: Set<string>): Read {
  const typed = !!codes;
  let s = ` ${raw.toLowerCase()} `.replace(/[×*]/g, 'x').replace(/\.{2,}/g, '.');
  if (typed) s = s.replace(/(\d),(?=\d{2},\d{3}\b)/g, '$1').replace(/(\d),(?=\d{3}\b)/g, '$1').replace(/(?:@|₹|\brs\.?)\s*\d+(?:\.\d+)?/g, ' ');
  let qty: number | null = null;
  const grades = new Set<string>();
  const words = new Set<string>();
  const shapes = new Set<string>();
  if (typed) {
    s = s.replace(/(\d+(?:\.\d+)?)\s*k\b/g, (_, n) => ` ${Math.round(Number(n) * 1000)}pcs `);
    s = s.replace(/(\d+)\s*(?:pcs|pc|pieces|piece|nos)\b\.?/g, (_, n) => { qty = Number(n); return ' '; });
  }
  s = s.replace(/yo\s*tcf\s*[-#]?\s*(\d+)/g, (_, n) => ` yotcf${plain(n)} `).replace(/\btcf\b/g, 'yotcf');
  s = s.replace(/\b(cbx|sjc|scj)\s*-?\s*(\d+)/g, (_, c, n) => ` ${c === 'scj' ? 'sjc' : c}${n.padStart(2, '0')} `);
  s = s.replace(/\b([gfh])\s*-?\s*(\d{1,2})\b(?!\s*x|\.)/g, (_, c, n) => ` ${c}${n.padStart(2, '0')} `);
  s = s.replace(/#\s*(\d+)\b(?!\.)|\b(\d+)\s*#/g, (_, a, b) => { words.add(`#${plain(a || b)}`); return ' '; });
  s = s.replace(/\bemerald\s*cut\b/g, ' octo ').replace(/\bocto\s*step(?:\s*cut)?/g, ' octo step ').replace(/\brose\s*cut/g, ' rosecut ').replace(/\bsq\s*octo\b/g, ' sqocto ').replace(/\bwocto\s*step(?:\s*cut)?/g, ' wocto step ');
  s = s.replace(/\bleaf\s*clover\b/g, ' clover ').replace(/\br\s*opec\b|\bropec\b|\bchatam\b/g, ' ruby opaque ');
  s = s.replace(/\brtsp/g, ' ruby tsp ').replace(/\brosp/g, ' ruby osp ').replace(/\bgosp/g, ' green nano osp ');
  for (const [rx, to] of GRADES) s = s.replace(rx, to);
  for (const m of s.matchAll(/(?<=\s)(?:[1-9]star|[1-9]a\+?|3ab\+)(?=\s)/g)) grades.add(m[0]);
  s = s.replace(/(?<=\s)(?:[1-9]star|[1-9]a\+?|3ab\+)(?=\s)/g, ' ');

  // Size: sides joined by x, a range, else the first plain number.
  let size: string | null = null, sided = false;
  s = s.replace(/(\d+(?:\.\d+)?)\s*(?:mm)?\s*x\s*(\d+(?:\.\d+)?)(?:\s*(?:mm)?\s*x\s*(\d+(?:\.\d+)?))?\s*(?:mm\b)?/, (_, a, b, c) => { size = sizeOf([a, b, c].filter(Boolean)); sided = true; return ' ¦ '; });
  if (!size) s = s.replace(/(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)(?!\d)/, (m, a, b) => { if (typed && Number(b) >= 50) return `${a} ${b}`; size = `${plain(a)}-${plain(b)}`; return ' ¦ '; });
  if (!size) s = s.replace(/(\d+(?:\.\d+)?)\s*mm\b/, (_, a) => { size = plain(a); return ' ¦ '; });
  if (!size && typed) s = s.replace(/(?<![\w.])(\d+\.\d+)(?![\w.])/, (_, a) => { size = plain(a); return ' ¦ '; });
  // Letters run into numbers: "wps4" and "1.90rd" are two words; codes (g53, cbx02) stay whole.
  s = s.replace(/[^a-z0-9.+¦]+/g, ' ').replace(/(\d)(rd|round)\b/g, '$1 $2')
    .replace(/(?<![a-z0-9])(?!cbx|sjc|yotcf|[gfhpc]\d)([a-z]{2,})(\d)/g, '$1 $2');
  const nums: { v: string; afterSize: boolean }[] = [];
  let seenSize = false;
  for (const tok of s.split(/\s+/)) {
    const t = tok.replace(/^[.+]+|[.+]+$/g, '');
    if (tok === '¦') { seenSize = true; continue; }
    if (!t) continue;
    if (/^\d+(?:\.\d+)?$/.test(t)) { nums.push({ v: t, afterSize: seenSize }); continue; }
    if (GRADE.test(t) || WORD[t] === 'solitaire') { grades.add(WORD[t] || t); continue; }
    if (SHAPE[t]) { shapes.add(SHAPE[t]); continue; }
    if (t[0] === 'w' && t.length > 2 && SHAPE[t.slice(1)]) { words.add('white'); shapes.add(SHAPE[t.slice(1)]); continue; }
    if (t === 'w' || t === 'wrose') { words.add('white'); continue; }
    if (t[0] === 'w' && ['long', 'polki', 'cushion'].includes(t.slice(1))) { words.add('white'); words.add(t.slice(1)); continue; }
    const w = WORD[t] || t;
    if (!FILLER.has(w)) words.add(w);
  }
  if (typed) {
    // "Nano 114 round 2" -- a colour number Tally knows, written without its #.
    if (nums.length && (nums.length > 1 || size) && !nums[0].afterSize && codes!.has(`#${plain(nums[0].v)}`) && (Number(nums[0].v) >= 28 || words.has('ruby'))) words.add(`#${plain(nums.shift()!.v)}`);
    if (!size && nums.length && Number(nums[0].v) < 50) size = plain(nums.shift()!.v);
    const whole = nums.filter((n) => /^\d+$/.test(n.v));
    if (qty === null && whole.length) qty = Number(whole[whole.length - 1].v);
  } else {
    if (!size && nums.length) size = plain(nums.shift()!.v);
    nums.forEach((n) => words.add(`n${plain(n.v)}`));
  }
  // The aqua nano is billed as "142# ..." with or without the word nano.
  if (words.has('aqua') && words.has('nano')) { words.delete('aqua'); words.delete('blue'); words.add('#142'); }
  if (words.has('#142')) words.add('nano');
  if (words.has('red') && words.size > 1) words.delete('red');
  const ownShape = shapes.size > 0;
  if (!ownShape && size && !sided && !String(size).includes('-') && (!typed || words.size)) shapes.add('round');
  return { words: [...words].sort(), shapes: [...shapes].sort(), size, grades: [...grades].sort(), qty: qty && qty > 0 ? qty : null, ownShape };
}

/* ---------------- every stone in Tally ---------------- */

export type Sale = { date: string; bill: string; party: number; qty: number; unit: string; rate: number };
export type Buy = Sale & { rmb: boolean };
export type Stone = {
  id: number;
  /** The Tally spelling billed most lately. */
  name: string;
  names: string[];
  read: Read;
  /** Customer bills, newest first. */
  sales: Sale[];
  /** Supplier bills, newest first. */
  buys: Buy[];
  /** Stock in hand over all its spellings; null when it isn't a stock item. */
  inHand: number | null;
  unit: string;
  /** Lowercase words to search by while typing. */
  hay: string[];
};
export type StoneIndex = { stones: Stone[]; byName: Map<string, Stone>; vocab: Set<string>; codes: Set<string> };

const nameKey = (s: string) => s.toLowerCase().replace(/[×*]/g, 'x').replace(/\s+/g, ' ').trim();
const cache = new WeakMap<TallyIndex, StoneIndex>();

export function stoneIndex(ix: TallyIndex): StoneIndex {
  const hit = cache.get(ix);
  if (hit) return hit;
  const { data } = ix;
  const bySig = new Map<string, Stone>();
  const byName = new Map<string, Stone>();
  const vocab = new Set<string>();
  const codes = new Set<string>();
  const stoneOf = (raw: string): Stone | null => {
    const name = raw.trim();
    if (!name || NOT_STOCK.test(name)) return null;
    const k = nameKey(name);
    const have = byName.get(k);
    if (have) return have;
    const read = readName(name);
    const sig = [read.words, read.shapes, [read.size], read.grades].map((x) => x.join(' ')).join('|');
    let s = bySig.get(sig);
    if (!s) {
      s = { id: bySig.size, name, names: [], read, sales: [], buys: [], inHand: null, unit: '', hay: [] };
      bySig.set(sig, s);
      read.words.forEach((w) => { vocab.add(w); if (w[0] === '#') codes.add(w); });
    }
    s.names.push(name);
    byName.set(k, s);
    return s;
  };
  const isCustomer = data.parties.map(isCustomerParty);
  // Cash isn't a supplier: a "Cash" bill has no supplier's price to go by.
  const isMoney = data.parties.map((p) => /cash|bank/i.test(p.group) || /^(petty )?cash$/i.test(p.name.trim()));
  const itemStone = data.items.map(stoneOf);
  const add = (l: (typeof data.sales)[number], sale: boolean) => {
    const s = itemStone[l[3]];
    if (!s || !(l[6] > 0)) return;
    const x: Sale = { date: l[0], bill: l[1], party: l[2], qty: l[4], unit: l[5], rate: l[6] };
    if (sale) s.sales.push(x);
    else if (!isMoney[l[2]]) s.buys.push({ ...x, rmb: isChinaGroup(data.parties[l[2]]?.group) });
  };
  data.sales.forEach((l) => { if (!isRmbParty(ix, l[2])) add(l, true); });
  // Customer bills also reach Tally as goods "in": the party says which it is.
  data.purchases.forEach((l) => add(l, isCustomer[l[2]]));
  data.stock.forEach((row) => {
    const s = stoneOf(row[0]);
    if (!s) return;
    s.inHand = (s.inHand || 0) + row[5];
    if (!s.unit) s.unit = row[2];
  });
  const newest = (a: Sale, b: Sale) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0);
  const lastSeen = new Map<Stone, [string, string]>();
  for (const l of [...data.sales, ...data.purchases]) {
    const s = itemStone[l[3]];
    if (s && l[0] >= (lastSeen.get(s)?.[0] || '')) lastSeen.set(s, [l[0], data.items[l[3]]]);
  }
  const stones = [...bySig.values()];
  for (const s of stones) {
    s.sales.sort(newest); s.buys.sort(newest);
    s.name = lastSeen.get(s)?.[1] || s.name;
    const r = s.read;
    s.hay = [...new Set([...s.names.flatMap((n) => nameKey(n).split(/[\s]+/)), ...r.words, ...r.shapes, ...(r.size ? [r.size] : []), ...r.grades])];
  }
  const out = { stones, byName, vocab, codes };
  cache.set(ix, out);
  return out;
}

/* ---------------- autocomplete ---------------- */

const billsWith = (s: Stone, party: number | null) => (party === null ? 0 : s.sales.reduce((n, x) => n + (x.party === party ? 1 : 0), 0));

/** Stones for a half-typed line, every word matched as the start of one of theirs. */
export function suggestStones(si: StoneIndex, text: string, party: number | null, limit = 7): Stone[] {
  const toks = nameKey(text).replace(/(\d)\s*x\s*(?=\d)/g, '$1x').split(/\s+/).filter(Boolean);
  if (!toks.length || toks.join('').length < 2) return [];
  const wants = toks.map((t) => {
    const r = readName(t);
    return { t, alt: [...r.words, ...(r.ownShape ? r.shapes : []), ...(r.size ? [r.size] : []), ...r.grades].filter((w) => !WEAK.has(w)) };
  });
  const out: { s: Stone; score: number }[] = [];
  for (const s of si.stones) {
    let exact = 0;
    const ok = wants.every(({ t, alt }) => {
      if (s.hay.includes(t) || (alt.length > 0 && alt.every((w) => s.hay.includes(w)))) { exact++; return true; }
      return s.hay.some((h) => h.startsWith(t)) || (t === 'cz' || FILLER.has(t));
    });
    if (!ok) continue;
    out.push({ s, score: exact * 50 + Math.min(billsWith(s, party), 5) * 20 + Math.min(s.sales.length, 40) + ((s.inHand || 0) > 0 ? 5 : 0) });
  }
  return out.sort((a, b) => b.score - a.score || a.s.name.localeCompare(b.s.name)).slice(0, limit).map((x) => x.s);
}

/* ---------------- a typed or pasted list ---------------- */

export type CheckRow = {
  key: string;
  /** Which line of the box it came from (0-based). */
  line: number;
  raw: string;
  /** Words carried down from a line above, for showing. */
  carried: string;
  read: Read;
  qty: number | null;
  /** The stone it was read as; null when nothing fits or a word was not understood. */
  stone: Stone | null;
  /** Other kinds the line could be (other quality, polish...), or the nearest stones when none fits. */
  others: Stone[];
  /** True when the line fits several kinds equally and this customer has bought none of them. */
  unsure: boolean;
  problem: string;
};

const HEADER = /^(?:s\.?\s*no\.?|sr\.?(?:\s*no\.?)?|item|items|name|shape|size|qty|quantity|pcs|colou?r|rate|price|total|remarks?|\s|\|)+$/i;

/** Fix a word against the ones Tally uses: a plural, the start of one, or one letter off. */
function known(w: string, vocab: Set<string>): string | null {
  if (vocab.has(w)) return w;
  if (w.endsWith('s') && vocab.has(w.slice(0, -1))) return w.slice(0, -1);
  if (w.length < 5 || /\d/.test(w)) return null;
  for (const v of vocab) if (v.length >= 5 && v.startsWith(w)) return v;
  for (const v of vocab) if (v.length >= 5 && editWithin1(v, w)) return v;
  return null;
}

const STRONG_EXTRA = (w: string) => (WEAK.has(w) ? 0 : w[0] === '#' || /^n\d/.test(w) ? 0.5 : 1);

function fits(si: StoneIndex, words: string[], r: Read, anySize = false): { s: Stone; extra: number }[] {
  const out: { s: Stone; extra: number }[] = [];
  for (const s of si.stones) {
    const i = s.read;
    if (!anySize && r.size && i.size !== r.size) continue;
    if (!words.every((w) => i.words.includes(w))) continue;
    if (!r.shapes.every((x) => i.shapes.includes(x))) continue;
    if (r.grades.length && !r.grades.every((g) => i.grades.includes(g))) continue;
    const extra = i.words.reduce((n, w) => n + (words.includes(w) ? 0 : STRONG_EXTRA(w)), 0) + (r.shapes.length ? i.shapes.length - r.shapes.length : 0);
    out.push({ s, extra });
  }
  return out;
}

export function checkList(si: StoneIndex, text: string, party: number | null, picks: Record<string, number> = {}): CheckRow[] {
  const rows: CheckRow[] = [];
  let ctx: { words: string[]; shapes: string[]; grades: string[] } = { words: [], shapes: [], grades: [] };
  const lines = stripSerialNumbers(text.replace(/\r\n?/g, '\n').split('\n'));
  const parts: { line: number; raw: string }[] = [];
  lines.forEach((l, line) => {
    const clean = l.replace(/^\s*\[[^\]]*\]\s*[^:]{1,40}:\s*/, '').replace(/^\s*(?:\d{1,3}\s*[.)]\s+|[-•*–]\s+)/, '').replace(/\t+/g, ' ')
      .replace(/(\d),(?=\d{2},\d{3}\b)/g, '$1').replace(/(\d),(?=\d{3}\b)/g, '$1');
    clean.split(/[,;]/).forEach((raw) => { if (raw.trim() && !HEADER.test(raw.trim())) parts.push({ line, raw: raw.trim() }); });
  });
  const seen = new Map<string, number>();
  const rank = (a: { s: Stone; extra: number }, b: { s: Stone; extra: number }) => a.extra - b.extra
    || Math.min(billsWith(b.s, party), 1) - Math.min(billsWith(a.s, party), 1)
    || Number(b.s.sales.length > 0) - Number(a.s.sales.length > 0)
    || b.s.sales.length - a.s.sales.length || (b.s.inHand || 0) - (a.s.inHand || 0);

  parts.forEach(({ line, raw }, at) => {
    const n = (seen.get(raw) || 0) + 1;
    seen.set(raw, n);
    const key = `${raw}~${n}`;
    // The exact Tally name (as autocomplete writes it), with or without a quantity after it.
    const whole = si.byName.get(nameKey(raw));
    const tail = raw.match(/^(.*\S)\s+[-–=:]?\s*(\d+)\s*(?:pcs|pc|pieces|nos)?\.?$/i);
    const named = whole || (tail && si.byName.get(nameKey(tail[1]))) || null;
    const r = named ? { ...named.read, qty: whole ? null : Number(tail![2]) || null } : readName(raw, si.codes);
    const fixed = r.words.map((w) => ({ w, k: named ? w : known(w, si.vocab) }));
    const bad = fixed.filter((x) => !x.k && !WEAK.has(x.w)).map((x) => x.w);
    let words = [...new Set(fixed.filter((x) => x.k).map((x) => x.k!))].filter((w) => named || !WEAK.has(w) || (w === 'red' && r.words.length === 1));
    const own = words.length > 0 || bad.length > 0;
    let shapes = r.shapes, grades = r.grades, carried = '';
    if (!own && ctx.words.length) {
      words = ctx.words;
      if (!r.ownShape) shapes = ctx.shapes.length ? ctx.shapes : shapes;
      if (!grades.length) grades = ctx.grades;
      carried = [...ctx.words, ...(r.ownShape ? [] : ctx.shapes)].join(' ');
    } else if (!own && !r.ownShape && ctx.shapes.length) { shapes = ctx.shapes; carried = ctx.shapes.join(' '); }
    if (!shapes.length && r.size && !/x/i.test(raw.replace(/[×*]/g, 'x'))) shapes = ['round'];
    const read: Read = { ...r, words, shapes, grades };
    if (own || r.ownShape || r.grades.length) ctx = { words: bad.length && !words.length ? [] : words, shapes, grades };
    // A line naming a stone but no size, with sizes under it, is a heading.
    if (!r.size && !named) {
      const next = parts[at + 1] && readName(parts[at + 1].raw, si.codes);
      if (next && (!next.words.length || !own)) return;
      if (!own && !r.ownShape) return; // a stray number
    }

    let stone: Stone | null = null, others: Stone[] = [], unsure = false, problem = '';
    if (named) {
      stone = named;
      others = fits(si, words, { ...read, grades: [] }).sort(rank).filter((x) => x.s !== named).slice(0, 8).map((x) => x.s);
    } else if (bad.length) {
      problem = `Couldn’t read “${bad.join(' ')}”`;
      others = (words.length || shapes.length) ? fits(si, words, read).sort(rank).slice(0, 8).map((x) => x.s) : [];
    } else {
      let hits = fits(si, words, read).sort(rank);
      let gradeMissed = false;
      if (!hits.length && grades.length) { hits = fits(si, words, { ...read, grades: [] }).sort(rank); gradeMissed = hits.length > 0; }
      if (hits.length && !r.size) { problem = 'Which size?'; others = hits.slice(0, 8).map((x) => x.s); }
      else if (hits.length && gradeMissed) { problem = `Not in Tally as ${grades.join(' ')}: other qualities`; others = hits.slice(0, 8).map((x) => x.s); }
      else if (hits.length && !words.length) { problem = 'Which stone?'; others = hits.slice(0, 8).map((x) => x.s); }
      else if (hits.length) {
        stone = hits[0].s;
        others = hits.slice(1, 9).map((x) => x.s);
        // A second kind only counts if it has actually been sold or is in stock.
        unsure = !billsWith(stone, party) && hits.slice(1).some((x) => x.extra === hits[0].extra && (x.s.sales.length > 0 || (x.s.inHand || 0) > 0));
        // Everything that fits carries a word the line didn't say ("Green ... pota"): ask.
        if (hits[0].extra >= 1) unsure = true;
      } else if (carried && r.ownShape && fits(si, [], { ...read, grades: [] }).length) {
        // The stone above doesn't come in this: don't stretch it, ask.
        problem = 'Which stone?';
        others = fits(si, [], { ...read, grades: [] }).sort(rank).slice(0, 8).map((x) => x.s);
      } else {
        problem = 'Not found in Tally';
        const area = (k: string | null) => (k || '').split(/[x-]/).map(Number).reduce((a, b) => a * b, 1);
        const want = area(read.size);
        others = fits(si, words, { ...read, grades: [] }, true).filter((x) => words.length > 0 && x.s.sales.length > 0)
          .sort((a, b) => a.extra - b.extra || Math.abs(area(a.s.read.size) - want) - Math.abs(area(b.s.read.size) - want)).slice(0, 6).map((x) => x.s);
      }
    }
    const pick = picks[key];
    if (pick !== undefined && si.stones[pick]) {
      const chosen = si.stones[pick];
      others = [stone, ...others].filter((s): s is Stone => !!s && s !== chosen);
      stone = chosen; unsure = false; problem = '';
    }
    rows.push({ key, line, raw, carried, read, qty: r.qty, stone, others, unsure, problem });
  });
  return rows;
}

/* ---------------- what it sold for ---------------- */

export type StonePrices = {
  unit: string;
  /** The chosen customer's own bills, newest first. */
  mine: Sale[];
  /** Everyone else: each customer's latest bill, newest first. */
  others: Sale[];
  /** Lowest and highest of the others' latest rates (the newest eight). */
  range: { min: number; max: number } | null;
  /** Rate to quote: theirs, else the middle of others' latest. */
  rate: number | null;
  basis: 'theirs' | 'others' | 'none';
  cost: Buy | null;
  /** Others' latest middle rate against theirs: 'higher' = others pay more. */
  versus: 'higher' | 'lower' | 'same' | null;
};

const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/** `qty`: a bulk line (1,000 and up) is priced from bulk bills (500 and up) when there are any. */
export function stonePrices(s: Stone, party: number | null, qty: number | null = null): StonePrices {
  // One unit only, the one most bills use: a rate per carat never mixes with one per piece.
  const count = new Map<string, number>();
  s.sales.forEach((x) => count.set(x.unit, (count.get(x.unit) || 0) + 1));
  const unit = [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? s.unit;
  const same = s.sales.filter((x) => x.unit === unit);
  const bulk = (xs: Sale[]) => { const b = (qty || 0) >= 1000 ? xs.filter((x) => x.qty >= 500) : []; return b.length ? b : xs; };
  const mine = party === null ? [] : bulk(same.filter((x) => x.party === party));
  const seen = new Set<number>();
  const others = bulk(same.filter((x) => x.party !== party)).filter((x) => !seen.has(x.party) && !!seen.add(x.party));
  const recent = others.slice(0, 8).map((x) => x.rate);
  const mid = recent.length ? roundUpRate(median(recent)) : null;
  const rate = mine[0]?.rate ?? mid;
  const versus = mine.length && mid ? (mid > mine[0].rate * 1.02 ? 'higher' : mid < mine[0].rate * 0.98 ? 'lower' : 'same') : null;
  return {
    unit, mine, others,
    range: recent.length ? { min: Math.min(...recent), max: Math.max(...recent) } : null,
    rate, basis: mine.length ? 'theirs' : mid ? 'others' : 'none',
    cost: s.buys.find((b) => b.unit === unit) || s.buys[0] || null, versus
  };
}

// Reads a Tally stock-item name ("Wrd 1.20 6star Gq", "Rosp Ps 8*12 HW",
// "YOTCF22 PS 3*5 ICE CRUSH") as a catalogue line: category, shape, size,
// colour and quality. Tally names are the team's own shorthand, so the trade
// words are spelled out here (the owner confirmed them on 2026-12-10):
//   W-prefix = white (Wrd white round, Wps white pear, Wmq white marquise...)
//   rd/os/ps/mq/hs/sq/octo = round/oval/pear/marquise/heart/square/octagon
//   pota = cabochon, cheker = checkerboard, neno = nano, mozonite = moissanite
//   osp/tsp = one/two side polish (rosp/rtsp ruby, gosp green)
//   GQ = gold quality, HW/HHW = heavy/heavier weight, Ropec = ruby opaque
//   G/F/H + number = crushed-ice colour series (H is the old chart: H05 pink)
//   SJC/SCJ + number = bicolour/tricolour; SW = Swarovski; #539, #621, 108#
//   = Swarovski polki colours; Wpolki = white polki; P16-P20 = a polki
//   shape+size code; S L / S R = left/right of a pair (unshape polki chart);
//   MS = marquise, HS = heart, Oct = octagon, Trans = transparent, AB = AB
//   colour, Millennium and 225 facets = cuts, Glass Softy = glass beads,
//   5A+ / 3AB+ = grades (owner confirmed these on 2026-12-10 too)
// Nothing here is certain: every part that could not be read is left null and
// listed in `missing`, and `known` says which parts came from a rule rather
// than a guess. Callers decide what a partial match is good for (a price
// hint needs only category + size; an order line can carry the Tally name as
// a note for whatever is missing).
import type { CatalogueMap, MapCategory } from '../catalogue-map';
import { sizeKey } from '../size-options';

export type TallyItemMatch = {
  name: string;
  categoryId: number | null;
  shapeId: number | null;
  sizeId: number | null;
  /** The size as written, normalised ("1.2", "3x5"), even when the catalogue lacks it. */
  size: string | null;
  colorId: number | null;
  grade: string | null;
  /** Type within the category (Ruby: TSP/OSP/Chatam/Pota/Glass Filled; Nano: TSP/OSP), when the name says. */
  type?: string | null;
  /** Words the catalogue has no field for: "Two side polish", "Hole", "Ice crush"... */
  extras: string[];
  /** Catalogue parts not found: 'category' | 'shape' | 'size' | 'colour'. */
  missing: string[];
  /** Not a stone at all (certificate, currency, chain, gold): never an order line. */
  notStone?: boolean;
};

// Category ids are the live catalogue's; a missing category simply matches nothing.
const CAT = {
  crushedIce: 1, ruby: 2, nano: 3, fusion: 10, colouredCz: 12, glassStones: 15, glassPearls: 16, crystal: 17,
  polki: 19, hole: 20, emerald: 21, semiPrecious: 24, rainbow: 29, aa7: 32,
  moissanite: 34, cz3a: 35, cz5a: 37, swiss: 39, beads: 45, yotcf: 47, whiteRound: 48, coin: 49,
  other: 52, aaShape: 54, round: 56, mop: 44, labGrown: 6, greenCabs: 5, glassBeads: 14, naturalPearls: 22
};

const NOT_STONE = /\b(certificate|rmb|conversion|gold\b(?!en)|cuban|chain|brass|courier|freight|packing|box|sample)\b/;

// Quality words, longest first. The value is what the order form offers.
const GRADES: [RegExp, string][] = [
  [/\b6\s*star\s*gq\b/, '6 Star GQ'],
  [/\b5a\s*\+/, '5A+'],
  [/\b3ab\s*\+/, '3AB+'],
  [/\bhhw\b/, 'HHW heavier'],
  [/\bhw\b/, 'HW heavy'],
  [/\b([1-7])\s*star\b/, '$1 Star'],
  [/\bsolitai?re\b/, 'Solitaire'],
  [/\bpremium\b/, 'Premium'],
  [/\bexcellent\b/, 'Excellent'],
  [/\bgq\b/, 'GQ'],
  [/\baa\s*\+/, 'AA+'],
  [/\b(aaa|3a)\b/, '$1'],
  [/\baa\b/, 'AA'],
  [/\b([4-8])a\b/, '$1A'],
];

const SHAPE_WORDS: [RegExp, string[]][] = [
  // [pattern, catalogue shape names to try, in order]
  [/\b(w?eight\s*diagram|diagram)\b/, ['Eight Diagram']],
  [/\bcrescent\b/, ['Crescent']],
  [/\b(shield|sheild)\b/, ['Shield Shape', 'Shield']],
  [/\bbell\b/, ['Bell']],
  [/\bmodak\b/, ['Modak']],
  [/\bcrown\b/, ['Crown']],
  [/\bdiya\b/, ['Diya']],
  [/\bmango\b/, ['Mango']],
  [/\bteeth\b/, ['Teeth']],
  [/\bbelt\b/, ['Belt']],
  [/\b(tyre|tire)\b/, ['Tyre']],
  [/\bfootball\b/, ['Football']],
  [/\bpumpkin\b/, ['Pumpkin']],
  [/\binfinity\b/, ['Infinity']],
  [/\bsq\s*octo|sqocto\b/, ['SQ-Octo']],
  [/\bocto\s*step|octostep\b/, ['Octagon Step Cut', 'Octagon']],
  [/\brose\s*cut|rosecut\b/, ['Rose Cut']],
  [/\b(octo|octagon|oct)\b/, ['Octagon', 'SQ-Octo']],
  [/\bcushion\b/, ['Cushion', 'Cushion Cabochon']],
  [/\b(ps|pear)\b/, ['Pear', 'Pear Cabochon (Pota)', 'Special Pear']],
  [/\b(os|oval)\b/, ['Oval', 'Oval Cabochon (Pota)', 'Faceted Oval']],
  [/\b(mq|ms|marquise)\b/, ['Marquise', 'Marquise Cabochon (Pota)']],
  [/\b(hs|heart)\b/, ['Heart', 'Cabochon Heart']],
  [/\b(taper|tapered)\b/, ['Tapered Baguette']],
  [/\b(baget|baguette)\b/, ['Baguette', 'Tapered Baguette']],
  [/\b(tri|trillion)\b/, ['Trillion', 'Triangle']],
  [/\bkite\b/, ['Kite']],
  [/\barrow|arror\b/, ['Arrow']],
  [/\bdiamond\b/, ['Diamond Shape']],
  [/\bstar\s*cut|starcut\b/, ['Star', 'Round']],
  [/\bstar\b/, ['Star']],
  [/\bfan\b/, ['Fan']],
  [/\blily\b/, ['Lily']],
  [/\b(sq|square|princess)\b/, ['SQ-Princess', 'SQ-Octo', 'Asscher']],
  [/\bpota|cab(ochon)?\b/, ['Cabochon', 'Oval Cabochon (Pota)']],
  [/\b(rd|round)\b/, ['Round']],
];

type Rule = {
  test: RegExp;
  category: number | ((t: string, grade: string | null) => number);
  colour?: string | ((t: string) => string | null);
  shape?: string;
  extras?: string[];
  /** Type within the category (OSP, Chatam...); the old separate cards are now types. */
  type?: string;
};

const whiteCategory = (t: string, grade: string | null) =>
  /\bhole\b/.test(t) ? CAT.hole
    : grade === 'AA' || grade === 'AA+' || grade === 'GQ' || grade === '6 Star GQ' || /\b\d\s*star\b/.test(t) ? CAT.aaShape
      : grade === '5A' ? CAT.cz5a : grade === '7A' ? CAT.aa7 : CAT.cz3a;

const RULES: Rule[] = [
  { test: /\b(mozonite|moissan\w*)\b/, category: CAT.moissanite, colour: 'White (DEF)' },
  { test: /\brainbow\b/, category: CAT.rainbow },
  { test: /\byo\s*tcf|\btcf\b/, category: CAT.yotcf, colour: (t) => { const m = t.match(/yo\s*tcf\s*-?\s*(\d+)/); return m ? `YOTCF-${m[1].padStart(2, '0')}` : null; } },
  { test: /\bcbx\s*\d/, category: CAT.fusion, colour: (t) => { const m = t.match(/cbx\s*(\d+)/); return m ? `CBX${m[1].padStart(2, '0')}` : null; } },
  { test: /\bcoin\b/, category: CAT.coin, colour: (t) => /monalisa/.test(t) ? (/pink/.test(t) ? 'Monalisa Pink' : /mint/.test(t) ? 'Monalisa Mint' : 'Monalisa White') : null },
  { test: /\b[gfh]\s*-?\s*\d{2}\b/, category: CAT.crushedIce, colour: (t) => { const m = t.match(/\b([gfh])\s*-?\s*(\d{2})\b/); return m ? `${m[1].toUpperCase()}-${m[2]}` : null; }, extras: ['Ice crush'] },
  { test: /\bice\s*crush|crush\b/, category: CAT.crushedIce, extras: ['Ice crush'] },
  { test: /\bswiss\b/, category: CAT.swiss, colour: 'White', shape: 'Round' },
  // Chatam, Glass Filled, Pota and OSP were separate cards until 2026-12-12;
  // now they are types inside Ruby Corundum (and OSP inside Nano).
  { test: /\b(r\s*opec|ropec|ruby\s*opaque|chatam)\b/, category: CAT.ruby, colour: 'Ruby Red', extras: ['Opaque (Chatam)'], type: 'Chatam' },
  { test: /\bruby\s*glass|glass\s*fill/, category: CAT.ruby, colour: 'Ruby Red', extras: ['Glass filled'], type: 'Glass Filled' },
  { test: /\bruby\s*(foil\s*)?pota\b/, category: CAT.ruby, colour: 'Ruby Red', extras: ['Cabochon (Pota)'], type: 'Pota' },
  { test: /\brtsp\b/, category: CAT.ruby, colour: 'Ruby Red', extras: ['Two side polish'], type: 'TSP' },
  { test: /\brosp\b/, category: CAT.ruby, colour: 'Ruby Red', extras: ['One side polish'], type: 'OSP' },
  { test: /\bgosp\b/, category: CAT.nano, colour: 'Green Nano', extras: ['One side polish'], type: 'OSP' },
  { test: /\bosp\b/, category: (t) => (/\bruby\b/.test(t) ? CAT.ruby : CAT.nano), extras: ['One side polish'], type: 'OSP' },
  { test: /\b(neno|nano)\b/, category: CAT.nano, colour: (t) => /\b142\b|aqua/.test(t) ? 'Aqua Blue Nano #142' : /\b114\b/.test(t) ? 'Blue Nano #114' : /blue/.test(t) ? 'Blue Nano #113' : /black/.test(t) ? 'Black Nano' : 'Green Nano' },
  { test: /\b142\s*#?\s*(round|rd)?\b/, category: CAT.nano, colour: 'Aqua Blue Nano #142' },
  { test: /\bruby\b/, category: CAT.ruby, colour: (t) => /#\s*3|\b3\b/.test(t.replace(/\d+(\.\d+)?\s*x/g, '')) && /ruby\s*#?\s*3/.test(t) ? 'Ruby#3' : /ruby\s*#?\s*5/.test(t) ? 'Ruby#5' : 'Ruby Red' },
  { test: /\bpolki\b/, category: CAT.polki, colour: (t) => /^w|white/.test(t) ? 'White' : null },
  { test: /\bnatural\s*pearl\b/, category: CAT.naturalPearls },
  { test: /\b(pearl|sw)\b/, category: CAT.glassPearls, colour: (t) => /539/.test(t) ? 'Light Gold 539' : null },
  { test: /\bcrystal\b/, category: CAT.crystal },
  { test: /\bemerald\b(?!\s*cut)/, category: CAT.emerald, colour: 'Emerald Green' },
  { test: /\bmop\b/, category: CAT.mop },
  { test: /\bsofty\b/, category: CAT.glassBeads },
  { test: /\bglass\b/, category: CAT.glassStones },
  { test: /\b(agate|jasper|lapi[sz]|obsidian|rhodonite|sodalite|howlite|unakite|jade|amazonite|turquoise|quartz|labradorite|tiger|k\s*2)\b/, category: CAT.beads },
  // White CZ: "Wrd", "W Ps", "Wmq", "Wstar" -- round goes to White Round, other shapes by grade.
  { test: /^white\s*(round|rd)\b/, category: (t) => /\bhole\b/.test(t) ? CAT.hole : CAT.whiteRound, colour: 'White', shape: 'Round' },
  { test: /^white\b/, category: whiteCategory, colour: 'White' },
];

/** "1.20mm" -> "1.2", "3*5" -> "3x5", "1*1.25*2.5" -> "1x1.25x2.5", "2.0-3.0" -> "2-3". */
export function tallySize(text: string): string | null {
  const t = text.toLowerCase().replace(/[×*]/g, 'x');
  const range = t.match(/(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)/);
  if (range) return `${Number(range[1])}-${Number(range[2])}`;
  const dims = t.match(/(\d+(?:\.\d+)?)\s*x\s*(\d+(?:\.\d+)?)(?:\s*x\s*(\d+(?:\.\d+)?))?/);
  if (dims) return sizeKey([dims[1], dims[2], dims[3]].filter(Boolean).join('x'));
  // A lone measurement, not a code like G53 / CBX02 / #539 / 6star.
  for (const m of t.matchAll(/(?:^|[\s(])(\d+(?:\.\d+)?)\s*(?:mm\b|rd\b|(?=\s|$))/g)) {
    const n = Number(m[1]);
    if (n > 0 && n <= 40) return String(n);
  }
  return null;
}

/** Sizes compare whatever order their sides are written in: Tally's "1x1.25x2.5" is the catalogue's "2.5x1.25x1". */
export function sameSize(key: string): string {
  return /^[\d.]+(x[\d.]+)+$/.test(key) ? key.split('x').map(Number).sort((a, b) => a - b).join('x') : key;
}

function normalise(name: string): string {
  return name.toLowerCase()
    .replace(/[×*]/g, 'x')
    .replace(/(\d)\s*mm\b/g, '$1 ')
    .replace(/#/g, ' # ')
    .replace(/[^a-z0-9.+#x\s-]/g, ' ')
    .replace(/([a-z])(\d)/g, (m, a, d) => (a === 'x' ? m : `${a} ${d}`)) // "wps4" -> "wps 4", keep "3x5"
    .replace(/\s+/g, ' ').trim()
    // Common spellings of catalogue colours on bills.
    .replace(/\bchamp(a|e)nge\b/g, 'champagne')
    // "Wps", "W Mq", "Wrd": a leading W is white -- spell it out so the shape word stands alone.
    .replace(/^w\s*(rd|ps|mq|os|hs|baget|taper|tri|cushion|kite|lily|octostep|octo|star|sqocto|sq|rosecut|rose|polki|oval|pear|round|eight)\b/, 'white $1');
}

function gradeOf(t: string): string | null {
  for (const [rx, out] of GRADES) {
    const m = t.match(rx);
    if (m) return out.replace('$1', (m[1] || '').toUpperCase());
  }
  return null;
}

function findColour(map: CatalogueMap, category: MapCategory | undefined, wanted: string | null, t: string): number | null {
  const pool = category ? map.colors.filter((c) => category.colorIds.includes(c.id)) : [];
  if (wanted) {
    const w = wanted.toLowerCase().replace(/\s+/g, '');
    const hit = pool.find((c) => c.name.toLowerCase().replace(/\s+/g, '') === w)
      || pool.find((c) => c.name.toLowerCase().replace(/\s+/g, '').startsWith(w));
    if (hit) return hit.id;
    // A colour code (H-05, CBX02, YOTCF-22) the catalogue lacks is never swapped for another colour.
    if (/^[a-z]+-?\d+$/i.test(wanted)) return null;
  }
  if (pool.length === 1) return pool[0].id;
  // A colour named in the text ("Pink 1.20 Rd", "Tanzanite Mq"): longest name first.
  const named = [...pool].sort((a, b) => b.name.length - a.name.length)
    .find((c) => { const n = c.name.toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim(); return n.length >= 3 && new RegExp(`\\b${n}\\b`).test(t); });
  if (named) return named.id;
  // One-word match on the colour's first word ("green cz" -> "Green"... "Emerald Green").
  const word = pool.find((c) => { const first = c.name.toLowerCase().split(/[\s-]/)[0]; return first.length >= 4 && new RegExp(`\\b${first}\\b`).test(t); });
  return word?.id ?? null;
}

function findShape(map: CatalogueMap, category: MapCategory | undefined, t: string, forced?: string): number | null {
  const names = forced ? [forced] : SHAPE_WORDS.find(([rx]) => rx.test(t))?.[1];
  if (!names) return category && category.shapeIds.length === 1 ? category.shapeIds[0] : null;
  const shapes = map.shapes.filter((s) => !category || category.shapeIds.includes(s.id));
  for (const n of names) {
    const hit = shapes.find((s) => s.name.toLowerCase() === n.toLowerCase());
    if (hit) return hit.id;
  }
  // The shape exists in the catalogue but not in this category: still report it.
  const anywhere = map.shapes.find((s) => s.name.toLowerCase() === names[0].toLowerCase());
  return anywhere?.id ?? null;
}

/** Reads one Tally item name against the catalogue. */
export function matchTallyItem(name: string, map: CatalogueMap): TallyItemMatch {
  const t = normalise(name);
  const out: TallyItemMatch = { name, categoryId: null, shapeId: null, sizeId: null, size: tallySize(name), colorId: null, grade: gradeOf(t), extras: [], missing: [] };
  if (NOT_STONE.test(t) && !/\b(ruby|cz|stone|glass|nano|neno)\b/.test(t)) { out.notStone = true; return out; }
  if (/\bhole\b/.test(t)) out.extras.push(/\b2\s*hole|double\s*hole/.test(t) ? '2 holes' : 'Hole');
  if (/\bcheker|checker/.test(t)) out.extras.push('Checkerboard');
  if (/\bfoil\b/.test(t)) out.extras.push('Foil');
  if (/\bpota\b/.test(t)) out.extras.push('Cabochon (Pota)');
  if (/\btrans(parent)?\b/.test(t)) out.extras.push('Transparent');
  if (/\bab\b/.test(t)) out.extras.push('AB colour');
  if (/\bmill?[ei]nn?[ie]um\b/.test(t)) out.extras.push('Millennium cut');
  if (/\b225\s*facets?\b/.test(t)) out.extras.push('225 facets cut');
  if (/\bsw\b/.test(t)) out.extras.push('Swarovski');
  const sjc = t.match(/\b(sjc|scj)\s*(\d+)/);
  if (sjc) out.extras.push(`Bicolour/tricolour SJC${sjc[2]}`);
  const swCol = t.match(/#\s*(\d{3})\b|\b(\d{3})\s*#/);
  if (swCol && !/\b(neno|nano)\b/.test(t)) out.extras.push(`Swarovski colour #${swCol[1] || swCol[2]}`);
  if (/\bpolki\b/.test(t)) {
    if (/\bun\s*sh?a?h?pe\b|unshape|unsahpe/.test(t)) out.extras.push('Unshape');
    const pc = t.match(/\b[pc]\s*(\d{1,2})\b/);
    if (pc) out.extras.push(`Polki ${pc[0].replace(/\s+/g, '').toUpperCase()}`);
    const lr = t.match(/\b([lr])\b(?=\s+[pc]\s*\d|\s*$)/)?.[1];
    if (lr) out.extras.push(lr === 'l' ? 'Left side' : 'Right side');
  }

  const rule = RULES.find((r) => r.test.test(t));
  let category: MapCategory | undefined;
  if (rule) {
    const id = typeof rule.category === 'function' ? rule.category(t, out.grade) : rule.category;
    category = map.categories.find((c) => c.id === id);
    out.categoryId = category?.id ?? null;
    for (const e of rule.extras || []) if (!out.extras.includes(e)) out.extras.push(e);
    if (rule.type) out.type = rule.type;
  } else {
    // A plain colour word ("Pink 1.20 Rd", "Orange 1.30 Gq", "Tanzanite Mq 1.5*3"):
    // coloured CZ -- rounds under the Round category when it carries the colour.
    const round = /\b(rd|round)\b/.test(t) || (!SHAPE_WORDS.some(([rx]) => rx.test(t)) && out.size && !out.size.includes('x'));
    const candidates = [round ? CAT.round : 0, CAT.colouredCz, CAT.cz3a, CAT.glassStones, CAT.other].filter(Boolean);
    for (const id of candidates) {
      const c = map.categories.find((x) => x.id === id);
      if (c && findColour(map, c, null, t) !== null) { category = c; break; }
    }
    out.categoryId = category?.id ?? null;
  }

  const wantedColour = rule ? (typeof rule.colour === 'function' ? rule.colour(t) : rule.colour ?? null) : null;
  out.colorId = findColour(map, category, wantedColour, t);
  // A colour code the catalogue does not list yet (H05 is the old crushed-ice chart): keep it as a note.
  if (!out.colorId && wantedColour) out.extras.push(`Colour ${wantedColour.replace('-', '')}`);
  const shapeWord = SHAPE_WORDS.find(([rx]) => rx.test(t))?.[1][0];
  const shapeHint = rule?.shape || (/\b142\b/.test(t) && !shapeWord ? 'Round' : undefined);
  out.shapeId = findShape(map, category, t, shapeHint)
    // A lone size with no shape word is a round; a shape the catalogue lacks (Tyre, Belt) is kept as a note instead.
    ?? (!shapeWord && out.size && !out.size.includes('x') && !out.size.includes('-') ? map.shapes.find((s) => s.name === 'Round')?.id ?? null : null);
  if (!out.shapeId && shapeWord && !shapeHint) out.extras.push(`Shape ${shapeWord}`);

  if (out.shapeId && out.size) {
    const sizes = map.sizes.filter((s) => s.shapeId === out.shapeId && (!category || category.sizeIds.includes(s.id)));
    const want = sameSize(out.size);
    out.sizeId = sizes.find((s) => sameSize(sizeKey(s.sizeMm)) === want)?.id ?? null;
  }

  if (!out.categoryId) out.missing.push('category');
  if (!out.shapeId || (category && !category.shapeIds.includes(out.shapeId))) out.missing.push('shape');
  if (!out.sizeId) out.missing.push('size');
  if (!out.colorId) out.missing.push('colour');
  return out;
}

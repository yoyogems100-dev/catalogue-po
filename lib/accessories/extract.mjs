// Reads the hand-built Accessories page (public/po/accessories/index.html) and
// returns its ranges and styles as plain data, without the embedded photos.
// Admin > Accessories lists, searches and exports from this; the page itself
// stays the source of truth. After adding ranges to the page, run
// `npm run accessories:index` (a test fails until lib/accessories/catalogue.json
// matches the page again).
import fs from 'node:fs';
import vm from 'node:vm';

export function extractAccessories(html) {
  // The photo maps (FILES, COVF) sit just above CATS on the current page.
  const files = html.indexOf('const FILES = {');
  const cats = html.indexOf('const CATS = [');
  const start = files >= 0 && files < cats ? files : cats;
  // Stop before the block that applies Admin edits: this reads the page as built.
  const edits = html.indexOf('/* Admin > Accessories edits');
  const end = edits >= 0 ? edits : html.indexOf('const CAT = Object.fromEntries');
  if (cats < 0 || end < cats) throw new Error('Accessories page: could not find CATS / P in index.html');
  const ctx = {};
  vm.runInNewContext(`${html.slice(start, end)}\n;globalThis.__out = { CATS, P, FAM, SHADE, FILES: typeof FILES === 'object' ? FILES : {}, COVF: typeof COVF === 'object' ? COVF : {} };`, ctx, { timeout: 20000 });
  const { CATS, P, FAM, SHADE, FILES, COVF } = ctx.__out;
  const BASE = '/po/accessories/';
  const catViews = new Map(CATS.map((c) => [c.id, c.views || []]));
  // The card picture the page shows: the first view's small webp copy under t/.
  const thumbOf = (p) => {
    const views = (p.views || catViews.get(p.cat) || []).filter(([, l]) => !/^(Original|Another) photo$/.test(l));
    const f = views.length ? FILES[`${p.sku}/${views[0][0]}`] : null;
    return f ? `${BASE}t/${f.replace(/\.\w+$/, '.webp')}` : '';
  };
  // PDF only: thin cords whose full view shows no texture at PDF tile size print this close-up
  // instead (the range header still shows the whole necklace). The site keeps the full view first.
  const PDF_VIEW = { y66t: 'cord', y66b: 'cord', y66k: 'cord', y66w: 'cord', y66m: 'cord', y13: 'cord', y4s: 'cord', y15: 'cord', y20b: 'cord', y16n: 'bar', y8: 'slider', y30: 'pattern', y84: 'strands', y47: 'wire', y48: 'angle' };
  const pdfThumbOf = (p) => {
    const v = PDF_VIEW[p.cat], f = v ? FILES[`${p.sku}/${v}`] : null;
    return f ? `${BASE}t/${f.replace(/\.\w+$/, '.webp')}` : '';
  };
  // PDF only: a range with one style prints its other views (lock, design close-ups) as extra tiles.
  const nOf = new Map(); for (const p of P) nOf.set(p.cat, (nOf.get(p.cat) || 0) + 1);
  const pdfMoreOf = (p) => {
    if (nOf.get(p.cat) !== 1) return [];
    const views = (p.views || catViews.get(p.cat) || []).filter(([k, l]) => !/^(Original|Another) photo$|colours|group/i.test(`${l} ${k}`));
    const first = PDF_VIEW[p.cat] && FILES[`${p.sku}/${PDF_VIEW[p.cat]}`] ? PDF_VIEW[p.cat] : views[0] && views[0][0];
    return views.filter(([k]) => k !== first && FILES[`${p.sku}/${k}`]).slice(0, 3)
      .map(([k, l]) => ({ thumb: `${BASE}t/${FILES[`${p.sku}/${k}`].replace(/\.\w+$/, '.webp')}`, label: String(l) }));
  };
  const ranges = CATS.map((c) => ({
    id: String(c.id),
    series: String(c.series || ''),
    name: String(c.name || ''),
    text: String(c.text || ''),
    finish: String(c.finish || ''),
    views: (c.views || []).map(([, label]) => String(label)),
    cover: COVF[c.id] ? `${BASE}f/${COVF[c.id]}` : ''
  }));
  const styles = P.map((p) => ({
    sku: String(p.sku),
    cat: String(p.cat),
    code: String(p.code || ''),
    name: String(p.name || ''),
    style: String(p.style || ''),
    colours: (p.colours || []).map(String),
    dots: (p.colours || []).map((c, i) => (p.dots && p.dots[i]) || SHADE[String(c).toLowerCase()] || (i === 0 && p.hex) || '#cccccc'),
    families: (p.fam || []).map((f) => FAM[f] || f),
    thumb: thumbOf(p),
    ...(pdfThumbOf(p) ? { pdfThumb: pdfThumbOf(p) } : {}),
    ...(pdfMoreOf(p).length ? { pdfMore: pdfMoreOf(p) } : {}),
    // The colour strip shown under each style (a file under f/ on the built page).
    swatch: typeof p.sw === 'string' && /^f\//.test(p.sw) ? `${BASE}${p.sw}` : ''
  }));
  return { ranges, styles, groups: extractGroups(html) };
}

// The page's built-in shop sections (GROUPS): [id, name, subtitle, "space-separated range ids"].
// Admin > Accessories > Shop sections starts from these.
export function extractGroups(html) {
  const a = html.indexOf('const GROUPS = [');
  if (a < 0) return [];
  const b = html.indexOf('];', a);
  const GROUPS = vm.runInNewContext(html.slice(a + 'const GROUPS = '.length, b + 1), {}, { timeout: 5000 });
  return GROUPS.map(([id, name, sub, ids]) => ({ id: String(id), name: String(name || ''), sub: String(sub || ''), cats: String(ids || '').split(' ').filter(Boolean) }));
}

// Every full-size photo of every style, for Admin > Accessories downloads:
// { sku: [[label, "f/<file>"], ...] } in the page's own view order, then the
// colour strip. Kept apart from catalogue.json so the admin page stays light;
// it is fetched only when a style's photos are opened.
export function extractAccessoryPhotos(html) {
  const files = html.indexOf('const FILES = {');
  const cats = html.indexOf('const CATS = [');
  const edits = html.indexOf('/* Admin > Accessories edits');
  const end = edits >= 0 ? edits : html.indexOf('const CAT = Object.fromEntries');
  if (files < 0 || cats < 0 || end < cats) return {};
  const ctx = {};
  vm.runInNewContext(`${html.slice(Math.min(files, cats), end)}\n;globalThis.__out = { CATS, P, FILES };`, ctx, { timeout: 20000 });
  const { CATS, P, FILES } = ctx.__out;
  const catViews = new Map(CATS.map((c) => [c.id, c.views || []]));
  const out = {};
  for (const p of P) {
    const list = [];
    const seen = new Set();
    for (const [k, l] of p.views || catViews.get(p.cat) || []) {
      const f = FILES[`${p.sku}/${k}`];
      if (!f || seen.has(f)) continue;
      seen.add(f);
      list.push([l === 'Group photo' ? 'All colours' : String(l), `f/${f}`]);
    }
    const sw = typeof p.sw === 'string' && /^f\//.test(p.sw) ? p.sw : FILES[`${p.sku}/swatch`] ? `f/${FILES[`${p.sku}/swatch`]}` : '';
    if (sw && !seen.has(sw.slice(2))) list.push(['Colour strip', sw]);
    if (list.length) out[String(p.sku)] = list;
  }
  return out;
}

export function extractAccessoriesFile(path) {
  return extractAccessories(fs.readFileSync(path, 'utf8'));
}

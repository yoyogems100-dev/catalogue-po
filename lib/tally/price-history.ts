// What a stone sold for before, from Tally: for one customer (the rate to
// quote them again) and for everyone else (the range the team has charged).
// A website order line is matched to Tally items by reading every Tally item
// name with matchTallyItem, then comparing category, shape and size -- with
// colour and quality as tie-breakers when both sides have them.
//
// Customer bills reach Tally both as sales and (for bills entered as Payment
// vouchers that bring the stones "in") as purchases, so customer lines are
// taken from both lists by the party's ledger group, never by list.
import type { CatalogueMap } from '../catalogue-map';
import { sizeKey } from '../size-options';
import type { TallyData } from './types';
import { matchTallyItem, sameSize, type TallyItemMatch } from './item-match';

export const CUSTOMER_GROUPS = new Set(['Sundry Debtors', 'Bad Debt']);

export type PriceHit = {
  date: string;
  bill: string;
  party: string;
  item: string;
  qty: number;
  unit: string;
  rate: number;
  /** 'exact': same colour and quality too; 'close': same stone, shape and size, other colour/quality. */
  match: 'exact' | 'close';
};

export type PriceLine = { categoryId: number; shapeId: number | null; sizeMm: string | null; colorId: number | null; grade?: string | null };

export type LinePrices = {
  /** This customer's own past rates, newest first. */
  mine: PriceHit[];
  /** Everyone else's, newest first (capped). */
  others: PriceHit[];
  /** Rate range over every matching sale (all customers), for context. */
  range: { min: number; max: number; count: number; unit: string } | null;
};

export type PriceIndex = {
  parties: string[];
  /** Customer party names, most recently billed first. */
  customers: { name: string; lastTxn: string }[];
  items: (TallyItemMatch | null)[];
  /** [date, bill, partyIndex, itemIndex, qty, unit, rate] for customer goods lines with a rate. */
  lines: [string, string, number, number, number, string, number][];
  /** Latest supplier cost per Tally item (by item index): what we last paid for it. */
  costs?: Record<number, Cost>;
  /** Shapes the team prices alike at the same size (Oval and Pear, Octagon and Baguette): shape id -> twin id. */
  twins?: Record<number, number>;
  /** Shape names by id, for reasons. */
  shapeNames?: Record<number, string>;
};

// Shapes sold at one rate per size (seen on the team's own bills: Oval 6x8 =
// Pear 6x8, Octo 5x7 = Baguette 5x7). Heart and square are not: heart is dearer.
const TWIN_SHAPES: [string, string][] = [['oval', 'pear'], ['octagon', 'baguette']];

// The Round category carries coloured rounds Tally may bill under Coloured CZ: one stone.
const CATEGORY_KIN: Record<number, number> = { 56: 12 };
const kin = (id: number | null) => (id === null ? null : CATEGORY_KIN[id] ?? id);

/** A supplier bill line: rate in the supplier's own money (RMB for China, rupees for India). */
export type Cost = { date: string; party: string; item: string; rate: number; unit: string };

export function buildPriceIndex(data: TallyData, map: CatalogueMap): PriceIndex {
  const isCustomer = data.parties.map((p) => CUSTOMER_GROUPS.has(p.group));
  const lines: PriceIndex['lines'] = [];
  const used = new Set<number>();
  for (const x of [...data.sales, ...data.purchases]) {
    if (!isCustomer[x[2]] || !(x[6] > 0)) continue;
    lines.push([x[0], x[1], x[2], x[3], x[4], x[5], x[6]]);
    used.add(x[3]);
  }
  lines.sort((a, b) => (a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0));
  // Items only ever bought are read too: their cost can price a line nobody has bought yet.
  for (const x of data.purchases) if (!isCustomer[x[2]] && x[6] > 0) used.add(x[3]);
  const items = data.items.map((name, i) => (used.has(i) ? matchTallyItem(name, map) : null));
  const customers = data.parties
    .filter((p, i) => isCustomer[i] && (p.sold > 0 || p.purchased > 0))
    .map((p) => ({ name: p.name, lastTxn: p.lastTxn }))
    .sort((a, b) => (a.lastTxn < b.lastTxn ? 1 : a.lastTxn > b.lastTxn ? -1 : a.name.localeCompare(b.name)));
  // Supplier costs: the newest bill per item from anyone who isn't a customer.
  const costs: Record<number, Cost> = {};
  // Cash and bank aren't suppliers: a "Cash" bill has no supplier's price to go by.
  const isMoney = data.parties.map((p) => /cash|bank/i.test(p.group) || /^(cash|petty cash)$/i.test(p.name.trim()));
  for (const x of data.purchases) {
    if (isCustomer[x[2]] || isMoney[x[2]] || !(x[6] > 0)) continue;
    const have = costs[x[3]];
    if (!have || x[0] >= have.date) costs[x[3]] = { date: x[0], party: data.parties[x[2]]?.name || '', item: data.items[x[3]] || '', rate: x[6], unit: x[5] };
  }
  const twins: Record<number, number> = {};
  const byName = (n: string) => map.shapes.find((sh) => sh.name.trim().toLowerCase() === n)?.id;
  for (const [a, b] of TWIN_SHAPES) {
    const ia = byName(a), ib = byName(b);
    if (ia && ib) { twins[ia] = ib; twins[ib] = ia; }
  }
  const shapeNames = Object.fromEntries(map.shapes.map((sh) => [sh.id, sh.name]));
  const index: PriceIndex = { parties: data.parties.map((p) => p.name), customers, items, lines, costs, twins, shapeNames };
  return index;
}

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * How many times cost a party (or everyone, for null) usually pays: the
 * median of sale rate ÷ our last cost of the same Tally item, over bulk
 * lines (500 pcs and up). Only costs from one supplier are compared, so
 * the ratio is in that supplier's money: an RMB cost × an RMB-based ratio
 * gives rupees, and a rupee supplier never mixes in.
 */
export function markupOf(index: PriceIndex, parties: Set<string> | null, supplier: string): number | null {
  const costs = index.costs || {};
  const ratios: number[] = [];
  for (const [, , p, i, qty, unit, rate] of index.lines) {
    if (qty < 500 || (parties && !parties.has(index.parties[p]))) continue;
    const c = costs[i];
    if (!c || c.party !== supplier || c.unit !== unit || !(c.rate > 0)) continue;
    const r = rate / c.rate;
    if (r > 0.5 && r < 200) ratios.push(r);
  }
  return ratios.length >= (parties ? 3 : 20) ? median(ratios) : null;
}

function lineMatch(m: TallyItemMatch, line: PriceLine): PriceHit['match'] | null {
  if (m.notStone || kin(m.categoryId) !== kin(line.categoryId)) return null;
  // A Tally name whose shape couldn't be read (Leaf Clover) is never taken for the line's shape.
  if (line.shapeId && m.shapeId !== line.shapeId) return null;
  if (line.sizeMm) {
    if (!m.size || sameSize(m.size) !== sameSize(sizeKey(line.sizeMm))) return null;
  } else if (m.size) return null;
  const colourOk = !line.colorId || !m.colorId || m.colorId === line.colorId;
  const gradeOk = !line.grade || !m.grade || m.grade.toLowerCase() === line.grade.toLowerCase();
  return colourOk && gradeOk ? 'exact' : 'close';
}

/** Past rates for one website line: this party's own first, then everyone's. */
export function pricesFor(index: PriceIndex, party: string | null, line: PriceLine, limit = 5): LinePrices {
  const mine: PriceHit[] = [];
  const others: PriceHit[] = [];
  // The range is over one unit only (most lines are Pcs; a few are Ct or Kg).
  const byUnit = new Map<string, { min: number; max: number; count: number }>();
  for (const [date, bill, p, i, qty, unit, rate] of index.lines) {
    const m = index.items[i];
    if (!m) continue;
    const match = lineMatch(m, line);
    if (!match) continue;
    const hit: PriceHit = { date, bill, party: index.parties[p], item: m.name, qty, unit, rate, match };
    if (match === 'exact') {
      const u = byUnit.get(unit) || { min: Infinity, max: -Infinity, count: 0 };
      u.min = Math.min(u.min, rate); u.max = Math.max(u.max, rate); u.count++;
      byUnit.set(unit, u);
    }
    if (party && index.parties[p] === party) { if (mine.length < limit) mine.push(hit); }
    else if (others.length < limit) others.push(hit);
  }
  // Exact matches before close ones, each newest first (lines are already newest first).
  const order = (a: PriceHit, b: PriceHit) => (a.match === b.match ? 0 : a.match === 'exact' ? -1 : 1);
  const top = [...byUnit].sort((a, b) => b[1].count - a[1].count)[0];
  return { mine: mine.sort(order), others: others.sort(order), range: top ? { ...top[1], unit: top[0] } : null };
}

// ---------------------------------------------------------------------------
// Website customer <-> Tally party

const FILLER = new Set(['ji', 'the', 'and', 'jewels', 'jewel', 'jewellers', 'jewellery', 'gems', 'gem', 'exports', 'export', 'pvt', 'ltd', 'co', 'm', 's', 'ms', 'shree', 'sri', 'shri', 'enterprises', 'creation', 'creations', 'international', 'impex', 'industry']);
const words = (s: string | null | undefined) => (s || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length > 1 && !FILLER.has(w));

/**
 * Tally parties that look like this customer, best first: same name or
 * company scores highest, then shared words ("Asha Jewels" ~ "Asha
 * Jewels Surat"). Only a suggestion -- the team confirms the link once.
 */
export function suggestParties(customers: { name: string }[], customer: { name?: string | null; company?: string | null; place?: string | null }, limit = 3): string[] {
  const mine = [customer.company, customer.name].map(words).filter((w) => w.length);
  const place = words(customer.place);
  if (!mine.length) return [];
  const scored: { name: string; score: number }[] = [];
  for (const c of customers) {
    const w = words(c.name);
    if (!w.length) continue;
    let best = 0;
    for (const m of mine) {
      const shared = m.filter((x) => w.includes(x)).length;
      if (!shared) continue;
      // Shared words over the shorter name, plus a little for the town.
      const s = shared / Math.min(m.length, w.length.valueOf()) + (place.some((p) => w.includes(p)) ? 0.2 : 0) - (w.length > m.length + 2 ? 0.2 : 0);
      best = Math.max(best, s);
    }
    if (best >= 0.5) scored.push({ name: c.name, score: best });
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, limit).map((s) => s.name);
}

/** Stored in settings as { customerId: "Tally party name" }. */
export const PARTY_LINKS_SETTING_KEY = 'tally_party_links';

export function parsePartyLinks(value: string | null | undefined): Record<number, string> {
  const out: Record<number, string> = {};
  if (!value) return out;
  try {
    const raw = JSON.parse(value);
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      for (const [k, v] of Object.entries(raw)) if (Number(k) > 0 && typeof v === 'string' && v.trim()) out[Number(k)] = v.trim();
    }
  } catch { /* a broken setting links nobody */ }
  return out;
}

// ---------------------------------------------------------------------------
// A rate to quote, with the reason

export type Suggestion = {
  /** Rupees per piece (or per the unit of the sales it came from); null when nothing to go on. */
  rate: number | null;
  /**
   * theirs: this party's own last rate; linked: a party counted with them;
   * others: what everyone else paid; estimate: our cost × their usual markup.
   */
  basis: 'theirs' | 'linked' | 'others' | 'estimate' | 'none';
  /** One plain sentence: where the rate comes from. */
  reason: string;
  /** The sale the rate was taken from (theirs / linked). */
  hit?: PriceHit;
  /** Our latest cost of the same stone, when Tally has one. */
  cost?: Cost;
  /** Rates everyone else paid, newest first (for the table's Others column). */
  others: PriceHit[];
  /** This party's own past rates, newest first. */
  mine: PriceHit[];
};

/** Past ₹ rates keep their own decimals; a worked-out rate rounds up, 2 decimals (3 under ₹1). */
export function roundUpRate(n: number): number {
  const f = n >= 1 ? 100 : 1000;
  return Math.ceil(n * f - 1e-9) / f;
}

const shortDay = (iso: string) => {
  const d = new Date(`${iso}T00:00:00`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};
const pcs = (n: number, unit: string) => `${n.toLocaleString('en-IN')} ${unit ? unit.toLowerCase() : 'pcs'}`;

type Hit = PriceHit & { itemIndex: number };

/**
 * A rate to quote for one line. In order: what this party paid last for the
 * same stone (same colour and quality first, then the same stone in another
 * colour -- "billed as ..."), then what a party counted with them paid, then
 * the median of everyone's recent bulk sales, then our cost × this party's
 * usual markup. Every answer says which, so the team can judge it.
 */
export function suggestRate(index: PriceIndex, party: string | null, also: string[], line: PriceLine & { qty?: number | null }): Suggestion {
  const hits: Hit[] = [];
  for (const [date, bill, p, i, qty, unit, rate] of index.lines) {
    const m = index.items[i];
    if (!m) continue;
    const match = lineMatch(m, line);
    if (match) hits.push({ date, bill, party: index.parties[p], item: m.name, qty, unit, rate, match, itemIndex: i });
  }
  // One unit only: the one most of these sales were in (pieces, nearly always).
  const units = new Map<string, number>();
  hits.forEach((h) => units.set(h.unit, (units.get(h.unit) || 0) + 1));
  const unit = [...units].sort((a, b) => b[1] - a[1])[0]?.[0];
  const same = hits.filter((h) => h.unit === unit);
  const alsoSet = new Set(also.filter((a) => a && a !== party));
  const mine = same.filter((h) => h.party === party);
  const linked = same.filter((h) => alsoSet.has(h.party));
  const others = same.filter((h) => h.party !== party && !alsoSet.has(h.party));
  const byTier = (hs: Hit[]) => {
    const exact = hs.filter((h) => h.match === 'exact');
    return exact.length ? exact : hs;
  };
  const wantBulk = (line.qty || 0) >= 1000;
  const pick = (hs: Hit[]) => {
    const tier = byTier(hs);
    return (wantBulk && tier.find((h) => h.qty >= 500)) || tier[0];
  };
  // Our cost: the newest bill for any matching item, same colour/quality first.
  const costs = index.costs || {};
  const costHits: { c: Cost; match: PriceHit['match'] }[] = [];
  for (const [k, c] of Object.entries(costs)) {
    const m = index.items[Number(k)];
    const match = m ? lineMatch(m, line) : null;
    if (match && (unit ? c.unit === unit : true)) costHits.push({ c, match });
  }
  const costTier = costHits.some((x) => x.match === 'exact') ? costHits.filter((x) => x.match === 'exact') : costHits;
  const cost = costTier.map((x) => x.c).sort((a, b) => (a.date < b.date ? 1 : -1))[0];
  const plain = (h: Hit): PriceHit => { const { itemIndex, ...rest } = h; void itemIndex; return rest; };
  const base = { others: byTier(others).slice(0, 5).map(plain), mine: byTier([...mine, ...linked]).sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 5).map(plain), ...(cost ? { cost } : {}) };
  const billedAs = (h: Hit) => (h.match === 'close' ? ` · billed as “${h.item}”` : '');

  if (mine.length) {
    const h = pick(mine);
    return { ...base, rate: h.rate, basis: 'theirs', hit: plain(h), reason: `${h.party} paid this on ${shortDay(h.date)} (${pcs(h.qty, h.unit)})${billedAs(h)}` };
  }
  if (linked.length) {
    const h = pick(linked);
    return { ...base, rate: h.rate, basis: 'linked', hit: plain(h), reason: `${h.party} paid this on ${shortDay(h.date)} (${pcs(h.qty, h.unit)})${billedAs(h)}` };
  }
  // Never bought this shape, but bought its twin at this size (a pear for an oval): same rate.
  const twin = line.shapeId ? index.twins?.[line.shapeId] : undefined;
  if (twin) {
    const twLine = { ...line, shapeId: twin };
    const tw: Hit[] = [];
    for (const [date, bill, p, i, qty, u, rate] of index.lines) {
      const m = index.items[i];
      const who = index.parties[p];
      if (!m || (unit && u !== unit) || (who !== party && !alsoSet.has(who))) continue;
      const match = lineMatch(m, twLine);
      if (match) tw.push({ date, bill, party: who, item: m.name, qty, unit: u, rate, match, itemIndex: i });
    }
    if (tw.length) {
      const h = pick(tw);
      const names = index.shapeNames || {};
      const a = names[line.shapeId!] || 'this shape', b = names[twin] || 'its twin';
      return {
        ...base, mine: base.mine.length ? base.mine : [plain(h)], rate: h.rate, basis: h.party === party ? 'theirs' : 'linked', hit: plain(h),
        reason: `${h.party} paid this for ${b} on ${shortDay(h.date)} (${pcs(h.qty, h.unit)}, “${h.item}”): ${a} and ${b} of one size sell at one rate`
      };
    }
  }
  const who = new Set([party, ...alsoSet].filter((x): x is string => !!x));
  const theirMarkup = cost && who.size ? markupOf(index, who, cost.party) : null;
  const markup = theirMarkup ?? (cost ? markupOf(index, null, cost.party) : null);
  const estimate = cost && markup ? roundUpRate(cost.rate * markup) : null;
  const tier = byTier(others);
  const bulk = tier.filter((h) => h.qty >= 500).slice(0, 5);
  const range = (hs: Hit[]) => { const r = hs.map((h) => h.rate); const lo = Math.min(...r), hi = Math.max(...r); return lo === hi ? `${lo}` : `${lo}–${hi}`; };
  const othersText = bulk.length ? ` · others’ bulk ${range(bulk)}` : tier.length ? ` · others paid ${range(tier.slice(0, 5))} in small orders` : '';
  const costText = cost ? `our cost ${cost.rate} for “${cost.item}” (${cost.party}, ${shortDay(cost.date)})` : '';
  const estimateReason = `~ estimate: ${costText} × ${markup?.toFixed(1)}, ${theirMarkup ? 'their usual markup' : 'the usual markup'}`;
  // Their own markup on today's cost says more about them than one other buyer's bill.
  if (estimate && theirMarkup) return { ...base, rate: estimate, basis: 'estimate', reason: estimateReason + othersText };
  if (bulk.length) {
    const m = roundUpRate(median(bulk.map((h) => h.rate))!);
    return { ...base, rate: m, basis: 'others', reason: `Others’ recent bulk sales: ${bulk.length === 1 ? `${bulk[0].party} ${shortDay(bulk[0].date)}` : `median of ${bulk.length} (${range(bulk)})`}${tier[0].match === 'close' ? ' · similar stone, other colour/quality' : ''}` };
  }
  if (estimate) return { ...base, rate: estimate, basis: 'estimate', reason: estimateReason + othersText };
  // A small-lot rate is no price for a bulk order: shown, never filled in.
  if (tier.length) return { ...base, rate: null, basis: 'none', reason: `Only small orders by others (${range(tier.slice(0, 5))})${cost ? ` · ${costText}` : ''}: check the cost before quoting` };
  if (cost) return { ...base, rate: null, basis: 'none', reason: `Never sold; ${costText} — no markup to go by yet` };
  return { ...base, rate: null, basis: 'none', reason: 'Never sold or bought in Tally: get the supplier cost first' };
}

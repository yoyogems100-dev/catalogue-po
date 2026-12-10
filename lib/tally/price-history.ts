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
};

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
  const items = data.items.map((name, i) => (used.has(i) ? matchTallyItem(name, map) : null));
  const customers = data.parties
    .filter((p, i) => isCustomer[i] && (p.sold > 0 || p.purchased > 0))
    .map((p) => ({ name: p.name, lastTxn: p.lastTxn }))
    .sort((a, b) => (a.lastTxn < b.lastTxn ? 1 : a.lastTxn > b.lastTxn ? -1 : a.name.localeCompare(b.name)));
  return { parties: data.parties.map((p) => p.name), customers, items, lines };
}

function lineMatch(m: TallyItemMatch, line: PriceLine): PriceHit['match'] | null {
  if (m.notStone || m.categoryId !== line.categoryId) return null;
  if (line.shapeId && m.shapeId && m.shapeId !== line.shapeId) return null;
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

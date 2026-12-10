// What you paid China suppliers for each item, from Tally.
//
// China suppliers sit in the "China Sundry Creditors" ledger group, and their
// bills are entered in RMB: the rate and amount on those lines are yuan, not
// rupees (e.g. 1.50 mm white CZ at ¥0.0077 a piece). Every China figure is
// therefore shown with ¥ and kept out of rupee totals.
//
// A rough rupee figure uses the book rate of the "Rmb" stock item in Tally
// (its value ÷ its quantity) -- the rate the yuan was bought at. It is labelled
// as an estimate and excludes freight and duty.
import type { TallyData } from './types';
import type { TallyIndex } from './query';

export const isChinaGroup = (group: string) => /china/i.test(group || '');

/** ₹ per ¥ from the "Rmb" stock item (closing, else opening), or null. */
export function rmbRate(data: TallyData): number | null {
  const s = data.stock.find((x) => /^rmb$/i.test(x[0].trim()));
  if (!s) return null;
  const r = s[5] > 0 && s[6] > 0 ? s[6] / s[5] : s[3] > 0 && s[4] > 0 ? s[4] / s[3] : 0;
  return r > 1 && r < 100 ? r : null;
}

export type ChinaBuy = { date: string; bill: string; party: number; qty: number; unit: string; rate: number; amount: number };

export type ChinaPrice = {
  item: number;
  /** Newest first. */
  buys: ChinaBuy[];
  last: ChinaBuy;
  min: number;
  max: number;
  /** Quantity-weighted average rate over buys in the last buy's unit. */
  avg: number;
  qty: Map<string, number>;
  amount: number;
  suppliers: { party: number; times: number; lastRate: number; lastDate: string }[];
};

const cache = new WeakMap<TallyIndex, Map<number, ChinaPrice>>();

/** China purchase prices per item index (only items bought from China with a rate). */
export function chinaPrices(ix: TallyIndex): Map<number, ChinaPrice> {
  const hit = cache.get(ix);
  if (hit) return hit;
  const china = ix.data.parties.map((p) => isChinaGroup(p.group));
  const byItem = new Map<number, ChinaBuy[]>();
  for (const l of ix.data.purchases) {
    if (!china[l[2]] || !(l[6] > 0)) continue;
    const b: ChinaBuy = { date: l[0], bill: l[1], party: l[2], qty: l[4], unit: l[5], rate: l[6], amount: l[7] };
    const a = byItem.get(l[3]);
    if (a) a.push(b); else byItem.set(l[3], [b]);
  }
  const out = new Map<number, ChinaPrice>();
  byItem.forEach((buys, item) => {
    buys.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    const last = buys[0];
    const same = buys.filter((b) => b.unit === last.unit);
    const rates = same.map((b) => b.rate);
    const q = same.reduce((t, b) => t + b.qty, 0);
    const qty = new Map<string, number>();
    const sup = new Map<number, ChinaPrice['suppliers'][number]>();
    for (const b of buys) {
      qty.set(b.unit, (qty.get(b.unit) || 0) + b.qty);
      const s = sup.get(b.party);
      if (s) s.times++;
      else sup.set(b.party, { party: b.party, times: 1, lastRate: b.rate, lastDate: b.date });
    }
    out.set(item, {
      item, buys, last,
      min: Math.min(...rates), max: Math.max(...rates),
      avg: q > 0 ? same.reduce((t, b) => t + b.rate * b.qty, 0) / q : last.rate,
      qty, amount: buys.reduce((t, b) => t + b.amount, 0),
      suppliers: [...sup.values()].sort((a, b) => (a.lastDate < b.lastDate ? 1 : a.lastDate > b.lastDate ? -1 : b.times - a.times))
    });
  });
  cache.set(ix, out);
  return out;
}

/** What customers were billed for an item (₹, from sales lines in one unit): newest and range. */
export function saleRates(ix: TallyIndex, item: number, unit: string): { rate: number; date: string; min: number; max: number; count: number } | null {
  let out: { rate: number; date: string; min: number; max: number; count: number } | null = null;
  for (const l of ix.data.sales) {
    if (l[3] !== item || !(l[6] > 0) || l[5] !== unit) continue;
    if (!out) { out = { rate: l[6], date: l[0], min: l[6], max: l[6], count: 1 }; continue; }
    out.count++;
    out.min = Math.min(out.min, l[6]); out.max = Math.max(out.max, l[6]);
    if (l[0] > out.date) { out.date = l[0]; out.rate = l[6]; }
  }
  return out;
}

/** '¥' for a China supplier (Tally holds their figures in RMB), else '₹'. */
export function symOf(ix: TallyIndex, party: number): '¥' | '₹' {
  return isChinaGroup(ix.data.parties[party]?.group) ? '¥' : '₹';
}

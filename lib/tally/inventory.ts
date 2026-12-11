// Inventory from the synced Tally data: stock in hand per item, how fast it
// sells, a minimum quantity to keep, and what to order (mostly from China).
//
// Stock in hand is already worked out from Tally entries (opening + goods in −
// goods out, see from-tally.ts) -- nothing here asks Tally for anything.
//
// The minimum is the owner's own number when they set one. Otherwise it is a
// suggestion worked out from the item's own sales pace:
//   sold per day (last 180 days) × (days to get new stock + safety days)
// so an item that sells 100 pcs a day and takes 45 days to arrive from China,
// with 15 safety days, gets a minimum of about 6,000 pcs. Items sold on fewer
// than two bills in that window get no suggestion (one big order is not a pace).
//
// The owner's settings (their minimums and lead times) live in the private
// Tally bucket next to the data, never in a public table.
import { chinaPrices } from './china';
import { daysBetween } from './format';
import type { TallyIndex } from './query';

export type InventorySettings = {
  /** Days from ordering to stock arriving, for items bought from China. */
  chinaLeadDays: number;
  /** The same for items bought in India. */
  leadDays: number;
  /** Extra days of stock kept as a cushion. */
  safetyDays: number;
  /** When ordering, buy enough for this many days on top of the minimum. */
  coverDays: number;
  /** Owner's minimums by lowercased item name. 0 = don't track this item. */
  mins: Record<string, number>;
};

export const DEFAULT_SETTINGS: InventorySettings = { chinaLeadDays: 45, leadDays: 15, safetyDays: 15, coverDays: 60, mins: {} };

export const WINDOW_DAYS = 180;

/** Not stones: currency, cash, metal, services. */
export const NOT_STOCK = /^(rmb|cash|freight|courier|silver|gold|packing|transport|discount|round ?off)\b/i;

export type InvStatus = 'out' | 'low' | 'ok' | 'untracked';

export type InvRow = {
  stock: number;
  name: string;
  key: string;
  group: string;
  unit: string;
  inHand: number;
  value: number;
  /** Sold in the window, and on how many bills. */
  soldQty: number;
  bills: number;
  perMonth: number;
  /** Days the stock in hand lasts at the current pace (null: not selling). */
  daysLeft: number | null;
  lastSold: string;
  suggested: number;
  min: number;
  minSource: 'you' | 'suggested' | 'none';
  status: InvStatus;
  /** Suggested quantity to order now (0 when not needed). */
  orderQty: number;
  fromChina: boolean;
  china: { party: number; rate: number; date: string; unit: string } | null;
  lastBought: string;
};

/** Round up to a tidy order number: 7 → 7, 1,234 → 1,300, 56,100 → 57,000. */
export function niceCeil(n: number): number {
  if (!(n > 0)) return 0;
  if (n <= 10) return Math.ceil(n);
  const step = 10 ** (Math.floor(Math.log10(n)) - 1);
  return Math.ceil(n / step - 1e-9) * step;
}

export function cleanSettings(input: unknown): InventorySettings {
  const s = (input && typeof input === 'object' ? input : {}) as Partial<InventorySettings>;
  const days = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 365 ? Math.round(v) : d);
  const mins: Record<string, number> = {};
  if (s.mins && typeof s.mins === 'object') {
    for (const [k, v] of Object.entries(s.mins)) {
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && k.length <= 200) mins[k.toLowerCase()] = v;
    }
  }
  return {
    chinaLeadDays: days(s.chinaLeadDays, DEFAULT_SETTINGS.chinaLeadDays),
    leadDays: days(s.leadDays, DEFAULT_SETTINGS.leadDays),
    safetyDays: days(s.safetyDays, DEFAULT_SETTINGS.safetyDays),
    coverDays: days(s.coverDays, DEFAULT_SETTINGS.coverDays),
    mins
  };
}

const cache = new WeakMap<TallyIndex, { settings: InventorySettings; rows: InvRow[] }>();

export function inventory(ix: TallyIndex, settings: InventorySettings): InvRow[] {
  const hit = cache.get(ix);
  if (hit && hit.settings === settings) return hit.rows;
  const { data } = ix;
  const asOf = data.meta.lastDate || ix.today;
  const windowDays = Math.max(1, Math.min(WINDOW_DAYS, daysBetween(data.meta.firstDate || asOf, asOf) + 1));
  const from = new Date(Date.parse(asOf) - (windowDays - 1) * 86_400_000).toISOString().slice(0, 10);

  // Sales pace per item name, from customer bills in the window.
  const sold = new Map<string, { qty: number; bills: Set<string>; last: string }>();
  for (const l of data.sales) {
    const key = data.items[l[3]]?.toLowerCase();
    if (!key) continue;
    const s = sold.get(key) || { qty: 0, bills: new Set<string>(), last: '' };
    if (l[0] > s.last) s.last = l[0];
    if (l[0] >= from && l[0] <= asOf) { s.qty += l[4]; s.bills.add(`${l[0]}|${l[1]}`); }
    sold.set(key, s);
  }
  const china = new Map<string, InvRow['china']>();
  chinaPrices(ix).forEach((c, item) => china.set(data.items[item].toLowerCase(), { party: c.last.party, rate: c.last.rate, date: c.last.date, unit: c.last.unit }));

  const rows: InvRow[] = [];
  data.stock.forEach((s, i) => {
    const name = s[0];
    if (!name.trim() || NOT_STOCK.test(name.trim())) return;
    const key = name.toLowerCase();
    const sale = sold.get(key);
    const inHand = s[5];
    // Skip items with no stock, no sales and no purchases at all (dead masters).
    if (inHand <= 0 && !sale && !s[7] && !(key in settings.mins)) return;
    const soldQty = sale?.qty || 0;
    const bills = sale?.bills.size || 0;
    const perDay = soldQty / windowDays;
    const c = china.get(key) || null;
    const lead = c ? settings.chinaLeadDays : settings.leadDays;
    const suggested = bills >= 2 ? niceCeil(perDay * (lead + settings.safetyDays)) : 0;
    const own = settings.mins[key];
    const min = own !== undefined ? own : suggested;
    const minSource: InvRow['minSource'] = own !== undefined ? 'you' : suggested ? 'suggested' : 'none';
    const status: InvStatus = !(min > 0) ? 'untracked' : inHand <= 0 ? 'out' : inHand < min ? 'low' : 'ok';
    const orderQty = status === 'out' || status === 'low' ? niceCeil(min + perDay * settings.coverDays - Math.max(0, inHand)) : 0;
    rows.push({
      stock: i, name, key, group: s[1], unit: s[2], inHand, value: s[6],
      soldQty, bills, perMonth: perDay * 30, daysLeft: perDay > 0 ? Math.max(0, Math.floor(Math.max(0, inHand) / perDay)) : null,
      lastSold: sale?.last || s[14] || '', suggested, min, minSource, status, orderQty,
      fromChina: !!c, china: c, lastBought: s[10] || ''
    });
  });
  const rank: Record<InvStatus, number> = { out: 0, low: 1, ok: 2, untracked: 3 };
  // Most urgent first: out, then low by fewest days left, then the rest by sales pace.
  rows.sort((a, b) => rank[a.status] - rank[b.status]
    || (a.status === 'low' ? (a.daysLeft ?? 1e9) - (b.daysLeft ?? 1e9) : 0)
    || b.perMonth - a.perMonth || a.name.localeCompare(b.name));
  cache.set(ix, { settings, rows });
  return rows;
}

export const needsOrder = (r: InvRow) => r.status === 'out' || r.status === 'low';

export type InvSummary = { tracked: number; low: number; out: number; china: number; chinaItems: InvRow[] };

export function inventorySummary(rows: InvRow[]): InvSummary {
  const chinaItems = rows.filter((r) => needsOrder(r) && r.fromChina);
  return {
    tracked: rows.filter((r) => r.status !== 'untracked').length,
    low: rows.filter((r) => r.status === 'low').length,
    out: rows.filter((r) => r.status === 'out').length,
    china: chinaItems.length,
    chinaItems
  };
}

/** Plain text order list for one China supplier, ready to paste into WeChat/WhatsApp. */
export function orderText(rows: InvRow[], supplier: string): string {
  const lines = rows.map((r, k) => `${k + 1}. ${r.name} — ${r.orderQty.toLocaleString('en-IN')} ${r.unit || ''}`.trimEnd());
  return [`Order for ${supplier}`, ...lines].join('\n');
}

/** The one-line notification for items that have just gone below their minimum. */
export function lowStockMessage(fresh: InvRow[]): string {
  const china = fresh.filter((r) => r.fromChina).length;
  const names = fresh.slice(0, 4).map((r) => r.name).join(', ');
  const more = fresh.length > 4 ? ` and ${fresh.length - 4} more` : '';
  const n = fresh.length;
  return `${n} product${n === 1 ? '' : 's'} went below minimum stock${china ? ` (${china} to order from China)` : ''}: ${names}${more}`;
}

// The numbers on the Tally home page: how this month is going, who to collect
// from, who is due to order again, who has gone quiet, what is selling and
// what stock is sitting still. Everything is worked out from the synced Tally
// data in the browser; nothing here is stored.
import { daysBetween } from './format';
import { isBadDebt, orderGap, ordersFrom, overview, type TallyIndex } from './query';

export const isCustomerGroup = (g: string) => /debtor|bad debt/i.test(g);

/**
 * Money that came in from customers: [voucher date, customer, amount].
 * Either a Receipt entry on the customer's own account, or a Receipt entered
 * on Cash/Bank with the customer's ledger inside it ("Asha Jewels 49,875; GST 125").
 */
export function moneyIn(ix: TallyIndex): [string, number, number][] {
  const { parties, vouchers } = ix.data;
  const byName = new Map<string, number>();
  parties.forEach((p, i) => { if (isCustomerGroup(p.group)) byName.set(p.name.toLowerCase(), i); });
  const out: [string, number, number][] = [];
  for (const v of vouchers) {
    if (!/receipt/i.test(v[1]) || v[6] > 0) continue;
    if (isCustomerGroup(v[4])) { out.push([v[0], v[3], v[5]]); continue; }
    if (!/cash|bank/i.test(v[4]) || !v[8]) continue;
    for (const part of v[8].split(';')) {
      const m = part.trim().match(/^(.*\S)\s+([\d,]+(?:\.\d+)?)$/);
      const who = m ? byName.get(m[1].toLowerCase()) : undefined;
      if (who !== undefined) out.push([v[0], who, Number(m![2].replace(/,/g, ''))]);
    }
  }
  return out;
}

export type HomeStats = {
  today: string;
  month: string;
  prevMonth: string;
  /** Sales and receipts this month so far, and over the same days of last month. */
  sales: { thisMonth: number; sameDaysLastMonth: number; lastMonth: number; monthBefore: number };
  /** The last 30 days up to the last Tally entry. */
  recent: { from: string; amount: number; orders: number; customers: number; newCustomers: number[] };
  received: { thisMonth: number; sameDaysLastMonth: number; lastMonth: number };
  months: string[];
  salesByMonth: { month: string; amount: number }[];
  receivedByMonth: { month: string; amount: number }[];
  owedToYou: number;
  youOwe: number;
  /** Owed to China suppliers, in RMB (never added to youOwe). */
  youOweRmb: number;
  badDebt: number;
  stockValue: number;
  collect: { party: number; balance: number; lastPaid: string; billedSince: number }[];
  /** Customers who owe you and have paid nothing for 60+ days (or never this year). */
  slowPayers: { count: number; amount: number };
  reorder: { party: number; days: number; gap: number; salesAmt: number }[];
  quiet: { party: number; days: number; salesAmt: number; lastSale: string }[];
  quietCount: number;
  topCustomers: { party: number; amount: number; orders: number }[];
  topItems: { item: number; amount: number; qty: number; unit: string; customers: number }[];
  slowStock: { count: number; value: number; rows: { stock: number; lastSold: string }[] };
};

const monthOf = (d: string) => d.slice(0, 7);
export function prevMonthOf(m: string) {
  const [y, mo] = m.split('-').map(Number);
  return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, '0')}`;
}
function monthsBetween(from: string, to: string) {
  const out: string[] = [];
  let m = monthOf(from);
  const end = monthOf(to);
  while (m <= end && out.length < 36) {
    out.push(m);
    const [y, mo] = m.split('-').map(Number);
    m = mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`;
  }
  return out;
}

export function homeStats(ix: TallyIndex): HomeStats {
  const { data, agg, today } = ix;
  const month = monthOf(today);
  const prevMonth = prevMonthOf(month);
  const dayOfMonth = today.slice(8, 10);
  const inSameDaysLastMonth = (d: string) => monthOf(d) === prevMonth && d.slice(8, 10) <= dayOfMonth;
  const o = overview(ix);

  // Sales this month: amounts, orders, customers, items.
  const sales = { thisMonth: 0, sameDaysLastMonth: 0, lastMonth: 0, monthBefore: 0 };
  const from = new Date(Date.parse(today) - 29 * 86_400_000).toISOString().slice(0, 10);
  const recent = { from, amount: 0, orders: 0, customers: 0, newCustomers: [] as number[] };
  const monthBefore = prevMonthOf(prevMonth);
  const byCustomer = new Map<number, { amount: number; orders: Set<string> }>();
  const byItem = new Map<number, { amount: number; qty: number; unit: string; customers: Set<number> }>();
  const salesByMonth = new Map<string, number>();
  for (const l of data.sales) {
    const m = monthOf(l[0]);
    salesByMonth.set(m, (salesByMonth.get(m) || 0) + l[7]);
    if (m === month) sales.thisMonth += l[7];
    if (m === prevMonth) sales.lastMonth += l[7];
    if (m === monthBefore) sales.monthBefore += l[7];
    if (inSameDaysLastMonth(l[0])) sales.sameDaysLastMonth += l[7];
    if (l[0] < from || l[0] > today) continue;
    recent.amount += l[7];
    const c = byCustomer.get(l[2]) || { amount: 0, orders: new Set<string>() };
    c.amount += l[7]; c.orders.add(`${l[0]}|${l[1]}`);
    byCustomer.set(l[2], c);
    const it = byItem.get(l[3]) || { amount: 0, qty: 0, unit: l[5], customers: new Set<number>() };
    it.amount += l[7]; if (it.unit === l[5]) it.qty += l[4]; it.customers.add(l[2]);
    byItem.set(l[3], it);
  }
  recent.customers = byCustomer.size;
  byCustomer.forEach((c) => { recent.orders += c.orders.size; });
  // First purchase of the year inside the window (not just the start of the data).
  recent.newCustomers = [...byCustomer.keys()].filter((p) => (agg[p]?.firstSale || '') >= from && daysBetween(data.meta.firstDate, agg[p].firstSale) > 30);

  // Money received from customers, and each customer's last payment.
  const received = { thisMonth: 0, sameDaysLastMonth: 0, lastMonth: 0 };
  const receivedByMonth = new Map<string, number>();
  const lastPaid = new Map<number, string>();
  for (const [date, party, amount] of moneyIn(ix)) {
    const m = monthOf(date);
    receivedByMonth.set(m, (receivedByMonth.get(m) || 0) + amount);
    if (m === month) received.thisMonth += amount;
    if (m === prevMonth) received.lastMonth += amount;
    if (inSameDaysLastMonth(date)) received.sameDaysLastMonth += amount;
    if (date > (lastPaid.get(party) || '')) lastPaid.set(party, date);
  }

  // Who to collect from: biggest balances first, with when they last paid.
  const owing = data.parties.map((p, i) => ({ p, i })).filter(({ p }) => p.closing > 0 && p.closingType === 'Dr' && !isBadDebt(p) && isCustomerGroup(p.group));
  const collect = owing.map(({ p, i }) => {
    const paid = lastPaid.get(i) || '';
    const billedSince = agg[i].sales.reduce((t, li) => (data.sales[li][0] > paid ? t + data.sales[li][7] : t), 0);
    return { party: i, balance: p.closing, lastPaid: paid, billedSince };
  }).sort((a, b) => b.balance - a.balance);
  const slow = collect.filter((c) => !c.lastPaid || daysBetween(c.lastPaid, today) >= 60);
  const slowPayers = { count: slow.length, amount: slow.reduce((t, c) => t + c.balance, 0) };

  // Due to order again: a regular customer past their usual gap, but not yet quiet (45 days).
  const reorder: HomeStats['reorder'] = [];
  const quiet: HomeStats['quiet'] = [];
  agg.forEach((a, i) => {
    const p = data.parties[i];
    if (!a.lastSale || isBadDebt(p)) return;
    const days = daysBetween(a.lastSale, today);
    if (days > 45) { quiet.push({ party: i, days, salesAmt: a.salesAmt, lastSale: a.lastSale }); return; }
    if (a.orders < 3) return;
    const gap = orderGap(ordersFrom(ix, a.sales, 'sales'));
    if (gap && days >= 7 && days > gap * 1.5) reorder.push({ party: i, days, gap, salesAmt: a.salesAmt });
  });
  reorder.sort((a, b) => b.salesAmt - a.salesAmt);
  quiet.sort((a, b) => b.salesAmt - a.salesAmt);

  // Stock that has not sold in 90 days, biggest value first.
  // "Last sold" comes from the sale lines themselves (customer bills), not the stock row.
  const lastSold = new Map<string, string>();
  for (const l of data.sales) { const k = data.items[l[3]]?.toLowerCase(); if (k && l[0] > (lastSold.get(k) || '')) lastSold.set(k, l[0]); }
  const soldOn = (name: string) => lastSold.get(name.toLowerCase()) || '';
  const stillStock = data.stock.map((s, i) => ({ s, i })).filter(({ s }) => {
    if (s[6] <= 0 || s[5] <= 0 || /^(rmb|cash|freight|courier|silver|gold)\b/i.test(s[0])) return false;
    const sold = soldOn(s[0]);
    return !sold || daysBetween(sold, today) > 90;
  });
  stillStock.sort((a, b) => b.s[6] - a.s[6]);

  const months = monthsBetween(data.meta.firstDate || today, today);
  return {
    today, month, prevMonth, sales, recent, received, months,
    salesByMonth: months.map((m) => ({ month: m, amount: salesByMonth.get(m) || 0 })),
    receivedByMonth: months.map((m) => ({ month: m, amount: receivedByMonth.get(m) || 0 })),
    owedToYou: o.owedToYou, youOwe: o.youOwe.inr, youOweRmb: o.youOwe.rmb, badDebt: o.badDebt, stockValue: o.stockValue,
    collect: collect.slice(0, 8), slowPayers,
    reorder: reorder.slice(0, 8),
    quiet: quiet.slice(0, 6), quietCount: quiet.length,
    topCustomers: [...byCustomer].map(([party, c]) => ({ party, amount: c.amount, orders: c.orders.size })).sort((a, b) => b.amount - a.amount).slice(0, 8),
    topItems: [...byItem].map(([item, it]) => ({ item, amount: it.amount, qty: it.qty, unit: it.unit, customers: it.customers.size })).sort((a, b) => b.amount - a.amount).slice(0, 8),
    slowStock: { count: stillStock.length, value: stillStock.reduce((t, x) => t + x.s[6], 0), rows: stillStock.slice(0, 6).map((x) => ({ stock: x.i, lastSold: soldOn(x.s[0]) })) }
  };
}

/** "▲ 12%" / "▼ 8%" / "" when there is nothing to compare with. */
export function change(now: number, before: number): { text: string; dir: 'up' | 'down' | 'flat' } | null {
  if (!before) return null;
  const pct = Math.round(((now - before) / before) * 100);
  if (pct === 0) return { text: 'same as', dir: 'flat' };
  return { text: `${pct > 0 ? '▲' : '▼'} ${Math.abs(pct)}%`, dir: pct > 0 ? 'up' : 'down' };
}

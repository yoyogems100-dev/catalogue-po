// How old each customer's dues are, and the reminder message to send them.
//
// Bill-by-bill tracking is switched off for the customer ledgers in Tally, so
// no bill is ever marked "paid". The usual rule is used instead (first in,
// first out): payments clear the oldest bills first, so whatever a customer
// still owes belongs to their newest bills. Walk their bills from newest to
// oldest until the balance is used up; those are the unpaid bills, and their
// dates give the age. Anything left over came from before the books start
// (the opening balance) and is at least as old as the first day of the books.
//
// Everything is worked out in the browser from the synced Tally data.
import { balanceOf, isBadDebt, type TallyIndex } from './query';
import { isGoodsReturn } from './gr';
import { day, daysBetween, rupees } from './format';
import { isCustomerGroup, moneyIn } from './home';

export type BucketKey = 'b30' | 'b60' | 'b90' | 'b180' | 'old';
export const BUCKETS: { key: BucketKey; label: string; short: string; upTo: number }[] = [
  { key: 'b30', label: 'Up to 30 days', short: '0–30', upTo: 30 },
  { key: 'b60', label: '31 to 60 days', short: '31–60', upTo: 60 },
  { key: 'b90', label: '61 to 90 days', short: '61–90', upTo: 90 },
  { key: 'b180', label: '91 to 180 days', short: '91–180', upTo: 180 },
  { key: 'old', label: 'Over 180 days', short: '180+', upTo: Infinity }
];
export const bucketOf = (days: number): BucketKey => BUCKETS.find((b) => days <= b.upTo)!.key;
const emptyBuckets = (): Record<BucketKey, number> => ({ b30: 0, b60: 0, b90: 0, b180: 0, old: 0 });

export type OpenBill = {
  date: string;
  vno: string;
  billed: number; // the whole bill
  open: number; // the part still unpaid
  days: number;
  /** True for the balance carried from before the books start (not a real bill). */
  opening?: boolean;
};

export type PartyDues = {
  party: number;
  total: number;
  buckets: Record<BucketKey, number>;
  bills: OpenBill[]; // newest first; an opening-balance row last if any
  oldestDays: number;
  /** Unpaid for more than 90 days. */
  over90: number;
  lastPaid: string; // '' if no payment in these books
  lastPaidAmount: number;
  badDebt: boolean;
};

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Entries that add to what a customer owes: bills (any entry with stones on
 * their account, except goods returns) and money paid out to them.
 */
export function debitsOf(ix: TallyIndex, i: number): { date: string; vno: string; amount: number }[] {
  const out: { date: string; vno: string; amount: number }[] = [];
  for (const vi of ix.agg[i].vouchers) {
    const [date, type, vno, , , amount, stockLines] = ix.data.vouchers[vi];
    if (!(amount > 0)) continue;
    if (stockLines > 0 ? !isGoodsReturn(vno) : /payment/i.test(type)) out.push({ date, vno, amount });
  }
  return out;
}

/** The last money received from each customer (see moneyIn). */
export function lastPayments(ix: TallyIndex): Map<number, { date: string; amount: number }> {
  const last = new Map<number, { date: string; amount: number }>();
  for (const [date, i, amount] of moneyIn(ix)) {
    const have = last.get(i);
    if (!have || date > have.date) last.set(i, { date, amount });
    else if (date === have.date) have.amount += amount;
  }
  return last;
}

/** Ageing for one customer who owes you; null if they owe nothing. */
export function partyDues(ix: TallyIndex, i: number, asOf: string, paid?: Map<number, { date: string; amount: number }>): PartyDues | null {
  const p = ix.data.parties[i];
  const bal = balanceOf(p);
  // Customers only: a supplier with a Dr balance holds an advance, not a bill to chase.
  if (!isCustomerGroup(p.group) || bal.side !== 'owes-you' || bal.amount < 1) return null;
  const firstDate = ix.data.meta.firstDate;
  const age = (d: string) => Math.max(0, daysBetween(d, asOf));
  const debits = debitsOf(ix, i).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const bills: OpenBill[] = [];
  let left = bal.amount;
  for (const d of debits) {
    if (left < 0.5) break;
    const open = Math.min(left, d.amount);
    bills.push({ date: d.date, vno: d.vno, billed: d.amount, open: r2(open), days: age(d.date) });
    left -= open;
  }
  if (left >= 0.5) bills.push({ date: firstDate, vno: '', billed: left, open: r2(left), days: age(firstDate), opening: true });
  const buckets = emptyBuckets();
  for (const b of bills) buckets[bucketOf(b.days)] += b.open;
  (Object.keys(buckets) as BucketKey[]).forEach((k) => { buckets[k] = r2(buckets[k]); });
  const lp = (paid || lastPayments(ix)).get(i);
  return {
    party: i,
    total: bal.amount,
    buckets,
    bills,
    oldestDays: bills.length ? Math.max(...bills.map((b) => b.days)) : 0,
    over90: r2(bills.filter((b) => b.days > 90).reduce((t, b) => t + b.open, 0)),
    lastPaid: lp?.date || '',
    lastPaidAmount: lp?.amount || 0,
    badDebt: isBadDebt(p)
  };
}

export type DuesReport = { asOf: string; rows: PartyDues[]; total: number; buckets: Record<BucketKey, number>; badDebt: number };

/** Every customer who owes you, with totals by age. Bad debts are listed but kept out of the totals. */
export function duesReport(ix: TallyIndex, asOf: string): DuesReport {
  const paid = lastPayments(ix);
  const rows: PartyDues[] = [];
  ix.data.parties.forEach((p, i) => {
    if (!isCustomerGroup(p.group)) return;
    const d = partyDues(ix, i, asOf, paid);
    if (d) rows.push(d);
  });
  const buckets = emptyBuckets();
  let total = 0, badDebt = 0;
  for (const r of rows) {
    if (r.badDebt) { badDebt += r.total; continue; }
    total += r.total;
    (Object.keys(buckets) as BucketKey[]).forEach((k) => { buckets[k] += r.buckets[k]; });
  }
  return { asOf, rows, total, buckets, badDebt };
}

/* ---------------- the reminder ---------------- */

const MAX_BILLS = 8;

/**
 * A polite WhatsApp reminder. Up to 8 unpaid bills are listed, oldest first;
 * a bigger account gets the amounts by age instead, with the bill-wise
 * statement offered on request.
 */
export function reminderText(ix: TallyIndex, d: PartyDues, opts: { asOf: string; contact?: string }): string {
  const name = ix.data.parties[d.party].name;
  const line = (b: OpenBill) => b.opening
    ? `• Balance from before ${day(b.date)} – ${rupees(b.open)}`
    : `• ${b.vno ? `Bill ${b.vno}, ` : ''}${day(b.date)} – ${rupees(b.open)}${b.open < b.billed - 0.5 ? ` (of ${rupees(b.billed)})` : ''}`;
  const pending = d.bills.length <= MAX_BILLS
    ? ['Pending bills:', ...[...d.bills].reverse().map(line)]
    : [
      `Pending (${d.bills.length} bills):`,
      ...[...BUCKETS].reverse().filter((b) => d.buckets[b.key] > 0).map((b) => `• ${b.key === 'old' ? 'More than 180 days old' : `${b.short} days old`} – ${rupees(d.buckets[b.key])}`),
      '',
      'We can share the bill-wise statement if you need it.'
    ];
  return [
    `Namaste ${name},`,
    '',
    `This is a gentle reminder from YOYO GEMS. As on ${day(opts.asOf)}, ${rupees(d.total)} is due on your account.`,
    '',
    ...pending,
    '',
    'Kindly arrange the payment at the earliest. If you have already paid, please ignore this message and share the payment details so we can update our records.',
    '',
    `Thank you,\nYOYO GEMS${opts.contact ? `\n${opts.contact}` : ''}`
  ].join('\n');
}

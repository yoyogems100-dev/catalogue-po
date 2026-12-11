import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fromTally, isRawSync, type RawSync } from '../lib/tally/from-tally';
import { buildIndex, ask, voucherLabel, dateRangeIn } from '../lib/tally/query';
import { homeStats, moneyIn, change } from '../lib/tally/home';
// The sync program is plain JavaScript that runs on the Tally computer.
import * as sync from '../scripts/tally-sync/tally-sync.mjs';

// Made-up data only — this repository is public.
const VOUCHERS_XML = `<ENVELOPE><BODY><DESC><CMPINFO><VOUCHER>1</VOUCHER></CMPINFO></DESC><DATA><COLLECTION>
<VOUCHER REMOTEID="g1" VCHTYPE="Payment"><DATE TYPE="Date">20261002</DATE><GUID>g1</GUID><NARRATION TYPE="String">lot &amp; box</NARRATION>
 <VOUCHERTYPENAME>Payment</VOUCHERTYPENAME><PARTYLEDGERNAME TYPE="String">Lotus Supplier Co</PARTYLEDGERNAME><VOUCHERNUMBER>55</VOUCHERNUMBER><ALTERID> 101</ALTERID>
 <ALLINVENTORYENTRIES.LIST><STOCKITEMNAME TYPE="String">Emerald Round 2.0</STOCKITEMNAME><ISDEEMEDPOSITIVE TYPE="Logical">Yes</ISDEEMEDPOSITIVE><RATE TYPE="Rate">50.0000/Pcs</RATE><AMOUNT TYPE="Amount">-4000.0000</AMOUNT><ACTUALQTY TYPE="Quantity"> 80.0000 Pcs</ACTUALQTY>
  <BATCHALLOCATIONS.LIST><AMOUNT TYPE="Amount">-1.0000</AMOUNT><ACTUALQTY TYPE="Quantity"> 1 Pcs</ACTUALQTY></BATCHALLOCATIONS.LIST>
  <ACCOUNTINGALLOCATIONS.LIST><LEDGERNAME TYPE="String">Purchase</LEDGERNAME><AMOUNT TYPE="Amount">-4000.0000</AMOUNT></ACCOUNTINGALLOCATIONS.LIST></ALLINVENTORYENTRIES.LIST>
 <ALLINVENTORYENTRIES.LIST><STOCKITEMNAME TYPE="String">Round Off</STOCKITEMNAME><ISDEEMEDPOSITIVE TYPE="Logical">Yes</ISDEEMEDPOSITIVE><RATE TYPE="Rate"></RATE><AMOUNT TYPE="Amount">-2.0000</AMOUNT><ACTUALQTY TYPE="Quantity"></ACTUALQTY></ALLINVENTORYENTRIES.LIST>
 <ALLLEDGERENTRIES.LIST><LEDGERNAME TYPE="String">Cash</LEDGERNAME><AMOUNT TYPE="Amount">4002.0000</AMOUNT></ALLLEDGERENTRIES.LIST>
</VOUCHER>
<VOUCHER REMOTEID="g2" VCHTYPE="Receipt"><DATE TYPE="Date">20261005</DATE><GUID>g2</GUID><VOUCHERTYPENAME>Receipt</VOUCHERTYPENAME><PARTYLEDGERNAME TYPE="String">Ramesh Ji Jaipur</PARTYLEDGERNAME><VOUCHERNUMBER>102</VOUCHERNUMBER><ALTERID> 102</ALTERID>
 <ALLINVENTORYENTRIES.LIST><STOCKITEMNAME TYPE="String">Emerald Round 2.0</STOCKITEMNAME><ISDEEMEDPOSITIVE TYPE="Logical">No</ISDEEMEDPOSITIVE><RATE TYPE="Rate">70.0000/Pcs</RATE><AMOUNT TYPE="Amount">1400.0000</AMOUNT><ACTUALQTY TYPE="Quantity"> 20.0000 Pcs</ACTUALQTY></ALLINVENTORYENTRIES.LIST>
 <ALLLEDGERENTRIES.LIST><LEDGERNAME TYPE="String">Cash</LEDGERNAME><AMOUNT TYPE="Amount">-1400.0000</AMOUNT></ALLLEDGERENTRIES.LIST>
</VOUCHER>
<VOUCHER REMOTEID="g3" VCHTYPE="Receipt"><DATE TYPE="Date">20261006</DATE><GUID>g3</GUID><VOUCHERTYPENAME>Receipt</VOUCHERTYPENAME><PARTYLEDGERNAME TYPE="String">Lotus Supplier Co</PARTYLEDGERNAME><VOUCHERNUMBER>55(gr)</VOUCHERNUMBER><ALTERID> 103</ALTERID>
 <ALLINVENTORYENTRIES.LIST><STOCKITEMNAME TYPE="String">Emerald Round 2.0</STOCKITEMNAME><ISDEEMEDPOSITIVE TYPE="Logical">No</ISDEEMEDPOSITIVE><RATE TYPE="Rate">50.0000/Pcs</RATE><AMOUNT TYPE="Amount">500.0000</AMOUNT><ACTUALQTY TYPE="Quantity"> 10.0000 Pcs</ACTUALQTY></ALLINVENTORYENTRIES.LIST>
</VOUCHER>
<VOUCHER REMOTEID="g4" VCHTYPE="Receipt"><DATE TYPE="Date">20261020</DATE><GUID>g4</GUID><VOUCHERTYPENAME>Receipt</VOUCHERTYPENAME><PARTYLEDGERNAME TYPE="String">Ramesh Ji Jaipur</PARTYLEDGERNAME><VOUCHERNUMBER></VOUCHERNUMBER><ALTERID> 104</ALTERID>
 <ALLLEDGERENTRIES.LIST><LEDGERNAME TYPE="String">Ramesh Ji Jaipur</LEDGERNAME><AMOUNT TYPE="Amount">2000.0000</AMOUNT><BILLALLOCATIONS.LIST><AMOUNT TYPE="Amount">9.0000</AMOUNT></BILLALLOCATIONS.LIST></ALLLEDGERENTRIES.LIST>
 <ALLLEDGERENTRIES.LIST><LEDGERNAME TYPE="String">Cash</LEDGERNAME><AMOUNT TYPE="Amount">-2000.0000</AMOUNT></ALLLEDGERENTRIES.LIST>
</VOUCHER></COLLECTION></DATA></BODY></ENVELOPE>`;

const LEDGERS_XML = `<ENVELOPE><DATA><COLLECTION>
<LEDGER NAME="Ramesh Ji Jaipur"><PARENT TYPE="String">Sundry Debtors</PARENT><LEDSTATENAME TYPE="String">Rajasthan</LEDSTATENAME><CLOSINGBALANCE TYPE="Amount">-5000.0000</CLOSINGBALANCE><OPENINGBALANCE TYPE="Amount">-1000.0000</OPENINGBALANCE></LEDGER>
<LEDGER NAME="Lotus Supplier Co"><ADDRESS.LIST TYPE="String"><ADDRESS TYPE="String">B76 Gem City</ADDRESS></ADDRESS.LIST><PARENT TYPE="String">China Sundry Creditors</PARENT><CLOSINGBALANCE TYPE="Amount">2500.0000</CLOSINGBALANCE><OPENINGBALANCE TYPE="Amount"></OPENINGBALANCE></LEDGER>
<LEDGER NAME="Cash"><PARENT TYPE="String">Cash-in-hand</PARENT><CLOSINGBALANCE TYPE="Amount">99999.0000</CLOSINGBALANCE><OPENINGBALANCE TYPE="Amount">0</OPENINGBALANCE></LEDGER>
</COLLECTION></DATA></ENVELOPE>`;

const GROUPS_XML = `<ENVELOPE><DATA><COLLECTION>
<GROUP NAME="China Sundry Creditors"><PARENT TYPE="String">Sundry Creditors</PARENT></GROUP>
<GROUP NAME="Sundry Creditors"><PARENT TYPE="String">Current Liabilities</PARENT></GROUP>
<GROUP NAME="Sundry Debtors"><PARENT TYPE="String">Current Assets</PARENT></GROUP>
<GROUP NAME="Cash-in-hand"><PARENT TYPE="String">Current Assets</PARENT></GROUP>
<GROUP NAME="Current Assets"><PARENT TYPE="String">&#4; Primary</PARENT></GROUP>
</COLLECTION></DATA></ENVELOPE>`;

const STOCK_XML = `<ENVELOPE><DATA><COLLECTION>
<STOCKITEM NAME="Emerald Round 2.0"><PARENT TYPE="String">Emerald</PARENT><BASEUNITS TYPE="String">Pcs</BASEUNITS><OPENINGBALANCE TYPE="Quantity"> 20.0000 Pcs</OPENINGBALANCE><OPENINGVALUE TYPE="Amount">-800.0000</OPENINGVALUE></STOCKITEM>
</COLLECTION></DATA></ENVELOPE>`;

function raw(): RawSync {
  return {
    format: 'yoyo-tally-raw-1', company: 'Test Gems', computer: 'TEST-PC', syncedAt: '2026-10-21T10:00:00.000Z', fromDate: '20260401', toDate: '20270331',
    groups: sync.parseGroups(GROUPS_XML), ledgers: sync.parseLedgers(LEDGERS_XML), stock: sync.parseStock(STOCK_XML),
    vouchers: sync.parseVouchers(VOUCHERS_XML).map((x: { v: unknown }) => x.v)
  } as RawSync;
}

test('the sync program reads Tally XML: entries, item lines, ledger lines, masters', () => {
  const v = sync.parseVouchers(VOUCHERS_XML);
  assert.equal(v.length, 4, 'the <VOUCHER>1</VOUCHER> count in CMPINFO is not an entry');
  const [g1] = v;
  assert.equal(g1.alter, 101);
  assert.deepEqual(g1.v.slice(0, 6), ['g1', '20261002', 'Payment', '55', 'Lotus Supplier Co', 'lot & box']);
  assert.deepEqual(g1.v[6][0], ['Emerald Round 2.0', 80, 'Pcs', 50, 4000, true], 'entry-level amount/qty, not the batch line');
  assert.deepEqual(v[3].v[7][0], ['Ramesh Ji Jaipur', 2000], 'bill allocations are not read as the ledger amount');
  assert.deepEqual(sync.parseLedgers(LEDGERS_XML)[1], ['Lotus Supplier Co', 'China Sundry Creditors', '', 'B76 Gem City', 0, 2500]);
  assert.deepEqual(sync.parseGroups(GROUPS_XML)[4], ['Current Assets', 'Primary']);
  assert.deepEqual(sync.parseStock(STOCK_XML)[0], ['Emerald Round 2.0', 'Emerald', 'Pcs', 20, 800]);
});

test('the program only ever sends export requests to Tally', () => {
  const src = readFileSync(path.join(process.cwd(), 'scripts/tally-sync/tally-sync.mjs'), 'utf8');
  assert.match(src, /Refusing to send a non-export request to Tally/);
  assert.ok(!/ClosingValue|ClosingBalance,ClosingValue/.test(src.replace(/No ClosingValue/g, '')), 'never asks Tally to calculate closing stock');
  assert.ok(!/TALLYREQUEST>Import/i.test(src));
});

test('Tally data becomes portal data: balances, sales, purchases, GR returns, stock', () => {
  const r = raw();
  assert.ok(isRawSync(r));
  const d = fromTally(r);
  const names = d.parties.map((p) => p.name);
  assert.deepEqual(names.sort(), ['Lotus Supplier Co', 'Ramesh Ji Jaipur'], 'Cash is not a party');
  const ramesh = d.parties.find((p) => p.name === 'Ramesh Ji Jaipur')!;
  assert.equal(ramesh.closing, 5000); assert.equal(ramesh.closingType, 'Dr');
  assert.equal(ramesh.openingType, 'Dr');
  assert.equal(ramesh.receivedNoStock, 2000);
  assert.equal(d.parties.find((p) => p.name === 'Lotus Supplier Co')!.closingType, 'Cr');
  assert.equal(d.purchases.length, 1, 'Round Off has no quantity and is not an item line');
  assert.equal(d.sales.length, 1);
  assert.equal(d.returns.length, 1);
  assert.equal(d.vouchers.length, 4);
  assert.deepEqual(d.ledgers.find((l) => l[0] === 'Cash'), ['Cash', 'Cash-in-hand', '', 99999, 'Cr']);
  // Stock: 20 opening + 80 in − 20 sold − 10 returned = 70, valued at average cost (800 + 4000) / 100 = 48.
  const em = d.stock[0];
  assert.equal(em[5], 70);
  assert.equal(em[6], 3360);
  assert.equal(em[10], '2026-10-02');
  assert.equal(em[14], '2026-10-06');
  assert.equal(d.meta.lastDate, '2026-10-20');
});

test('the portal answers questions on live-synced data', () => {
  const ix = buildIndex(fromTally(raw()));
  const a = ask(ix, 'who owes me');
  assert.equal(a.kind === 'parties' && ix.data.parties[a.rows[0].party].name, 'Ramesh Ji Jaipur');
  const b = ask(ix, 'who do I owe');
  assert.equal(b.kind === 'parties' && b.rows.length, 1, 'Cash’s balance is not "you owe"');
  assert.equal(ask(ix, 'bank and cash').kind, 'ledgers');
});

test('a customer bill whose stock lines Tally marks inward is still a sale', () => {
  const r = raw();
  // A bill to the customer entered as a Payment voucher, stock "inward" -- how this book records many sales.
  r.vouchers.push(['g9', '20261101', 'Payment', '8553', 'Ramesh Ji Jaipur', '', [['Emerald Round 2.0', 5, 'Pcs', 90, 450, true]], []]);
  const d = fromTally(r);
  assert.equal(d.sales.length, 2);
  assert.equal(d.purchases.length, 1, 'only the supplier line is a purchase');
  const ramesh = d.parties.find((p) => p.name === 'Ramesh Ji Jaipur')!;
  assert.equal(ramesh.sold, 1400 + 450);
  assert.equal(ramesh.purchased, 0);
  // ...and the 5 pieces leave stock (70 - 5), costed at the supplier's price, not the selling rate.
  assert.equal(d.stock[0][5], 65);
  assert.equal(d.stock[0][14], '2026-11-01');
});

test('home page numbers: month compare, money in, who to collect from, quiet, slow stock', () => {
  const r = raw();
  r.ledgers.push(['Quiet Traders', 'Sundry Debtors', '', '', 0, -300]);
  // A September sale (now quiet), and a customer payment entered on Cash with the customer inside it.
  r.vouchers.push(['g8', '20260901', 'Sales', '77', 'Quiet Traders', '', [['Emerald Round 2.0', 2, 'Pcs', 60, 120, false]], []]);
  r.vouchers.push(['g9', '20261019', 'Receipt', '', 'Cash', '', [], [['Cash', -500], ['Quiet Traders', 500]]]);
  const ix = buildIndex(fromTally(r));
  const h = homeStats(ix);
  assert.equal(h.today, '2026-10-20');
  assert.equal(h.sales.thisMonth, 1400);
  assert.equal(h.sales.lastMonth, 120);
  // Ramesh paid 2000 on his own account; Quiet Traders' 500 came in through Cash.
  assert.deepEqual(moneyIn(ix).map(([, p, a]) => [ix.data.parties[p].name, a]).sort(), [['Quiet Traders', 500], ['Ramesh Ji Jaipur', 2000]]);
  assert.equal(h.received.thisMonth, 2500);
  assert.deepEqual(h.collect.map((c) => [ix.data.parties[c.party].name, c.lastPaid]), [['Ramesh Ji Jaipur', '2026-10-20'], ['Quiet Traders', '2026-10-19']]);
  assert.deepEqual(h.quiet.map((q) => ix.data.parties[q.party].name), ['Quiet Traders']);
  assert.deepEqual(h.topCustomers.map((c) => ix.data.parties[c.party].name), ['Ramesh Ji Jaipur']);
  assert.equal(h.slowStock.count, 0, 'the emerald sold this month');
  assert.deepEqual(change(110, 100), { text: '▲ 10%', dir: 'up' });
  assert.equal(change(5, 0), null);
  // A customer's bill is labelled a sale even on a Payment voucher.
  assert.equal(voucherLabel('Payment', 2, '8553', 'Sundry Debtors'), 'Sale (goods out)');
});

test('Ask: quiet customers, stock and bank questions get real answers, in any case', () => {
  const r = raw();
  r.ledgers.push(['Quiet Traders', 'Sundry Debtors', '', '', 0, -300]);
  r.vouchers.push(['g8', '20260801', 'Sales', '77', 'Quiet Traders', '', [['Emerald Round 2.0', 2, 'Pcs', 60, 120, false]], []]);
  const ix = buildIndex(fromTally(r));
  for (const q of ['Customers who have gone quiet', 'customers who have gone quite', 'who has gone quiet', 'customers not ordering', 'inactive customers']) {
    const a = ask(ix, q);
    assert.equal(a.kind, 'parties', q);
    if (a.kind === 'parties') assert.deepEqual(a.rows.map((x) => ix.data.parties[x.party].name), ['Quiet Traders'], q);
  }
  assert.equal(ask(ix, 'Stock of emerald').kind, 'stock');
  assert.equal(ask(ix, 'Bank and cash').kind, 'ledgers');
  assert.equal(ask(ix, 'Who owes me money?').kind, 'parties');
});

test('only the synced year is read and kept, never every year back to 2002', () => {
  const src = readFileSync(path.join(process.cwd(), 'scripts/tally-sync/tally-sync.mjs'), 'utf8');
  assert.match(src, /\$Date &gt;= \$\$Date:/, 'the voucher read filters by date in a Tally formula');
  const r = raw();
  const old = [...r.vouchers[0]] as RawSync['vouchers'][number];
  old[0] = 'old-guid'; old[1] = '20020126';
  const data = fromTally({ ...r, vouchers: [...r.vouchers, old] });
  assert.ok(data.meta.firstDate >= '2026-04-01', 'a 2002 entry is dropped');
  assert.deepEqual(data, fromTally(r));
});

test('the sync reads Tally only when Sync now is tapped, for the last three financial years', () => {
  const at = (x: string) => new Date(x);
  assert.deepEqual(sync.syncRange(at('2026-12-11T23:30:00')), ['20240401', '20270331']);
  assert.deepEqual(sync.syncRange(at('2027-02-01T23:30:00')), ['20240401', '20270331'], 'Jan–Mar is still the same financial year');
  assert.deepEqual(sync.syncRange(at('2027-04-02T23:30:00')), ['20250401', '20280331']);
  // Tally is asked for one financial year at a time.
  assert.deepEqual(sync.yearChunks('20240401', '20270331'), [['20240401', '20250331'], ['20250401', '20260331'], ['20260401', '20270331']]);
  assert.deepEqual(sync.yearChunks('20250115', '20260331'), [['20250115', '20250331'], ['20250401', '20260331']]);

  const src = readFileSync(path.join(process.cwd(), 'scripts/tally-sync/tally-sync.mjs'), 'utf8');
  assert.ok(!/inNight|NIGHT_FROM/.test(src), 'no fixed night sync');
  assert.match(src, /sync\(cfg, 'Sync now on the website'\)/, '"Sync now" on the website reads Tally at any time');
  assert.match(src, /if \(lastRequest === null\) \{ lastRequest = requestedAt; return; \}/, 'an old tap is not acted on at start');
});

test('"this year" in a question means this financial year, even with three years of data', () => {
  const r = dateRangeIn('sales this year', '2026-12-11')!;
  assert.equal(r.from, '2026-04-01');
  assert.equal(r.to, '2026-12-11');
  assert.equal(dateRangeIn('sales so far', '2026-12-11'), null, '"so far" is everything synced');
  assert.equal(dateRangeIn('sales this year', '2027-02-01')!.from, '2026-04-01');
});

test('older years from another company add history but never change stock or balances', () => {
  const r = raw();
  const old = [...r.vouchers.find((v) => v[6].some((i) => i[5]))!] as RawSync['vouchers'][number];
  old[0] = 'old-co|1'; old[1] = '20250610';
  const merged = fromTally({ ...r, fromDate: '20240401', balancesFrom: '20260401', vouchers: [...r.vouchers, old] });
  const base = fromTally(r);
  assert.deepEqual(merged.stock, base.stock, 'stock in hand counts only from the main company');
  assert.equal(merged.purchases.length, base.purchases.length + 1, 'the older purchase is still history');
  assert.equal(merged.meta.firstDate, '2025-06-10');
  assert.equal(merged.meta.balancesFrom, '2026-04-01');
  assert.equal(base.meta.balancesFrom, undefined);
  const src = readFileSync(path.join(process.cwd(), 'scripts/tally-sync/tally-sync.mjs'), 'utf8');
  assert.match(src, /OLDER_COMPANIES = \['Yo Yo Gems and Jewellers'\]/);
  assert.match(src, /balancesFrom: balancesFrom \|\| from/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import type { TallyData, TallyLine, TallyParty } from '../lib/tally/types';
import { buildIndex } from '../lib/tally/query';
import { checkList, readName, stoneIndex, stonePrices, suggestStones } from '../lib/tally/list-check';

// Made-up customers and rates; item names in the team's own shorthand.
const party = (name: string, group: string): TallyParty => ({
  name, group, role: '', state: '', address: '', opening: 0, openingType: '', closing: 0, closingType: '',
  purchased: 0, sold: 0, paidNoStock: 0, receivedNoStock: 0, vouchers: 0, lastTxn: ''
});
const items = ['Rtsp Ps 6*8', 'Ruby Pota Ps 6*8', 'Wrd 1.20 2 Star SQ', 'Wrd 1.20mm 6star Gq', 'WRD 1.20 6 STAR GQ', 'Green Neno Os 4*6', 'Green Neno Ps 3*5', 'PEAR 5*7 G53', 'Blue Neno #113 1.40', 'Rtsp Ps 4*6'];
const line = (d: string, p: number, i: number, q: number, r: number, unit = 'Pcs'): TallyLine => [d, '1', p, i, q, unit, r, q * r, ''];
const data: TallyData = {
  version: 1,
  meta: { company: 'T', note: '', fileName: '', uploadedAt: '', firstDate: '2026-04-01', lastDate: '2026-12-01' },
  parties: [party('Asha', 'Sundry Debtors'), party('Bimal', 'Sundry Debtors'), party('Wuzhou', 'China Sundry Creditors'), party('Chand', 'Sundry Debtors')],
  items,
  sales: [
    line('2026-05-01', 0, 0, 1000, 10), line('2026-08-01', 0, 0, 1000, 11), line('2026-09-01', 1, 0, 2000, 14), line('2026-10-01', 3, 0, 20, 30),
    line('2026-09-01', 1, 2, 5000, 0.1), line('2026-09-01', 0, 3, 5000, 0.5), line('2026-10-01', 1, 4, 5000, 0.6),
    line('2026-09-01', 1, 5, 100, 5), line('2026-09-01', 1, 6, 100, 3), line('2026-09-01', 1, 7, 100, 31), line('2026-09-01', 1, 8, 100, 0.09)
  ],
  purchases: [line('2026-07-01', 2, 0, 9000, 0.8)],
  returns: [], vouchers: [], ledgers: [],
  stock: items.map((n, i) => [n, '', 'Pcs', 0, 0, i === 0 ? 700 : 100, 0, 0, 0, 0, '', 0, 0, 0, '']) as TallyData['stock']
};
const si = stoneIndex(buildIndex(data));
const read = (text: string, p: number | null = null) => checkList(si, text, p).map((r) => [r.stone?.name ?? null, r.qty]);

test('a typed line and a Tally name read into the same parts', () => {
  assert.deepEqual(read('Ruby pear 6x8 1000'), [['Rtsp Ps 6*8', 1000]]);
  assert.deepEqual(read('2k pcs ruby paan 8 x 6 mm'), [['Rtsp Ps 6*8', 2000]]);
  assert.deepEqual(read('G-53 pear 5*7 - 1,200 pcs'), [['PEAR 5*7 G53', 1200]]);
  assert.deepEqual(read('blue nano 113 round 1.4 500'), [['Blue Neno #113 1.40', 500]]);
  assert.equal(readName('Wsq 6*6 3A').size, readName('white square 6mm aaa', new Set()).size);
});

test('every Tally name finds itself, with a quantity after it', () => {
  for (const n of items) { const r = checkList(si, `${n} 1000`, null)[0]; assert.ok(r.stone?.names.includes(n), n); assert.equal(r.qty, 1000); }
});

test('spellings of one stone are one stone, with their stock added', () => {
  const s = si.byName.get('wrd 1.20 6 star gq')!;
  assert.equal(s, si.byName.get('wrd 1.20mm 6star gq'));
  assert.equal(s.inHand, 200);
});

test('a heading carries down, and a new shape keeps the stone', () => {
  assert.deepEqual(read('Green nano\nOval 4x6 100\npear 3x5 200'), [['Green Neno Os 4*6', 100], ['Green Neno Ps 3*5', 200]]);
  assert.deepEqual(read('Ruby pear 6x8, 4x6 50'), [['Rtsp Ps 6*8', null], ['Rtsp Ps 4*6', 50]]);
  assert.deepEqual(read('1. Ruby pear 6x8 10\n2. Green nano oval 4x6 20\n3. G53 pear 5x7 30'), [['Rtsp Ps 6*8', 10], ['Green Neno Os 4*6', 20], ['PEAR 5*7 G53', 30]]);
});

test('several kinds are flagged, unless the customer always buys one', () => {
  const open = checkList(si, 'white round 1.20 5000', null)[0];
  assert.equal(open.unsure, true);
  assert.equal(open.others.length, 1);
  const asha = checkList(si, 'white round 1.20 5000', 0)[0];
  assert.equal(asha.unsure, false);
  assert.ok(asha.stone!.names.includes('Wrd 1.20mm 6star Gq'));
  const picked = checkList(si, 'white round 1.20 5000', null, { [open.key]: open.others[0].id })[0];
  assert.equal(picked.stone, open.others[0]);
  assert.equal(picked.unsure, false);
});

test('a word it cannot read, or a size never made, gets no stone', () => {
  const odd = checkList(si, 'zirblat pear 6x8 100', null)[0];
  assert.equal(odd.stone, null);
  assert.match(odd.problem, /zirblat/);
  const size = checkList(si, 'ruby pear 9x11 100', null)[0];
  assert.equal(size.stone, null);
  assert.ok(size.others.length > 0);
});

test('rates: theirs first, then others, bulk lines from bulk bills, cost in yuan', () => {
  const s = si.byName.get('rtsp ps 6x8')!;
  const mine = stonePrices(s, 0, 1000);
  assert.deepEqual([mine.rate, mine.basis, mine.versus], [11, 'theirs', 'higher']);
  assert.deepEqual(mine.others.map((x) => x.party), [1]);
  assert.deepEqual([mine.cost!.rate, mine.cost!.rmb], [0.8, true]);
  const open = stonePrices(s, null);
  assert.equal(open.basis, 'others');
  assert.equal(open.others.length, 3);
  assert.equal(stonePrices(si.byName.get('rtsp ps 4x6')!, null).rate, null);
});

test('suggestions complete a half-typed line in either wording', () => {
  assert.equal(suggestStones(si, 'ruby pe', 0)[0].name, 'Rtsp Ps 6*8');
  assert.equal(suggestStones(si, 'rtsp ps 6', null)[0].name, 'Rtsp Ps 6*8');
  assert.ok(suggestStones(si, 'green nano ov', null).some((s) => s.name === 'Green Neno Os 4*6'));
  assert.equal(suggestStones(si, 'r', null).length, 0);
});

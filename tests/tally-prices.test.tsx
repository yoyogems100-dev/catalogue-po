import test from 'node:test';
import assert from 'node:assert/strict';
import type { CatalogueMap } from '../lib/catalogue-map';
import type { TallyData } from '../lib/tally/types';
import { matchTallyItem, tallySize, sameSize } from '../lib/tally/item-match';
import { buildPriceIndex, pricesFor, suggestParties, parsePartyLinks, suggestRate, roundUpRate } from '../lib/tally/price-history';
import { buildIndex, ask } from '../lib/tally/query';

// A small made-up catalogue with the live category ids the matcher knows.
const ROUND = 1, PEAR = 68, OVAL = 66, TAPER = 82, OCTO = 70, MARQ = 71;
const map: CatalogueMap = {
  materials: [],
  categories: [
    { id: 48, name: 'White Round', slug: 'white-round', colorIds: [1], shapeIds: [ROUND], sizeIds: [10, 11] },
    { id: 2, name: 'Ruby Corundum', slug: 'ruby-synthetic', colorIds: [2, 3], shapeIds: [PEAR, OVAL], sizeIds: [20] },
    { id: 47, name: 'YOTCF', slug: 'yotcf', colorIds: [4], shapeIds: [PEAR], sizeIds: [30] },
    { id: 37, name: '5A Quality CZ', slug: '5a', colorIds: [1], shapeIds: [TAPER], sizeIds: [40] }
  ],
  shapes: [
    { id: ROUND, name: 'Round', refPhotoUrl: null }, { id: PEAR, name: 'Pear', refPhotoUrl: null },
    { id: OVAL, name: 'Oval', refPhotoUrl: null }, { id: TAPER, name: 'Tapered Baguette', refPhotoUrl: null }
  ],
  sizes: [
    { id: 10, shapeId: ROUND, sizeMm: '1.20' }, { id: 11, shapeId: ROUND, sizeMm: '1.30' },
    { id: 20, shapeId: PEAR, sizeMm: '8x12' }, { id: 30, shapeId: PEAR, sizeMm: '3x5' },
    { id: 40, shapeId: TAPER, sizeMm: '2.5x1.25x1' }
  ],
  colors: [
    { id: 1, name: 'White', hex: null, refPhotoUrl: null, familyId: null },
    { id: 2, name: 'Ruby Red', hex: null, refPhotoUrl: null, familyId: null },
    { id: 3, name: 'Green', hex: null, refPhotoUrl: null, familyId: null },
    { id: 4, name: 'YOTCF-22', hex: null, refPhotoUrl: null, familyId: null }
  ]
};

test('Tally shorthand reads as a catalogue line', () => {
  const wrd = matchTallyItem('Wrd 1.20mm 6star Gq', map);
  assert.deepEqual([wrd.categoryId, wrd.shapeId, wrd.sizeId, wrd.colorId, wrd.grade], [48, ROUND, 10, 1, '6 Star GQ']);
  assert.deepEqual(wrd.missing, []);

  const rosp = matchTallyItem('Rosp Ps 8*12 HW', map);
  assert.deepEqual([rosp.categoryId, rosp.shapeId, rosp.sizeId, rosp.colorId, rosp.grade, rosp.type], [2, PEAR, 20, 2, 'HW heavy', 'OSP']);
  assert.ok(rosp.extras.includes('One side polish'));

  const yotcf = matchTallyItem('YOTCF22 PS 3*5 ICE CRUSH', map);
  assert.deepEqual([yotcf.categoryId, yotcf.shapeId, yotcf.sizeId, yotcf.colorId], [47, PEAR, 30, 4]);

  // A taper written short side first still finds the catalogue's "2.5x1.25x1".
  const taper = matchTallyItem('Wtaper 1*1.25*2.5 5A', map);
  assert.deepEqual([taper.categoryId, taper.sizeId, taper.grade], [37, 40, '5A']);

  // Currency and paperwork are never stones.
  assert.equal(matchTallyItem('Rmb', map).notStone, true);
  assert.equal(matchTallyItem('Mozonite Certificate', map).notStone, true);
});

test('owner-confirmed words: crushed-ice codes, polki chart, Swarovski, new shapes', () => {
  const m: CatalogueMap = {
    ...map,
    categories: [...map.categories,
      { id: 1, name: 'Crushed Ice Cut', slug: 'ice', colorIds: [50], shapeIds: [OCTO], sizeIds: [60] },
      { id: 19, name: 'Flat Polki', slug: 'polki', colorIds: [1], shapeIds: [], sizeIds: [] },
      { id: 16, name: 'Glass Pearls', slug: 'pearls', colorIds: [], shapeIds: [ROUND], sizeIds: [] }],
    shapes: [...map.shapes, { id: OCTO, name: 'Octagon', refPhotoUrl: null }],
    sizes: [...map.sizes, { id: 60, shapeId: OCTO, sizeMm: '4x6' }],
    colors: [...map.colors, { id: 50, name: 'G-53 L-Fancy Purplish Pink', hex: null, refPhotoUrl: null, familyId: null }]
  };
  const g = matchTallyItem('OCTO 4*6 G53 5A+', m);
  assert.deepEqual([g.categoryId, g.shapeId, g.sizeId, g.colorId, g.grade], [1, OCTO, 60, 50, '5A+']);
  // H05 is the old crushed-ice chart: right category, the code kept as a note.
  const h = matchTallyItem('OCTO 4*6 H05', m);
  assert.equal(h.categoryId, 1);
  assert.ok(h.extras.includes('Colour H05'));
  const polki = matchTallyItem('Wpolki Unshape 3.2*6 L P18', m);
  assert.equal(polki.categoryId, 19);
  assert.deepEqual(polki.extras, ['Unshape', 'Polki P18', 'Left side']);
  const sw = matchTallyItem('SW PEARL 4MM #621 HALFDRILL', m);
  assert.equal(sw.categoryId, 16);
  assert.ok(sw.extras.includes('Swarovski colour #621'));
  assert.ok(matchTallyItem('SJC03 OVAL 4*6', m).extras.includes('Bicolour/tricolour SJC03'));
  // MS = marquise, Oct = octagon, and 142# on a nano is the nano colour, not a Swarovski one.
  const ms = matchTallyItem('Ruby Foil Pota Ms 2.5*4.5', { ...m, shapes: [...m.shapes, { id: MARQ, name: 'Marquise', refPhotoUrl: null }] });
  assert.equal(ms.shapeId, MARQ);
  assert.ok(ms.extras.includes('Cabochon (Pota)'));
  assert.ok(!matchTallyItem('142# Nano Oct 3*5', m).extras.some((e) => e.startsWith('Swarovski')));
  // A shape the catalogue lacks is a note, never guessed as Round.
  const tyre = matchTallyItem('Tyre 6.0 Drill', m);
  assert.equal(tyre.shapeId, null);
  assert.ok(tyre.extras.includes('Shape Tyre'));
});

test('sizes normalise the way Tally writes them', () => {
  assert.equal(tallySize('Wrd 1.20mm 6star Gq'), '1.2');
  assert.equal(tallySize('Rosp Ps 8*12 HW'), '8x12');
  assert.equal(tallySize('High Fashion Pearl 3.50-4.0'), '3.5-4');
  assert.equal(tallySize('CBX02 OS 8*10'), '8x10');
  assert.equal(tallySize('Oval 3*5 G53'), '3x5');
  assert.equal(sameSize('1x1.25x2.5'), sameSize('2.5x1.25x1'));
});

// Made-up Tally book: two customers and a supplier.
function book(): TallyData {
  const party = (name: string, group: string) => ({ name, group, role: '', state: '', address: '', opening: 0, openingType: '' as const, closing: 0, closingType: '' as const, purchased: 0, sold: 1, paidNoStock: 0, receivedNoStock: 0, vouchers: 1, lastTxn: '2026-11-01' });
  return {
    version: 1,
    meta: { company: 'Test', note: '', fileName: '', uploadedAt: '2026-12-01T00:00:00Z', firstDate: '2026-04-01', lastDate: '2026-11-30' },
    parties: [party('Asha Jewels Surat', 'Sundry Debtors'), party('Bala Ji Rajkot', 'Sundry Debtors'), party('Lotus Supplier Co', 'Sundry Creditors')],
    items: ['Wrd 1.20 2 Star SQ', 'Wrd 1.20 6star Gq', 'Wrd 1.30 2 Star SQ'],
    // Customer bills sit in both lists (some arrive as inward lines); the supplier's never count.
    sales: [['2026-06-01', '10', 0, 0, 5000, 'Pcs', 0.09, 450, ''], ['2026-10-02', '20', 1, 1, 1000, 'Pcs', 0.5, 500, '']],
    purchases: [['2026-09-05', '15', 0, 0, 4000, 'Pcs', 0.08, 320, ''], ['2026-08-01', 'P1', 2, 0, 90000, 'Pcs', 0.03, 2700, '']],
    returns: [], vouchers: [], stock: [], ledgers: []
  };
}

test('past rates: this customer newest first, others separately', () => {
  const index = buildPriceIndex(book(), map);
  const line = { categoryId: 48, shapeId: ROUND, sizeMm: '1.20', colorId: 1, grade: '2 Star' };
  const r = pricesFor(index, 'Asha Jewels Surat', line);
  assert.deepEqual(r.mine.map((h) => [h.date, h.rate, h.match]), [['2026-09-05', 0.08, 'exact'], ['2026-06-01', 0.09, 'exact']]);
  // The other customer bought another grade: shown, marked as similar.
  assert.deepEqual(r.others.map((h) => [h.party, h.rate, h.match]), [['Bala Ji Rajkot', 0.5, 'close']]);
  // The supplier's cost is never shown as a selling rate.
  assert.ok(![...r.mine, ...r.others].some((h) => h.party === 'Lotus Supplier Co'));
  assert.deepEqual(r.range, { min: 0.08, max: 0.09, count: 2, unit: 'Pcs' });

  // Another size matches nothing.
  assert.equal(pricesFor(index, 'Asha Jewels Surat', { ...line, sizeMm: '1.30' }).mine.length, 0);
});

test('website customers are matched to Tally names only as suggestions', () => {
  const customers = [{ name: 'Asha Jewels Surat' }, { name: 'Bala Ji Rajkot' }];
  assert.deepEqual(suggestParties(customers, { name: 'Rakesh', company: 'Asha Jewels' }), ['Asha Jewels Surat']);
  assert.deepEqual(suggestParties(customers, { name: 'Bala Ji', company: null, place: 'Rajkot' }), ['Bala Ji Rajkot']);
  assert.deepEqual(suggestParties(customers, { name: 'Unknown Person', company: null }), []);
  assert.deepEqual(parsePartyLinks('{"12":"Asha Jewels Surat","x":"y","3":""}'), { 12: 'Asha Jewels Surat' });
  assert.deepEqual(parsePartyLinks('not json'), {});
});

test('Tally Ask: a customer and a stone together answers with their rates', () => {
  const ix = buildIndex(book());
  const a = ask(ix, 'asha jewels wrd 1.20');
  assert.equal(a.kind, 'partyRates');
  if (a.kind !== 'partyRates') return;
  assert.deepEqual(a.lines.map((l) => l[6]), [0.08, 0.09, 0.09].slice(0, a.lines.length));
  assert.match(a.summary, /Last billed ₹0\.08/);
  // Never billed to them: others' rates instead.
  const b = ask(ix, 'asha jewels wrd 6star');
  assert.equal(b.kind, 'partyRates');
  if (b.kind === 'partyRates') { assert.equal(b.lines.length, 0); assert.match(b.summary, /Never billed/); }
});

test('a rate to quote: their own, a linked name, cost × their markup, others, or none', () => {
  const party = (name: string, group: string) => ({ name, group, role: '', state: '', address: '', opening: 0, openingType: '' as const, closing: 0, closingType: '' as const, purchased: 0, sold: 1, paidNoStock: 0, receivedNoStock: 0, vouchers: 1, lastTxn: '2026-11-01' });
  const data: TallyData = {
    version: 1,
    meta: { company: 'Test', note: '', fileName: '', uploadedAt: '2026-12-01T00:00:00Z', firstDate: '2026-04-01', lastDate: '2026-11-30' },
    parties: [party('Asha Jewels Surat', 'Sundry Debtors'), party('Bala Ji Rajkot', 'Sundry Debtors'), party('Lotus Supplier Co', 'Sundry Creditors'), party('Cash', 'Cash-in-Hand')],
    items: ['Wrd 1.20 2 Star SQ', 'Wrd 1.30 2 Star SQ', 'Wrd 1.20 6star Gq'],
    sales: [
      ['2026-06-01', '10', 0, 0, 5000, 'Pcs', 0.09, 450, ''], ['2026-07-01', '11', 0, 0, 1000, 'Pcs', 0.09, 90, ''],
      ['2026-09-05', '12', 0, 0, 4000, 'Pcs', 0.08, 320, ''], ['2026-10-02', '20', 1, 1, 2000, 'Pcs', 0.12, 240, '']
    ],
    purchases: [
      ['2026-08-01', 'P1', 2, 0, 90000, 'Pcs', 0.03, 2700, ''], ['2026-09-01', 'P2', 2, 1, 50000, 'Pcs', 0.04, 2000, ''],
      // A cash bill is no supplier's price.
      ['2026-10-01', 'C1', 3, 2, 100, 'Pcs', 5, 500, '']
    ],
    returns: [], vouchers: [], stock: [], ledgers: []
  };
  const index = buildPriceIndex(data, map);
  const r120 = { categoryId: 48, shapeId: ROUND, sizeMm: '1.20', colorId: 1, grade: '2 Star', qty: 5000 };
  const r130 = { ...r120, sizeMm: '1.30' };

  const own = suggestRate(index, 'Asha Jewels Surat', [], r120);
  assert.deepEqual([own.basis, own.rate], ['theirs', 0.08]);
  assert.equal(own.cost?.rate, 0.03);
  assert.equal(own.cost?.party, 'Lotus Supplier Co');

  // A new firm of the same buyer: Asha's rate, said as Asha's.
  const linked = suggestRate(index, 'Chetan Gems', ['Asha Jewels Surat'], r120);
  assert.deepEqual([linked.basis, linked.rate], ['linked', 0.08]);
  assert.match(linked.reason, /Asha Jewels Surat/);

  // Asha never bought 1.30: Lotus cost 0.04 × Asha's usual ×3 beats Bala's one bill.
  const est = suggestRate(index, 'Asha Jewels Surat', [], r130);
  assert.deepEqual([est.basis, est.rate], ['estimate', 0.12]);
  assert.match(est.reason, /^~ estimate/);
  assert.deepEqual(est.others.map((h) => h.party), ['Bala Ji Rajkot']);

  // Nobody's markup to go by: others' bulk sale.
  const others = suggestRate(index, 'Chetan Gems', [], r130);
  assert.deepEqual([others.basis, others.rate], ['others', 0.12]);

  // The cash-bought GQ stone has no cost; a size nobody sells has nothing at all.
  assert.notEqual(suggestRate(index, 'Chetan Gems', [], { ...r120, grade: '6 Star GQ' }).cost?.party, 'Cash');
  const none = suggestRate(index, 'Asha Jewels Surat', [], { ...r120, sizeMm: '1.40' });
  assert.deepEqual([none.basis, none.rate], ['none', null]);

  // Worked-out rupees round up: 2 decimals, 3 under ₹1.
  assert.equal(roundUpRate(9.401), 9.41);
  assert.equal(roundUpRate(0.0841), 0.085);
  assert.equal(roundUpRate(0.12000000000000001), 0.12);
});

test('a rate to quote: a pear priced from their oval bill; an unread shape never stands in', () => {
  const party = (name: string, group: string) => ({ name, group, role: '', state: '', address: '', opening: 0, openingType: '' as const, closing: 0, closingType: '' as const, purchased: 0, sold: 1, paidNoStock: 0, receivedNoStock: 0, vouchers: 1, lastTxn: '2026-11-01' });
  const data: TallyData = {
    version: 1,
    meta: { company: 'Test', note: '', fileName: '', uploadedAt: '2026-12-01T00:00:00Z', firstDate: '2026-04-01', lastDate: '2026-11-30' },
    parties: [party('Asha Jewels Surat', 'Sundry Debtors')],
    items: ['Rtsp Os 8*12', 'Rtsp Leaf Clover 8*12'],
    sales: [['2026-09-05', '12', 0, 0, 3000, 'Pcs', 18.25, 54750, ''], ['2026-07-01', '13', 0, 1, 20, 'Pcs', 60, 1200, '']],
    purchases: [], returns: [], vouchers: [], stock: [], ledgers: []
  };
  const index = buildPriceIndex(data, map);
  const pear = suggestRate(index, 'Asha Jewels Surat', [], { categoryId: 2, shapeId: PEAR, sizeMm: '8x12', colorId: 2, grade: null, qty: 3000 });
  assert.deepEqual([pear.basis, pear.rate], ['theirs', 18.25]);
  assert.match(pear.reason, /Pear and Oval of one size sell at one rate/);
  assert.equal(pear.mine[0]?.item, 'Rtsp Os 8*12');
  // A heart is neither: the Leaf Clover bill (shape not read) is not its rate.
  const heart = suggestRate({ ...index, twins: {} }, 'Asha Jewels Surat', [], { categoryId: 2, shapeId: 23, sizeMm: '8x12', colorId: 2, grade: null, qty: 2000 });
  assert.notEqual(heart.rate, 60);
});

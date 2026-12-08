import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanChinaOrder, cleanLines, isLate, mergeIntoDraftLines, parsePasted, supplierKey, planSupplierImport, stageOf, supplyOf, suppliersFromTally } from '../lib/china-tracking';

test('a China order’s stage follows its shipment', () => {
  assert.equal(stageOf({ status: 'placed' }, null), 'ordered');
  assert.equal(stageOf({ status: 'confirmed' }, { status: 'booked' }), 'ready');
  assert.equal(stageOf({ status: 'ready' }, { status: 'customs' }), 'in_transit');
  assert.equal(stageOf({ status: 'shipped' }, { status: 'arrived' }), 'received');
  assert.equal(stageOf({ status: 'cancelled' }, { status: 'arrived' }), 'cancelled');
  assert.equal(isLate('in_transit', '2026-12-01', '2026-12-07'), true);
  assert.equal(isLate('received', '2026-12-01', '2026-12-07'), false);
  assert.equal(isLate('ordered', '2026-12-07', '2026-12-07'), false);
});

test('a buyer line shows the furthest-along source', () => {
  assert.equal(supplyOf([], false), 'none');
  assert.equal(supplyOf(['ordered', 'in_transit'], false), 'transit');
  assert.equal(supplyOf(['cancelled'], false), 'none');
  assert.equal(supplyOf(['received', 'ordered'], false), 'arrived');
  assert.equal(supplyOf([], true), 'jaipur');
});

test('the same stone for several buyers becomes one China line linked to each', () => {
  const base = { category_id: 3, shape_id: 1, shape_size_id: 9, color_id: 4, description: 'Red · Round 2 mm · CZ' };
  const drafts = mergeIntoDraftLines([{ id: 1, left: 3000, ...base }, { id: 2, left: 2000, ...base }, { id: 3, left: 50, ...base, color_id: 5, description: 'Green · Round 2 mm · CZ' }]);
  assert.equal(drafts.length, 2);
  assert.equal(drafts[0].quantity, 5000);
  assert.deepEqual(drafts[0].links, [{ order_item_id: 1, qty: 3000 }, { order_item_id: 2, qty: 2000 }]);
});

test('suppliers come from the Tally creditor groups; X-names are closed accounts', () => {
  const list = suppliersFromTally([
    { name: 'Qing Xing', group: 'China Sundry Creditors' },
    { name: 'XA-56', group: 'China Sundry Creditors' },
    { name: 'CBS Parcel', group: 'India Sundry Creditors' },
    { name: 'Radhika Gems', group: 'Sundry Creditors' },
    { name: 'Some Buyer', group: 'Sundry Debtors' },
    { name: 'Qing Xing', group: 'China Sundry Creditors' }
  ]);
  assert.deepEqual(list.map((s) => [s.name, s.country, s.active]), [
    ['Qing Xing', 'China', true], ['CBS Parcel', 'India', true], ['Radhika Gems', null, true], ['A-56', 'China', false]
  ]);
  assert.equal(list.find((s) => s.name === 'A-56')!.tally_name, 'XA-56');
});

test('the Tally import only adds and tags; it never duplicates', () => {
  const tally = suppliersFromTally([{ name: 'Qing Xing', group: 'China Sundry Creditors' }, { name: 'Lin Zai', group: 'China Sundry Creditors' }, { name: 'Yi Tai', group: 'China Sundry Creditors' }]);
  const plan = planSupplierImport([{ id: 7, name: 'qing xing', tally_name: null }, { id: 8, name: 'Lin Zai (old)', tally_name: 'Lin Zai' }], tally);
  assert.deepEqual(plan.insert.map((s) => s.name), ['Yi Tai']);
  assert.deepEqual(plan.update.map((u) => [u.id, u.tally_name]).sort(), [[7, 'Qing Xing'], [8, 'Lin Zai']]);
});

test('writes are cleaned: bad values dropped, blank lines skipped', () => {
  assert.deepEqual(cleanChinaOrder({ status: 'lost', supplier_id: '4', amount: '1,250.5', expected_on: '12/12', paid: 'yes', other: 1 }),
    { supplier_id: 4, amount: 1250.5, expected_on: null, paid: false });
  const lines = cleanLines([{ description: '  ', quantity: 5 }, { description: 'Red', quantity: '200', links: [{ order_item_id: 3, qty: '' }, { order_item_id: 'x' }] }]);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].quantity, 200);
  assert.deepEqual(lines[0].links, [{ order_item_id: 3, qty: null }]);
});

test('pasted order lines are split into stone, quantity and unit', () => {
  assert.deepEqual(parsePasted('1. Pink pear 4x6 nano – 800\nWhite baguette 2x4, 1,500 pcs\n\n• Blue oval 5x7 spinel 30 ct\nYellow round 3mm\nRed round 3mm 2x4'), [
    { description: 'Pink pear 4x6 nano', quantity: 800, unit: '' },
    { description: 'White baguette 2x4', quantity: 1500, unit: '' },
    { description: 'Blue oval 5x7 spinel', quantity: 30, unit: 'ct' },
    { description: 'Yellow round 3mm', quantity: 0, unit: '' },
    { description: 'Red round 3mm 2x4', quantity: 0, unit: '' }
  ]);
});

test('supplier names match across case, spacing and punctuation', () => {
  assert.equal(supplierKey('  Qing-Xing  Crystal '), supplierKey('qing xing crystal'));
  assert.notEqual(supplierKey('B-154'), supplierKey('B-164'));
});

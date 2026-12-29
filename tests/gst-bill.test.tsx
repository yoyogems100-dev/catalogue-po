import test from 'node:test';
import assert from 'node:assert/strict';
import {
  amountInWords, billFileName, billTotals, cleanFileName, fileShortOf, renumberFileName, shortNameFor, cleanGstin, financialYear, percentText, rateText, rupeesPaiseInWords, solveForTarget, taxKindFor
} from '../lib/gst-bill/calc';
import { fitRoundOff, parseBillBook, parseBillSheet, parseDate, partyKey, type SheetLike } from '../lib/gst-bill/excel';
import { challanSellerFrom, docKind, refsForNewCustomer, startParty } from '../lib/gst-bill/doc';
import { goodsFor, goodsOf, withDescription } from '../lib/gst-bill/goods';
import { checkBill, cleanDefaults, defaultsFrom } from '../lib/gst-bill/validate';

const line = (qty: number, rate: number, unit = 'GM') => ({ description: 'Synthetic Stones', hsn: '71049900', qty, rate, unit, disc: 0 });

test('totals: IGST and CGST+SGST, rounded to the rupee unless a round-off is given', () => {
  const igst = billTotals([line(5166.25, 6)], 0.25, 'igst');
  assert.equal(igst.taxable, 30997.5);
  assert.equal(igst.igst, 77.49);
  assert.equal(igst.total, 31075);
  assert.equal(igst.roundOff, 0.01);

  const local = billTotals([line(100, 6)], 0.25, 'cgst_sgst');
  assert.equal(local.cgst, 0.75);
  assert.equal(local.sgst, 0.75);
  assert.equal(local.total, 602);

  // An old hand-typed round-off is kept as it is.
  assert.equal(billTotals([line(100, 6)], 0.25, 'cgst_sgst', 0.96).total, 602.46);
});

test('typing the bill amount works out the quantity, or the rate for whole pieces', () => {
  const q = solveForTarget({ target: 31075, basis: 'total', adjust: 'qty', lines: [line(1, 6)], index: 0, taxRate: 0.25, kind: 'igst' });
  assert.ok(q.ok);
  assert.equal(q.totals.total, 31075);
  assert.equal(q.line.rate, 6);
  assert.equal(q.line.qty, 5166.25);

  const ct = solveForTarget({ target: 116000, basis: 'total', adjust: 'qty', lines: [line(1, 7000, 'Ct')], index: 0, taxRate: 0.25, kind: 'igst' });
  assert.ok(ct.ok);
  assert.equal(ct.totals.total, 116000);
  assert.equal(ct.line.rate, 7000, 'the rate stays when 4 decimals of carats can reach it');

  const pcs = solveForTarget({ target: 175438, basis: 'total', adjust: 'qty', lines: [line(1, 175000, 'Pcs')], index: 0, taxRate: 0.25, kind: 'igst' });
  assert.ok(pcs.ok);
  assert.equal(pcs.line.qty, 1);
  assert.equal(pcs.totals.total, 175438);

  const taxable = solveForTarget({ target: 50000, basis: 'taxable', adjust: 'qty', lines: [line(1, 5)], index: 0, taxRate: 0.25, kind: 'cgst_sgst' });
  assert.ok(taxable.ok);
  assert.equal(taxable.totals.taxable, 50000);
  assert.equal(taxable.line.qty, 10000);

  const rate = solveForTarget({ target: 1000, basis: 'total', adjust: 'rate', lines: [line(3, 1, 'Pcs')], index: 0, taxRate: 0.25, kind: 'igst' });
  assert.ok(rate.ok);
  assert.equal(rate.line.qty, 3);
  assert.equal(rate.totals.total, 1000);

  assert.equal(solveForTarget({ target: 0, basis: 'total', adjust: 'qty', lines: [line(1, 6)], index: 0, taxRate: 0.25, kind: 'igst' }).ok, false);
});

test('bill 283: ₹1,46,290 at ₹6/GM IGST works out 24320.86 GM, rounded off 0.03', () => {
  const r = solveForTarget({ target: 146290, basis: 'total', adjust: 'qty', lines: [line(1, 6)], index: 0, taxRate: 0.25, kind: 'igst' });
  assert.ok(r.ok);
  assert.equal(r.line.qty, 24320.86);
  assert.equal(r.totals.taxable, 145925.16);
  assert.equal(r.totals.igst, 364.81);
  assert.equal(r.totals.roundOff, 0.03);
  assert.equal(r.totals.total, 146290);
});

test('tax kind from GSTIN or address; financial year; words', () => {
  assert.equal(taxKindFor('08AAAAA0000A1Z5'), 'cgst_sgst');
  assert.equal(taxKindFor('27AAAAA0000A1Z5'), 'igst');
  assert.equal(taxKindFor('', 'Johari Bazar, Jaipur, Rajasthan'), 'cgst_sgst');
  assert.equal(taxKindFor('', 'Surat, Gujarat'), 'igst');
  assert.equal(cleanGstin('GSTIN: unregistered'), '');
  assert.equal(cleanGstin('GSTIN:- 27aaaaa0000a1z5'), '27AAAAA0000A1Z5');
  assert.equal(financialYear('2026-12-18'), '2026-27');
  assert.equal(financialYear('2027-03-31'), '2026-27');
  assert.equal(financialYear('2027-04-01'), '2027-28');
  assert.equal(amountInWords(146290), 'One Lakh Forty Six Thousand Two Hundred Ninety Rupees Only');
  assert.equal(rupeesPaiseInWords(364.81), 'Three Hundred Sixty Four Rupees and Eighty One Paise');
  assert.equal(rupeesPaiseInWords(300), 'Three Hundred Rupees');
  assert.equal(percentText(0.125), '0.125%');
  assert.equal(rateText(6), '6.0');
  assert.equal(rateText(7000), '7000.00');
  assert.equal(parseDate('15/12/26'), '2026-12-15');
  assert.equal(parseDate('2026-12-05'), '2026-12-05');
});

/** A bill sheet laid out like the owner's workbook (made-up buyer). */
function sheet(name: string, cells: Record<string, unknown>): SheetLike {
  return { name, getCell: (a: string) => ({ value: cells[a] ?? null }) };
}

const sampleSheet = (over: Record<string, unknown> = {}) => sheet('A-9', {
  A3: 'TEST SELLER', A4: 'Line one', A5: 'GSTIN/UIN: 08AAAAA0000A1Z5',
  D3: 'Invoice No. 9', F4: new Date(Date.UTC(2026, 11, 15)),
  D6: 'Note 1', F14: 'Mumbai',
  A10: 'Sample Traders', A11: 'Shop 1, Test Market', A12: 'Mumbai, Maharashtra', A13: 'GSTIN: 27AAAAA0000A1Z5', A15: 'E -Mail:-',
  B17: 'Synthetic Stones', C17: '71049900', D17: 5166.25, E17: 6, F17: 'GM', H17: { formula: 'D17*E17', result: 30997.5 },
  B19: 'IGST', H19: { formula: '(H17)*0.25%', result: 77.49 },
  B20: 'Rounded off', H20: 0.01,
  B21: 'Total', H21: { formula: 'SUM(H17:H20)', result: 31075 },
  A33: 'Bank Details', A34: 'Bank: Test Bank',
  E36: 'For Test Seller',
  A38: 'Declaration', A39: 'We declare that this invoice shows the actual price.',
  A40: 'YOYO footer', A41: 'This is a Computer Generated Invoice',
  ...over
});

test('reads a bill sheet from the Excel bill book', () => {
  const b = parseBillSheet(sampleSheet());
  assert.ok(b);
  assert.equal(b.invoiceNo, 9);
  assert.equal(b.date, '2026-12-15');
  assert.equal(b.fy, '2026-27');
  assert.equal(b.buyer.name, 'Sample Traders');
  assert.equal(b.buyer.address, 'Shop 1, Test Market\nMumbai, Maharashtra');
  assert.equal(b.buyer.gstin, '27AAAAA0000A1Z5');
  assert.equal(b.buyer.email, '');
  assert.equal(b.taxKind, 'igst');
  assert.equal(b.taxRate, 0.25);
  assert.equal(b.roundOff, 0.01);
  assert.equal(b.total, 31075);
  assert.deepEqual(b.lines, [line(5166.25, 6)]);
  assert.equal(b.refs.deliveryNote, 'Note 1');
  assert.equal(b.refs.destination, 'Mumbai');

  const book = parseBillBook([sampleSheet(), sheet('Notes', { A1: 'not a bill' })]);
  assert.equal(book.bills.length, 1);
  assert.deepEqual(book.skipped, ['Notes']);
  assert.equal(book.seller?.name, 'TEST SELLER');
  assert.equal(book.seller?.bankLines, 'Bank: Test Bank');
  assert.equal(book.seller?.signFor, 'For Test Seller');

  assert.equal(partyKey({ name: 'Sample  Traders.', gstin: '' }), partyKey({ name: 'sample traders', gstin: '' }));
  assert.notEqual(partyKey({ name: 'Sample Traders', gstin: '27AAAAA0000A1Z5' }), partyKey({ name: 'Sample Traders', gstin: '' }));
});

test('the server re-checks a bill before saving it', () => {
  const base = { invoiceNo: 10, date: '2026-12-18', buyer: { name: 'Sample Traders', address: '', gstin: '', email: '' }, lines: [line(100, 6)], taxKind: 'igst' as const, taxRate: 0.25, roundOff: null, refs: {} };
  const ok = checkBill(base);
  assert.ok(ok.ok);
  assert.equal(ok.bill.totals.total, 602);
  assert.equal(ok.bill.fy, '2026-27');
  assert.equal(checkBill({ ...base, buyer: { ...base.buyer, name: ' ' } }).ok, false);
  assert.equal(checkBill({ ...base, lines: [line(0, 6)] }).ok, false);
  assert.equal(checkBill({ ...base, taxRate: 40 }).ok, false);
  assert.equal(checkBill({ ...base, roundOff: 25 }).ok, false);
  assert.equal(checkBill({ ...base, roundOff: 0.2 }).ok, false, 'the total is always whole rupees');
  assert.equal(checkBill({ ...base, roundOff: -0.2 }).ok, false);
  assert.ok(checkBill({ ...base, roundOff: -1.5 }).ok, '601.50 - 1.50 = 600 is fine');
  assert.equal(checkBill({ ...base, lines: Array.from({ length: 9 }, () => line(1, 1)) }).ok, false);
});

test('PDF file names follow "283- Gold Prince (GST-E)" and can be changed', () => {
  assert.equal(billFileName(283, 'Gold Prince'), '283- Gold Prince (GST-E)');
  assert.equal(shortNameFor('GOLDPRINCE JEWEL INDUSTRY INDIA PVT LTD'), 'Goldprince');
  assert.equal(shortNameFor('SHREE VANDANA ART JEWELLERS'), 'Vandana Art');
  assert.equal(shortNameFor('M/s Sample Traders'), 'Sample Traders');
  assert.equal(fileShortOf('283- Gold Prince (GST-E)'), 'Gold Prince');
  assert.equal(fileShortOf('283- Gold Prince (GST-E).pdf'), 'Gold Prince');
  assert.equal(fileShortOf('Gold Prince October'), '');
  assert.equal(renumberFileName('283- Gold Prince (GST-E)', 284), '284- Gold Prince (GST-E)');
  assert.equal(renumberFileName('Gold Prince bill', 284), 'Gold Prince bill');
  assert.equal(cleanFileName('a/b: c?.pdf'), 'a b c');
  // The customer remembers the name part of a typed file name; a bill without one keeps what they had.
  assert.equal(defaultsFrom({ lines: [line(1, 6)], taxKind: 'igst', taxRate: 0.25, fileName: '283- Gold Prince (GST-E)' }).fileShort, 'Gold Prince');
  assert.equal(defaultsFrom({ lines: [line(1, 6)], taxKind: 'igst', taxRate: 0.25 }, { fileShort: 'Gold Prince' }).fileShort, 'Gold Prince');
  assert.deepEqual(cleanDefaults({ fileShort: ' Gold/Prince ', rate: 6, taxKind: 'x' as never }), { fileShort: 'Gold Prince', rate: 6 });
  const ok = checkBill({ invoiceNo: 283, date: '2026-10-15', buyer: { name: 'Sample', address: '', gstin: '', email: '' }, lines: [line(1, 6)], taxKind: 'igst', taxRate: 0.25, roundOff: null, refs: {}, fileName: '283- Gold Prince (GST-E).pdf' });
  assert.ok(ok.ok);
  assert.equal(ok.bill.fileName, '283- Gold Prince (GST-E)');
});

test('the round-off is fitted to the book\'s printed total', () => {
  // A blank or wrongly typed "Rounded off" cell: the printed ₹31,075 still wins.
  assert.equal(parseBillSheet(sampleSheet({ H20: null }))!.roundOff, 0.01);
  assert.equal(parseBillSheet(sampleSheet({ H20: 0.4 }))!.roundOff, 0.01);
  // 7.125 GM @ 7000 = 49875.00 + IGST 124.69 = 49999.69; the book says ₹50,000, the sheet 0.03.
  assert.equal(fitRoundOff([line(7.125, 7000)], 0.25, 'igst', 0.03, 50000), 0.31);
  // No usable total, or a total a rupee or more away: the sheet's own figure is kept.
  assert.equal(fitRoundOff([line(7.125, 7000)], 0.25, 'igst', 0.03, 0), 0.03);
  assert.equal(fitRoundOff([line(7.125, 7000)], 0.25, 'igst', 0.31, 50002), 0.31);
});

test('goods: emerald brings HSN 71039130, per carat, and never keeps the CZ rate', () => {
  const cz = { description: 'Cubic Zirconia & Synthetic Stones', hsn: '71049900', qty: '100', rate: '6', unit: 'GM', disc: '' };
  assert.deepEqual(withDescription(cz, 'Emerald Cut & Polished', [], null), { description: 'Emerald Cut & Polished', hsn: '71039130', qty: '', rate: '', unit: 'CT', disc: '' });
  // CZ cut in the emerald shape is still CZ.
  assert.equal(goodsOf('Cubic Zirconia Emerald Cut')?.hsn, '71049900');
  assert.equal(withDescription(cz, 'Cubic Zirconia Emerald Cut', [], null).qty, '100');
  // This customer's last emerald rate is used; other customers' and cancelled bills are not.
  const bill = (invoiceNo: number, partyId: number, rate: number, cancelled = false) => ({ invoiceNo, partyId, cancelled, date: '2026-12-01', lines: [{ description: 'EMERALD CUT AND POLISH', hsn: '71039130', qty: 1, rate, unit: 'Ct', disc: 0 }] }) as never;
  const em = withDescription(cz, 'Emerald', [bill(1, 7, 4000), bill(2, 7, 7000), bill(3, 8, 100), bill(4, 7, 50, true)], 7);
  assert.deepEqual([em.rate, em.unit], ['7000', 'Ct']);
  // A code typed by hand survives further typing in the description.
  assert.equal(withDescription({ ...em, hsn: '7103' }, 'Emerald Cut', [], 7).hsn, '7103');
});

test('delivery challans: read from their own Excel file, never mixed with bills', () => {
  const challan = sampleSheet({ A1: 'DELIVERY CHALLAN', D3: 'Challan No. 39', F8: 'APPROVAL', D17: 1613, E17: 300, F17: 'Ct', H19: { formula: '(H17+H18+H19)*0.25%', result: 1209.75 }, H20: 0.25, H21: { formula: 'SUM(H17:H20)', result: 485110 } });
  const asChallans = parseBillBook([challan, sampleSheet()], 'challan');
  assert.deepEqual(asChallans.bills.map((b) => b.invoiceNo), [39]);
  assert.equal(asChallans.bills[0].total, 485110);
  assert.equal(asChallans.bills[0].refs.otherRefs, 'APPROVAL');
  assert.deepEqual(parseBillBook([challan, sampleSheet()]).bills.map((b) => b.invoiceNo), [9]);
});

test('delivery challans: own file name, words and footer', () => {
  assert.equal(billFileName(40, 'Gold Prince', 'Challan'), '40- Gold Prince (Challan)');
  assert.equal(fileShortOf('40- Gold Prince (Challan)'), 'Gold Prince');
  const none = checkBill({ invoiceNo: 0, date: '2026-12-18', buyer: { name: 'S', address: '', gstin: '', email: '' }, lines: [line(1, 6)], taxKind: 'igst', taxRate: 0.25, roundOff: null, refs: {} }, 'challan');
  assert.equal(none.error, 'Type the challan number.');
  const s = challanSellerFrom({ name: 'X', headerLines: 'H', bankLines: 'B', signFor: 'F', declaration: 'this invoice', footerLines: 'Computer Generated Invoice' });
  assert.equal(s.bankLines, 'B');
  assert.match(s.declaration, /delivery challan/);
  assert.match(s.footerLines, /Delivery Challan/);
  assert.equal(docKind('anything'), 'bill');
});

test('new challans open with Goldprince; switching customer drops what came from them', () => {
  const parties = [{ name: 'Sample Traders' }, { name: 'GOLDPRINCE JEWEL INDUSTRY INDIA PVT LTD' }];
  assert.equal(startParty(parties, 'challan'), parties[1]);
  assert.equal(startParty(parties, 'bill'), null);
  assert.equal(startParty([{ name: 'Sample Goldprince Traders' }], 'challan'), null);
  const filled = { otherRefs: 'APPROVAL', dispatchThrough: 'BVC', destination: 'MACHLIPATNAM' };
  assert.deepEqual(refsForNewCustomer({ ...filled, buyerOrderNo: '7' }, filled, { otherRefs: 'APPROVAL' }), { otherRefs: 'APPROVAL', buyerOrderNo: '7' });
});

test('challans start with emerald at HSN 7103; bills still start with CZ', () => {
  const list = goodsFor('challan');
  assert.deepEqual([list[0].description, list[0].hsn, list[0].unit, list[0].rate], ['Emerald Cut & Polished', '7103', 'Ct', '']);
  assert.equal(goodsFor('bill')[0].key, 'cz');
  const cz = { description: 'Cubic Zirconia & Synthetic Stones', hsn: '71049900', qty: '5', rate: '6', unit: 'GM', disc: '' };
  assert.equal(withDescription(cz, 'Emerald', [], null, list).hsn, '7103');
  assert.equal(withDescription(cz, 'Emerald', [], null).hsn, '71039130');
});

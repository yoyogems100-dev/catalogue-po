import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { NextRequest } from 'next/server';
import { mayOpenOrderDoc, orderDocFileName, orderDocUrl, parseOrderDocKind } from '../lib/order-docs';
import { middleware } from '../middleware';

const buyer = { customerId: 7, actorId: 7 };
const order = { customer_id: 7, placed_by_customer_id: null };

test('order PDFs: admin opens any; a buyer only their own order summary', () => {
  const base = { order, actorOrdersForOthers: false };
  assert.equal(mayOpenOrderDoc({ ...base, kind: 'invoice', isAdmin: true, session: null }), true);
  assert.equal(mayOpenOrderDoc({ ...base, kind: 'order', isAdmin: false, session: buyer }), true);
  assert.equal(mayOpenOrderDoc({ ...base, kind: 'invoice', isAdmin: false, session: buyer }), false, 'invoice is admin-only');
  assert.equal(mayOpenOrderDoc({ ...base, kind: 'order', isAdmin: false, session: null }), false);
  assert.equal(mayOpenOrderDoc({ ...base, kind: 'order', isAdmin: false, session: { customerId: 8, actorId: 8 } }), false, 'another buyer');
  assert.equal(mayOpenOrderDoc({ ...base, order: { customer_id: null }, kind: 'order', isAdmin: false, session: buyer }), false, 'guest order');
});

test('order PDFs: someone ordering for others can open what they placed or are allowed to', () => {
  const other = { customer_id: 9, placed_by_customer_id: 7 };
  assert.equal(mayOpenOrderDoc({ kind: 'order', isAdmin: false, session: buyer, order: other, actorOrdersForOthers: false }), true);
  assert.equal(mayOpenOrderDoc({ kind: 'order', isAdmin: false, session: buyer, order: { customer_id: 9 }, actorOrdersForOthers: false }), false);
  assert.equal(mayOpenOrderDoc({ kind: 'order', isAdmin: false, session: buyer, order: { customer_id: 9 }, actorOrdersForOthers: true }), true);
});

test('order PDFs: links point at the signed-in route, never public storage', () => {
  const url = orderDocUrl(12, 'order', 5);
  assert.equal(url, 'https://www.yoyogems.co.in/po/account/orders/12/pdf?kind=order&v=5');
  assert.doesNotMatch(url, /supabase|storage|order-pdfs/);
  assert.equal(orderDocFileName(3, 'invoice'), 'invoice-3.pdf');
  assert.equal(parseOrderDocKind(null), 'order');
  assert.equal(parseOrderDocKind('invoice'), 'invoice');
  assert.equal(parseOrderDocKind('../x'), null);
  const generator = readFileSync(new URL('../lib/pdf/generate-order-pdf.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(generator, /order-pdfs\/|PHOTOS_BUCKET|getPublicUrl|object\/public/);
});

test('order PDFs: a signed-out visitor is sent to sign in, then back to the PDF', async () => {
  const saved = process.env.ADMIN_SESSION_SECRET;
  process.env.ADMIN_SESSION_SECRET = 'test-only-secret-not-used-by-any-deployment';
  try {
    const res = await middleware(new NextRequest('https://www.yoyogems.co.in/po/account/orders/12/pdf?kind=order'));
    assert.equal(res.status, 307);
    const to = new URL(res.headers.get('location')!);
    assert.equal(to.pathname, '/po/account/login');
    assert.equal(to.searchParams.get('next'), '/po/account/orders/12/pdf?kind=order');
  } finally {
    if (saved === undefined) delete process.env.ADMIN_SESSION_SECRET; else process.env.ADMIN_SESSION_SECRET = saved;
  }
});

test('supplier prices: the catalogue price reader never uses the public key', () => {
  const src = readFileSync(new URL('../lib/pricing.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /supabasePublic|supabase-public/);
  assert.doesNotMatch(src, /price_rmb/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { searchOrders, type SearchLine, type SearchOrder } from '../lib/order-search';

const orders: SearchOrder[] = [
  { id: 5, texts: ['Discovery Gems', 'Jaipur'], phone: '919929212345' },
  { id: 12, texts: ['Asha Beads', 'Mumbai'], phone: '9812300000' },
  { id: 30, texts: ['Kiran'], phone: null }
];
const line = (orderId: number, texts: string[], size: string, quantity: number): SearchLine => ({ orderId, texts, size, quantity, label: [...texts, size].join(' · ') });
const lines = [
  line(5, ['Ruby', 'Oval', 'Ruby 5#', 'TSP'], '6x8', 2000),
  line(5, ['Nano', 'Round', 'Green 374'], '2.50', 500),
  line(12, ['G-Series Crushed Ice', 'Round', 'Monalisa Pink', 'GJ Supplier'], '5.0', 1000),
  line(30, ['Moissanite', 'Pear', 'White (DEF)'], '0.7-1.5', 50)
];
const ids = (q: string) => [...searchOrders(q, orders, lines).keys()];

test('finds orders by what is on their lines', () => {
  assert.deepEqual(ids('moissanite'), [30]);
  assert.deepEqual(ids('round'), [5, 12]);
  assert.deepEqual(ids('monalisa pink'), [12]);
  assert.deepEqual(ids('tsp'), [5]);
  assert.deepEqual(ids('g-series'), [12]);
  assert.deepEqual(ids('gj supplier'), [12]);
});

test('sizes match however they are written, and only that size', () => {
  for (const q of ['6x8', '6 x 8', '8x6', '6*8', '6x8mm', '6x8 mm']) assert.deepEqual(ids(q), [5], q);
  for (const q of ['2.5', '2.5mm', '2.50 mm']) assert.deepEqual(ids(q), [5], q);
  assert.deepEqual(ids('5mm'), [12]);
  assert.deepEqual(ids('0.7-1.5'), [30]);
  assert.deepEqual(ids('6x80'), []);
});

test('a number is an order, a size, a quantity or a colour number', () => {
  assert.deepEqual(ids('5'), [5, 12]);
  assert.deepEqual(ids('#12'), [12]);
  assert.deepEqual(ids('374'), [5]);
  assert.deepEqual(ids('2,000'), [5]);
  assert.deepEqual(ids('1000 pcs'), [12]);
});

test('buyer, place and phone still work', () => {
  assert.deepEqual(ids('discovery'), [5]);
  assert.deepEqual(ids('mumbai'), [12]);
  assert.deepEqual(ids('99292 12345'), [5]);
  assert.deepEqual(ids('+91 98123 00000'), [12]);
  assert.deepEqual(ids('929212'), [5]);
});

test('all words must sit on one line, with the buyer mixed in', () => {
  assert.deepEqual(ids('discovery ruby oval 6x8'), [5]);
  assert.deepEqual(ids('ruby round'), []);
  assert.deepEqual(ids('asha ruby'), []);
});

test('reports the matching lines, none when the order itself matched', () => {
  assert.deepEqual(searchOrders('nano', orders, lines).get(5), ['Nano · Round · Green 374 · 2.50']);
  assert.deepEqual(searchOrders('discovery', orders, lines).get(5), []);
});

test('typos count only when nothing matches as typed', () => {
  assert.deepEqual(ids('monalsa'), [12]);
  assert.deepEqual(ids('moisanite'), [30]);
  assert.deepEqual(ids('zzz'), []);
  assert.deepEqual(ids('-'), []);
});

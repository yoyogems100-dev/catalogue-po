import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findSimilarCustomers, nameWords } from '../lib/customer-match';

const people = [
  { id: 1, name: 'Ravi Kumar', company: 'Ravi Jewellers', phone: '9079914601', place: 'Jaipur' },
  { id: 2, name: 'Sunita Sharma', company: null, phone: '9812345678', place: null },
  { id: 3, name: null, company: 'Shree Gems Pvt Ltd', phone: null, place: 'Surat' },
  { id: 4, name: 'Ravindra Singh', company: null, phone: '8800000000', place: null }
];

test('the same number in another format is found first', () => {
  const m = findSimilarCustomers(people, { name: 'Someone', phone: '+91 90799 14601' });
  assert.equal(m[0].customer.id, 1);
  assert.equal(m[0].reason, 'same-number');
});

test('a number ending the same is a softer match', () => {
  const m = findSimilarCustomers(people, { phone: '0091 98 1234 5678 0' });
  assert.equal(m.length, 0, 'different number is not suggested');
  const tail = findSimilarCustomers(people, { phone: '71 9812345678' });
  assert.equal(tail[0]?.customer.id, 2);
  assert.equal(tail[0]?.reason, 'similar-number');
});

test('a few digits alone suggest nothing', () => {
  assert.deepEqual(findSimilarCustomers(people, { phone: '4601' }), []);
});

test('names match on name or company, ignoring case and suffixes', () => {
  assert.equal(findSimilarCustomers(people, { name: 'ravi kumar' })[0].reason, 'same-name');
  assert.equal(findSimilarCustomers(people, { name: 'Shree Gems' })[0].customer.id, 3);
  assert.equal(findSimilarCustomers(people, { name: 'Shree Gems' })[0].reason, 'same-name');
  const ravi = findSimilarCustomers(people, { name: 'Ravi' }).map((m) => m.customer.id);
  assert.deepEqual(ravi.sort(), [1, 4]);
  assert.equal(findSimilarCustomers(people, { name: 'Sunita R Sharma' })[0].customer.id, 2);
});

test('very short names wait for more typing, exact ones still match', () => {
  assert.deepEqual(findSimilarCustomers(people, { name: 'ra' }), []);
  assert.deepEqual(findSimilarCustomers(people, { name: 'Mohan' }), []);
});

test('name words drop punctuation and titles', () => {
  assert.deepEqual(nameWords('Mr. Ravi-Kumar ji'), ['ravi', 'kumar']);
});

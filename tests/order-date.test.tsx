import { test } from 'node:test';
import assert from 'node:assert/strict';
import { orderDateTimestamp, todayInIndia } from '../lib/order-date';

const now = new Date('2026-12-07T20:00:00Z'); // 8 Dec, 1:30 am in India

test('today in India rolls over at Indian midnight', () => {
  assert.equal(todayInIndia(now), '2026-12-08');
});

test('today or no date keeps the real time; a past day is stored at noon India time', () => {
  assert.deepEqual(orderDateTimestamp('', now), { at: null });
  assert.deepEqual(orderDateTimestamp(null, now), { at: null });
  assert.deepEqual(orderDateTimestamp('2026-12-08', now), { at: null });
  assert.deepEqual(orderDateTimestamp('2026-11-20', now), { at: '2026-11-20T12:00:00+05:30' });
});

test('future, unreal or badly typed dates are refused', () => {
  for (const bad of ['2026-12-09', '2026-02-30', '20-11-2026', 'yesterday', 5, '2019-12-31']) {
    assert.ok('error' in orderDateTimestamp(bad, now), String(bad));
  }
});

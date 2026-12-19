import test from 'node:test';
import assert from 'node:assert/strict';
import { isLineStatus, lineStatusOf, sentAfterStatus, statusAfterSent } from '../lib/line-fulfilment';

test('line status reads safely before and after the migration', () => {
  assert.equal(lineStatusOf({}), null);
  assert.equal(lineStatusOf({ line_status: 'dispatched' }), 'dispatched');
  assert.equal(lineStatusOf({ line_status: 'junk' }), 'placed');
  assert.equal(isLineStatus('sent'), true);
  assert.equal(isLineStatus('delivered'), false);
});

test('status and sent amount stay in step', () => {
  assert.equal(statusAfterSent('placed', 100, 100), 'sent');
  assert.equal(statusAfterSent('dispatched', 40, 100), 'dispatched');
  assert.equal(statusAfterSent('sent', 0, 100), 'dispatched');
  assert.equal(statusAfterSent('placed', 0, 0), 'placed');
  assert.equal(sentAfterStatus('sent', 10, 100), 100);
  assert.equal(sentAfterStatus('dispatched', 10, 100), 10);
  assert.equal(sentAfterStatus('placed', 100, 100), 0);
  assert.equal(sentAfterStatus('dispatched', 100, 100), 0);
});

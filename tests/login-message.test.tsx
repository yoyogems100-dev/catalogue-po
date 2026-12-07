import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loginMessage, PO_LOGIN_URL } from '../lib/login-message';

test('login message greets by name and carries the page, number and PIN', () => {
  const text = loginMessage({ name: ' Vinayak ', phone: '9079914601', pin: '482913' });
  assert.ok(text.startsWith('Hi Vinayak ji,'));
  assert.ok(text.includes(PO_LOGIN_URL));
  assert.ok(text.includes('Login number: 9079914601'));
  assert.ok(text.includes('PIN: 482913'));
  assert.ok(/past orders/.test(text));
});

test('login message without a name says plain Hi', () => {
  assert.ok(loginMessage({ name: null, phone: '1', pin: null }).startsWith('Hi,\n'));
});

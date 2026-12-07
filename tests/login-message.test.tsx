import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loginMessage, PO_LOGIN_URL, DEFAULT_LOGIN_MESSAGE } from '../lib/login-message';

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

test('a saved template fills its placeholders', () => {
  const text = loginMessage({ name: 'Vinayak', phone: '9079914601', pin: '1234' }, 'Namaste {name} ji\nLink {link}\nNo {login} / PIN {pin}');
  assert.equal(text, `Namaste Vinayak ji\nLink ${PO_LOGIN_URL}\nNo 9079914601 / PIN 1234`);
});

test('[optional] text and empty lines drop out; blank template uses the default', () => {
  assert.ok(loginMessage({ name: '', phone: '1', pin: '9' }, 'Hi[ {name} ji],\nPIN: {pin}').startsWith('Hi,\nPIN: 9'));
  assert.equal(loginMessage({ name: 'A', phone: '1', pin: null }, 'Hello\nPIN: {pin}'), 'Hello');
  assert.equal(loginMessage({ name: 'A', phone: '1', pin: '2' }, '   '), loginMessage({ name: 'A', phone: '1', pin: '2' }, DEFAULT_LOGIN_MESSAGE));
});

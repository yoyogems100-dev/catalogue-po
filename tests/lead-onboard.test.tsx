import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanReply, DEFAULT_WELCOME, welcomeText } from '../lib/site/leads';

const lead = { name: 'Ravi Kumar', business_city: 'Ravi Gems, Surat', category_names: ['Moissanite'] };
const login = { loginLink: 'https://www.yoyogems.co.in/po/account/login', phone: '9876543210', pin: '0427' };

test('the welcome message greets them and carries the catalogue, login number and PIN', () => {
  const text = welcomeText(DEFAULT_WELCOME, lead, 'https://example.com/cat.pdf', login);
  assert.ok(text.startsWith('Hi Ravi, greetings from YOYO GEMS!'));
  assert.ok(text.includes('catalogue you requested: https://example.com/cat.pdf'));
  assert.ok(text.includes(login.loginLink));
  assert.ok(text.includes('Login number: 9876543210'));
  assert.ok(text.includes('PIN: 0427'));
  assert.ok(!/\{\w+\}/.test(text));
});

test('without a catalogue link that line is left out; a PIN that cannot be shown stays visible as {pin}', () => {
  const text = welcomeText(DEFAULT_WELCOME, lead, '', { ...login, pin: null });
  assert.ok(!text.includes('catalogue you requested'));
  assert.ok(text.includes('PIN: {pin}'));
});

test('the saved welcome message must keep {pin}; an empty one falls back to the default', () => {
  assert.deepEqual(cleanReply({ message: 'Hi', welcome_message: 'Hi {name}' }), { error: 'The welcome message needs {pin} so the buyer gets their PIN.' });
  const ok = cleanReply({ message: 'Hi', welcome_message: '' });
  assert.ok('value' in ok && ok.value.welcome_message === DEFAULT_WELCOME);
});

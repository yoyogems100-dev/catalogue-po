import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import { NextRequest } from 'next/server';
import { signAdminToken, verifyAdminToken } from '../lib/auth';
import { signCustomerToken } from '../lib/customer-auth';
import { adminValueValid, parseCustomerValue, survivesSignOut } from '../lib/session-token';
import { middleware } from '../middleware';

const SECRET = 'test-only-secret-not-used-by-any-deployment';
const DAY = 86_400;
const now = 1_800_000_000;

async function withEnv(env: Record<string, string | undefined>, fn: () => Promise<void> | void) {
  const saved: Record<string, string | undefined> = {};
  for (const k of Object.keys(env)) { saved[k] = process.env[k]; if (env[k] === undefined) delete process.env[k]; else process.env[k] = env[k]; }
  try { await fn(); } finally {
    for (const k of Object.keys(saved)) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
  }
}

const hmac = (value: string, secret: string) => `${value}.${crypto.createHmac('sha256', secret).update(value).digest('hex')}`;
const req = (path: string, cookie: string) => new NextRequest(`http://localhost${path}`, { headers: { cookie } });

test('session tokens: admin expires after 14 days, customer after 180', () => {
  assert.equal(adminValueValid(`a${now}`, now), true);
  assert.equal(adminValueValid(`a${now - 13 * DAY}`, now), true);
  assert.equal(adminValueValid(`a${now - 15 * DAY}`, now), false);
  assert.equal(adminValueValid(`a${now + 3600}`, now), false, 'issued in the future');
  assert.equal(adminValueValid('ok', now), false, 'the old never-expiring admin token');
  assert.deepEqual(parseCustomerValue(`12-${now - 100 * DAY}`, now), { customerId: 12, issued: now - 100 * DAY });
  assert.equal(parseCustomerValue(`12-${now - 181 * DAY}`, now), null);
  assert.deepEqual(parseCustomerValue('12', now), { customerId: 12, issued: 0 }, 'old app tokens still parse');
  assert.equal(parseCustomerValue('0', now), null);
  assert.equal(parseCustomerValue('12-abc', now), null);
});

test('session tokens: "sign out everywhere" ends older sessions, including old-format ones', () => {
  const at = new Date(now * 1000).toISOString();
  assert.equal(survivesSignOut(now - 10, at), false);
  assert.equal(survivesSignOut(now, at), true, 'a session issued in the same second (the person who changed it)');
  assert.equal(survivesSignOut(0, at), false, 'old-format token');
  assert.equal(survivesSignOut(0, null), true);
});

test('admin login: token tied to the password, old "ok" cookie rejected, changing the password signs out', async () => {
  await withEnv({ ADMIN_SESSION_SECRET: SECRET, ADMIN_PASSWORD: 'first-password' }, async () => {
    const token = signAdminToken();
    assert.equal(verifyAdminToken(token), true);
    assert.equal((await middleware(req('/admin', `yoyo_admin_session=${token}`))).status, 200);
    const oldStyle = hmac('ok', SECRET);
    assert.equal(verifyAdminToken(oldStyle), false);
    assert.equal((await middleware(req('/admin', `yoyo_admin_session=${oldStyle}`))).status, 307);
    process.env.ADMIN_PASSWORD = 'second-password';
    assert.equal(verifyAdminToken(token), false);
    assert.equal((await middleware(req('/admin', `yoyo_admin_session=${token}`))).status, 307);
  });
  await withEnv({ ADMIN_SESSION_SECRET: SECRET, ADMIN_PASSWORD: undefined }, () => {
    assert.throws(() => signAdminToken());
  });
});

test('customer login: new tokens carry a date; old tokens still pass the gate; expired ones do not', async () => {
  await withEnv({ ADMIN_SESSION_SECRET: SECRET, CUSTOMER_SESSION_SECRET: undefined }, async () => {
    const token = signCustomerToken(42);
    assert.match(token.split('.')[0], /^42-\d{10}$/);
    assert.equal((await middleware(req('/po/account/orders', `yoyo_customer_session=${token}`))).status, 200);
    const secret = `customer:${SECRET}`;
    assert.equal((await middleware(req('/po/account/orders', `yoyo_customer_session=${hmac('42', secret)}`))).status, 200);
    const expired = hmac(`42-${Math.floor(Date.now() / 1000) - 200 * DAY}`, secret);
    assert.equal((await middleware(req('/po/account/orders', `yoyo_customer_session=${expired}`))).status, 307);
    const forged = `42-${Math.floor(Date.now() / 1000)}.${'0'.repeat(64)}`;
    assert.equal((await middleware(req('/po/account/orders', `yoyo_customer_session=${forged}`))).status, 307);
  });
});

test('guessing limits are wired into admin login and WhatsApp-code checks', () => {
  const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
  assert.match(read('app/api/admin-login/route.ts'), /adminTooManyFailures[\s\S]*recordAdminFailure/);
  assert.match(read('app/api/admin-login/route.ts'), /timingSafeEqual/);
  for (const p of ['app/api/account/otp/verify/route.ts', 'app/api/account/password/reset/route.ts']) {
    assert.match(read(p), /tooManyFailures[\s\S]*recordFailure/, p);
  }
  assert.match(read('lib/customer-credentials.ts'), /signOutEverywhere\(customerId\)/);
});

test('security headers are set on every page', () => {
  const config = readFileSync(new URL('../next.config.js', import.meta.url), 'utf8');
  for (const h of ['X-Frame-Options', "frame-ancestors 'self'", 'X-Content-Type-Options', 'Referrer-Policy', 'Permissions-Policy']) assert.ok(config.includes(h), h);
});

import { cookies } from 'next/headers';
import crypto from 'crypto';
import { adminCookieSecret } from './session-secret';
import { ADMIN_SESSION_DAYS, adminTokenValue, adminValueValid } from './session-token';

const COOKIE_NAME = 'yoyo_admin_session';

function sign(value: string) {
  const secret = adminCookieSecret();
  if (!secret) throw new Error('Admin session signing is not configured');
  const hmac = crypto.createHmac('sha256', secret).update(value).digest('hex');
  return `${value}.${hmac}`;
}

// "a<issued>.<hmac>": expires after ADMIN_SESSION_DAYS, and changing the admin
// password ends every session (the password is part of the signing key).
export function verifyAdminToken(signed: string) {
  const [value, hmac] = signed.split('.');
  if (!adminCookieSecret() || signed.split('.').length !== 2 || !adminValueValid(value || '') || !/^[a-f0-9]{64}$/.test(hmac || '')) return false;
  const expected = sign(value);
  return expected.length === signed.length && crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signed));
}

export async function isAdminAuthed(): Promise<boolean> {
  const cookie = (await cookies()).get(COOKIE_NAME);
  if (!cookie) return false;
  return verifyAdminToken(cookie.value);
}

export function adminCookieName() {
  return COOKIE_NAME;
}

export function signAdminToken() {
  return sign(adminTokenValue());
}

export const ADMIN_COOKIE_MAX_AGE = ADMIN_SESSION_DAYS * 24 * 60 * 60;

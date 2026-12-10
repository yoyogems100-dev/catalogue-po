import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { ADMIN_COOKIE_MAX_AGE, adminCookieName, signAdminToken } from '@/lib/auth';
import { adminTooManyFailures, recordAdminFailure, visitorHash } from '@/lib/customer-session';

/** Constant-time: compares fixed-length digests so the time taken says nothing about the password. */
function samePassword(given: string, expected: string) {
  const a = crypto.createHash('sha256').update(given).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

export async function POST(req: NextRequest) {
  const { password } = await req.json().catch(() => ({}));

  if (!process.env.ADMIN_PASSWORD || !process.env.ADMIN_SESSION_SECRET) {
    return NextResponse.json({ error: 'Admin login is not configured' }, { status: 503 });
  }

  // At most 10 wrong passwords per visitor in 15 minutes.
  const ipHash = visitorHash(req);
  if (await adminTooManyFailures(ipHash)) {
    return NextResponse.json({ error: 'Too many tries. Wait 15 minutes and try again.' }, { status: 429 });
  }
  if (typeof password !== 'string' || password.length > 200 || !samePassword(password, process.env.ADMIN_PASSWORD)) {
    await recordAdminFailure(ipHash);
    await new Promise((r) => setTimeout(r, 700)); // slow down guessing
    return NextResponse.json({ error: 'Incorrect password' }, { status: 401 });
  }

  const res = NextResponse.json({ ok: true });
  res.cookies.set(adminCookieName(), signAdminToken(), {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: ADMIN_COOKIE_MAX_AGE
  });
  return res;
}

import { NextRequest, NextResponse } from 'next/server';
import { adminCookieSecret, sessionSecret } from './lib/session-secret';
import { adminValueValid, parseCustomerValue } from './lib/session-token';

const ADMIN_COOKIE_NAME = 'yoyo_admin_session';
const CUSTOMER_COOKIE_NAME = 'yoyo_customer_session';

// Edge Runtime (where middleware runs) doesn't support Node's `crypto` module --
// this uses the Web Crypto API instead, which works in both Edge and Node,
// and produces the same hex HMAC-SHA256 output as the Node version in lib/auth.ts
// and lib/customer-auth.ts.
async function hmac(value: string, secret: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(value));
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

// crypto.timingSafeEqual (used for this same comparison in lib/auth.ts and
// lib/customer-auth.ts) needs Node's `crypto` module, which isn't available
// on the Edge runtime middleware runs on -- this is the Web-Crypto-compatible
// equivalent: both inputs are already validated to be 64 lowercase-hex chars,
// so a fixed-length XOR accumulator is a safe constant-time comparison.
export function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function verify(signed: string, secret: string | undefined, kind: 'admin' | 'customer') {
  if (!secret) return false;
  const [value, mac] = signed.split('.');
  if (!value || !/^[a-f0-9]{64}$/.test(mac || '') || signed.split('.').length !== 2) return false;
  // Format and expiry (lib/session-token.ts). Whether a customer was since
  // deleted or signed out everywhere needs the database, so the server checks
  // that (lib/customer-auth.ts), not this edge gate.
  if (kind === 'admin' ? !adminValueValid(value) : !parseCustomerValue(value)) return false;
  const expected = await hmac(value, secret);
  return timingSafeEqualHex(expected, mac);
}

async function isAdmin(req: NextRequest) {
  const cookie = req.cookies.get(ADMIN_COOKIE_NAME);
  return cookie ? await verify(cookie.value, adminCookieSecret(), 'admin') : false;
}

// The web uses a cookie; the mobile app sends the same signed token from
// signCustomerToken() as `Authorization: Bearer <token>` (it has no cookie
// jar), so both have to count as signed in or gating the site logs the app out.
async function isCustomer(req: NextRequest) {
  const secret = sessionSecret('customer');
  const cookie = req.cookies.get(CUSTOMER_COOKIE_NAME);
  if (cookie && (await verify(cookie.value, secret, 'customer'))) return true;

  const authHeader = req.headers.get('authorization');
  if (authHeader?.startsWith('Bearer ')) return await verify(authHeader.slice(7).trim(), secret, 'customer');

  return false;
}

// The catalogue is private: a visitor who is not signed in sees the sign-in
// page and nothing else. Only the doors themselves stay open -- the two sign-in
// screens and the endpoints that issue a session. Everything under /po, /admin
// and /api that is not listed here is gated, so a route added there later is
// private by default rather than public by omission.
const PUBLIC_PATHS = new Set([
  '/', // the public website's home page; the catalogue itself lives under /po
  '/login', // admin sign-in
  '/sitemap.xml', // search engines (robots.txt and share images are excluded by the matcher / /api/site/)
  '/po/account/login', // customer sign-in, and the catalogue's front door
  '/api/admin-login',
  '/api/admin-logout',
  '/api/tally-sync', // the Tally sync program: no cookie, the route checks its sync key on every call
  '/api/agent/whatsapp', // WhatsApp's calls for the order agent: no cookie, the route checks Meta's signature on every call
  '/api/account/otp/request',
  '/api/account/otp/verify',
  '/api/account/password/login',
  '/api/account/password/reset',
  '/api/account/access-request', // Sign up: a signed-out visitor asks for a PIN
  '/api/account/email/request',
  '/api/account/email/verify',
  '/api/account/logout',
  '/api/account/me', // the sign-in screen reads its own session state
  '/robots.txt',
  '/sitemap.xml',
  '/manifest.json'
]);

// The public marketing website. Everything under these is open to anyone --
// it shows no prices and no catalogue beyond what the owner publishes there.
// Listed explicitly (not "everything outside /po") so a route added later is
// still private unless someone decides otherwise.
const PUBLIC_SITE_PREFIXES = ['/products', '/accessories', '/charts', '/about', '/quality', '/how-to-order', '/request-catalogue', '/faq', '/contact', '/privacy', '/api/site/'];

// Where the private app lives. Any other address belongs to the public website:
// it is either one of its pages or a mistyped/old link, which should get the
// site's "page not found" (a real 404) rather than a trade sign-in screen.
const PRIVATE_PREFIXES = ['/po', '/admin', '/api'];

// The catalogue's old addresses (/category, /cart, /browse, /account) are
// forwarded to /po by redirects() in next.config.js, before this runs.

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (PUBLIC_PATHS.has(pathname)) return NextResponse.next();
  if (PUBLIC_SITE_PREFIXES.some((p) => pathname === p || pathname.startsWith(p.endsWith('/') ? p : `${p}/`))) return NextResponse.next();
  if (!PRIVATE_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return NextResponse.next();

  if (pathname.startsWith('/admin')) {
    if (await isAdmin(req)) return NextResponse.next();
    const url = req.nextUrl.clone();
    url.pathname = '/login';
    return NextResponse.redirect(url);
  }

  // Admin counts as signed in everywhere else too. Without this, the admin
  // workspace would break the moment it called one of the shared /api/* routes
  // that live outside /api/admin -- an admin holds an admin cookie, not a
  // customer one.
  if ((await isCustomer(req)) || (await isAdmin(req))) return NextResponse.next();

  // An API caller wants an answer, not a login page: a 307 to HTML would show
  // up at the fetch() call site as a confusing parse error.
  if (pathname.startsWith('/api/')) {
    return NextResponse.json({ error: 'Sign in to continue' }, { status: 401 });
  }

  // Send them back where they were headed once they are in, so a shared link
  // to a category still lands on that category after sign-in.
  const url = req.nextUrl.clone();
  url.pathname = '/po/account/login';
  url.search = '';
  const next = `${pathname}${req.nextUrl.search}`;
  if (next !== '/po') url.searchParams.set('next', next);
  return NextResponse.redirect(url);
}

export const config = {
  // Only the private app: the catalogue, admin and the API. The public website
  // and static files never need a sign-in check, so they don't pay for one.
  // /api/site/* is the public website's own API (share images) and is skipped
  // too. The checks above still list the public pages so a page moved under
  // these prefixes later stays private unless it is added there.
  matcher: ['/po/:path*', '/admin/:path*', '/api/((?!site/).*)']
};

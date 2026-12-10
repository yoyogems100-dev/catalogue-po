import { cookies, headers } from 'next/headers';
import crypto from 'crypto';
import { sessionSecret } from './session-secret';
import { customerTokenValue, parseCustomerValue, survivesSignOut } from './session-token';

const COOKIE_NAME = 'yoyo_customer_session';
// "Ordering for": a customer allowed to order for others (customers.
// can_order_for_others) has switched to another buyer. Holds "actor:buyer",
// signed, and only counts alongside the actor's own session cookie.
const ACTING_COOKIE_NAME = 'yoyo_acting_as';
export const ACTING_HOURS = 12;

function sign(value: string) {
  const secret = sessionSecret('customer');
  if (!secret) throw new Error('Customer session signing is not configured');
  const hmac = crypto.createHmac('sha256', secret).update(value).digest('hex');
  return `${value}.${hmac}`;
}

// "<id>-<issued>.<hmac>" (or the older "<id>.<hmac>"): see lib/session-token.ts.
function verify(signed: string): { customerId: number; issued: number } | null {
  const [value, hmac] = signed.split('.');
  if (!sessionSecret('customer') || signed.split('.').length !== 2 || !/^[a-f0-9]{64}$/.test(hmac || '')) return null;
  const parsed = parseCustomerValue(value || '');
  if (!parsed) return null;
  const expected = sign(value);
  return expected.length === signed.length && crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signed)) ? parsed : null;
}

/** "actor:buyer" from a switch cookie, or null if it is not one we signed. */
export function parseActingToken(signed: string): { actorId: number; buyerId: number } | null {
  const [value, hmac] = signed.split('.');
  const m = /^([1-9]\d{0,15}):([1-9]\d{0,15})$/.exec(value || '');
  if (!m || !sessionSecret('customer') || !/^[a-f0-9]{64}$/.test(hmac || '')) return null;
  const expected = sign(value);
  if (expected.length !== signed.length || !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signed))) return null;
  return { actorId: Number(m[1]), buyerId: Number(m[2]) };
}

export function actingCookieName() {
  return ACTING_COOKIE_NAME;
}

export function signActingToken(actorId: number, buyerId: number) {
  return sign(`${actorId}:${buyerId}`);
}

export function customerCookieName() {
  return COOKIE_NAME;
}

export function signCustomerToken(customerId: number) {
  return sign(customerTokenValue(customerId));
}

// Returns the logged-in customer's id, or null if there's no valid session.
// Server-side (API routes, server components) only -- middleware.ts has its
// own Web-Crypto-based check since Edge Runtime can't use Node's `crypto`.
//
// Checks the cookie first (web), then falls back to an `Authorization: Bearer
// <token>` header (the mobile app, which stores the same signed value from
// signCustomerToken() in expo-secure-store instead of a cookie -- same HMAC
// token format either way, just delivered differently).
async function signedInToken(): Promise<{ customerId: number; issued: number } | null> {
  const cookie = (await cookies()).get(COOKIE_NAME);
  if (cookie) {
    const parsed = verify(cookie.value);
    if (parsed) return parsed;
  }

  const authHeader = (await headers()).get('authorization');
  if (authHeader?.startsWith('Bearer ')) {
    const parsed = verify(authHeader.slice(7).trim());
    if (parsed) return parsed;
  }

  return null;
}

type AccountRow = { deleted_at: string | null; sessions_valid_after?: string | null; can_order_for_others?: boolean | null };

/** The signed-in customer's row, or null when it is gone. */
async function accountRow(customerId: number): Promise<AccountRow | null> {
  // Loaded here, not at the top: the token helpers above must work without a database.
  const { supabaseAdmin } = await import('./supabase-admin');
  const { data, error } = await supabaseAdmin.from('customers')
    .select('deleted_at, sessions_valid_after, can_order_for_others').eq('id', customerId).maybeSingle();
  if (!error) return (data as AccountRow | null) ?? null;
  // Before migration 20261211090000 the column is missing: check without it
  // rather than sign everyone out.
  const fallback = await supabaseAdmin.from('customers').select('deleted_at, can_order_for_others').eq('id', customerId).maybeSingle();
  if (fallback.error) throw new Error(fallback.error.message);
  return (fallback.data as AccountRow | null) ?? null;
}

/** The customer behind a valid, current session: not deleted, not signed out everywhere since. */
async function signedInCustomer(): Promise<{ customerId: number; row: AccountRow } | null> {
  const token = await signedInToken();
  if (!token) return null;
  const row = await accountRow(token.customerId);
  if (!row || row.deleted_at || !survivesSignOut(token.issued, row.sessions_valid_after)) return null;
  return { customerId: token.customerId, row };
}

/**
 * Who is signed in (`actorId`) and whose account they are using
 * (`customerId`). They differ only while a customer allowed to order for
 * others has switched to a buyer; the switch is only honoured alongside that
 * same person's own session, so a copied switch cookie is useless on its own.
 */
export async function getCustomerSession(): Promise<{ customerId: number; actorId: number } | null> {
  const signedIn = await signedInCustomer();
  if (!signedIn) return null;
  const own = signedIn.customerId;
  const acting = (await cookies()).get(ACTING_COOKIE_NAME);
  const switched = acting ? parseActingToken(acting.value) : null;
  if (switched && switched.actorId === own && switched.buyerId !== own && signedIn.row.can_order_for_others === true) {
    return { customerId: switched.buyerId, actorId: own };
  }
  return { customerId: own, actorId: own };
}

/**
 * Sign a customer out on every device: sessions issued before now stop
 * working. Used when their PIN changes. (A new session issued in the same
 * second still counts, so the person who changed it stays signed in.)
 */
export async function signOutEverywhere(customerId: number) {
  const { supabaseAdmin } = await import('./supabase-admin');
  const at = new Date(Math.floor(Date.now() / 1000) * 1000).toISOString();
  const { error } = await supabaseAdmin.from('customers').update({ sessions_valid_after: at }).eq('id', customerId);
  // Before the migration the column is missing; nothing to revoke against yet.
  if (error && !/sessions_valid_after/.test(error.message)) throw new Error(error.message);
}

/** Whether this customer may switch to other buyers (set on the admin customer page). */
export async function canOrderForOthers(customerId: number): Promise<boolean> {
  // Loaded here, not at the top: the token helpers above must work without a database.
  const { supabaseAdmin } = await import('./supabase-admin');
  const { data } = await supabaseAdmin.from('customers').select('can_order_for_others').eq('id', customerId).is('deleted_at', null).maybeSingle();
  return (data as any)?.can_order_for_others === true;
}

/** The customer whose account is in use -- the buyer, while ordering for someone else. */
export async function getCustomerId(): Promise<number | null> {
  return (await getCustomerSession())?.customerId ?? null;
}

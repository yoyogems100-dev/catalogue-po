// The signed part of the admin and customer session tokens, shared by the
// edge middleware (Web Crypto) and the server (Node crypto). Pure: no crypto,
// no database -- only the format and the expiry rules, so both sides agree.
//
// Admin:    "a<issued>"          issued = Unix seconds; valid ADMIN_SESSION_DAYS.
// Customer: "<id>-<issued>"      valid CUSTOMER_SESSION_DAYS; the server also
//                                checks the customer still exists and was not
//                                signed out everywhere since <issued>.
//           "<id>"               the old format, from before tokens carried a
//                                date. Still accepted (the app stores tokens),
//                                but it counts as issued at 0, so any
//                                "sign out everywhere" (a PIN change, a deleted
//                                customer) ends it.

export const ADMIN_SESSION_DAYS = 14;
export const CUSTOMER_SESSION_DAYS = 180;
const DAY = 86_400;
const CLOCK_SKEW = 300; // a token "issued" a little in the future is fine

export const nowSeconds = () => Math.floor(Date.now() / 1000);

function fresh(issued: number, days: number, now: number) {
  return issued <= now + CLOCK_SKEW && now - issued <= days * DAY;
}

export function adminTokenValue(now: number = nowSeconds()) {
  return `a${now}`;
}

/** Whether an admin token's value is well-formed and not expired. */
export function adminValueValid(value: string, now: number = nowSeconds()) {
  const m = /^a(\d{10})$/.exec(value);
  return !!m && fresh(Number(m[1]), ADMIN_SESSION_DAYS, now);
}

export function customerTokenValue(customerId: number, now: number = nowSeconds()) {
  return `${customerId}-${now}`;
}

/** { customerId, issued } for a well-formed, unexpired customer value; issued is 0 for the old format. */
export function parseCustomerValue(value: string, now: number = nowSeconds()): { customerId: number; issued: number } | null {
  const m = /^([1-9]\d{0,15})(?:-(\d{10}))?$/.exec(value || '');
  if (!m) return null;
  const customerId = Number(m[1]);
  if (!Number.isSafeInteger(customerId)) return null;
  if (m[2] === undefined) return { customerId, issued: 0 };
  const issued = Number(m[2]);
  return fresh(issued, CUSTOMER_SESSION_DAYS, now) ? { customerId, issued } : null;
}

/** Whether a session issued at `issued` survives a "sign out everywhere" at `signedOutAt` (ISO or null). */
export function survivesSignOut(issued: number, signedOutAt: string | null | undefined) {
  if (!signedOutAt) return true;
  const cutoff = Date.parse(signedOutAt);
  return Number.isNaN(cutoff) || issued * 1000 >= cutoff;
}

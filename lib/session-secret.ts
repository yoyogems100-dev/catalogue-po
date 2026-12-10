// Edge-safe: share the same configuration between middleware and server routes.
export function sessionSecret(kind: 'admin' | 'customer'): string | undefined {
  if (kind === 'admin') return process.env.ADMIN_SESSION_SECRET || undefined;
  return process.env.CUSTOMER_SESSION_SECRET ||
    (process.env.ADMIN_SESSION_SECRET ? `customer:${process.env.ADMIN_SESSION_SECRET}` : undefined);
}

/**
 * The key admin session cookies are signed with: the session secret plus the
 * admin password, so changing ADMIN_PASSWORD signs every device out. (The
 * Tally cookie keeps sessionSecret('admin'); it is tied to its own password.)
 */
export function adminCookieSecret(): string | undefined {
  const secret = process.env.ADMIN_SESSION_SECRET;
  const password = process.env.ADMIN_PASSWORD;
  return secret && password ? `${secret}|admin-password:${password}` : undefined;
}

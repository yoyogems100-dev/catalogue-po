import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';

// Supplier and cost price (CP) are the owner's internal data: no customer page,
// customer API or mobile-app API may read or send them. Those files read
// order_items with select('*') and then pick fields one by one, so this
// checks the picked fields never include a supplier or cost field.
const ROOT = path.join(__dirname, '..');
const CUSTOMER_DIRS = ['app/po', 'app/account', 'app/api/account', 'app/api/app', 'app/api/orders'];
const FORBIDDEN = /supplier_id|supplierId|cost_price|costPrice|cost_currency|supplier_rates|from\('suppliers'\)/;

function files(dir: string): string[] {
  const abs = path.join(ROOT, dir);
  let entries: string[] = [];
  try { entries = readdirSync(abs); } catch { return []; }
  return entries.flatMap((name) => {
    const rel = path.join(dir, name);
    return statSync(path.join(ROOT, rel)).isDirectory() ? files(rel) : /\.(tsx?|jsx?)$/.test(name) ? [rel] : [];
  });
}

test('customer pages and APIs never read supplier or cost price', () => {
  const all = CUSTOMER_DIRS.flatMap(files);
  assert.ok(all.length > 5, 'expected to find customer-facing source files');
  const leaks = all.filter((f) => FORBIDDEN.test(readFileSync(path.join(ROOT, f), 'utf8')));
  assert.deepEqual(leaks, []);
});

test('customer order pages never spread a raw order_items row', () => {
  const all = CUSTOMER_DIRS.flatMap(files);
  // Database rows are mapped as `(it: any) => ({ ... })`; spreading one (`...it`)
  // would copy supplier_id/cost_price through. (Cart input from the customer
  // is spread as `...item`, which is fine: it never holds those fields.)
  const spreads = all.filter((f) => { const src = readFileSync(path.join(ROOT, f), 'utf8'); return /order_items/.test(src) && /\.\.\.it\b(?!\.)/.test(src); });
  assert.deepEqual(spreads, []);
});

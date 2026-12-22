import { NextRequest, NextResponse } from 'next/server';
import { gunzipSync } from 'zlib';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { tallyGate } from '@/lib/tally/auth';
import { DATA_FILE, readTallyFile } from '@/lib/tally/store';
import { loadCatalogueMap } from '@/lib/catalogue-map';
import type { TallyData } from '@/lib/tally/types';
import { PARTY_LINKS_SETTING_KEY, buildPriceIndex, parsePartyLinks, pricesFor, suggestParties, suggestRate, type PriceIndex, type PriceLine, type Suggestion } from '@/lib/tally/price-history';

export const dynamic = 'force-dynamic';

// Past Tally rates for the lines of an order, to price it: what this
// customer paid before and what others paid. Behind the Tally password like
// the rest of Tally -- a locked portal answers { gate } and the order page
// says how to unlock, instead of showing anything.

// The index (every Tally item read against the catalogue) is rebuilt only
// when a new sync arrives, or after a few minutes for catalogue edits.
let cached: { stamp: string; at: number; index: PriceIndex; lastDate: string } | null = null;
async function loadIndex() {
  const bytes = await readTallyFile(DATA_FILE);
  if (!bytes) return null;
  const data = JSON.parse(gunzipSync(bytes).toString('utf8')) as TallyData;
  const stamp = data.meta?.uploadedAt || String(bytes.length);
  if (cached && cached.stamp === stamp && Date.now() - cached.at < 5 * 60_000) return cached;
  const map = await loadCatalogueMap(supabaseAdmin);
  cached = { stamp, at: Date.now(), index: buildPriceIndex(data, map), lastDate: data.meta?.lastDate || '' };
  return cached;
}

async function readLinks() {
  const { data } = await supabaseAdmin.from('settings').select('value').eq('key', PARTY_LINKS_SETTING_KEY).maybeSingle();
  return parsePartyLinks(data?.value);
}

const num = (v: unknown) => (typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : null);

export async function POST(req: NextRequest) {
  const gate = await tallyGate();
  if (gate === 'admin') return NextResponse.json({ error: 'Sign in to admin first.' }, { status: 401 });
  if (gate !== 'open') return NextResponse.json({ gate });
  const body = await req.json().catch(() => ({}));
  const customerId = num(body?.customerId);
  const rawLines: unknown[] = Array.isArray(body?.lines) ? body.lines.slice(0, 300) : [];
  const loaded = await loadIndex();
  if (!loaded) return NextResponse.json({ gate, empty: true });
  const { index, lastDate } = loaded;

  let party: string | null = null;
  let linked = false;
  let suggestions: string[] = [];
  if (customerId) {
    const [links, { data: customer }] = await Promise.all([
      readLinks(),
      supabaseAdmin.from('customers').select('name, company, place').eq('id', customerId).maybeSingle()
    ]);
    if (links[customerId] && index.customers.some((c) => c.name === links[customerId])) { party = links[customerId]; linked = true; }
    else if (customer) {
      suggestions = suggestParties(index.customers, customer);
      // A single exact name match is safe to use straight away; anything looser waits for a tap.
      const exact = index.customers.find((c) => [customer.company, customer.name].some((n) => n && n.trim().toLowerCase() === c.name.trim().toLowerCase()));
      if (exact) party = exact.name;
    }
  }
  // The price list can name a Tally party itself (a buyer with no website
  // account), and other parties to count with them (one buyer, two names).
  const known = (v: unknown) => (typeof v === 'string' && index.customers.some((c) => c.name === v) ? v : null);
  const askedParty = known(body?.party);
  if (askedParty) party = askedParty;
  const also = (Array.isArray(body?.also) ? body.also : []).map(known).filter((v: string | null): v is string => !!v).slice(0, 10);
  const wantSuggest = body?.suggest === true;
  const suggest: Record<string, Suggestion> = {};

  const results: Record<string, ReturnType<typeof pricesFor>> = {};
  for (const raw of rawLines) {
    const l = raw as Record<string, unknown>;
    const key = typeof l?.key === 'string' || typeof l?.key === 'number' ? String(l.key) : null;
    const categoryId = num(l?.categoryId);
    if (!key || !categoryId) continue;
    const line: PriceLine = {
      categoryId,
      shapeId: num(l.shapeId),
      sizeMm: typeof l.sizeMm === 'string' && l.sizeMm.trim() ? l.sizeMm.trim() : null,
      colorId: num(l.colorId),
      grade: typeof l.grade === 'string' ? l.grade : null
    };
    results[key] = pricesFor(index, party, line, 4);
    if (wantSuggest) suggest[key] = suggestRate(index, party, also, { ...line, qty: num(l.qty) });
  }
  return NextResponse.json({ gate, party, linked, suggestions, customers: index.customers.map((c) => c.name), asOf: lastDate, results, ...(wantSuggest ? { suggest, also } : {}) }, { headers: { 'Cache-Control': 'private, no-store' } });
}

// Remember which Tally name a website customer is billed under ('' forgets it).
export async function PUT(req: NextRequest) {
  const gate = await tallyGate();
  if (gate !== 'open') return NextResponse.json({ error: 'Unlock Tally first.', gate }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const customerId = num(body?.customerId);
  const party = typeof body?.party === 'string' ? body.party.trim().slice(0, 200) : '';
  if (!customerId) return NextResponse.json({ error: 'Which customer?' }, { status: 400 });
  const links = await readLinks();
  if (party) links[customerId] = party; else delete links[customerId];
  const { error } = await supabaseAdmin.from('settings').upsert({ key: PARTY_LINKS_SETTING_KEY, value: JSON.stringify(links) }, { onConflict: 'key' });
  if (error) return NextResponse.json({ error: 'Could not save. Please retry.' }, { status: 500 });
  return NextResponse.json({ ok: true, party: party || null });
}

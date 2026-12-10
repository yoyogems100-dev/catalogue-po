import { NextRequest, NextResponse } from 'next/server';
import { gunzipSync } from 'zlib';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { fetchAllRows } from '@/lib/fetch-all-rows';
import { normalizePhone } from '@/lib/phone';
import { tallyGate } from '@/lib/tally/auth';
import { DATA_FILE, readTallyFile, writeTallyFile } from '@/lib/tally/store';
import { PARTY_LINKS_SETTING_KEY, parsePartyLinks } from '@/lib/tally/price-history';
import type { TallyData } from '@/lib/tally/types';

export const dynamic = 'force-dynamic';

// WhatsApp numbers for Tally customers, so a payment reminder can open
// straight in WhatsApp. Tally itself holds no phone numbers here, so they come
// from, in order:
//   1. a number the team typed for that Tally name (saved below),
//   2. the website customer linked to that Tally name on an order page,
//   3. a website customer whose name or company is exactly the Tally name.
// Behind the Tally password, like the rest of Tally. Typed numbers are kept in
// the private Tally storage, never in the `settings` table (anyone can read it).
const PHONES_FILE = 'phones.json';

async function readPhones(): Promise<Record<string, string>> {
  const b = await readTallyFile(PHONES_FILE);
  return parsePhones(b ? b.toString('utf8') : null);
}

async function readSetting(key: string) {
  const { data } = await supabaseAdmin.from('settings').select('value').eq('key', key).maybeSingle();
  return data?.value as string | null | undefined;
}

function parsePhones(value: string | null | undefined): Record<string, string> {
  try {
    const raw = value ? JSON.parse(value) : {};
    const out: Record<string, string> = {};
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      for (const [k, v] of Object.entries(raw)) if (k.trim() && typeof v === 'string' && v.trim()) out[k] = v;
    }
    return out;
  } catch { return {}; }
}

async function customerNames(): Promise<Set<string>> {
  const bytes = await readTallyFile(DATA_FILE);
  if (!bytes) return new Set();
  const data = JSON.parse(gunzipSync(bytes).toString('utf8')) as TallyData;
  return new Set(data.parties.filter((p) => /debtor|bad debt/i.test(p.group)).map((p) => p.name));
}

type Customer = { id: number; name: string | null; company: string | null; phone: string | null };

export async function GET() {
  const gate = await tallyGate();
  if (gate !== 'open') return NextResponse.json({ error: 'Locked', gate }, { status: 401 });

  const [names, saved, linksRaw, settingsRows, customers] = await Promise.all([
    customerNames(),
    readPhones(),
    readSetting(PARTY_LINKS_SETTING_KEY),
    supabaseAdmin.from('settings').select('key, value').in('key', ['whatsapp_number', 'contact_phone']),
    fetchAllRows<Customer>((from, to) => supabaseAdmin.from('customers').select('id, name, company, phone', { count: 'exact' }).is('deleted_at', null).not('phone', 'is', null).order('id').range(from, to))
  ]);

  const phones: Record<string, { phone: string; from: 'saved' | 'linked' | 'name' }> = {};
  const lower = new Map([...names].map((n) => [n.trim().toLowerCase(), n]));
  const byId = new Map((customers.data || []).map((c) => [c.id, c]));

  for (const c of customers.data || []) {
    for (const n of [c.company, c.name]) {
      const tallyName = n ? lower.get(n.trim().toLowerCase()) : undefined;
      if (tallyName && c.phone && !phones[tallyName]) phones[tallyName] = { phone: normalizePhone(c.phone), from: 'name' };
    }
  }
  for (const [id, tallyName] of Object.entries(parsePartyLinks(linksRaw))) {
    const c = byId.get(Number(id));
    if (c?.phone && names.has(tallyName)) phones[tallyName] = { phone: normalizePhone(c.phone), from: 'linked' };
  }
  for (const [tallyName, phone] of Object.entries(saved)) phones[tallyName] = { phone, from: 'saved' };

  const s = Object.fromEntries((settingsRows.data || []).map((r) => [r.key, r.value]));
  const ours = normalizePhone(s.whatsapp_number || s.contact_phone || '');
  return NextResponse.json({ phones, ours }, { headers: { 'Cache-Control': 'private, no-store' } });
}

// Save (or, with an empty phone, forget) the WhatsApp number for one Tally name.
export async function POST(req: NextRequest) {
  const gate = await tallyGate();
  if (gate !== 'open') return NextResponse.json({ error: 'Locked', gate }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const party = typeof body?.party === 'string' ? body.party.trim().slice(0, 200) : '';
  const raw = typeof body?.phone === 'string' ? body.phone : '';
  const phone = normalizePhone(raw);
  if (!party) return NextResponse.json({ error: 'Which customer?' }, { status: 400 });
  if (raw.trim() && phone.length < 10) return NextResponse.json({ error: 'That number looks too short.' }, { status: 400 });
  const phones = await readPhones();
  if (phone) phones[party] = phone; else delete phones[party];
  try { await writeTallyFile(PHONES_FILE, Buffer.from(JSON.stringify(phones)), 'application/json'); }
  catch { return NextResponse.json({ error: 'Could not save the number.' }, { status: 500 }); }
  return NextResponse.json({ ok: true, phone: phone || null });
}

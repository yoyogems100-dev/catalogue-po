import { NextRequest, NextResponse } from 'next/server';
import { isAdminAuthed } from '@/lib/auth';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { catalogueChanged } from '@/lib/catalogue-cache';
import { supplierKey } from '@/lib/china-tracking';
import { tallySuppliers } from '@/lib/tally/suppliers';

// Picks or adds one supplier by name from an order line's supplier list.
// Same name already saved (ignoring case/spaces/punctuation, or its Tally
// ledger name) -> that supplier is returned, so a double tap never makes a
// duplicate. A name that is a creditor ledger in the last Tally upload is
// saved with its Tally details; any other name is saved as a new supplier.
export async function POST(request: NextRequest) {
  if (!(await isAdminAuthed())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const name = String(body?.name || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  const key = supplierKey(name);
  if (!key) return NextResponse.json({ error: 'Type the supplier name.' }, { status: 400 });

  const { data: existing, error } = await supabaseAdmin.from('suppliers').select('id,name,tally_name').is('deleted_at', null);
  if (error) return NextResponse.json({ error: 'Suppliers could not be read.' }, { status: 500 });
  const found = (existing || []).find((s: any) => supplierKey(s.name) === key || (s.tally_name && supplierKey(s.tally_name) === key));
  if (found) return NextResponse.json({ id: found.id, name: found.name, existing: true });

  catalogueChanged();
  const tally = (await tallySuppliers()).find((t) => supplierKey(t.name) === key || supplierKey(t.tally_name) === key);
  const row = tally
    ? { name: tally.name, tally_name: tally.tally_name, country: tally.country, tally_group: tally.tally_group, active: true, address: tally.address }
    : { name };
  const { data, error: ie } = await supabaseAdmin.from('suppliers').insert({ ...row, updated_at: new Date().toISOString() }).select('id,name').single();
  if (ie || !data) return NextResponse.json({ error: ie?.message || 'Could not add the supplier.' }, { status: 400 });
  return NextResponse.json({ id: data.id, name: data.name, fromTally: !!tally });
}

import { NextResponse } from 'next/server';
import { gunzipSync } from 'zlib';
import { isAdminAuthed } from '@/lib/auth';
import { trackingDemo } from '@/lib/china-tracking-demo';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { catalogueChanged } from '@/lib/catalogue-cache';
import { DATA_FILE, readTallyFile } from '@/lib/tally/store';
import { planSupplierImport, suppliersFromTally } from '@/lib/china-tracking';
import type { TallyData } from '@/lib/tally/types';

// Adds the creditor ledgers from the last Tally upload as suppliers. Only
// names, Tally group and address are copied (no balances). Union only:
// nobody is removed or renamed, so it is safe to run after every upload.
export async function POST() {
  if (!(await isAdminAuthed())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  catalogueChanged();
  const bytes = await readTallyFile(DATA_FILE);
  if (!bytes) return NextResponse.json({ error: 'No Tally data uploaded yet. Upload it in Tally accounts first.' }, { status: 404 });
  let data: TallyData;
  try { data = JSON.parse(gunzipSync(bytes).toString('utf8')); }
  catch { return NextResponse.json({ error: 'The Tally data could not be read.' }, { status: 500 }); }
  const tally = suppliersFromTally(data.parties || []);
  if (trackingDemo()) return NextResponse.json({ added: tally.length, updated: 0, china: tally.filter((t) => t.country === 'China').length, total: tally.length, asOf: data.meta?.lastDate || null, demo: true });
  const { data: existing, error } = await supabaseAdmin.from('suppliers').select('id,name,tally_name').is('deleted_at', null);
  if (error) return NextResponse.json({ error: 'Suppliers could not be read. Has the database update been run?' }, { status: 500 });
  const plan = planSupplierImport(existing || [], tally);
  const now = new Date().toISOString();
  if (plan.insert.length) {
    const { error: ie } = await supabaseAdmin.from('suppliers').insert(plan.insert.map((s) => ({ ...s, notes: null, updated_at: now })));
    if (ie) return NextResponse.json({ error: `Could not add suppliers: ${ie.message}` }, { status: 500 });
  }
  for (const u of plan.update) {
    const { id, ...rest } = u;
    await supabaseAdmin.from('suppliers').update({ ...rest, updated_at: now }).eq('id', id);
  }
  return NextResponse.json({ added: plan.insert.length, updated: plan.update.length, china: tally.filter((t) => t.country === 'China').length, total: tally.length, asOf: data.meta?.lastDate || null });
}

import { NextRequest, NextResponse } from 'next/server';
import { isAdminAuthed } from '@/lib/auth';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { fetchAllRows } from '@/lib/fetch-all-rows';
import { findSimilarCustomers, type MatchableCustomer } from '@/lib/customer-match';

// Customers that look like the one being added (same or similar number, same
// or similar name/company), for the "Add customer" form's "already have them?"
// suggestions. Read-only. Binned customers are left out.
export async function GET(request: NextRequest) {
  if (!(await isAdminAuthed())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const params = request.nextUrl.searchParams;
  const typed = {
    name: (params.get('name') || '').slice(0, 80),
    company: (params.get('company') || '').slice(0, 80),
    phone: (params.get('phone') || '').slice(0, 30)
  };
  if (!typed.name.trim() && !typed.company.trim() && !typed.phone.trim()) return NextResponse.json({ matches: [] });

  const { data, error } = await fetchAllRows<MatchableCustomer>((from, to) =>
    supabaseAdmin.from('customers').select('id,name,company,phone,place', { count: 'exact' }).is('deleted_at', null).order('id').range(from, to));
  if (error) return NextResponse.json({ error: 'Could not check existing customers.' }, { status: 500 });

  const matches = findSimilarCustomers(data || [], typed, 5);
  return NextResponse.json({ matches }, { headers: { 'Cache-Control': 'no-store' } });
}

import { NextRequest, NextResponse } from 'next/server';
import { isAdminAuthed } from '@/lib/auth';
import { setOrderStatuses } from '@/lib/order-status-server';
import { catalogueChanged } from '@/lib/catalogue-cache';
import { supabaseAdmin } from '@/lib/supabase-admin';

export async function PATCH(req: NextRequest, { params: paramsPromise }: { params: Promise<{ id: string }> }) {
  const params = await paramsPromise;
  if (!(await isAdminAuthed())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  catalogueChanged();

  const orderId = Number(params.id);
  const { status } = await req.json().catch(() => ({}));
  const result = await setOrderStatuses([orderId], status);
  if ('error' in result) return NextResponse.json({ error: result.error }, { status: 400 });
  if (result.skipped.length) return NextResponse.json({ error: 'That step is not used for orders sent from Jaipur.' }, { status: 400 });
  if (!result.updated.length) {
    // A binned order still opens from links, so say why instead of "not found".
    const { data: binned } = await supabaseAdmin.from('orders').select('id').eq('id', orderId).not('deleted_at', 'is', null).maybeSingle();
    if (binned) return NextResponse.json({ error: 'This order is in the Bin. Restore it first, then change its status.' }, { status: 409 });
    return NextResponse.json({ error: 'Order not found.' }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}

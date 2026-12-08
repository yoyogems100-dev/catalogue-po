import { NextRequest, NextResponse } from 'next/server';
import { isAdminAuthed } from '@/lib/auth';
import { trackingDemo } from '@/lib/china-tracking-demo';
import { supabaseAdmin } from '@/lib/supabase-admin';

// Link one customer order line to one China order line (or change its qty).
export async function POST(req: NextRequest) {
  if (!(await isAdminAuthed())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (trackingDemo()) return NextResponse.json({ error: 'Local preview with sample data: saving is switched off.' }, { status: 409 });
  const body = await req.json().catch(() => ({}));
  const lineId = Number(body.lineId), itemId = Number(body.itemId);
  if (!Number.isSafeInteger(lineId) || lineId <= 0 || !Number.isSafeInteger(itemId) || itemId <= 0) return NextResponse.json({ error: 'Invalid link' }, { status: 400 });
  const qty = body.qty === null || body.qty === '' || body.qty === undefined ? null : Number(body.qty);
  if (qty !== null && (!Number.isSafeInteger(qty) || qty < 0)) return NextResponse.json({ error: 'Enter a whole number.' }, { status: 400 });
  const { data, error } = await supabaseAdmin.from('supplier_order_links')
    .upsert({ supplier_order_line_id: lineId, order_item_id: itemId, qty }, { onConflict: 'supplier_order_line_id,order_item_id' }).select('id').single();
  if (error || !data) return NextResponse.json({ error: 'Could not link. Please retry.' }, { status: 500 });
  return NextResponse.json({ id: data.id });
}

export async function DELETE(req: NextRequest) {
  if (!(await isAdminAuthed())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (trackingDemo()) return NextResponse.json({ error: 'Local preview with sample data: saving is switched off.' }, { status: 409 });
  const id = Number(req.nextUrl.searchParams.get('id'));
  if (!Number.isSafeInteger(id) || id <= 0) return NextResponse.json({ error: 'Invalid link' }, { status: 400 });
  const { error } = await supabaseAdmin.from('supplier_order_links').delete().eq('id', id);
  if (error) return NextResponse.json({ error: 'Could not unlink. Please retry.' }, { status: 500 });
  return NextResponse.json({ ok: true });
}

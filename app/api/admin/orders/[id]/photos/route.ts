import { NextRequest, NextResponse } from 'next/server';
import { isAdminAuthed } from '@/lib/auth';
import { catalogueChanged } from '@/lib/catalogue-cache';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { sanitizeOrderPhotos } from '@/lib/order-photos';

/** Replace an order's photo list (add or remove). Body: { photos: string[] }.
 *  Removing a photo only unlinks it; the stored file is kept. */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!(await isAdminAuthed())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  catalogueChanged();
  const orderId = Number((await params).id);
  if (!Number.isSafeInteger(orderId) || orderId < 1) return NextResponse.json({ error: 'Invalid order.' }, { status: 400 });
  const body = await req.json().catch(() => ({}));
  const photos = sanitizeOrderPhotos(body?.photos);
  const { data, error } = await supabaseAdmin
    .from('orders').update({ photos, updated_at: new Date().toISOString() }).eq('id', orderId).select('id').maybeSingle();
  if (error) {
    if (/photos/.test(error.message)) return NextResponse.json({ error: 'Order photos need a one-time database update first.' }, { status: 409 });
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
  if (!data) return NextResponse.json({ error: 'Order not found.' }, { status: 404 });
  return NextResponse.json({ ok: true, photos });
}

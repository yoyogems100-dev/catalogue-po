import { NextRequest, NextResponse } from 'next/server';
import { isAdminAuthed } from '@/lib/auth';
import { trackingDemo } from '@/lib/china-tracking-demo';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { cleanShipment } from '@/lib/china-tracking';

type Ctx = { params: Promise<{ id: string }> };
const idOf = async (ctx: Ctx) => { const n = Number((await ctx.params).id); return Number.isSafeInteger(n) && n > 0 ? n : null; };
const ids = (v: unknown): number[] => (Array.isArray(v) ? v.filter((n) => Number.isSafeInteger(n) && (n as number) > 0) as number[] : []);

// Edit a shipment; addOrders / removeOrders move China orders in or out.
export async function PATCH(req: NextRequest, ctx: Ctx) {
  if (!(await isAdminAuthed())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (trackingDemo()) return NextResponse.json({ error: 'Local preview with sample data: saving is switched off.' }, { status: 409 });
  const id = await idOf(ctx);
  if (!id) return NextResponse.json({ error: 'Invalid shipment' }, { status: 400 });
  const body = await req.json().catch(() => ({}));
  const now = new Date().toISOString();
  const { data, error } = await supabaseAdmin.from('shipments').update({ ...cleanShipment(body), updated_at: now }).eq('id', id).is('deleted_at', null).select('id').maybeSingle();
  if (error) return NextResponse.json({ error: 'Could not save. Please retry.' }, { status: 500 });
  if (!data) return NextResponse.json({ error: 'Shipment not found' }, { status: 404 });
  const add = ids(body.addOrders), remove = ids(body.removeOrders);
  if (add.length) await supabaseAdmin.from('supplier_orders').update({ shipment_id: id, updated_at: now }).in('id', add);
  if (remove.length) await supabaseAdmin.from('supplier_orders').update({ shipment_id: null, updated_at: now }).in('id', remove).eq('shipment_id', id);
  return NextResponse.json({ ok: true });
}

// Soft delete; its China orders are taken out of it, not deleted.
export async function DELETE(_req: NextRequest, ctx: Ctx) {
  if (!(await isAdminAuthed())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (trackingDemo()) return NextResponse.json({ error: 'Local preview with sample data: saving is switched off.' }, { status: 409 });
  const id = await idOf(ctx);
  if (!id) return NextResponse.json({ error: 'Invalid shipment' }, { status: 400 });
  const now = new Date().toISOString();
  const { error } = await supabaseAdmin.from('shipments').update({ deleted_at: now, updated_at: now }).eq('id', id);
  if (error) return NextResponse.json({ error: 'Could not delete. Please retry.' }, { status: 500 });
  await supabaseAdmin.from('supplier_orders').update({ shipment_id: null, updated_at: now }).eq('shipment_id', id);
  return NextResponse.json({ ok: true });
}

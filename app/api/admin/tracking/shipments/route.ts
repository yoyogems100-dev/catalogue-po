import { NextRequest, NextResponse } from 'next/server';
import { isAdminAuthed } from '@/lib/auth';
import { trackingDemo } from '@/lib/china-tracking-demo';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { cleanShipment, indiaToday } from '@/lib/china-tracking';

// New shipment; optionally put China orders in it straight away.
export async function POST(req: NextRequest) {
  if (!(await isAdminAuthed())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (trackingDemo()) return NextResponse.json({ error: 'Local preview with sample data: saving is switched off.' }, { status: 409 });
  const body = await req.json().catch(() => ({}));
  const fields = cleanShipment(body);
  const label = fields.label || `Shipment ${new Date(`${indiaToday()}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })}`;
  const { data, error } = await supabaseAdmin.from('shipments').insert({ ...fields, label }).select('id').single();
  if (error || !data) return NextResponse.json({ error: 'Could not create the shipment. Has the database update been run?' }, { status: 500 });
  const orderIds: number[] = Array.isArray(body.orderIds) ? body.orderIds.filter((n: unknown) => Number.isSafeInteger(n) && (n as number) > 0) : [];
  if (orderIds.length) await supabaseAdmin.from('supplier_orders').update({ shipment_id: data.id, updated_at: new Date().toISOString() }).in('id', orderIds);
  return NextResponse.json({ id: data.id });
}

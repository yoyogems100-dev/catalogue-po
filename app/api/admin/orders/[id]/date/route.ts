import { NextRequest, NextResponse } from 'next/server';
import { isAdminAuthed } from '@/lib/auth';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { orderDateTimestamp, todayInIndia } from '@/lib/order-date';
import { catalogueChanged } from '@/lib/catalogue-cache';

// Change the day an order was placed (owner, 2026-12-07): old orders entered
// late, or a date typed wrong, can be put right any time. The time of day is
// kept when it is still the same day; another day is stored at noon India time.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!(await isAdminAuthed())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  catalogueChanged();
  const orderId = Number((await params).id);
  if (!Number.isSafeInteger(orderId) || orderId <= 0) return NextResponse.json({ error: 'Order not found' }, { status: 404 });
  const body = await req.json().catch(() => ({}));
  const day = typeof body.date === 'string' ? body.date : '';
  if (!day) return NextResponse.json({ error: 'Choose the order date.' }, { status: 400 });
  const parsed = orderDateTimestamp(day);
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });

  const { data: order } = await supabaseAdmin.from('orders').select('id, created_at').eq('id', orderId).maybeSingle();
  if (!order) return NextResponse.json({ error: 'Order not found' }, { status: 404 });
  const oldDay = todayInIndia(new Date(order.created_at));
  if (oldDay === day) return NextResponse.json({ ok: true, createdAt: order.created_at });
  // Today: now. Any earlier day: noon that day.
  const at = parsed.at ?? new Date().toISOString();

  const { error } = await supabaseAdmin.from('orders').update({ created_at: at }).eq('id', orderId);
  if (error) return NextResponse.json({ error: 'The order date could not be saved.' }, { status: 400 });
  // The "Order placed" step on the timeline moves with it.
  const { data: placed } = await supabaseAdmin.from('order_status_history').select('id').eq('order_id', orderId).eq('status', 'placed').order('changed_at').limit(1);
  if (placed?.[0]) await supabaseAdmin.from('order_status_history').update({ changed_at: at }).eq('id', placed[0].id);
  await supabaseAdmin.from('order_notes').insert({ order_id: orderId, author_type: 'admin', message: `Order date changed from ${oldDay} to ${day}`, internal_only: true });
  return NextResponse.json({ ok: true, createdAt: at });
}

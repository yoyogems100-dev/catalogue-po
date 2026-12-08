import { NextRequest, NextResponse } from 'next/server';
import { isAdminAuthed } from '@/lib/auth';
import { setOrderStatuses } from '@/lib/order-status-server';
import { catalogueChanged } from '@/lib/catalogue-cache';

export async function PATCH(req: NextRequest, { params: paramsPromise }: { params: Promise<{ id: string }> }) {
  const params = await paramsPromise;
  if (!(await isAdminAuthed())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  catalogueChanged();

  const orderId = Number(params.id);
  const { status } = await req.json().catch(() => ({}));
  const result = await setOrderStatuses([orderId], status);
  if ('error' in result) return NextResponse.json({ error: result.error }, { status: 400 });
  if (result.skipped.length) return NextResponse.json({ error: 'That step is not used for orders sent from Jaipur.' }, { status: 400 });
  if (!result.updated.length) return NextResponse.json({ error: 'Order not found.' }, { status: 404 });
  return NextResponse.json({ ok: true });
}

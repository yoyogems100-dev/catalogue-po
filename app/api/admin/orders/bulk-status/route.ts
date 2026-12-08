import { NextRequest, NextResponse } from 'next/server';
import { isAdminAuthed } from '@/lib/auth';
import { setOrderStatuses } from '@/lib/order-status-server';
import { catalogueChanged } from '@/lib/catalogue-cache';

// One status for several orders at once, from the ticked rows on the orders list.
export async function POST(req: NextRequest) {
  if (!(await isAdminAuthed())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  catalogueChanged();
  const body = await req.json().catch(() => ({}));
  const ids = Array.isArray(body?.ids) ? body.ids.map(Number) : [];
  const result = await setOrderStatuses(ids, body?.status);
  if ('error' in result) return NextResponse.json({ error: result.error }, { status: 400 });
  return NextResponse.json({ ok: true, ...result });
}

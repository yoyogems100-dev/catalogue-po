import { NextRequest, NextResponse } from 'next/server';
import { isAdminAuthed } from '@/lib/auth';
import { trackingDemo } from '@/lib/china-tracking-demo';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { appendDraftLines, touch } from '@/lib/china-tracking-writes';

// Add chosen customer lines to an existing China order (merged by stone, linked).
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!(await isAdminAuthed())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (trackingDemo()) return NextResponse.json({ error: 'Local preview with sample data: saving is switched off.' }, { status: 409 });
  const id = Number((await params).id);
  if (!Number.isSafeInteger(id) || id <= 0) return NextResponse.json({ error: 'Invalid order' }, { status: 400 });
  const body = await req.json().catch(() => ({}));
  const items: number[] = Array.isArray(body.items) ? body.items.filter((n: unknown) => Number.isSafeInteger(n) && (n as number) > 0).slice(0, 300) : [];
  if (!items.length) return NextResponse.json({ error: 'Choose at least one line.' }, { status: 400 });
  const { data: order } = await supabaseAdmin.from('supplier_orders').select('id').eq('id', id).is('deleted_at', null).maybeSingle();
  if (!order) return NextResponse.json({ error: 'China order not found' }, { status: 404 });
  try {
    const added = await appendDraftLines(id, items);
    await supabaseAdmin.from('supplier_orders').update(touch()).eq('id', id);
    return NextResponse.json({ added });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Could not add the lines.' }, { status: 500 });
  }
}

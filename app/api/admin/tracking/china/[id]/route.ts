import { NextRequest, NextResponse } from 'next/server';
import { isAdminAuthed } from '@/lib/auth';
import { trackingDemo } from '@/lib/china-tracking-demo';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { cleanChinaOrder, cleanLines } from '@/lib/china-tracking';
import { replaceLines, touch } from '@/lib/china-tracking-writes';

type Ctx = { params: Promise<{ id: string }> };
const idOf = async (ctx: Ctx) => { const n = Number((await ctx.params).id); return Number.isSafeInteger(n) && n > 0 ? n : null; };

export async function PATCH(req: NextRequest, ctx: Ctx) {
  if (!(await isAdminAuthed())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (trackingDemo()) return NextResponse.json({ error: 'Local preview with sample data: saving is switched off.' }, { status: 409 });
  const id = await idOf(ctx);
  if (!id) return NextResponse.json({ error: 'Invalid order' }, { status: 400 });
  const body = await req.json().catch(() => ({}));
  const fields = cleanChinaOrder(body);
  if ('supplier_id' in fields && !fields.supplier_id) delete fields.supplier_id;
  const { data, error } = await supabaseAdmin.from('supplier_orders').update({ ...fields, ...touch() }).eq('id', id).is('deleted_at', null).select('id').maybeSingle();
  if (error) return NextResponse.json({ error: 'Could not save. Please retry.' }, { status: 500 });
  if (!data) return NextResponse.json({ error: 'China order not found' }, { status: 404 });
  if (Array.isArray(body.lines)) {
    try { await replaceLines(id, cleanLines(body.lines)); }
    catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : 'Lines could not be saved.' }, { status: 500 }); }
  }
  return NextResponse.json({ ok: true });
}

// Soft delete: the order leaves the dashboard; its rows stay in the database.
export async function DELETE(_req: NextRequest, ctx: Ctx) {
  if (!(await isAdminAuthed())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (trackingDemo()) return NextResponse.json({ error: 'Local preview with sample data: saving is switched off.' }, { status: 409 });
  const id = await idOf(ctx);
  if (!id) return NextResponse.json({ error: 'Invalid order' }, { status: 400 });
  const { error } = await supabaseAdmin.from('supplier_orders').update({ deleted_at: new Date().toISOString(), ...touch() }).eq('id', id);
  if (error) return NextResponse.json({ error: 'Could not delete. Please retry.' }, { status: 500 });
  return NextResponse.json({ ok: true });
}

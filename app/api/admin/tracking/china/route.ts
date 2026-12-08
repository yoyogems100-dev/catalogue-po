import { NextRequest, NextResponse } from 'next/server';
import { isAdminAuthed } from '@/lib/auth';
import { trackingDemo } from '@/lib/china-tracking-demo';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { cleanChinaOrder, cleanLines } from '@/lib/china-tracking';
import { appendDraftLines, replaceLines } from '@/lib/china-tracking-writes';

// Create a China (supplier) order. Lines may carry links to customer order
// lines; `fromItems` instead builds the lines from chosen customer lines.
export async function POST(req: NextRequest) {
  if (!(await isAdminAuthed())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (trackingDemo()) return NextResponse.json({ error: 'Local preview with sample data: saving is switched off.' }, { status: 409 });
  const body = await req.json().catch(() => ({}));
  const fields = cleanChinaOrder(body);
  if (!fields.supplier_id) return NextResponse.json({ error: 'Choose the supplier.' }, { status: 400 });
  const lines = cleanLines(body.lines);
  const { data, error } = await supabaseAdmin.from('supplier_orders').insert(fields).select('id').single();
  if (error || !data) return NextResponse.json({ error: 'Could not save the China order. Has the database update been run?' }, { status: 500 });
  try {
    if (lines.length) await replaceLines(data.id, lines);
    const fromItems = Array.isArray(body.fromItems) ? body.fromItems.filter((n: unknown) => Number.isSafeInteger(n) && (n as number) > 0) : [];
    if (fromItems.length && !lines.length) await appendDraftLines(data.id, fromItems);
  } catch (e) {
    return NextResponse.json({ id: data.id, error: e instanceof Error ? e.message : 'Lines could not be saved.' }, { status: 207 });
  }
  return NextResponse.json({ id: data.id });
}

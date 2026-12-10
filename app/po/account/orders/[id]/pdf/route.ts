import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { isAdminAuthed } from '@/lib/auth';
import { canOrderForOthers, getCustomerSession } from '@/lib/customer-auth';
import { mayOpenOrderDoc, orderDocFileName, parseOrderDocKind } from '@/lib/order-docs';
import { readOrderDoc } from '@/lib/order-docs-server';

export const dynamic = 'force-dynamic';

// An order's PDF, from private storage, to the admin or the buyer it belongs
// to. Under /po so the middleware sends a signed-out visitor to sign in first
// and back here afterwards (the link goes out on WhatsApp).
export async function GET(req: NextRequest, { params: paramsPromise }: { params: Promise<{ id: string }> }) {
  const { id } = await paramsPromise;
  const orderId = Number(id);
  const kind = parseOrderDocKind(req.nextUrl.searchParams.get('kind'));
  if (!Number.isSafeInteger(orderId) || orderId < 1 || !kind) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const [isAdmin, session] = await Promise.all([isAdminAuthed(), getCustomerSession()]);
  if (!isAdmin && !session) return NextResponse.json({ error: 'Sign in to continue' }, { status: 401 });

  const { data: order } = await supabaseAdmin.from('orders').select('id, customer_id, placed_by_customer_id').eq('id', orderId).maybeSingle();
  // The same answer for "no such order" and "not yours", so numbers can't be probed.
  if (!order) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const actorOrdersForOthers = !isAdmin && session ? await canOrderForOthers(session.actorId) : false;
  if (!mayOpenOrderDoc({ kind, isAdmin, session, order, actorOrdersForOthers })) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const bytes = await readOrderDoc(orderId, kind);
  if (!bytes) return NextResponse.json({ error: 'This PDF has not been made yet.' }, { status: 404 });
  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${orderDocFileName(orderId, kind)}"`,
      'Cache-Control': 'private, no-store, max-age=0',
      'X-Robots-Tag': 'noindex'
    }
  });
}

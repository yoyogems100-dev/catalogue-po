import { NextRequest, NextResponse } from 'next/server';
import { getCustomerSession } from '@/lib/customer-auth';
import { storeOrderPhoto } from '@/lib/order-photos-server';

export const runtime = 'nodejs';

/** A signed-in buyer uploads one photo (form field "file") to attach to the
 *  requirement they are about to send. It joins the order when it is sent. */
export async function POST(request: NextRequest) {
  const session = await getCustomerSession();
  if (!session?.customerId) return NextResponse.json({ error: 'Please sign in to attach photos.' }, { status: 401 });
  const result = await storeOrderPhoto(await request.formData().catch(() => null), { customerId: session.customerId });
  if ('error' in result) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(result);
}

import { NextRequest, NextResponse } from 'next/server';
import { isAdminAuthed } from '@/lib/auth';
import { catalogueChanged } from '@/lib/catalogue-cache';
import { storeOrderPhoto } from '@/lib/order-photos-server';

export const runtime = 'nodejs';

/** The team uploads one photo (form field "file") for an order: in New order
 *  before it is placed, or on the order page. It joins the order on save. */
export async function POST(request: NextRequest) {
  if (!(await isAdminAuthed())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  catalogueChanged();
  const result = await storeOrderPhoto(await request.formData().catch(() => null), 'admin');
  if ('error' in result) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(result);
}

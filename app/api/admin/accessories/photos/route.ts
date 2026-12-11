import { NextRequest, NextResponse } from 'next/server';
import { isAdminAuthed } from '@/lib/auth';
import photos from '@/lib/accessories/photos.json';

export const dynamic = 'force-dynamic';

const BASE = '/po/accessories/';
const ALL = photos as unknown as Record<string, [string, string][]>;

/** Every full-size photo of one Accessories style, for Admin downloads. GET ?sku=Y54-01 */
export async function GET(req: NextRequest) {
  if (!(await isAdminAuthed())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const sku = req.nextUrl.searchParams.get('sku') || '';
  const list = Object.prototype.hasOwnProperty.call(ALL, sku) ? ALL[sku] : null;
  if (!list) return NextResponse.json({ error: 'No photos for this style' }, { status: 404 });
  return NextResponse.json({ photos: list.map(([label, file]) => ({ label, src: BASE + file })) });
}

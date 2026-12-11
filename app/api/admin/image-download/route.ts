import { NextRequest, NextResponse } from 'next/server';
import { isAdminAuthed } from '@/lib/auth';
import { imageExt, safeFileName } from '@/lib/image-download';

export const dynamic = 'force-dynamic';

// Only our own picture stores: the Supabase project's public storage and
// Google Drive. Never an arbitrary address -- this runs on our server.
function allowed(url: URL): boolean {
  if (url.protocol !== 'https:') return false;
  const supabase = process.env.NEXT_PUBLIC_SUPABASE_URL ? new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).host : '';
  if (supabase && url.host === supabase) return url.pathname.startsWith('/storage/v1/object/public/');
  return url.host === 'lh3.googleusercontent.com' || url.host === 'drive.google.com';
}

const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif' };

/** Sends an image back as a download. GET ?src=<https url>&name=<file name without extension> */
export async function GET(req: NextRequest) {
  if (!(await isAdminAuthed())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  let url: URL;
  try { url = new URL(req.nextUrl.searchParams.get('src') || ''); } catch { return NextResponse.json({ error: 'Bad image address' }, { status: 400 }); }
  if (!allowed(url)) return NextResponse.json({ error: 'That image cannot be downloaded here' }, { status: 400 });

  const upstream = await fetch(url, { redirect: 'follow' });
  const type = (upstream.headers.get('content-type') || '').split(';')[0].trim();
  if (!upstream.ok || !upstream.body || !type.startsWith('image/')) return NextResponse.json({ error: 'Could not fetch the image' }, { status: 502 });

  const ext = EXT[type] || imageExt(url.pathname) || 'jpg';
  const name = `${safeFileName(req.nextUrl.searchParams.get('name') || '')}.${ext}`;
  return new NextResponse(upstream.body, {
    headers: {
      'Content-Type': type,
      'Content-Disposition': `attachment; filename="${name}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      'Cache-Control': 'private, no-store'
    }
  });
}

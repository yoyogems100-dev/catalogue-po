import { isAdminAuthed } from '@/lib/auth';
import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { photoUrl } from '@/lib/photos';
import archiver from 'archiver';
import { PassThrough, Readable } from 'stream';
import React from 'react';
import { renderToBuffer } from '@react-pdf/renderer';
import { loadOriginalBytes, type PhotoFiles } from '@/lib/photo-files';
import { parseCutsPdfRequest, groupByCut } from '@/lib/cuts-pdf';
import { onIvory } from '@/lib/pdf/ivory';
import { getPdfLogoDataUrl } from '@/lib/pdf/brand';
import CutsPdfDocument from '@/lib/pdf/CutsPdfDocument';

export const runtime = 'nodejs';
export const maxDuration = 60;

const jpegUrl = (bytes: Buffer) => `data:image/jpeg;base64,${bytes.toString('base64')}`;

/**
 * The "cuts & colours" PDF of the chosen photos, under the cut names and
 * colour codes the admin sees (and may have corrected) in the download
 * dialog. With `single_cut`, one cut only and no cover page. Writes nothing. Kept in this route because the Vercel plan limits
 * how many functions a deployment may have.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!(await isAdminAuthed())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const categoryId = Number((await params).id);
  const parsed = parseCutsPdfRequest(await req.json().catch(() => null));
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const { onlyCut, fill } = parsed;
  const items = [...parsed.items, ...fill];

  const [{ data: category }, { data: rows, error }, { count: colours, error: colourError }] = await Promise.all([
    supabaseAdmin.from('categories').select('name').eq('id', categoryId).single(),
    supabaseAdmin.from('photos').select('id, category_id, storage_path, original_path, drive_id').eq('category_id', categoryId).in('id', items.map((i) => i.photoId)),
    supabaseAdmin.from('category_colors').select('color_id', { count: 'exact', head: true }).eq('category_id', categoryId)
  ]);
  if (!category) return NextResponse.json({ error: 'Category not found' }, { status: 404 });
  if (error || colourError || !colours) return NextResponse.json({ error: 'The photos could not be loaded. Please retry.' }, { status: 503 });
  const photos = new Map((rows || []).map((r) => [r.id, r as PhotoFiles]));
  if (items.some((i) => !photos.has(i.photoId))) return NextResponse.json({ error: 'Some of these photos have been removed. Refresh and try again.' }, { status: 409 });

  // Vercel caps a response at 4.5 MB, so a long list prints smaller
  // pictures: about 3.2 MB of them in all, at up to 600 pixels each.
  const size = Math.min(600, Math.floor(3850 / Math.sqrt(items.length)));
  const images = new Map<number, { image: string; thumb: string }>();
  const queue = [...items];
  let failed = 0;
  await Promise.all(Array.from({ length: 8 }, async () => {
    for (let item = queue.shift(); item; item = queue.shift()) {
      try {
        // The clean original: the PDF carries its own watermark on every page.
        const image = await onIvory(await loadOriginalBytes(supabaseAdmin, photos.get(item.photoId)!), size);
        images.set(item.photoId, { image: jpegUrl(image), thumb: jpegUrl(await onIvory(image, 220)) });
      } catch { failed++; }
    }
  }));
  // Never hand over a PDF that is quietly missing stones.
  if (failed) return NextResponse.json({ error: `${failed} photo${failed === 1 ? '' : 's'} could not be loaded, so no PDF was made. Please retry.` }, { status: 502 });

  const toSections = (list: typeof items) => groupByCut(list).map((g) => ({ cut: g.cut, stones: g.items.map((i) => ({ code: i.code, ...images.get(i.photoId)! })) }));
  const sections = toSections(parsed.items);
  const [other] = toSections(fill);
  const single = onlyCut ? { others: other ? { shownIn: other.cut, stones: other.stones } : null } : undefined;
  const fileSafe = (s: string) => s.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '');
  const pdf = await renderToBuffer(React.createElement(CutsPdfDocument, { data: { title: category.name, colours, sections, single, logoUrl: await getPdfLogoDataUrl() } }) as any);
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="YOYO-GEMS-${fileSafe(category.name)}-${(onlyCut && fileSafe(onlyCut)) || 'Cuts'}-Colours.pdf"`,
      'Cache-Control': 'private, no-store'
    }
  });
}

// Zips every photo in a category (cover included) at full quality, named
// after the category, for a one-click bulk download from the admin.
export async function GET(req: NextRequest, { params: paramsPromise }: { params: Promise<{ id: string }> }) {
  if (!(await isAdminAuthed())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const params = await paramsPromise;
  const categoryId = Number(params.id);

  const { data: category } = await supabaseAdmin.from('categories').select('id, name, slug').eq('id', categoryId).single();
  if (!category) return NextResponse.json({ error: 'Category not found' }, { status: 404 });

  const { data: photos } = await supabaseAdmin
    .from('photos')
    .select('id, storage_path, drive_id, photo_crop, cover_crop, product_code')
    .eq('category_id', categoryId)
    .order('sort_order');
  if (!photos || photos.length === 0) return NextResponse.json({ error: 'This category has no photos' }, { status: 404 });

  const archive = archiver('zip', { zlib: { level: 9 } });
  const stream = new PassThrough();
  archive.pipe(stream);
  archive.on('warning', (err) => console.error('zip warning', err));
  archive.on('error', (err) => stream.destroy(err));

  const usedNames = new Set<string>();
  function uniqueName(base: string, ext: string) {
    let name = `${base}.${ext}`;
    let n = 2;
    while (usedNames.has(name)) { name = `${base}-${n}.${ext}`; n++; }
    usedNames.add(name);
    return name;
  }

  (async () => {
    for (const photo of photos) {
      const url = photoUrl(photo, 2000, 'photo');
      if (!url) continue;
      try {
        const res = await fetch(url);
        if (!res.ok || !res.body) continue;
        const buffer = Buffer.from(await res.arrayBuffer());
        const ext = (url.split('.').pop() || 'jpg').split('?')[0].slice(0, 5);
        const name = uniqueName(photo.product_code || `photo-${photo.id}`, ext);
        archive.append(buffer, { name });
      } catch {
        // One photo failing to fetch shouldn't abort the whole archive.
      }
    }
    archive.finalize();
  })();

  return new NextResponse(Readable.toWeb(stream) as any, {
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="${category.slug || category.name}.zip"`
    }
  });
}

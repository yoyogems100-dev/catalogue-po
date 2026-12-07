import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { publicAccessoriesPage } from '@/lib/accessories/public-page';

// Built once at deploy time from the trade page, then served as a static file.
export const dynamic = 'force-static';

export async function GET() {
  const html = await readFile(path.join(process.cwd(), 'public/po/accessories/index.html'), 'utf8');
  return new Response(publicAccessoriesPage(html), { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

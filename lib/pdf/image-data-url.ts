import { readFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

// Thumbnails of files under /public (or photos in this project's Storage
// bucket), for PDFs. react-pdf can't read WebP, so
// each photo is re-encoded once (and kept for the life of the server) as a
// high-quality JPEG on white, sized for crisp print: `size` px across a
// ~20pt tile is well over 300 dpi. The whole photo is kept (centred in the
// square), so every stone prints at the same size and none loses its sides.
const cache = new Map<string, Promise<string | null>>();

// Photos an admin uploaded live in this project's public Storage bucket; only
// that host is fetched, never an arbitrary URL from a row.
function storageUrl(source: string): string | null {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!base) return null;
  try {
    const u = new URL(source);
    return u.origin === new URL(base).origin && u.pathname.startsWith('/storage/v1/object/public/') ? u.toString() : null;
  } catch {
    return null;
  }
}

async function readSource(source: string): Promise<Buffer | null> {
  if (source.startsWith('/') && !source.startsWith('//')) {
    const publicRoot = path.resolve(process.cwd(), 'public');
    const filePath = path.resolve(publicRoot, source.slice(1));
    if (!filePath.startsWith(publicRoot + path.sep)) return null;
    return readFile(filePath);
  }
  const url = storageUrl(source);
  if (!url) return null;
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  return res.ok ? Buffer.from(await res.arrayBuffer()) : null;
}

export function publicThumbDataUrl(source: string | null | undefined, size = 240): Promise<string | null> {
  if (!source) return Promise.resolve(null);
  const key = `${size}:${source}`;
  let hit = cache.get(key);
  if (!hit) {
    hit = (async () => {
      try {
        const input = await readSource(source);
        if (!input) return null;
        const jpg = await sharp(input)
          .resize(size, size, { fit: 'contain', background: '#ffffff', withoutEnlargement: true })
          .flatten({ background: '#ffffff' })
          .jpeg({ quality: 90, chromaSubsampling: '4:4:4' })
          .toBuffer();
        return `data:image/jpeg;base64,${jpg.toString('base64')}`;
      } catch {
        return null;
      }
    })();
    // A failed download is retried next time rather than remembered.
    hit.then((v) => { if (!v && !source.startsWith('/')) cache.delete(key); });
    cache.set(key, hit);
  }
  return hit;
}

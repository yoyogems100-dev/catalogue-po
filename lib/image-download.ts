// Client-safe helper for admin "Download" links on any image.
//
// A plain <a download> only saves same-origin files; for a Supabase Storage or
// Google Drive picture the browser ignores the attribute and just opens it, so
// those go through /api/admin/image-download, which sends the file back as an
// attachment.

/** A file name safe on phones and Windows: letters, digits, spaces and . - ( ) only. */
export function safeFileName(name: string, fallback = 'photo'): string {
  const clean = name.replace(/[^\w .()-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
  return clean || fallback;
}

/** The extension of a picture URL (jpg, png, webp ...), or '' when it has none. */
export function imageExt(src: string): string {
  const m = /\.(jpe?g|png|webp|gif|avif|heic)(?:[?#]|$)/i.exec(src);
  return m ? m[1].toLowerCase().replace('jpeg', 'jpg') : '';
}

/** The href and download name for a "Download" link to `src`, saved as `name`. */
export function imageDownload(src: string, name: string): { href: string; download: string } {
  const ext = imageExt(src);
  const base = safeFileName(name);
  const download = ext ? `${base}.${ext}` : base;
  if (src.startsWith('/') && !src.startsWith('//')) return { href: src, download };
  return { href: `/api/admin/image-download?${new URLSearchParams({ src, name: base })}`, download };
}

// Ready-made catalogue PDFs, shown as downloads on a category's admin page only.
// The files sit in the public `photos` storage bucket under catalogues/<id>/ and
// are replaced there when a catalogue is rebuilt; the links here stay the same.

export type CategoryCatalogue = { label: string; file: string };

const CATALOGUES: Record<number, CategoryCatalogue[]> = {
  // 45 = Semi Precious Beads. The "with Ask" copy has a WhatsApp Ask button under each photo.
  45: [
    { label: 'Download catalogue PDF', file: 'YOYO-GEMS-Semi-Precious-Beads-Catalogue.pdf' },
    { label: 'Catalogue with Ask buttons', file: 'YOYO-GEMS-Semi-Precious-Beads-Catalogue-with-Ask.pdf' },
  ],
};

export function categoryCatalogues(categoryId: number): { label: string; href: string }[] {
  return (CATALOGUES[categoryId] || []).map(c => ({
    label: c.label,
    href: `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/photos/catalogues/${categoryId}/${encodeURIComponent(c.file)}`,
  }));
}

// Categories with a photos-only page buyers can be sent to (signed-in, no purchase form).
// The short link; it forwards to /po/semi-precious (next.config.js).
const PHOTO_PAGES: Record<number, string> = { 45: '/semiprecious' };

export function categoryPhotoPage(categoryId: number): string | null {
  return PHOTO_PAGES[categoryId] || null;
}

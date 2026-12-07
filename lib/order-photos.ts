// Photos attached to an order (column orders.photos, a list of storage paths
// in the public `photos` bucket). The buyer attaches them in the cart; the
// team in Admin > New order or later on the order page.

export const ORDER_PHOTOS_MAX = 10;
export const ORDER_PHOTO_UPLOAD_LIMIT = 4 * 1024 * 1024;

const PATH = /^order-photos\/(c(\d+)|admin)\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$/;

/** Where an upload is stored: the buyer's own folder, or the team's. */
export function orderPhotoPath(owner: { customerId: number } | 'admin', uuid: string) {
  return `order-photos/${owner === 'admin' ? 'admin' : `c${owner.customerId}`}/${uuid}.webp`;
}

/** Public URL of a saved photo path. */
export function orderPhotoUrl(path: string) {
  return `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/photos/${path}`;
}

/** Only paths made by the order photo upload, once each, capped. A buyer
 *  (customerId given) may only attach photos from their own folder; the team
 *  may attach any order photo. */
export function sanitizeOrderPhotos(raw: unknown, customerId?: number): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const v of raw) {
    if (typeof v !== 'string' || out.includes(v)) continue;
    const m = PATH.exec(v);
    if (!m) continue;
    if (customerId !== undefined && Number(m[2]) !== customerId) continue;
    out.push(v);
    if (out.length >= ORDER_PHOTOS_MAX) break;
  }
  return out;
}

/** The photos saved on an order row; [] when the column isn't there yet. */
export function orderPhotosOf(row: unknown): string[] {
  const v = (row as { photos?: unknown } | null)?.photos;
  return sanitizeOrderPhotos(v);
}

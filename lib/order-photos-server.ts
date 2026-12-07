import 'server-only';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { supabaseAdmin, PHOTOS_BUCKET } from '@/lib/supabase-admin';
import { ORDER_PHOTO_UPLOAD_LIMIT, orderPhotoPath, orderPhotoUrl } from '@/lib/order-photos';

/** Reads the form's "file", resizes it to a WebP no larger than 2000px and
 *  stores it. Returns the saved path, or an error message for the person. */
export async function storeOrderPhoto(form: FormData | null, owner: { customerId: number } | 'admin'):
  Promise<{ path: string; url: string } | { error: string; status: number }> {
  const file = form?.get('file');
  if (!(file instanceof File) || !file.size) return { error: 'Choose a photo.', status: 400 };
  if (file.size > ORDER_PHOTO_UPLOAD_LIMIT + 400_000) return { error: `${file.name}: too large -- use a photo under 4 MB.`, status: 400 };
  let bytes: Buffer;
  try {
    const source = Buffer.from(await file.arrayBuffer());
    const meta = await sharp(source, { limitInputPixels: 40_000_000 }).metadata();
    if (!['jpeg', 'png', 'webp', 'heif'].includes(meta.format || '')) return { error: `${file.name}: use a JPG, PNG or WebP photo.`, status: 400 };
    bytes = await sharp(source, { limitInputPixels: 40_000_000 }).rotate()
      .resize({ width: 2000, height: 2000, fit: 'inside', withoutEnlargement: true }).webp({ quality: 86 }).toBuffer();
  } catch {
    return { error: `${file.name}: could not read this photo -- try a JPG.`, status: 400 };
  }
  const path = orderPhotoPath(owner, randomUUID());
  const { error } = await supabaseAdmin.storage.from(PHOTOS_BUCKET).upload(path, bytes, { contentType: 'image/webp', upsert: false, cacheControl: '31536000' });
  if (error) return { error: 'Could not upload the photo. Please try again.', status: 500 };
  return { path, url: orderPhotoUrl(path) };
}

/** Saves the order's photo list on its own, so an order is still placed when
 *  the column isn't in the database yet. Returns false if it couldn't. */
export async function saveOrderPhotos(orderId: number, photos: string[]): Promise<boolean> {
  const { error } = await supabaseAdmin.from('orders').update({ photos }).eq('id', orderId);
  return !error;
}

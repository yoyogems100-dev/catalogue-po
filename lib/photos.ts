import type { SavedCrop } from './photo-crop';
/** A short clip of the same stone, played beside its photo. It lives in the
 *  public photos bucket with the watermark already drawn into the frames. */
export function photoVideoUrl(photo: { video_path?: string | null }): string | null {
  return photo.video_path ? `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/photos/${photo.video_path}` : null;
}

export function photoUrl(photo: { storage_path?: string | null; drive_id?: string | null; photo_crop?: SavedCrop | null; cover_crop?: SavedCrop | null }, size = 400, use: 'photo' | 'cover' = 'photo'): string | null {
  // storage_path and both crops are the watermarked copies (lib/photo-files.ts);
  // the clean original is kept privately and never linked. A Drive-imported
  // photo shows its watermarked storage copy, not the Drive file itself.
  const path = (use === 'cover' ? photo.cover_crop?.path : null) || photo.photo_crop?.path || photo.storage_path;
  if (path) return `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/photos/${path}`;
  if (photo.drive_id) return `https://lh3.googleusercontent.com/d/${photo.drive_id}=w${size}`;
  return null;
}

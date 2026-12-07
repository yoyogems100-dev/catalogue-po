'use client';

import { useState } from 'react';
import DiscussionPhotos from '@/components/DiscussionPhotos';
import { ORDER_PHOTOS_MAX } from '@/lib/order-photos';

// "Attach photos" for an order: each picked photo uploads straight away and
// shows as a thumbnail (tap to enlarge, × to remove). The list of saved paths
// goes to the order when it is sent or saved.
export default function OrderPhotoPicker({ photos, onChange, uploadUrl, disabled = false, onError, onBusy, hint }: {
  photos: string[];
  onChange: (next: string[]) => void;
  /** /api/orders/photos for buyers, /api/admin/orders/photos for the team. */
  uploadUrl: string;
  disabled?: boolean;
  onError: (message: string) => void;
  onBusy?: (busy: boolean) => void;
  hint?: string;
}) {
  const [uploading, setUploading] = useState(0);

  async function add(files: FileList | null) {
    const picked = Array.from(files || []);
    if (!picked.length) return;
    const room = ORDER_PHOTOS_MAX - photos.length;
    if (room <= 0) return onError(`Up to ${ORDER_PHOTOS_MAX} photos per order.`);
    const take = picked.slice(0, room);
    const errors: string[] = [];
    let next = photos;
    setUploading(take.length); onBusy?.(true);
    for (const file of take) {
      const body = new FormData();
      body.append('file', file);
      try {
        const res = await fetch(uploadUrl, { method: 'POST', body });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.path) errors.push(data.error || `${file.name}: upload failed.`);
        else { next = [...next, data.path]; onChange(next); }
      } catch {
        errors.push(`${file.name}: upload failed -- check your connection.`);
      }
      setUploading((n) => n - 1);
    }
    onBusy?.(false);
    if (picked.length > room) errors.push(`Only ${ORDER_PHOTOS_MAX} photos per order -- ${picked.length - room} skipped.`);
    if (errors.length) onError(errors.join(' '));
  }

  const full = photos.length >= ORDER_PHOTOS_MAX;
  return (
    <div className="order-photos">
      <span className="order-photos-label">Photos {photos.length > 0 && <small>({photos.length}/{ORDER_PHOTOS_MAX})</small>}</span>
      {hint && !photos.length && <small className="order-photos-hint">{hint}</small>}
      <div className="order-photos-row">
        <DiscussionPhotos paths={photos} label="Order" onRemove={disabled || uploading ? undefined : (p) => onChange(photos.filter((x) => x !== p))} />
        {!full && (
          <label className={`btn-ghost order-photo-add${uploading || disabled ? ' is-disabled' : ''}`}>
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M4 7h3l2-3h6l2 3h3v13H4z" /><circle cx="12" cy="13" r="4" /></svg>
            {uploading ? `Uploading ${uploading}…` : photos.length ? 'Add more' : 'Attach photos'}
            <input type="file" accept="image/*" multiple hidden disabled={!!uploading || disabled}
              onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
          </label>
        )}
      </div>
    </div>
  );
}

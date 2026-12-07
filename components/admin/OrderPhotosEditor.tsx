'use client';

import { useState } from 'react';
import OrderPhotoPicker from '@/components/OrderPhotoPicker';

// Order page: the photos attached to this order. Adding or removing one saves
// straight away.
export default function OrderPhotosEditor({ orderId, initialPhotos, ready }: { orderId: number; initialPhotos: string[]; ready: boolean }) {
  const [photos, setPhotos] = useState(initialPhotos);
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);

  async function save(next: string[]) {
    const before = photos;
    setPhotos(next); setMessage(''); setSaving(true);
    const res = await fetch(`/api/admin/orders/${orderId}/photos`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ photos: next })
    }).catch(() => null);
    const data = await res?.json().catch(() => ({}));
    setSaving(false);
    if (!res?.ok) { setPhotos(before); setMessage(data?.error || 'Could not save the photos. Please try again.'); }
  }

  if (!ready) return null;
  return (
    <div style={{ marginTop: 10 }}>
      <OrderPhotoPicker photos={photos} onChange={save} uploadUrl="/api/admin/orders/photos" disabled={saving} onError={setMessage} />
      {message && <p style={{ fontSize: 12.5, color: '#a3341f', margin: '-6px 0 0' }}>{message}</p>}
    </div>
  );
}

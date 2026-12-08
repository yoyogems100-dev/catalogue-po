import 'server-only';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { demoSuppliers, trackingDemo } from '@/lib/china-tracking-demo';
import type { TrackingData } from '@/lib/china-tracking-server';
import type { Candidate, EditorSupplier } from './ChinaOrderEditor';

export async function editorSuppliers(): Promise<EditorSupplier[]> {
  if (trackingDemo()) return demoSuppliers();
  const { data } = await supabaseAdmin.from('suppliers').select('*').is('deleted_at', null).order('name');
  return (data || []).map((s: { id: number; name: string; country?: string | null; active?: boolean | null }) => ({ id: s.id, name: s.name, country: s.country ?? null, active: s.active !== false }));
}

/** Open buyer lines to link, plus any line already linked (so its chip has a name). */
export function editorCandidates(data: TrackingData): Candidate[] {
  return data.customerLines
    .filter((l) => l.left > 0 || l.sources.length > 0)
    .map((l) => ({ id: l.id, buyer: l.buyer, orderId: l.orderId, description: l.description, left: l.left, linkedElsewhere: l.sources.length > 0 }));
}

export function openShipments(data: TrackingData) {
  return data.shipments.filter((s) => s.status !== 'received').map((s) => ({ id: s.id, label: s.label }));
}

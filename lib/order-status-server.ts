import 'server-only';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { JAIPUR_SKIPPED, isOrderStatus, milestoneLabel, stagesFor } from '@/lib/order-milestones';
import { getStageSets, jaipurOrderIds } from '@/lib/order-stages-server';
import { sendPushToCustomer } from '@/lib/expo-push';

export const MAX_BULK_ORDERS = 200;

export type StatusChangeResult = {
  updated: number[];
  /** Jaipur dispatches asked to take a China-only step; left as they were. */
  skipped: number[];
  /** Not found, already in the bin, or the save failed. */
  failed: number[];
};

/**
 * Sets one status on several orders, records each in the status history and
 * sends the free in-app push to their buyers. No WhatsApp: that stays a manual
 * click per order. Orders already at the status are counted as updated but
 * get no history row or push.
 */
export async function setOrderStatuses(orderIds: number[], status: string): Promise<StatusChangeResult | { error: string }> {
  if (!isOrderStatus(status)) return { error: 'Invalid status' };
  const ids = [...new Set(orderIds)].filter((n) => Number.isSafeInteger(n) && n > 0);
  if (!ids.length) return { error: 'No orders chosen' };
  if (ids.length > MAX_BULK_ORDERS) return { error: `Choose at most ${MAX_BULK_ORDERS} orders at a time` };

  const [{ data: rows, error }, jaipur, stageSets] = await Promise.all([
    supabaseAdmin.from('orders').select('id, status, customer_id').in('id', ids).is('deleted_at', null),
    jaipurOrderIds(ids),
    getStageSets()
  ]);
  if (error) return { error: error.message };

  const found = new Map((rows || []).map((r: any) => [Number(r.id), r]));
  const result: StatusChangeResult = { updated: [], skipped: [], failed: ids.filter((id) => !found.has(id)) };
  const skipped = new Set(JAIPUR_SKIPPED.has(status) ? ids.filter((id) => jaipur.has(id)) : []);
  result.skipped = ids.filter((id) => found.has(id) && skipped.has(id));
  const unchanged = ids.filter((id) => found.has(id) && !skipped.has(id) && found.get(id).status === status);
  const toChange = ids.filter((id) => found.has(id) && !skipped.has(id) && found.get(id).status !== status);

  if (toChange.length) {
    const { data: saved, error: updateError } = await supabaseAdmin
      .from('orders')
      .update({ status, updated_at: new Date().toISOString() })
      .in('id', toChange)
      .is('deleted_at', null)
      .select('id');
    if (updateError) return { error: updateError.message };
    const savedIds = new Set((saved || []).map((r: any) => Number(r.id)));
    const changed = toChange.filter((id) => savedIds.has(id));
    result.failed.push(...toChange.filter((id) => !savedIds.has(id)));
    result.updated.push(...changed);
    if (changed.length) {
      await supabaseAdmin.from('order_status_history').insert(changed.map((order_id) => ({ order_id, status })));
      // Push is free and low-risk, so it stays automatic as on the single
      // order; it never blocks or fails the status change.
      for (const id of changed) {
        const customerId = found.get(id).customer_id;
        if (!customerId) continue;
        const label = milestoneLabel(status, stagesFor(stageSets, jaipur.has(id)));
        sendPushToCustomer(customerId, 'Order update', `Your YOYO GEMS order #${id} is now: ${label}`, { orderId: id, status }).catch(() => {});
      }
    }
  }
  result.updated.push(...unchanged);
  result.updated.sort((a, b) => a - b);
  return result;
}

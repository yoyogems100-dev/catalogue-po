import { supabaseAdmin } from '@/lib/supabase-admin';
import { fetchAllRows } from '@/lib/fetch-all-rows';
import { specText } from '@/lib/order-specs';
import { adminColorLabel, fetchAdminColorCodes } from '@/lib/color-admin-codes';
import { searchOrders, type OrderSearchResult } from '@/lib/order-search';

/** Orders (not in the bin) matching the search, or null when they could not be loaded. */
export async function findOrders(query: string): Promise<OrderSearchResult | null> {
  const [orders, items] = await Promise.all([
    fetchAllRows<any>((from, to) => supabaseAdmin.from('orders')
      .select('id, contact_name, customers!orders_customer_id_fkey(name, company, phone, place)', { count: 'exact' })
      .is('deleted_at', null).order('id').range(from, to)),
    fetchAllRows<any>((from, to) => supabaseAdmin.from('order_items')
      .select('order_id, quantity, custom_size, order_specs, note, color_id, categories(name), shapes(name), shape_sizes(size_mm), colors(name), suppliers(name, company)', { count: 'exact' })
      .order('id').range(from, to))
  ]);
  if (orders.error || items.error) return null;
  const codes = await fetchAdminColorCodes(supabaseAdmin, [...new Set((items.data || []).map((i) => i.color_id).filter(Boolean))]);
  return searchOrders(
    query,
    (orders.data || []).map((o) => ({
      id: o.id,
      texts: [o.contact_name, o.customers?.name, o.customers?.company, o.customers?.place],
      phone: o.customers?.phone
    })),
    (items.data || []).map((i) => {
      const size = i.custom_size || i.shape_sizes?.size_mm || null;
      const colour = i.colors?.name ? adminColorLabel(i.colors.name, codes[i.color_id]) : null;
      const spec = specText(i.order_specs);
      return {
        orderId: i.order_id,
        texts: [i.categories?.name, i.shapes?.name, colour, spec, i.note, i.suppliers?.name, i.suppliers?.company],
        size,
        quantity: i.quantity,
        label: [i.categories?.name, spec, i.shapes?.name, size && `${size} mm`, colour].filter(Boolean).join(' · ')
      };
    })
  );
}

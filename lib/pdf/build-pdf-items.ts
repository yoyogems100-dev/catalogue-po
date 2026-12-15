import type { PdfItem } from './OrderPdfDocument';

// Pulled out of app/api/admin/orders/[id]/pdf/route.ts so it's unit-testable:
// order_items rows carry supplier_id/cost_price/cost_currency (internal-only
// fields -- the owner never reveals supplier or cost price to a customer),
// and this is the one place that decides what actually reaches the
// customer-facing PDF. Keeping the allow-list explicit here, rather than
// spreading the raw row, is what makes that guarantee something a test can
// actually check instead of just trusting the route body.
export function buildPdfItems(
  items: any[],
  maps: {
    categoryName: Record<number, string>;
    shapeName: Record<number, string>;
    sizeMm: Record<number, string>;
    colorName: Record<number, string>;
    /** JPEG data URLs of colour reference photos, keyed by colour id. */
    colorPhoto?: Record<number, string | null>;
  },
  qtyUnitOf: (categoryId: number) => string | null = () => null
): PdfItem[] {
  return (items || []).map((it: any) => ({
    categoryName: maps.categoryName[it.category_id] || '—',
    shapeName: maps.shapeName[it.shape_id] || '—',
    sizeMm: maps.sizeMm[it.shape_size_id] || it.custom_size || '—',
    colorName: maps.colorName[it.color_id] || '—',
    colorPhoto: maps.colorPhoto?.[it.color_id] || null,
    orderSpecs: it.order_specs || null,
    note: it.note || null,
    quantity: it.quantity,
    qtyUnit: qtyUnitOf(it.category_id),
    unitPrice: it.unit_price != null ? Number(it.unit_price) : null,
    requestType: it.request_type || 'Place Order'
  }));
}

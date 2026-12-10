// Order PDFs (order summary / quotation, and invoice) name the buyer, their
// phone, company and prices, so they live in a PRIVATE storage bucket and are
// only handed out by app/po/account/orders/[id]/pdf/route.ts after it checks
// who is asking. They used to sit in the public `photos` bucket under
// order-pdfs/, at addresses anyone could guess.
//
// Pure helpers here (no database), so tests and the client-safe link builder
// can use them; the storage calls are in lib/order-docs-server.ts.

export const ORDER_DOCS_BUCKET = 'order-docs';
export type OrderDocKind = 'order' | 'invoice';

/** The file name inside the private bucket (and, before, under photos/order-pdfs/). */
export function orderDocFileName(orderId: number, kind: OrderDocKind) {
  return `${kind}-${orderId}.pdf`;
}

/**
 * The link saved on the order and sent on WhatsApp. It sits under /po, so a
 * signed-out buyer is sent to sign in and brought back to the PDF. `v` changes
 * on every regeneration so browsers don't show the previous copy.
 */
export function orderDocUrl(orderId: number, kind: OrderDocKind, version: number = Date.now()) {
  return `https://www.yoyogems.co.in/po/account/orders/${orderId}/pdf?kind=${kind}&v=${version}`;
}

export function parseOrderDocKind(value: string | null | undefined): OrderDocKind | null {
  return value === 'order' || value === 'invoice' ? value : value == null || value === '' ? 'order' : null;
}

/**
 * Who may open an order's PDF. Admin: any. A buyer: only the order summary
 * (not the invoice, which the team sends themselves), and only for an order
 * on their own account -- or one they placed for someone else, or any order
 * when the team has let them order for other customers.
 */
export function mayOpenOrderDoc(opts: {
  kind: OrderDocKind;
  isAdmin: boolean;
  session: { customerId: number; actorId: number } | null;
  order: { customer_id: number | null; placed_by_customer_id?: number | null };
  actorOrdersForOthers: boolean;
}) {
  const { kind, isAdmin, session, order, actorOrdersForOthers } = opts;
  if (isAdmin) return true;
  if (!session || kind !== 'order') return false;
  if (order.customer_id != null && (order.customer_id === session.customerId || order.customer_id === session.actorId)) return true;
  if (order.placed_by_customer_id != null && order.placed_by_customer_id === session.actorId) return true;
  return actorOrdersForOthers;
}

// Part deliveries on an order line: how much has gone out and what is left.
// Stored as order_items.sent_qty / needs_check. Before that migration runs the
// columns are simply absent and every line reads as nothing sent.

export type LineState = 'pending' | 'part' | 'sent';

export function sentOf(row: { sent_qty?: number | null }): number {
  const n = Number(row.sent_qty ?? 0);
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
}

export function lineState(quantity: number, sent: number): LineState {
  if (sent <= 0) return 'pending';
  return quantity > 0 && sent < quantity ? 'part' : 'sent';
}

export function balanceOf(quantity: number, sent: number): number {
  return Math.max(0, quantity - sent);
}

/** Whether a database row carries the fulfilment columns yet. */
export function hasFulfilmentColumns(row: object | null | undefined): boolean {
  return !!row && 'sent_qty' in row;
}

/** A requested amount sent, as a whole number from 0 up to the line's quantity. */
export function parseSent(value: unknown, quantity: number): number | null {
  const n = typeof value === 'number' ? value : typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value) : NaN;
  if (!Number.isSafeInteger(n) || n < 0) return null;
  return quantity > 0 ? Math.min(n, quantity) : n;
}

// ---------------------------------------------------------------------------
// Each line's own status (order_items.line_status), apart from the order's.

export const LINE_STATUSES = ['placed', 'dispatched', 'sent'] as const;
export type LineStatus = (typeof LINE_STATUSES)[number];
export const LINE_STATUS_LABEL: Record<LineStatus, string> = {
  placed: 'Placed',
  dispatched: 'Dispatched from China',
  sent: 'Sent to customer'
};

export function isLineStatus(value: unknown): value is LineStatus {
  return typeof value === 'string' && (LINE_STATUSES as readonly string[]).includes(value);
}

/** A row's line status, or null before the line-status migration has run. */
export function lineStatusOf(row: { line_status?: string | null } | null | undefined): LineStatus | null {
  if (!row || !('line_status' in row)) return null;
  return isLineStatus(row.line_status) ? row.line_status : 'placed';
}

/**
 * Keeps the status and the sent amount telling the same story:
 * fully sent means "Sent to customer"; a line marked Sent that is then
 * set back below its quantity was at least dispatched.
 */
export function statusAfterSent(current: LineStatus, sent: number, quantity: number): LineStatus {
  if (quantity > 0 && sent >= quantity) return 'sent';
  if (current === 'sent') return 'dispatched';
  return current;
}

/**
 * Marking a line "Sent to customer" counts its whole quantity as sent; moving
 * a fully sent line back to an earlier status counts nothing as sent. A part
 * amount is kept.
 */
export function sentAfterStatus(status: LineStatus, currentSent: number, quantity: number): number {
  if (quantity <= 0) return currentSent;
  if (status === 'sent') return quantity;
  return currentSent >= quantity ? 0 : currentSent;
}

// "Order date" in Admin > New order: defaults to today and can be set to a
// past day, so an old order taken on paper or the phone can be entered with
// the day it was really placed. Dates are India time (YYYY-MM-DD).

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
export const EARLIEST_ORDER_DATE = '2020-01-01';

/** Today in India, as YYYY-MM-DD. */
export function todayInIndia(now = new Date()): string {
  return new Date(now.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);
}

/**
 * The timestamp to store for a chosen order date: null for today (the order
 * keeps the real time it was entered), noon India time for a past day, or an
 * error for a bad or future date.
 */
export function orderDateTimestamp(raw: unknown, now = new Date()): { at: string | null } | { error: string } {
  if (raw === undefined || raw === null || raw === '') return { at: null };
  const m = typeof raw === 'string' ? DAY.exec(raw) : null;
  if (!m) return { error: 'Enter the order date as a day, e.g. 2026-12-01.' };
  const check = new Date(`${raw}T00:00:00Z`);
  if (Number.isNaN(check.getTime()) || check.toISOString().slice(0, 10) !== raw) return { error: 'That order date is not a real day.' };
  const today = todayInIndia(now);
  if (raw > today) return { error: 'The order date can’t be in the future.' };
  if (raw < EARLIEST_ORDER_DATE) return { error: `The order date can’t be before ${EARLIEST_ORDER_DATE}.` };
  if (raw === today) return { at: null };
  return { at: `${raw}T12:00:00+05:30` };
}

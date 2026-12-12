// The Accessories editor and the Download PDF button sit side by side on the admin
// page. The editor publishes its edits here as they change, so the PDF always prints
// what is on screen (names, descriptions, sections, hidden...) -- saved or not --
// instead of what was saved when the page was opened.
import type { AccessoryOverrides } from '@/lib/accessories/overrides';

export type LiveEdits = { ov: AccessoryOverrides; dirty: boolean };
let last: LiveEdits | null = null;
const subs = new Set<(e: LiveEdits) => void>();

export function publishEdits(e: LiveEdits) {
  last = e;
  for (const f of subs) f(e);
}
export function subscribeEdits(f: (e: LiveEdits) => void) {
  subs.add(f);
  if (last) f(last);
  return () => { subs.delete(f); };
}

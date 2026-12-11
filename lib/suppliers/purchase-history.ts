import type { TallyData } from '@/lib/tally/types';
import { categoryForTallyItem } from './tally-groups';

// What each supplier has sold you, worked out from the Tally purchase lines.
// Only item names, how often and when -- never prices: those stay behind the
// Tally password in the Tally portal.

export type BoughtItem = { item: string; times: number; last: string };
export type PartyHistory = { items: BoughtItem[]; categories: Set<number> };

/** Tally party name (lower case) → what you bought from them, newest first. */
export function purchaseHistory(data: TallyData): Map<string, PartyHistory> {
  const groupOf = new Map(data.stock.map((s) => [String(s[0]).toLowerCase(), String(s[1] || '')]));
  const byParty = new Map<string, { items: Map<string, BoughtItem>; categories: Set<number> }>();
  for (const line of data.purchases) {
    const party = data.parties[line[2]]?.name;
    const item = data.items[line[3]];
    if (!party || !item) continue;
    const key = party.trim().toLowerCase();
    let h = byParty.get(key);
    if (!h) byParty.set(key, (h = { items: new Map(), categories: new Set() }));
    const have = h.items.get(item);
    if (have) { have.times += 1; if (line[0] > have.last) have.last = line[0]; }
    else h.items.set(item, { item, times: 1, last: line[0] });
    const cat = categoryForTallyItem(item, groupOf.get(item.toLowerCase()) || '');
    if (cat !== null) h.categories.add(cat);
  }
  const out = new Map<string, PartyHistory>();
  for (const [k, h] of byParty) {
    out.set(k, { items: [...h.items.values()].sort((a, b) => (a.last < b.last ? 1 : a.last > b.last ? -1 : b.times - a.times)), categories: h.categories });
  }
  return out;
}

/** Normalise "6*6", "6 x 6", "6X6" alike so a search finds the item either way. */
const norm = (s: string) => s.toLowerCase().replace(/\s*[x*×]\s*/g, '*').replace(/\s+/g, ' ').trim();

/** Items whose name contains every word of the search (any order). */
export function matchingItems(items: BoughtItem[], q: string): BoughtItem[] {
  const words = norm(q).split(' ').filter(Boolean);
  if (!words.length) return [];
  return items.filter((it) => { const n = norm(it.item); return words.every((w) => n.includes(w)); });
}

import { listProfit } from '@/lib/price-formula';

/**
 * Crushed Ice has no supplier cost saved, so its lists are measured against
 * each other: the lowest list is the base, and every other list says how much
 * more it charges in each price column. Admin > Pricing only; PDFs, saved
 * names and file names never carry it.
 */
export type ListEntry = { s: number; g: number; p: number };
export type ListComparison = {
  /** Ids of the lowest list, and any with exactly the same prices (0 = the default prices). */
  base: number[];
  /** List id -> percent over the base per column, in column order; null = nothing to compare. */
  increase: Record<number, (number | null)[]>;
};

export function compareLists(lists: { id: number; entries: ListEntry[] }[], columnIds: number[]): ListComparison | null {
  const usable = lists.map((l) => ({ id: l.id, cells: new Map(l.entries.filter((e) => e.p > 0 && columnIds.includes(e.g)).map((e) => [`${e.s}:${e.g}`, Number(e.p)])) }))
    .filter((l) => l.cells.size);
  if (usable.length < 2) return null;
  // Lowest across the prices every list has, each price counting the same.
  const shared = [...usable[0].cells.keys()].filter((k) => usable.every((l) => l.cells.has(k)));
  if (!shared.length) return null;
  const level = (l: typeof usable[number]) => shared.reduce((sum, k) => sum + l.cells.get(k)! / usable[0].cells.get(k)!, 0);
  const lowest = usable.reduce((a, b) => (level(b) < level(a) - 1e-9 ? b : a));

  const increase: ListComparison['increase'] = {};
  for (const l of usable) {
    increase[l.id] = columnIds.map((g) => {
      const pairs = [...l.cells].filter(([k]) => k.endsWith(`:${g}`) && lowest.cells.has(k)).map(([k, price]) => ({ price, cost: lowest.cells.get(k)! }));
      if (pairs.every((p) => p.price === p.cost)) return pairs.length ? 0 : null;
      // The whole percent it was raised by, seen through the rounding up; else the overall difference.
      return Math.round(listProfit(pairs)!.percent);
    });
  }
  const same = (l: typeof usable[number]) => l.cells.size === lowest.cells.size && [...l.cells].every(([k, p]) => lowest.cells.get(k) === p);
  return { base: usable.filter(same).map((l) => l.id), increase };
}

export const percentText = (p: number) => (p === 0 ? 'same' : `${p > 0 ? '+' : '−'}${Math.abs(p)}%`);

/** "A, B, C +25%" for the menu: columns with the same increase together, unchanged ones left out. */
export function increaseLabel(increase: (number | null)[] | undefined, letters: string[]): string {
  const groups = new Map<number, string[]>();
  (increase || []).forEach((p, i) => { if (p) groups.set(p, [...(groups.get(p) || []), letters[i]]); });
  return [...groups].map(([p, cols]) => `${cols.join(', ')} ${percentText(p)}`).join(' · ');
}

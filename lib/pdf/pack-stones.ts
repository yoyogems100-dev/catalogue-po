/** Each price group's colours, one stone each. */
export type PriceListColorStones = { name: string; stones: { color: string; image: string | null }[] }[];

// Stones across a landscape page, and how wide each one's cell is (pt).
export const STONES_PER_ROW = 13;
export const STONE_CELL = 59.8;

/** Groups packed into rows of STONES_PER_ROW, each in the first row with room; a bigger group gets a row and wraps. */
export function packStones(groups: PriceListColorStones): PriceListColorStones[] {
  const rows: { used: number; groups: PriceListColorStones }[] = [];
  for (const g of groups.filter((x) => x.stones.length)) {
    const n = g.stones.length;
    const row = rows.find((r) => r.used + n <= STONES_PER_ROW);
    if (row) { row.used += n; row.groups.push(g); } else rows.push({ used: n, groups: [g] });
  }
  return rows.map((r) => r.groups);
}

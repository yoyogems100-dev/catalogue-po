import type { PriceListData, PriceListRow } from './PriceListPdfDocument';

// A one-price list this long (YOTCF: 442 sizes) ran to dozens of pages with a
// size and a price per line, so it prints several size/price pairs side by
// side, read down each column and then across. Shorter lists keep the plain table.
export const PAIRS_FROM_ROWS = 80;

/**
 * A long list whose sizes are each priced in only one colour column
 * (Moissanite: Round is DEF up to 2.5 mm and G from 3 mm) would be mostly
 * dashes as a wide table. It becomes one table per shape and colour, which
 * then prints as size/price pairs. Any other list is returned unchanged.
 */
export function splitByColour(data: PriceListData): PriceListData {
  const rows = data.sections.flatMap((s) => s.rows);
  const priced = (r: PriceListRow) => data.groups.filter((g) => (r.prices[g.id] ?? null) !== null).length;
  if (data.groups.length < 2 || rows.length < PAIRS_FROM_ROWS || rows.some((r) => priced(r) > 1)) return data;
  return {
    ...data,
    showShapeHeadings: true,
    // Each heading names its colour, so the colour key would only repeat it.
    groups: [{ id: 0, name: 'Price' }],
    sections: data.sections.flatMap((s) => data.groups
      .map((g) => ({
        ...s,
        shapeName: `${s.shapeName} · ${g.name}`,
        rows: s.rows.filter((r) => (r.prices[g.id] ?? null) !== null).map((r) => ({ sizeMm: r.sizeMm, prices: { 0: r.prices[g.id] } }))
      }))
      .filter((part) => part.rows.length > 0))
  };
}

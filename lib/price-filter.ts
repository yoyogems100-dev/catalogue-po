/**
 * Search helpers for the admin price grids: find colours by code or name
 * ("g47", "G-5, mint") and sizes however they are typed ("6*8", "6×8", "6x8").
 */

/** "6*8", "6 × 8", "6X8" -> "6x8"; "1.50" -> "1.5". */
export function normalizeSize(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/mm/g, '')
    .replace(/[*×✕\s]+/g, 'x')
    .replace(/x+/g, 'x')
    .replace(/^x|x$/g, '')
    .split('x')
    .map((part) => (part !== '' && !Number.isNaN(Number(part)) ? String(Number(part)) : part))
    .join('x');
}

/** A size matches when equal once normalised, or when the search is a prefix of one side ("6" finds 6x8). */
export function sizeMatches(sizeMm: string, query: string): boolean {
  const q = normalizeSize(query);
  if (!q) return true;
  const s = normalizeSize(sizeMm);
  return s === q || s.startsWith(`${q}x`);
}

/** Splits "g47, G-5 mint" into search words. */
export function searchTokens(query: string): string[] {
  return query.split(/[,;\s]+/).map((t) => t.trim()).filter(Boolean);
}

/** "g47" / "G-5" / "g 05" -> "G-47" / "G-05"; anything else is null. */
export function normalizeCode(token: string): string | null {
  const m = token.trim().match(/^([a-z]{1,3})\s*-?\s*(\d{1,3})$/i);
  if (!m) return null;
  return `${m[1].toUpperCase()}-${m[2].padStart(2, '0')}`;
}

/** Does a colour (code + name) match any search word: exact code, or a word of its name. */
export function colourMatches(colour: { code: string; name: string }, tokens: string[]): boolean {
  if (!tokens.length) return true;
  const code = normalizeCode(colour.code) || colour.code.toUpperCase();
  const name = colour.name.toLowerCase();
  return tokens.some((t) => {
    const asCode = normalizeCode(t);
    if (asCode) return asCode === code;
    return t.length >= 2 && (name.includes(t.toLowerCase()) || colour.code.toLowerCase() === t.toLowerCase());
  });
}

/** Orders sizes by their numbers: 1.0, 1.1, 1.25, 1.5, 1.10 → 1.0, 1.1, 1.10, 1.25, 1.5; "6x8" by 6 then 8. */
export function compareSizes(a: string, b: string): number {
  const pa = normalizeSize(a).split('x').map(Number);
  const pb = normalizeSize(b).split('x').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? -1, y = pb[i] ?? -1;
    if (Number.isNaN(x) || Number.isNaN(y)) return a.localeCompare(b, undefined, { numeric: true });
    if (x !== y) return x - y;
  }
  return 0;
}

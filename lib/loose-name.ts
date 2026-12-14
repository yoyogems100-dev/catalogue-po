// "Ruby #5", "Ruby#5", "ruby 5" and "ruby5" are the same colour to whoever is
// typing. Spaces, # and dashes never decide whether a search finds a name.

/** Lower case, letters and numbers only. Two numbers keep a gap: "1 2" is not "12". */
export function looseKey(s: string): string {
  return s.toLowerCase().replace(/[*×]/g, 'x')
    .replace(/(\d)[^\p{L}\p{N}.]+(?=\d)/gu, '$1 ')
    .replace(/[^\p{L}\p{N}. ]+/gu, '')
    .replace(/ (?!\d)|(?<!\d) /g, '');
}

/** The name holds what was typed, as typed or with the spacing ignored (from a word's start). */
export function looseIncludes(name: string, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q || name.toLowerCase().includes(q)) return true;
  const key = looseKey(q);
  if (!key) return false;
  for (const m of name.matchAll(/(?<![\p{L}\p{N}])[\p{L}\p{N}]/gu)) {
    if (looseKey(name.slice(m.index)).startsWith(key)) return true;
  }
  return false;
}

/**
 * Two names that differ only in spacing, dashes or capitals. The # stays:
 * "#46" (nano crystal) and "46#" (corundum) are different stones.
 */
export const sameNameKey = (s: string) => s.toLowerCase().replace(/[\s\-_]+/g, '');

/** A database ILIKE pattern wide enough for any spacing; filter the rows with looseIncludes or sameNameKey. */
export const looseLike = (s: string) => `%${[...s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')].join('%')}%`;

/** "ruby5" typed as one word: its letters and its number. Null when it isn't that. */
export function splitWordNumber(token: string): [string, string] | null {
  const m = token.match(/^([a-z]{3,})(\d[a-z0-9.]*)$/);
  return m ? [m[1], m[2]] : null;
}

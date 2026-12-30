// Reads a stone list for the WhatsApp agent with the same reader as "Paste
// your list" (lib/paste-order.ts), so quantities and sizes are never retyped
// by the AI: it hands over the owner's own lines, and only says which stone or
// colour a list without one means.
import type { CatalogueMap } from '../catalogue-map';
import { gradeSpec, type OrderSpecs } from '../order-specs';
import { parsePastedList, resolveAll, isReady, type PastePick, type ResolveContext } from '../paste-order';
import { nameWords } from '../customer-match';

export type LineFix = { line: number; stone_id?: number; colour_id?: number; shape_id?: number; size_id?: number; quantity?: number; quality?: string };
export type CartLine = {
  categoryId: number; categoryName: string; shapeId: number; shapeName: string; sizeId: number; sizeMm: string;
  colorId: number; colorName: string; qty: number; qtyUnit?: string | null; grade: string | null; note: string | null;
  orderSpecs?: OrderSpecs;
};
export type ReadLine = {
  line: number; text: string; stone: string | null; colour: string | null; shape: string | null; size: string | null;
  quantity: number | null; quality: string | null; note?: string; missing: string[]; problem?: string;
  choices?: Record<string, string[]>;
};
export type ReadResult = { lines: ReadLine[]; cart: CartLine[]; complete: boolean; ignored: string[]; remarks: string[] };

const squash = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

/** Taught words swapped in as whole words: "pan" -> "pear". Longest first; never re-swapped. */
export function applyWords(text: string, words: { phrase: string; meaning: string }[]): string {
  const list = words.filter((w) => w.phrase.trim() && w.meaning.trim()).sort((a, b) => b.phrase.length - a.phrase.length);
  if (!list.length) return text;
  const escape = (s: string) => s.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  const byPhrase = new Map(list.map((w) => [squash(w.phrase), w.meaning]));
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${list.map((w) => escape(w.phrase)).join('|')})(?![\\p{L}\\p{N}])`, 'giu');
  return text.replace(re, (hit) => byPhrase.get(squash(hit)) ?? hit);
}

/** True when `line` stands on its own inside `text` ("sq 2- 300" is not in "sq 2- 3000"). */
function saidIn(text: string, line: string): boolean {
  for (let at = text.indexOf(line); at !== -1; at = text.indexOf(line, at + 1)) {
    const before = text[at - 1] || ' ', after = text[at + line.length] || ' ';
    if (!/[\p{L}\p{N}.]/u.test(before) && !/[\p{L}\p{N}]/u.test(after) && !(after === '.' && /\d/.test(text[at + line.length + 1] || ''))) return true;
  }
  return false;
}

const numbered = (text: string) => text.split('\n').map(squash).filter((l) => /\d/.test(l));

/** Lines carrying numbers that the owner never wrote: the AI must copy, not retype. */
export function inventedLines(listText: string, ownerMessages: string[]): string[] {
  const said = ownerMessages.map(squash);
  return numbered(listText).filter((l) => !said.some((m) => saidIn(m, l)));
}

/** Numbered lines in the same messages that the AI did not carry over, so the owner is told. */
export function leftOut(listText: string, ownerMessages: string[]): string[] {
  const used = numbered(listText);
  const out = new Set<string>();
  for (const message of ownerMessages) {
    const lines = numbered(message);
    const taken = lines.map((l) => used.some((u) => saidIn(l, u) || saidIn(u, l)));
    if (taken.filter(Boolean).length) lines.forEach((l, i) => { if (!taken[i]) out.add(l); });
  }
  return [...out];
}

export function readList(
  text: string,
  map: CatalogueMap,
  opts: { stoneId?: number | null; colourId?: number | null; fixes?: LineFix[]; words?: { phrase: string; meaning: string }[]; ctx?: ResolveContext; unitOf?: (categoryId: number) => string | null } = {}
): ReadResult {
  const parsed = parsePastedList(applyWords(text, opts.words || []), map);
  const picks: Record<string, PastePick> = {};
  parsed.rows.forEach((row, i) => {
    const fix = opts.fixes?.find((f) => f.line === i + 1);
    const pick: PastePick = {};
    // The whole-list stone and colour only fill what the line leaves open.
    if (opts.stoneId && (!row.hints.categoryIds || row.hints.stoneFromColour)) pick.categoryId = opts.stoneId;
    if (opts.colourId && !row.hints.colorIds.length) pick.colorId = opts.colourId;
    if (fix?.stone_id) pick.categoryId = fix.stone_id;
    if (fix?.colour_id) pick.colorId = fix.colour_id;
    if (fix?.shape_id) pick.shapeId = fix.shape_id;
    if (fix?.size_id) pick.sizeId = fix.size_id;
    if (fix?.quantity) pick.qty = fix.quantity;
    if (fix?.quality) pick.grade = fix.quality;
    picks[row.key] = pick;
  });
  const resolved = resolveAll(parsed.rows, picks, map, opts.ctx);
  const name = (list: { id: number; name: string }[], id: number | null) => list.find((x) => x.id === id)?.name ?? null;
  const size = (id: number | null) => map.sizes.find((s) => s.id === id)?.sizeMm ?? null;
  // Until the stone is known the reader leaves the rest open: show what the line itself says.
  const written = (list: { id: number; name: string }[], ids: number[]) => ids.map((id) => name(list, id)).filter(Boolean).slice(0, 4).join(' or ') || null;
  const few = (ids: number[], label: (id: number) => string | null) => ids.slice(0, 25).map((id) => `${id}=${label(id)}`);

  const cart: CartLine[] = [];
  const lines = parsed.rows.map((row, i): ReadLine => {
    const r = resolved[i];
    const note = row.hints.note.trim() || null;
    const out: ReadLine = {
      line: i + 1, text: row.raw, stone: name(map.categories, r.categoryId), colour: name(map.colors, r.colorId) ?? written(map.colors, row.hints.colorIds),
      shape: name(map.shapes, r.shapeId) ?? written(map.shapes, row.hints.shapeIds), size: size(r.sizeId) ?? row.hints.sizeText, quantity: r.qty, quality: r.grade, missing: [...r.missing]
    };
    if (note) out.note = note;
    if (r.problem) out.problem = r.problem;
    if (r.ownPage) { out.missing.push('own page'); out.problem = `${out.stone} needs extra options, so it has to be entered on the website.`; }
    const choices: Record<string, string[]> = {};
    if (r.missing.includes('stone')) choices.stone = few(r.categoryChoices, (id) => name(map.categories, id));
    if (r.missing.includes('colour')) choices.colour = few(r.colorChoices, (id) => name(map.colors, id));
    if (r.missing.includes('shape')) choices.shape = few(r.shapeChoices, (id) => name(map.shapes, id));
    if (r.missing.includes('size')) choices.size = few(r.sizeChoices, size);
    if (r.gradeChoices.length && !r.grade) choices.quality_optional = r.gradeChoices;
    if (Object.keys(choices).length) out.choices = choices;
    if (isReady(r)) {
      cart.push({
        categoryId: r.categoryId!, categoryName: out.stone!, shapeId: r.shapeId!, shapeName: out.shape!, sizeId: r.sizeId!, sizeMm: size(r.sizeId)!,
        colorId: r.colorId!, colorName: out.colour!, qty: r.qty!, qtyUnit: opts.unitOf?.(r.categoryId!) ?? null, grade: r.grade, note,
        ...(r.grade ? { orderSpecs: gradeSpec(r.grade) as OrderSpecs } : {})
      });
    }
    return out;
  });
  return { lines, cart, complete: lines.length > 0 && cart.length === lines.length, ignored: parsed.ignored, remarks: parsed.remarks || [] };
}

export type AgentCustomer = { id: number; name: string | null; company: string | null; place: string | null };

/** Who "sm" could be: a taught name first, then whole words, word starts and initials. */
export function findCustomers(query: string, customers: AgentCustomer[], taught: { phrase: string; customer_id: number | null }[], limit = 8): { customer: AgentCustomer; why: string }[] {
  const q = squash(query);
  const known = taught.find((t) => t.phrase === q);
  const direct = known && customers.find((c) => c.id === known.customer_id);
  if (direct) return [{ customer: direct, why: 'you taught me this name' }];
  const typed = nameWords(query);
  if (!typed.length) return [];
  const rank = { 'exact name': 0, 'whole word': 1, 'word start': 2, initials: 3 } as const;
  const found: { customer: AgentCustomer; why: keyof typeof rank }[] = [];
  for (const customer of customers) {
    let best: keyof typeof rank | null = null;
    for (const field of [customer.name, customer.company, customer.place && `${customer.company || customer.name} ${customer.place}`]) {
      const words = nameWords(field);
      if (!words.length) continue;
      const why = words.join(' ') === typed.join(' ') ? 'exact name'
        : typed.every((t) => words.includes(t)) ? 'whole word'
        : typed.join('').length >= 3 && typed.every((t) => words.some((w) => w.startsWith(t))) ? 'word start'
        : typed.length === 1 && typed[0].length >= 2 && words.map((w) => w[0]).join('').startsWith(typed[0]) ? 'initials' : null;
      if (why && (!best || rank[why] < rank[best])) best = why;
    }
    if (best) found.push({ customer, why: best });
  }
  return found.sort((a, b) => rank[a.why] - rank[b.why]).slice(0, limit);
}

/** The stones a customer orders most, from their own past lines (newest orders first). */
export function usualStones(rows: { category_id: number | null; color_id: number | null; order_id: number }[], map: CatalogueMap, limit = 3) {
  const counts = new Map<string, { stone_id: number; colour_id: number; lines: number; last_order: number }>();
  for (const r of rows) {
    if (!r.category_id || !r.color_id) continue;
    const key = `${r.category_id}:${r.color_id}`;
    const c = counts.get(key) || { stone_id: r.category_id, colour_id: r.color_id, lines: 0, last_order: 0 };
    c.lines++; c.last_order = Math.max(c.last_order, r.order_id);
    counts.set(key, c);
  }
  return [...counts.values()]
    .map((c) => ({ ...c, stone: map.categories.find((x) => x.id === c.stone_id)?.name, colour: map.colors.find((x) => x.id === c.colour_id)?.name }))
    .filter((c) => c.stone && c.colour)
    .sort((a, b) => b.lines - a.lines || b.last_order - a.last_order).slice(0, limit);
}

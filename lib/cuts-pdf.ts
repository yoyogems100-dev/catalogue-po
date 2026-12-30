// The "cuts & colours" PDF: which photo goes under which cut, and the colour
// code printed below it. Shared by the admin dialog (which lets both be
// corrected before downloading) and the route that builds the PDF.

/** Categories whose photos are one stone of one cut in one colour. 47 = YOTCF. */
export const CUTS_PDF_CATEGORIES = [47];
export const CUTS_PDF_MAX_PHOTOS = 200;
const TEXT_MAX = 40;

export type CutsPdfItem = { photoId: number; cut: string; code: string };
type PhotoLike = {
  id: number;
  notes: string | null;
  shapeIds: number[];
  colorIds: number[];
  isCoverOnly?: boolean;
  parentPhotoId?: number | null;
};

/** "Birdnest Round · YOTCF-13" -> "Birdnest Round". Null when the note isn't in that form. */
export function cutFromNotes(notes: string | null | undefined): string | null {
  const [first, ...rest] = (notes || '').split('·');
  return rest.length && first.trim() ? first.trim().slice(0, TEXT_MAX) : null;
}

/**
 * The photos the PDF can print, each with its cut and code: the cut is the
 * part of the note before "·" (Birdnest, Starlight and Checker Board are all
 * the shape Round), else the photo's shape. Left out: cover-only photos,
 * extra angles, and photos with no single colour, such as whole-tray charts.
 */
export function cutsPdfItems(photos: PhotoLike[], shapes: { id: number; name: string }[], colors: { id: number; name: string }[]): CutsPdfItem[] {
  return photos.flatMap((p) => {
    if (p.isCoverOnly || p.parentPhotoId || p.colorIds.length !== 1) return [];
    const code = colors.find((c) => c.id === p.colorIds[0])?.name;
    if (!code) return [];
    const cut = cutFromNotes(p.notes) || shapes.find((s) => p.shapeIds.includes(s.id))?.name || 'Other';
    return [{ photoId: p.id, cut, code }];
  });
}

/** Cuts in first-seen order, each with its items by colour code (2 before 10). */
export function groupByCut<T extends { cut: string; code: string }>(items: T[]): { cut: string; items: T[] }[] {
  const groups = new Map<string, T[]>();
  for (const item of items) groups.set(item.cut, [...(groups.get(item.cut) || []), item]);
  return [...groups].map(([cut, list]) => ({ cut, items: [...list].sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true })) }));
}

/** Photos of a colour already shown in the same cut. They start unticked, so no code prints twice. */
export function repeatedColours(items: CutsPdfItem[]): Set<number> {
  const seen = new Set<string>();
  return new Set(items.filter((i) => { const key = `${i.cut}|${i.code}`; return seen.has(key) || !seen.add(key); }).map((i) => i.photoId));
}

/**
 * For a PDF of one cut: the colours it has no photo of, as photos of the one
 * other cut that shows the most of them ("Round", the plain cut, on a tie).
 * A colour the cut does have a photo of is never filled in, so unticking a
 * stone leaves its colour out.
 */
export function fillColours<T extends { cut: string; code: string }>(cutCodes: string[], others: T[]): T[] {
  const have = new Set(cutCodes);
  const lists = groupByCut(others).map(({ cut, items }) => {
    const seen = new Set(have);
    return { cut, items: items.filter((i) => !seen.has(i.code) && seen.add(i.code)) };
  });
  lists.sort((a, b) => b.items.length - a.items.length || Number(b.cut === 'Round') - Number(a.cut === 'Round'));
  return lists[0]?.items || [];
}

/** "yotcf 13", "YOTCF-13" and "13" all mean the chart's YOTCF-13. */
export function matchColorCode<T extends { name: string }>(typed: string, colors: T[]): T | null {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const want = norm(typed);
  if (!want) return null;
  const exact = colors.find((c) => norm(c.name) === want);
  if (exact) return exact;
  const digits = /(\d+)$/.exec(want);
  if (!digits) return null;
  const letters = want.slice(0, -digits[1].length);
  const hits = colors.filter((c) => {
    const m = /^([a-z]*)(\d+)$/.exec(norm(c.name));
    return m && Number(m[2]) === Number(digits[1]) && (!letters || letters === m[1]);
  });
  return hits.length === 1 ? hits[0] : null;
}

/** A photo's note after its cut or code was corrected: "cut · code" plus any other text it had. */
export function notesWithCut(notes: string | null, cut: string, oldCode: string, newCode: string): string {
  const current = notes || '';
  if (cutFromNotes(current) === null) return [`${cut} · ${newCode}`, current.trim()].filter(Boolean).join(' · ');
  const rest = current.slice(current.indexOf('·') + 1).trim();
  return `${cut} · ${rest.includes(oldCode) ? rest.replace(oldCode, newCode) : rest}`;
}

/** `fill` is only sent with a single cut: its missing colours, shown in another cut. */
export function parseCutsPdfRequest(body: any): { items: CutsPdfItem[]; onlyCut: string | null; fill: CutsPdfItem[] } | { error: string } {
  if (!Array.isArray(body?.items) || !body.items.length) return { error: 'Choose at least one photo.' };
  const rawFill: any[] = Array.isArray(body.fill) ? body.fill : [];
  if (body.items.length + rawFill.length > CUTS_PDF_MAX_PHOTOS) return { error: `Choose up to ${CUTS_PDF_MAX_PHOTOS} photos.` };
  const clean = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, TEXT_MAX) : '');
  const seen = new Set<number>();
  const all: CutsPdfItem[] = [];
  for (const raw of [...body.items, ...rawFill]) {
    const photoId = Number(raw?.photo_id), cut = clean(raw?.cut), code = clean(raw?.code);
    if (!Number.isInteger(photoId) || photoId <= 0 || seen.has(photoId)) return { error: 'The photo list is not valid. Refresh and try again.' };
    if (!cut || !code) return { error: 'Every photo needs a cut name and a colour code.' };
    seen.add(photoId);
    all.push({ photoId, cut, code });
  }
  const items = all.slice(0, body.items.length), fill = all.slice(body.items.length);
  const onlyCut = body.single_cut === true ? items[0].cut : null;
  if (onlyCut && items.some((i) => i.cut !== onlyCut)) return { error: 'Choose one cut.' };
  if (fill.length && (!onlyCut || fill.some((i) => i.cut !== fill[0].cut))) return { error: 'The photo list is not valid. Refresh and try again.' };
  return { items, onlyCut, fill };
}

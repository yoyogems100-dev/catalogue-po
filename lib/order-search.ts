import { optionSearchScore } from './option-search';
import { sizeSearchScore } from './size-options';

// The search box on the admin Orders page. Every typed word has to be found,
// either on the order itself (number, buyer, phone, place) or together on one
// of its lines (category, shape, size, colour, type, supplier, quantity, note)
// -- so "discovery ruby oval 6x8" finds Discovery's order with that line.
// Pure: the page loads the rows, tests run it directly.

export type SearchLine = {
  orderId: number;
  /** Category, shape, colour, type, supplier, note... whatever names the line. */
  texts: (string | null | undefined)[];
  size: string | null;
  quantity: number | null;
  /** How the line is shown under an order it brought up. */
  label: string;
};
export type SearchOrder = {
  id: number;
  texts: (string | null | undefined)[];
  phone?: string | null;
};
/** Order id -> labels of the lines that matched (empty: the order itself did). */
export type OrderSearchResult = Map<number, string[]>;

type Word = { text: string; number: number | null; size: string | null; hash: boolean };

export function orderSearchWords(query: string): Word[] {
  return query.toLowerCase()
    .replace(/(\d),(?=\d{3}(?!\d))/g, '$1') // 2,000 -> 2000
    .replace(/(\d)\s*[x×*]\s*(?=\d)/g, '$1x') // 6 x 8 -> 6x8
    .replace(/(\d)\s+mm\b/g, '$1mm')
    .split(/[^\p{L}\p{N}.#/]+/u)
    .map((w) => w.replace(/^[./]+|[./#]+$/g, ''))
    .filter((w) => w && !/^(mm|pcs?|order|#)$/.test(w))
    .map((w) => {
      const plain = w.replace(/^#/, '').replace(/pcs?$/, '');
      return {
        text: w.replace(/^#/, ''),
        number: /^\d+(\.\d+)?$/.test(plain) ? Number(plain) : null,
        size: !w.startsWith('#') && /^\d+(\.\d+)?([x/]\d*(\.\d+)?)*(mm)?$/.test(w) ? w : null,
        hash: w.startsWith('#')
      };
    });
}

const wordsOf = (s: string) => s.toLowerCase().split(/[^\p{L}\p{N}.]+/u).filter(Boolean);

function textHit(w: Word, texts: SearchLine['texts'], loose: boolean): boolean {
  return texts.some((t) => {
    if (!t) return false;
    // "5" is the number 5, not the start of "50" or the 5 in "Y45".
    if (w.number !== null) return wordsOf(t).includes(w.text);
    if (wordsOf(t).some((x) => x.startsWith(w.text)) || (w.text.length >= 3 && t.toLowerCase().includes(w.text))) return true;
    return loose && w.text.length >= 3 && optionSearchScore(w.text, t) > 0;
  });
}

function sizeHit(size: string, label: string): boolean {
  // "5x" is still being typed; anything complete has to be that size exactly.
  const need = /[x/]$/.test(size) ? 1 : 2;
  // A typed-in range ("0.7-1.5") is found by either end.
  return label.split('-').some((part) => sizeSearchScore(size, part) >= need);
}

const orderHit = (w: Word, o: SearchOrder, loose: boolean) => w.number === o.id || textHit(w, o.texts, loose);
const lineHit = (w: Word, l: SearchLine, loose: boolean) =>
  (w.size !== null && !!l.size && sizeHit(w.size, l.size))
  || (w.number !== null && !w.hash && w.number === l.quantity)
  || textHit(w, l.texts, loose);

const lastTen = (s: string) => s.replace(/\D/g, '').slice(-10);

export function searchOrders(query: string, orders: SearchOrder[], lines: SearchLine[]): OrderSearchResult {
  const words = orderSearchWords(query);
  const linesByOrder = new Map<number, SearchLine[]>();
  for (const l of lines) linesByOrder.set(l.orderId, [...(linesByOrder.get(l.orderId) || []), l]);
  // "+91 99292 12345" is one phone number, not three words.
  const phone = /^[+\d\s()-]+$/.test(query.trim()) ? lastTen(query) : '';

  const run = (loose: boolean): OrderSearchResult => {
    const found: OrderSearchResult = new Map();
    for (const o of orders) {
      if (phone.length >= 4 && o.phone && o.phone.replace(/\D/g, '').includes(phone)) { found.set(o.id, []); continue; }
      const left = words.filter((w) => !orderHit(w, o, loose));
      if (!words.length) continue;
      if (!left.length) { found.set(o.id, []); continue; }
      const hits = (linesByOrder.get(o.id) || []).filter((l) => left.every((w) => lineHit(w, l, loose)));
      if (hits.length) found.set(o.id, hits.map((l) => l.label));
    }
    return found;
  };
  // Typos and shorthand ("monalsa", "blk") only when nothing matches as typed,
  // so they never add stray orders to a search that worked.
  const exact = run(false);
  return exact.size ? exact : run(true);
}

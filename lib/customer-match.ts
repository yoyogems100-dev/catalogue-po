import { normalizePhone } from './phone';

// While the team adds a customer, suggest the records they may already have,
// so the same buyer is not entered twice under a slightly different name or
// another form of their number. Used by the Customers "Add customer" form (via
// /api/admin/customers/similar) and the order builder's "New customer" fields.

export type MatchableCustomer = { id: number; name: string | null; company: string | null; phone: string | null; place?: string | null };
export type CustomerMatchReason = 'same-number' | 'similar-number' | 'same-name' | 'similar-name';
export type CustomerMatch<C extends MatchableCustomer = MatchableCustomer> = { customer: C; reason: CustomerMatchReason };

export const MATCH_REASON_LABEL: Record<CustomerMatchReason, string> = {
  'same-number': 'Same WhatsApp number',
  'similar-number': 'Number ends the same',
  'same-name': 'Same name',
  'similar-name': 'Similar name'
};

const RANK: Record<CustomerMatchReason, number> = { 'same-number': 0, 'same-name': 1, 'similar-number': 2, 'similar-name': 3 };

/** Lower-case words, punctuation and common business suffixes dropped. */
export function nameWords(value: string | null | undefined): string[] {
  return (value || '')
    .toLowerCase()
    .replace(/[^a-z0-9ऀ-ॿ]+/g, ' ')
    .split(' ')
    .filter((w) => w && !['mr', 'mrs', 'ms', 'shri', 'sri', 'ji', 'the', 'and', 'pvt', 'ltd', 'llp', 'co'].includes(w));
}

function nameReason(typed: string[], candidate: string | null): CustomerMatchReason | null {
  const words = nameWords(candidate);
  if (!typed.length || !words.length) return null;
  if (typed.join(' ') === words.join(' ')) return 'same-name';
  // Too short to mean anything ("a", "ra") -- wait for more typing.
  if (typed.join('').length < 3) return null;
  // Every typed word starts one of the candidate's words: "ravi" → "Ravi
  // Kumar", "ravi jew" → "Ravi Jewellers". Or the typed name contains every
  // word of the candidate: "Ravi Kumar Jain" → "Ravi Jain".
  const typedInCandidate = typed.every((t) => words.some((w) => w.startsWith(t)));
  const candidateInTyped = words.length >= 2 && words.every((w) => typed.includes(w));
  return typedInCandidate || candidateInTyped ? 'similar-name' : null;
}

/**
 * Customers that look like the one being typed, best match first. A number
 * match counts only once enough digits are typed to mean something.
 */
export function findSimilarCustomers<C extends MatchableCustomer>(
  candidates: C[],
  typed: { name?: string | null; company?: string | null; phone?: string | null },
  limit = 5
): CustomerMatch<C>[] {
  const phone = normalizePhone(typed.phone);
  const tail = phone.slice(-7);
  const names = [nameWords(typed.name), nameWords(typed.company)].filter((w) => w.length);
  const found: CustomerMatch<C>[] = [];

  for (const customer of candidates) {
    let best: CustomerMatchReason | null = null;
    const theirs = normalizePhone(customer.phone);
    if (phone && theirs) {
      if (phone === theirs) best = 'same-number';
      else if (tail.length >= 7 && theirs.endsWith(tail)) best = 'similar-number';
    }
    for (const typedWords of names) {
      for (const field of [customer.name, customer.company]) {
        const reason = nameReason(typedWords, field);
        if (reason && (!best || RANK[reason] < RANK[best])) best = reason;
      }
    }
    if (best) found.push({ customer, reason: best });
  }

  return found.sort((a, b) => RANK[a.reason] - RANK[b.reason]).slice(0, limit);
}

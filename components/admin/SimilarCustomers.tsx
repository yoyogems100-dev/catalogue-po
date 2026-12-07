'use client';

import Link from 'next/link';
import { maskPhone } from '@/lib/mask';
import { MATCH_REASON_LABEL, type CustomerMatch, type MatchableCustomer } from '@/lib/customer-match';

// "Already a customer?" -- the records that look like the one being typed,
// each with a button to use it instead of creating a duplicate.
export default function SimilarCustomers<C extends MatchableCustomer>({ matches, onUse, orderLink = false }: {
  matches: CustomerMatch<C>[];
  onUse: (customer: C) => void;
  /** Also offer "New order" for the match (the Customers page). */
  orderLink?: boolean;
}) {
  if (!matches.length) return null;
  const strong = matches.some((m) => m.reason === 'same-number' || m.reason === 'same-name');
  return (
    <div className={`cust-similar${strong ? ' is-strong' : ''}`} role="status" aria-live="polite">
      <p className="cust-similar-head">{strong ? 'This customer may already exist' : 'Similar customers you already have'}</p>
      <ul>
        {matches.map(({ customer: c, reason }) => {
          const title = c.name?.trim() || c.company?.trim() || 'Unnamed customer';
          const company = c.company?.trim();
          const details = [maskPhone(c.phone), company && company.toLowerCase() !== title.toLowerCase() ? company : null, c.place?.trim()].filter(Boolean);
          return (
            <li key={c.id}>
              <span className="cust-similar-text">
                <strong>{title}</strong>
                <small>{[MATCH_REASON_LABEL[reason], ...details].join(' · ')}</small>
              </span>
              <span className="cust-similar-actions">
                {orderLink && <Link className="btn-ghost" href={`/admin/orders/new?customer=${c.id}`}>New order</Link>}
                <button type="button" className="btn" onClick={() => onUse(c)}>Use this customer</button>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

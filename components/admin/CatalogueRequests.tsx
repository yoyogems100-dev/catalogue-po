'use client';

import Link from 'next/link';
import { useState } from 'react';
import { displayWhatsapp, type Lead, type ReplySettings } from '@/lib/site/leads';
import type { LeadCustomer } from '@/lib/site/lead-customers';
import { normalizePhone } from '@/lib/phone';
import AddCustomerDialog from '@/app/admin/site/leads/AddCustomerDialog';

// New catalogue requests on the admin overview, each with the same
// "Add as customer" step as the Catalogue requests page. Sending the welcome
// message marks the request Sent, so it leaves this list.
export default function CatalogueRequests({ initial, total, customers: initialCustomers, reply }: {
  initial: Lead[];
  total: number;
  customers: Record<string, LeadCustomer>;
  reply: ReplySettings;
}) {
  const [items, setItems] = useState(initial);
  const [customers, setCustomers] = useState(initialCustomers);
  const [open, setOpen] = useState<Lead | null>(null);
  if (!items.length) return null;
  const customerOf = (l: Lead) => customers[normalizePhone(l.whatsapp)] || null;
  const hidden = Math.max(0, total - initial.length);

  function markSent(l: Lead) {
    setItems((cur) => cur.filter((x) => x.id !== l.id));
    fetch(`/api/admin/site/leads/${l.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'sent' }) }).catch(() => {});
  }

  return (
    <section id="catalogue-requests" className="card access-requests" aria-labelledby="catalogue-requests-heading">
      <h2 id="catalogue-requests-heading">
        Catalogue requests <span className="access-requests-count">{items.length + hidden}</span>
        <Link className="catalogue-requests-all" href="/admin/site/leads">See all</Link>
      </h2>
      <ul>
        {items.map((l) => {
          const c = customerOf(l);
          const isCustomer = !!c && !c.deleted;
          return (
            <li key={l.id}>
              <Link href="/admin/site/leads">
                <strong>{l.name}</strong>
                <span> · {l.business_city}</span>
                <span className="mono catalogue-requests-phone">{displayWhatsapp(l.whatsapp)}</span>
                <span className={`catalogue-requests-tag${isCustomer ? ' is-customer' : ''}`}>
                  {c?.deleted ? 'Deleted customer' : isCustomer ? 'Customer' : 'New number'}
                </span>
                <small>{new Date(l.created_at).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' })}</small>
              </Link>
              <span className="access-requests-actions">
                <button type="button" className={isCustomer ? 'btn-ghost' : 'btn'} onClick={() => setOpen(l)}>
                  {isCustomer ? 'Send login' : 'Add as customer'}
                </button>
              </span>
            </li>
          );
        })}
      </ul>
      {hidden > 0 && <p className="catalogue-requests-more"><Link href="/admin/site/leads">{hidden} more on the Catalogue requests page</Link></p>}
      {open && <AddCustomerDialog lead={open} match={customerOf(open)} reply={reply}
        onClose={() => setOpen(null)}
        onAdded={(phone, cust) => setCustomers((cur) => ({ ...cur, [phone]: cust }))}
        onSent={() => markSent(open)} />}
    </section>
  );
}

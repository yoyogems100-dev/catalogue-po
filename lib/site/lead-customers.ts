import { supabaseAdmin } from '@/lib/supabase-admin';
import { normalizePhone } from '@/lib/phone';

// Which catalogue requests already belong to a customer, matched on the
// WhatsApp number in the same form customers sign in with.

export type LeadCustomer = { id: number; name: string | null; company: string | null; hasPin: boolean; deleted: boolean };

/** Matching customers keyed by normalised phone. Reads in chunks so a long list stays well under URL limits. */
export async function customersForPhones(raw: string[]): Promise<Record<string, LeadCustomer>> {
  const phones = [...new Set(raw.map((p) => normalizePhone(p)).filter(Boolean))];
  const out: Record<string, LeadCustomer> = {};
  for (let i = 0; i < phones.length; i += 150) {
    const chunk = phones.slice(i, i + 150);
    const { data, error } = await supabaseAdmin.from('customers').select('id, name, company, phone, deleted_at').in('phone', chunk);
    if (error) throw new Error(error.message);
    const rows = (data || []) as { id: number; name: string | null; company: string | null; phone: string; deleted_at: string | null }[];
    const ids = rows.map((r) => r.id);
    const withPin = new Set<number>();
    if (ids.length) {
      const { data: creds, error: credError } = await supabaseAdmin.from('customer_credentials').select('customer_id').in('customer_id', ids);
      if (credError) throw new Error(credError.message);
      for (const c of creds || []) withPin.add((c as { customer_id: number }).customer_id);
    }
    for (const r of rows) {
      const cur = out[r.phone];
      // A live record wins over one in the Bin.
      if (cur && !cur.deleted) continue;
      out[r.phone] = { id: r.id, name: r.name, company: r.company, hasPin: withPin.has(r.id), deleted: !!r.deleted_at };
    }
  }
  return out;
}

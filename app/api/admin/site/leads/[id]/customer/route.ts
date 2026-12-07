import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { fail, positiveId, readJson, requireAdmin } from '@/lib/site/api';
import { normalizePhone } from '@/lib/phone';
import { customersForPhones } from '@/lib/site/lead-customers';
import { sanitizeInterestIds } from '@/lib/customer-interests';
import { decryptForAdmin, generatePin } from '@/lib/customer-password';
import { getCredentials, savePassword } from '@/lib/customer-credentials';
import { withoutAccessRequest } from '@/lib/access-requests';
import { catalogueChanged } from '@/lib/catalogue-cache';

type Context = { params: Promise<{ id: string }> };

const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/**
 * Turn a catalogue request into a customer with a login PIN.
 * - Number already a customer: nothing is duplicated. Their PIN is returned,
 *   or a new 4-digit one is made if they have none. An existing PIN is never changed.
 * - New number: the customer is created (name, business, requested categories
 *   as their interests) with a random 4-digit PIN.
 * Nothing is sent; the admin sends the welcome message from their own WhatsApp.
 */
export async function POST(req: NextRequest, context: Context) {
  const denied = await requireAdmin(); if (denied) return denied;
  const id = positiveId((await context.params).id);
  const body = (await readJson(req)) || {};
  if (!id) return fail('Invalid request.');

  const { data: lead, error } = await supabaseAdmin.from('site_leads')
    .select('id, name, business_city, whatsapp, category_ids').eq('id', id).maybeSingle();
  if (error) return fail(error.message, 500);
  if (!lead) return fail('This request no longer exists.', 404);
  const phone = normalizePhone(lead.whatsapp);
  if (phone.length < 8) return fail('This request has no usable WhatsApp number.');

  catalogueChanged();
  const existing = (await customersForPhones([phone]))[phone];
  if (existing?.deleted) {
    return fail('This number belongs to a deleted customer. Restore them from the Bin first.', 409);
  }

  if (existing) {
    const creds = await getCredentials(existing.id);
    if (creds) {
      return NextResponse.json({ existed: true, pinCreated: false, customer: { ...existing, phone }, pin: decryptForAdmin(creds.password_enc) });
    }
    const pin = generatePin();
    await savePassword(existing.id, pin, 'admin');
    const { data: row } = await supabaseAdmin.from('customers').select('tags').eq('id', existing.id).maybeSingle();
    const tags = withoutAccessRequest(row?.tags);
    if (row && tags.length !== (row.tags || []).length) await supabaseAdmin.from('customers').update({ tags }).eq('id', existing.id);
    return NextResponse.json({ existed: true, pinCreated: true, customer: { ...existing, hasPin: true, phone }, pin });
  }

  const name = clean(body.name, 80) || lead.name;
  const company = clean(body.company, 120) || lead.business_city || null;
  const { data: created, error: insertError } = await supabaseAdmin.from('customers').insert({
    name, company, phone,
    interest_category_ids: sanitizeInterestIds(lead.category_ids),
    show_interests: true
  }).select('id, name, company').single();
  if (insertError || !created) {
    if (insertError?.code === '23505') return fail('That number was just added as a customer. Refresh the page.', 409);
    return fail(insertError?.message || 'Could not add the customer.', 500);
  }
  const pin = generatePin();
  try {
    await savePassword(created.id, pin, 'admin');
  } catch {
    return NextResponse.json({ existed: false, pinCreated: false, customer: { ...created, phone, hasPin: false, deleted: false }, pin: null,
      warning: 'Customer added, but the PIN could not be saved. Set one on their page.' });
  }
  return NextResponse.json({ existed: false, pinCreated: true, customer: { ...created, phone, hasPin: true, deleted: false }, pin });
}

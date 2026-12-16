import { supabaseAdmin } from '@/lib/supabase-admin';
import Link from 'next/link';
import AdminOrderBuilder from './AdminOrderBuilder';
import { parseCategoryTypes, TYPES_SETTING_KEY } from '@/lib/qualities';
import { fetchAdminColorCodes } from '@/lib/color-admin-codes';
import { fetchAllRows } from '@/lib/fetch-all-rows';
import { hasUsual, usualFromCustomer, type UsualSource } from '@/lib/usual-picks';
import { isMissingTable } from '@/lib/order-drafts';
import { cleanDraftPayload, type DraftPayload } from '@/lib/order-draft-payload';
import { supplierKey } from '@/lib/china-tracking';
import { tallySuppliers } from '@/lib/tally/suppliers';

// See app/admin/categories/page.tsx for why this is needed on every admin page.
export const dynamic = 'force-dynamic';

export default async function NewAdminOrderPage({ searchParams }: { searchParams: Promise<{ customer?: string; from?: string; draft?: string; for?: string; supplier?: string }> }) {
  const params = await searchParams;
  const initialCustomerId = Number(params.customer) || null;
  const fromOrderId = Number(params.from) || null;
  // Suppliers for the line supplier pickers (internal, never shown to buyers).
  const tallyPromise = tallySuppliers().catch(() => []);
  const [{ data: categories }, { data: customers }, { data: suppliers }, { data: supplierCategoryLinks }, { data: typesRow }] = await Promise.all([
    // Archived categories (the old Ruby OSP/Pota/Chatam/Glass Filled cards) are no longer offered.
    supabaseAdmin.from('categories').select('id, num, name, slug').is('archived_at', null).order('num'),
    // Binned customers stay out of the picker, and every page is read so the
    // list doesn't silently stop at Supabase's 1000-row response cap.
    fetchAllRows((from, to) => supabaseAdmin.from('customers').select('id, name, phone, company, place, order_preferences, interest_category_ids', { count: 'exact' }).is('deleted_at', null).order('name').range(from, to)),
    supabaseAdmin.from('suppliers').select('id,name,tally_name').is('deleted_at', null).order('name'),
    supabaseAdmin.from('supplier_categories').select('supplier_id,category_id'),
    supabaseAdmin.from('settings').select('value').eq('key', TYPES_SETTING_KEY).maybeSingle()
  ]);
  const supplierChoices = (suppliers || []).map((s: any) => ({
    id: s.id,
    name: s.name,
    categoryIds: (supplierCategoryLinks || []).filter((l: any) => l.supplier_id === s.id).map((l: any) => l.category_id)
  }));
  // Creditor ledgers from the last Tally upload not saved as suppliers yet:
  // listed in the pickers and saved on first pick.
  const savedKeys = new Set((suppliers || []).flatMap((s: any) => [s.name, s.tally_name]).filter(Boolean).map(supplierKey));
  const tallyOnlySuppliers = (await tallyPromise)
    .filter((t) => t.active && !savedKeys.has(supplierKey(t.name)) && !savedKeys.has(supplierKey(t.tally_name)))
    .map((t) => ({ name: t.name, country: t.country }));
  // Each regular buyer's go-to categories and usual picks, so the builder can
  // list them first once that buyer is chosen. Only buyers who have some.
  const usualByCustomer: Record<number, UsualSource> = {};
  for (const c of (customers || []) as any[]) {
    const usual = usualFromCustomer(c);
    if (hasUsual(usual)) usualByCustomer[c.id] = usual;
  }
  // "Continue" on a draft order: reopen the builder exactly as it was saved.
  const draftParam = Number(params.draft);
  let initialDraft: { id: number; payload: DraftPayload } | null = null;
  let draftProblem = '';
  if (Number.isSafeInteger(draftParam) && draftParam > 0) {
    const { data: row, error } = await supabaseAdmin.from('order_drafts').select('id, payload').eq('id', draftParam).maybeSingle();
    const parsed = row ? cleanDraftPayload(row.payload) : null;
    if (row && parsed && 'payload' in parsed) initialDraft = { id: row.id, payload: parsed.payload };
    else draftProblem = error && !isMissingTable(error) ? 'This draft could not be opened. Please retry.' : 'That draft was already placed or deleted. Starting a new order.';
  }
  let repeatItems: any[] = [];
  let initialRequestType = 'Place Order';
  if (initialCustomerId && fromOrderId) {
    const { data: source } = await supabaseAdmin.from('orders').select('id,customer_id,request_type').eq('id', fromOrderId).eq('customer_id', initialCustomerId).maybeSingle();
    if (source) {
      initialRequestType = source.request_type === 'Request Quotation' ? 'Request Quotation' : 'Place Order';
      const { data: rows } = await supabaseAdmin.from('order_items').select('*').eq('order_id', fromOrderId);
      const categoryIds = [...new Set((rows || []).map((row: any) => row.category_id))], shapeIds = [...new Set((rows || []).map((row: any) => row.shape_id))], sizeIds = [...new Set((rows || []).map((row: any) => row.shape_size_id).filter(Boolean))], colorIds = [...new Set((rows || []).map((row: any) => row.color_id).filter(Boolean))];
      const [{ data: rowCategories }, { data: shapes }, { data: sizes }, { data: colors }] = await Promise.all([supabaseAdmin.from('categories').select('id,name').in('id', categoryIds), supabaseAdmin.from('shapes').select('id,name').in('id', shapeIds), sizeIds.length ? supabaseAdmin.from('shape_sizes').select('id,size_mm').in('id', sizeIds) : Promise.resolve({ data: [] }), colorIds.length ? supabaseAdmin.from('colors').select('id,name').in('id', colorIds) : Promise.resolve({ data: [] })]);
      const names = (list: any[] | null, field: string) => new Map((list || []).map((row: any) => [row.id, row[field]])); const categoryNames = names(rowCategories, 'name'), shapeNames = names(shapes, 'name'), sizeNames = names(sizes, 'size_mm'), colorNames = names(colors, 'name'); const colorCodes = await fetchAdminColorCodes(supabaseAdmin, colorIds);
      repeatItems = (rows || []).map((row: any) => ({ id: `repeat-${row.id}`, categoryId: row.category_id ?? 0, categoryName: row.category_id == null ? 'Stone to confirm' : categoryNames.get(row.category_id) || 'Category', shapeId: row.shape_id, shapeName: shapeNames.get(row.shape_id) || 'Shape', sizeId: row.shape_size_id, sizeMm: sizeNames.get(row.shape_size_id) || row.custom_size || 'Custom', colorId: row.color_id, colorName: colorNames.get(row.color_id) || 'Custom', colorCode: colorCodes[row.color_id] || null, qty: row.quantity, orderSpecs: row.order_specs || undefined, note: row.note || null }));
    }
  }

  return (
    <>
      <div className="order-new-links">
        <Link href="/admin/orders" className="back-link">&larr; All orders</Link>
        <Link href="/admin/orders/drafts" className="back-link">Draft orders &rarr;</Link>
      </div>
      <h1 style={{ marginTop: 8 }}>{initialDraft ? `Draft order #D${initialDraft.id}` : 'New order (offline / phone request)'}</h1>
      {draftProblem && <p role="alert" style={{ fontSize: 13, color: '#a3341f' }}>{draftProblem}</p>}
      <p style={{ fontSize: 13, color: '#756e5c', marginBottom: 20 }}>
        Build an order on a customer's behalf (taken by phone, WhatsApp or in person), or an order you place with a supplier.
      </p>
      <AdminOrderBuilder
        allCategories={(categories || []).map((c: any) => ({ id: c.id, num: c.num, name: c.name, slug: c.slug }))}
        allCustomers={(customers || []).map((c: any) => ({ id: c.id, name: c.name, phone: c.phone, company: c.company, place: c.place }))}
        initialCustomerId={initialCustomerId}
        usualByCustomer={usualByCustomer}
        repeatItems={repeatItems}
        initialRequestType={initialRequestType}
        initialDraft={initialDraft}
        suppliers={supplierChoices}
        tallySuppliers={tallyOnlySuppliers}
        categoryTypes={parseCategoryTypes(typesRow?.value)}
        initialFor={params.for === 'supplier' ? 'supplier' : 'customer'}
        initialSupplierId={Number(params.supplier) || null}
        key={initialDraft ? `draft-${initialDraft.id}` : 'new'}
      />
    </>
  );
}

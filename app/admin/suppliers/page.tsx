import Link from 'next/link';
import Form from 'next/form';
import { supabaseAdmin } from '@/lib/supabase-admin';
import DebouncedSearchField from '@/components/admin/DebouncedSearchField';
import CategoryFilterField from '@/components/admin/CategoryFilterField';
import CategoryChips from '@/components/admin/CategoryChips';
import DeleteRowButton from '@/components/admin/DeleteRowButton';
import AddSuppliersMenu from './AddSuppliersMenu';
import { trackingDemo } from '@/lib/china-tracking-demo';
import { gunzipSync } from 'zlib';
import { readTallyFile, DATA_FILE } from '@/lib/tally/store';
import type { TallyData } from '@/lib/tally/types';
import { purchaseHistory, matchingItems, type PartyHistory } from '@/lib/suppliers/purchase-history';

/** What each supplier sold you in Tally (item names and dates only). Empty if there is no Tally data. */
async function loadPurchaseHistory(): Promise<Map<string, PartyHistory>> {
  try {
    const bytes = await readTallyFile(DATA_FILE);
    if (!bytes) return new Map();
    return purchaseHistory(JSON.parse(gunzipSync(bytes).toString('utf8')) as TallyData);
  } catch { return new Map(); }
}

const shortDay = (d: string) => {
  const m = d.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : d;
};

export const dynamic = 'force-dynamic';

export default async function SuppliersPage({ searchParams }: { searchParams: Promise<{ q?: string; category?: string; sort?: string }> }) {
  const params = await searchParams;
  const q = params.q?.trim().slice(0, 80) || '';
  const categoryIds = (params.category || '').split(',').map((v) => v.trim()).filter((v) => /^\d+$/.test(v)).map(Number);
  const safeQ = q.replace(/[,()%]/g, '');
  // Sorting by "best price" only makes sense against one category's rates --
  // across several categories there's no single number to rank suppliers by.
  const singleCategoryId = categoryIds.length === 1 ? categoryIds[0] : null;
  const priceSort = singleCategoryId && (params.sort === 'price_asc' || params.sort === 'price_desc') ? params.sort : null;

  const [{ data: allCategories }, { data: categoryLinks }, { data: orderLinks }, { data: allSuppliers }, history] = await Promise.all([
    supabaseAdmin.from('categories').select('id,name,slug').order('num'),
    supabaseAdmin.from('supplier_categories').select('supplier_id,category_id'),
    // Categories each supplier has filled order lines for.
    supabaseAdmin.from('order_items').select('supplier_id,category_id').not('supplier_id', 'is', null).not('category_id', 'is', null),
    supabaseAdmin.from('suppliers').select('id,tally_name,name').is('deleted_at', null),
    loadPurchaseHistory(),
  ]);
  const categoryNames = new Map((allCategories || []).map((category: any) => [category.id, category.name]));

  // Each supplier's Tally purchases, found by its Tally ledger name (or its own name).
  const historyOf = new Map<number, PartyHistory>();
  for (const s of allSuppliers || []) {
    const h = history.get(String(s.tally_name || s.name || '').trim().toLowerCase());
    if (h) historyOf.set(s.id, h);
  }
  // Categories set by hand, plus categories seen in orders and Tally purchases.
  const setCats = new Map<number, Set<number>>();
  const seenCats = new Map<number, Set<number>>();
  const add = (m: Map<number, Set<number>>, sid: number, cid: number) => { if (!m.has(sid)) m.set(sid, new Set()); m.get(sid)!.add(cid); };
  (categoryLinks || []).forEach((l: any) => add(setCats, l.supplier_id, l.category_id));
  (orderLinks || []).forEach((l: any) => add(seenCats, l.supplier_id, l.category_id));
  historyOf.forEach((h, sid) => h.categories.forEach((cid) => add(seenCats, sid, cid)));
  const inCategory = (sid: number) => categoryIds.some((c) => setCats.get(sid)?.has(c) || seenCats.get(sid)?.has(c));

  // Searching an item name also finds the suppliers you bought it from.
  const itemHits = new Map<number, ReturnType<typeof matchingItems>>();
  if (q) historyOf.forEach((h, sid) => { const hits = matchingItems(h.items, q); if (hits.length) itemHits.set(sid, hits); });

  let supplierQuery = supabaseAdmin.from('suppliers').select('*').is('deleted_at', null).order('name');
  if (safeQ) supplierQuery = supplierQuery.or(`name.ilike.%${safeQ}%,company.ilike.%${safeQ}%,contact_name.ilike.%${safeQ}%${itemHits.size ? `,id.in.(${[...itemHits.keys()].join(',')})` : ''}`);
  const { data: fetched, error } = await supplierQuery;
  const suppliers = categoryIds.length ? (fetched || []).filter((s: any) => inCategory(s.id)) : fetched;

  const bestPriceBySupplier = new Map<number, number>();
  if (singleCategoryId && suppliers?.length) {
    const { data: rates } = await supabaseAdmin.from('supplier_rates').select('supplier_id,cost_price').eq('category_id', singleCategoryId).in('supplier_id', suppliers.map((s: any) => s.id));
    (rates || []).forEach((rate: any) => {
      const price = Number(rate.cost_price);
      const current = bestPriceBySupplier.get(rate.supplier_id);
      if (current === undefined || price < current) bestPriceBySupplier.set(rate.supplier_id, price);
    });
  }

  let orderedSuppliers = suppliers || [];
  if (priceSort) {
    const withPrice = orderedSuppliers.filter((s: any) => bestPriceBySupplier.has(s.id));
    const withoutPrice = orderedSuppliers.filter((s: any) => !bestPriceBySupplier.has(s.id));
    withPrice.sort((a: any, b: any) => {
      const diff = bestPriceBySupplier.get(a.id)! - bestPriceBySupplier.get(b.id)!;
      return priceSort === 'price_asc' ? diff : -diff;
    });
    orderedSuppliers = [...withPrice, ...withoutPrice];
  }

  const filtersActive = Boolean(q || categoryIds.length);
  const exportParams = new URLSearchParams();
  if (q) exportParams.set('q', q);
  if (categoryIds.length) exportParams.set('category', categoryIds.join(','));

  function sortUrl(sort: 'price_asc' | 'price_desc' | null) {
    const p = new URLSearchParams();
    if (q) p.set('q', q);
    if (categoryIds.length) p.set('category', categoryIds.join(','));
    if (sort) p.set('sort', sort);
    return `/admin/suppliers${p.size ? `?${p}` : ''}`;
  }

  return <>
    <div className="admin-page-head"><div><h1>Suppliers</h1><p>Supplier coverage, contacts and the latest buying rates.</p></div><div className="admin-head-actions"><a className="btn-ghost" href={`/api/admin/suppliers/export${exportParams.size ? `?${exportParams}` : ''}`}>Export to Excel</a><AddSuppliersMenu categories={allCategories || []} label="+ Add suppliers" demo={trackingDemo()} /></div></div>
    <Form action="" replace scroll={false} className="admin-directory-search" style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'end' }}>
      <label className="admin-directory-search-field">Search<DebouncedSearchField name="q" defaultValue={q} placeholder="Supplier name, or an item you bought (e.g. ruby pota 3x4)" /></label>
      <CategoryFilterField categories={allCategories || []} defaultCategoryIds={categoryIds} />
      {filtersActive && <Link href="/admin/suppliers" style={{ fontSize: 12.5, color: '#756e5c', textDecoration: 'underline', alignSelf: 'center', marginLeft: 'auto' }}>Clear filters</Link>}
    </Form>
    {error && <p role="alert">Suppliers could not be loaded. Please refresh.</p>}
    {singleCategoryId && (
      <div className="cat-view-toggle" role="group" aria-label="Sort by price" style={{ marginBottom: 14 }}>
        <Link href={sortUrl('price_asc')} className={priceSort === 'price_asc' ? 'active' : ''} aria-current={priceSort === 'price_asc' ? 'true' : undefined}>↓ Cheapest first</Link>
        <Link href={sortUrl('price_desc')} className={priceSort === 'price_desc' ? 'active' : ''} aria-current={priceSort === 'price_desc' ? 'true' : undefined}>↑ Priciest first</Link>
      </div>
    )}
    <p className="admin-results-summary">{orderedSuppliers.length} supplier{orderedSuppliers.length === 1 ? '' : 's'}{itemHits.size > 0 && ` · ${itemHits.size} sold you “${q}” (from Tally purchases)`}</p>
    <div className="admin-record-grid">{orderedSuppliers.map((supplier: any) => {
      const manual = setCats.get(supplier.id) || new Set<number>();
      const names = [
        ...categoryIds.filter((id) => manual.has(id) || seenCats.get(supplier.id)?.has(id)).map((id) => categoryNames.get(id)),
        ...[...manual].filter((id) => !categoryIds.includes(id)).map((id) => categoryNames.get(id)),
        ...[...(seenCats.get(supplier.id) || [])].filter((id) => !manual.has(id) && !categoryIds.includes(id)).map((id) => categoryNames.get(id)),
      ].filter(Boolean) as string[];
      const hits = itemHits.get(supplier.id);
      const bought = historyOf.get(supplier.id)?.items || [];
      const bestPrice = bestPriceBySupplier.get(supplier.id);
      return <Link href={`/admin/suppliers/${supplier.id}`} className="card admin-supplier-card" key={supplier.id}>
        <DeleteRowButton endpoint={`/api/admin/suppliers/${supplier.id}`} label={`Move ${supplier.name} to bin`} confirmText={`Move ${supplier.name} to the bin? You can restore it later from Admin → Bin.`} />
        <strong>{supplier.name}{supplier.country ? ` · ${supplier.country}` : ''}{supplier.active === false ? ' · closed in Tally' : ''}</strong>
        <span>{supplier.company || 'No company'} · {supplier.contact_name || 'No contact person'} · {supplier.phone || 'No phone'}</span>
        {singleCategoryId && <span style={{ fontWeight: 600, color: bestPrice !== undefined ? 'var(--gold)' : '#756e5c' }}>{bestPrice !== undefined ? `From ₹${bestPrice}` : 'No rate on file'}</span>}
        <CategoryChips names={names} />
        {hits ? (
          <span className="admin-supplier-bought">Bought {hits.slice(0, 3).map((it) => `${it.item} (${it.times}×, last ${shortDay(it.last)})`).join(' · ')}{hits.length > 3 ? ` · +${hits.length - 3} more` : ''}</span>
        ) : bought.length > 0 && (
          <span className="admin-supplier-bought">Last bought {shortDay(bought[0].last)} · {bought.length} item{bought.length === 1 ? '' : 's'} in Tally</span>
        )}
      </Link>;
    })}{!orderedSuppliers.length && <p>{filtersActive ? 'No suppliers match this filter.' : 'No suppliers added yet.'}</p>}</div>
  </>;
}

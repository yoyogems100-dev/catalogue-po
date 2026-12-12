import { supabaseAdmin } from '@/lib/supabase-admin';
import PricingClient from './PricingClient';
import { pricedCategories, MOISSANITE_CATEGORY_ID } from '@/lib/price-list-data';

// See app/admin/categories/page.tsx for why this is needed on every admin page.
export const dynamic = 'force-dynamic';

export default async function PricingPage({ searchParams }: { searchParams: Promise<{ category?: string }> }) {
  const query = await searchParams;
  const [{ data: categories }, priced] = await Promise.all([
    supabaseAdmin.from('categories').select('id, name, slug').order('num'),
    pricedCategories()
  ]);
  const inAllPdf = priced.filter((c) => c.id !== MOISSANITE_CATEGORY_ID);
  const anyRmb = inAllPdf.some((c) => c.currency === 'RMB');

  return (
    <>
      <h1>Pricing</h1>
      <p style={{ fontSize: 13, color: 'var(--text-dim)', marginBottom: 18 }}>
        Manage ₹ prices by category, shape, size and color group.
      </p>
      <section className="card price-lists-card" aria-labelledby="price-lists-title">
        <div className="price-lists-head">
          <div>
            <h2 id="price-lists-title">Price lists</h2>
            <p>Categories with prices saved. Download one, or all of them in a single PDF.</p>
          </div>
          {inAllPdf.length > 0 && (
            <div className="price-lists-all">
              {anyRmb ? (
                <>
                  <span>Download all ({inAllPdf.length})</span>
                  <a className="btn" href="/api/admin/pricing/pdf?all=1" download>₹ Rupees</a>
                  <a className="btn" href="/api/admin/pricing/pdf?all=1&currency=RMB" download title="RMB for categories priced in RMB; the rest in rupees">¥ RMB</a>
                </>
              ) : (
                <a className="btn" href="/api/admin/pricing/pdf?all=1" download>Download all ({inAllPdf.length})</a>
              )}
            </div>
          )}
        </div>
        {priced.length === 0 ? (
          <p className="price-lists-empty">No category has prices saved yet.</p>
        ) : (
          <ul className="price-lists">
            {priced.map((c) => (
              <li key={c.id}>
                <div className="price-lists-name">
                  <strong>{c.name}</strong>
                  <span className={c.pricedSizes >= c.sizes ? 'price-lists-count is-complete' : 'price-lists-count'}>
                    {c.pricedSizes >= c.sizes ? `All ${c.sizes} sizes priced` : `${c.pricedSizes} of ${c.sizes} sizes priced`}
                  </span>
                </div>
                {c.currency === 'RMB' ? (
                  <span className="price-lists-pair">
                    <a className="btn-ghost" href={`/api/admin/pricing/pdf?category_id=${c.id}`} download aria-label={`${c.name} price list in rupees`}>₹ PDF</a>
                    <a className="btn-ghost" href={`/api/admin/pricing/pdf?category_id=${c.id}&currency=RMB`} download aria-label={`${c.name} price list in RMB`}>¥ PDF</a>
                  </span>
                ) : (
                  <a className="btn-ghost" href={`/api/admin/pricing/pdf?category_id=${c.id}`} download>Download PDF</a>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      <PricingClient
        key={query.category || 'all'}
        categories={(categories || []).map((c: any) => ({ id: c.id, name: c.name, slug: c.slug }))}
        initialCategoryId={Number(query.category) || undefined}
      />
    </>
  );
}

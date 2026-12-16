import { supabaseAdmin } from '@/lib/supabase-admin';
import PricingClient from './PricingClient';
import { PdfPreviewLink } from '@/components/admin/PdfPreview';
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
                  <PdfPreviewLink className="btn" href="/api/admin/pricing/pdf?all=1" title="All price lists · ₹ Rupees">₹ Rupees</PdfPreviewLink>
                  <PdfPreviewLink className="btn" href="/api/admin/pricing/pdf?all=1&currency=RMB" title="All price lists · ¥ RMB" tooltip="RMB for categories priced in RMB; the rest in rupees">¥ RMB</PdfPreviewLink>
                </>
              ) : (
                <PdfPreviewLink className="btn" href="/api/admin/pricing/pdf?all=1" title="All price lists">Download all ({inAllPdf.length})</PdfPreviewLink>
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
                    <PdfPreviewLink href={`/api/admin/pricing/pdf?category_id=${c.id}`} title={`${c.name} price list · ₹`} ariaLabel={`${c.name} price list in rupees`}>₹ PDF</PdfPreviewLink>
                    <PdfPreviewLink href={`/api/admin/pricing/pdf?category_id=${c.id}&currency=RMB`} title={`${c.name} price list · ¥ RMB`} ariaLabel={`${c.name} price list in RMB`}>¥ PDF</PdfPreviewLink>
                  </span>
                ) : (
                  <PdfPreviewLink href={`/api/admin/pricing/pdf?category_id=${c.id}`} title={`${c.name} price list`}>Download PDF</PdfPreviewLink>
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

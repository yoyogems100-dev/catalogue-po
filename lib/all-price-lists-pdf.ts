import { NextResponse } from 'next/server';
import React from 'react';
import { Document, renderToBuffer } from '@react-pdf/renderer';
import { PriceListPdfPage } from '@/lib/pdf/PriceListPdfDocument';
import { GSeriesPriceListPage } from '@/lib/pdf/GSeriesPriceListDocument';
import { loadGSeriesPriceList } from '@/lib/g-series-pdf';
import { loadStandardPriceList } from '@/lib/price-list-data';
import { pricedCategories } from '@/lib/priced-categories';
import { shapeGroupsFor } from '@/lib/shape-groups';
import type { PriceCurrency } from '@/lib/price-currency';

/**
 * Every category with saved prices in one PDF, in catalogue order: each
 * category's pages exactly as its own download prints them (Crushed Ice as
 * its G-Series sheet).
 * RMB prints RMB for categories priced in RMB; the rest stay in rupees (each
 * price shows its own sign), so nothing is left out.
 *
 * Served by /api/admin/pricing/pdf?all=1 rather than a route of its own: the
 * Vercel plan allows 12 functions per deployment, and that route already
 * carries the photo traces the G-Series page needs.
 */
export async function allPriceListsPdf(currency: PriceCurrency) {
  const categories = await pricedCategories();
  const pages: React.ReactElement[] = [];
  for (const c of categories) {
    const gSeries = await loadGSeriesPriceList(c.id);
    if (gSeries) {
      pages.push(React.createElement(GSeriesPriceListPage, { key: c.id, data: gSeries }));
      continue;
    }
    // Excellent prints as its two lists, Fancy shapes then Regular.
    const groups = shapeGroupsFor(c.id);
    for (const group of groups.length ? groups : [null]) {
      const loaded = await loadStandardPriceList(c.id, { currency, group });
      if ('data' in loaded && loaded.data.sections.length) pages.push(React.createElement(PriceListPdfPage, { key: `${c.id}-${group || ''}`, data: loaded.data }));
    }
  }
  if (!pages.length) return NextResponse.json({ error: 'No category has prices saved yet.' }, { status: 404 });

  const doc = React.createElement(Document, { title: 'YOYO GEMS price lists', author: 'YOYO GEMS' }, ...pages);
  const buffer = await renderToBuffer(doc as any);
  const today = new Date().toISOString().slice(0, 10);
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="YOYO-GEMS-Price-Lists-${currency === 'RMB' ? 'RMB-' : ''}${today}.pdf"`,
      'Cache-Control': 'private, no-store'
    }
  });
}

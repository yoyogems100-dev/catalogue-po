import { NextResponse } from 'next/server';
import React from 'react';
import { Document, renderToBuffer } from '@react-pdf/renderer';
import { isAdminAuthed } from '@/lib/auth';
import { PriceListPdfPage } from '@/lib/pdf/PriceListPdfDocument';
import { GSeriesPriceListPage } from '@/lib/pdf/GSeriesPriceListDocument';
import { loadGSeriesPriceList } from '@/lib/g-series-pdf';
import { loadStandardPriceList, pricedCategories, MOISSANITE_CATEGORY_ID } from '@/lib/price-list-data';

/**
 * Every category with saved prices in one PDF, in catalogue order: each
 * category's pages exactly as its own download prints them (Crushed Ice as
 * its G-Series sheet). Moissanite's illustrated chart stays its own download.
 */
export async function GET() {
  if (!(await isAdminAuthed())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const categories = (await pricedCategories()).filter((c) => c.id !== MOISSANITE_CATEGORY_ID);
  const pages: React.ReactElement[] = [];
  for (const c of categories) {
    const gSeries = await loadGSeriesPriceList(c.id);
    if (gSeries) {
      pages.push(React.createElement(GSeriesPriceListPage, { key: c.id, data: gSeries }));
      continue;
    }
    const loaded = await loadStandardPriceList(c.id);
    if ('data' in loaded && loaded.data.sections.length) pages.push(React.createElement(PriceListPdfPage, { key: c.id, data: loaded.data }));
  }
  if (!pages.length) return NextResponse.json({ error: 'No category has prices saved yet.' }, { status: 404 });

  const doc = React.createElement(Document, { title: 'YOYO GEMS price lists', author: 'YOYO GEMS' }, ...pages);
  const buffer = await renderToBuffer(doc as any);
  const today = new Date().toISOString().slice(0, 10);
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="YOYO-GEMS-Price-Lists-${today}.pdf"`,
      'Cache-Control': 'private, no-store'
    }
  });
}

import { NextRequest, NextResponse } from 'next/server';
import React from 'react';
import { renderToBuffer } from '@react-pdf/renderer';
import { isAdminAuthed } from '@/lib/auth';
import PriceListPdfDocument from '@/lib/pdf/PriceListPdfDocument';
import { loadStandardPriceList } from '@/lib/price-list-data';
import GSeriesPriceListDocument from '@/lib/pdf/GSeriesPriceListDocument';
import { gridToEntries, loadGSeriesGrid, loadGSeriesPriceList, saveCustomerPrices } from '@/lib/g-series-pdf';
import { parsePriceListOptions, priceListFileName, type PriceListOptions } from '@/lib/price-list-options';
import { categoryDefaultEntries, customerListEntries } from '@/lib/customer-prices';
import { catalogueChanged } from '@/lib/catalogue-cache';
import { parseCurrency, type PriceCurrency } from '@/lib/price-currency';
import { allPriceListsPdf } from '@/lib/all-price-lists-pdf';
import { SHAPE_GROUP_LABEL, parseShapeGroup, type ShapeGroup } from '@/lib/shape-groups';
import { parseRounding, roundMatrixUp, roundPriceUp, type PriceRounding } from '@/lib/price-adjust';

async function gSeriesPdf(categoryId: number, options?: Partial<PriceListOptions> & { listId?: number | null }, extraHeaders: Record<string, string> = {}) {
  const data = await loadGSeriesPriceList(categoryId, options);
  if (!data) return null;
  const buffer = await renderToBuffer(React.createElement(GSeriesPriceListDocument, { data }) as any);
  const fileName = priceListFileName('YOYO-GEMS-Crushed-Ice-G-Series-Price-List', { customerName: data.customerName, date: data.date });
  return new NextResponse(new Uint8Array(buffer), {
    headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${fileName}"`, 'Cache-Control': 'private, no-store', ...extraHeaders }
  });
}

/**
 * The download dialog's copy: a customer's name, a date and the prices on
 * screen (rows of the grid `source_list_id`, or of the defaults). With
 * `save_for_customer` and a name, those prices also become that customer's
 * saved list; otherwise nothing is written.
 */
export async function POST(req: NextRequest) {
  if (!(await isAdminAuthed())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  catalogueChanged();
  const body = await req.json().catch(() => null);
  const categoryId = Number(body?.category_id);
  if (!categoryId) return NextResponse.json({ error: 'category_id required' }, { status: 400 });
  const sourceListId = Number(body?.source_list_id) > 0 ? Number(body.source_list_id) : null;
  const loaded = await loadGSeriesGrid(categoryId, sourceListId);
  const parsed = parsePriceListOptions(body, loaded ? { rows: loaded.grid.rows.length, columns: loaded.grid.columns.length } : null);
  if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const { options } = parsed;
  // Rounded up for the copy (and the customer's saved prices, so they match
  // what was sent). Rupees only: RMB supplier prices print as they are.
  const rounding: PriceRounding = parseCurrency(body?.currency) === 'RMB' ? 'exact' : parseRounding(body?.round);
  if (loaded && rounding !== 'exact') options.prices = roundMatrixUp(options.prices || loaded.grid.rows.map((r) => r.prices), rounding);

  const headers: Record<string, string> = {};
  if (body?.save_for_customer && options.customerName && loaded) {
    try {
      const sameCustomer = loaded.list && loaded.list.customerName.trim().toLowerCase() === options.customerName.toLowerCase();
      const listId = await saveCustomerPrices(categoryId, {
        listId: sameCustomer ? loaded.list!.id : null,
        customerName: options.customerName,
        priceDate: options.date,
        entries: gridToEntries(loaded.grid, options.prices || loaded.grid.rows.map((r) => r.prices))
      });
      headers['X-Price-List-Id'] = String(listId);
    } catch {
      return NextResponse.json({ error: 'The customer’s prices could not be saved, so nothing was downloaded. Please retry.' }, { status: 500 });
    }
  }
  if (loaded) {
    const pdf = await gSeriesPdf(categoryId, { ...options, listId: sourceListId }, headers);
    return pdf || NextResponse.json({ error: 'This category has no customer price list.' }, { status: 404 });
  }

  // Excellent and Coloured CZ are two lists each: the dialog says which.
  const group = parseShapeGroup(categoryId, body?.shape_group);

  // Every other category: the plain price list, for a customer and a date --
  // their saved prices (source_list_id) or the defaults, and optionally kept
  // as that customer's copy for next time.
  let listId = sourceListId;
  if (body?.save_for_customer && options.customerName) {
    try {
      const source = sourceListId ? await customerListEntries(categoryId, sourceListId) : null;
      const sameCustomer = source && source.list.customerName.trim().toLowerCase() === options.customerName.toLowerCase();
      listId = await saveCustomerPrices(categoryId, {
        listId: sameCustomer ? source!.list.id : null,
        customerName: options.customerName,
        priceDate: options.date,
        entries: (source ? source.entries : await categoryDefaultEntries(categoryId)).map((e) => ({ ...e, price: roundPriceUp(e.price, rounding) }))
      });
      headers['X-Price-List-Id'] = String(listId);
    } catch {
      return NextResponse.json({ error: 'The customer’s prices could not be saved, so nothing was downloaded. Please retry.' }, { status: 500 });
    }
  }
  return standardPdf(categoryId, { customerName: options.customerName, date: options.date, listId, currency: parseCurrency(body?.currency), rounding, group }, headers);
}

export async function GET(req: NextRequest) {
  if (!(await isAdminAuthed())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  // ?all=1: every priced category in one PDF.
  if (req.nextUrl.searchParams.get('all') === '1') return allPriceListsPdf(parseCurrency(req.nextUrl.searchParams.get('currency')));
  const categoryId = Number(req.nextUrl.searchParams.get('category_id'));
  if (!categoryId) return NextResponse.json({ error: 'category_id required' }, { status: 400 });

  // Crushed Ice prices by G-Series column: one illustrated page laid out
  // like the supplier's sheet, instead of a table per shape.
  const gSeries = await gSeriesPdf(categoryId);
  if (gSeries) return gSeries;
  return standardPdf(categoryId, { currency: parseCurrency(req.nextUrl.searchParams.get('currency')), group: parseShapeGroup(categoryId, req.nextUrl.searchParams.get('shape_group')) });
}

/**
 * The plain price list: a table per shape, one column per colour group.
 * Prints the default prices, or a customer's saved copy (listId), with
 * their name and the date when given.
 */
async function standardPdf(categoryId: number, opts: { customerName?: string | null; date?: string; listId?: number | null; currency?: PriceCurrency; rounding?: PriceRounding; group?: ShapeGroup | null } = {}, extraHeaders: Record<string, string> = {}) {
  const loaded = await loadStandardPriceList(categoryId, opts);
  if ('error' in loaded) return NextResponse.json({ error: loaded.error }, { status: loaded.status });
  const { data } = loaded;
  if (opts.group && !data.sections.length) return NextResponse.json({ error: `No prices are saved for ${SHAPE_GROUP_LABEL[opts.group]} yet.` }, { status: 404 });
  const rounding = opts.rounding || 'exact';
  if (rounding !== 'exact' && data.currency !== 'RMB') {
    for (const section of data.sections) for (const row of section.rows) {
      for (const id of Object.keys(row.prices)) { const p = row.prices[Number(id)]; if (p !== null) row.prices[Number(id)] = roundPriceUp(p, rounding); }
    }
  }

  const buffer = await renderToBuffer(React.createElement(PriceListPdfDocument, { data }) as any);

  const base = `price-list-${data.categoryName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}${data.currency === 'RMB' ? '-rmb' : ''}`;
  const fileName = opts.customerName || opts.date ? priceListFileName(base, { customerName: opts.customerName || null, date: opts.date || '' }) : `${base}.pdf`;
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${fileName}"`,
      'Cache-Control': 'private, no-store',
      ...extraHeaders
    }
  });
}

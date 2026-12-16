import { NextRequest, NextResponse } from 'next/server';
import { isAdminAuthed } from '@/lib/auth';
import { generateOrderPdf } from '@/lib/pdf/generate-order-pdf';
import { supplierPdfForOrder, supplierPdfForSupplierOrder } from '@/lib/pdf/generate-supplier-pdf';
import { catalogueChanged } from '@/lib/catalogue-cache';

// POST with no body: the customer's order PDF, saved on the order.
// POST { for: 'supplier', supplierId }: the supplier's copy of this order,
//   returned as the file itself (not saved; no customer on it).
// POST { for: 'supplier-order' }: here `id` is a supplier order (China orders
//   & dispatch), returned as its purchase-order PDF.
// One route for all three: the Hobby plan caps the number of functions.
export async function POST(req: NextRequest, { params: paramsPromise }: { params: Promise<{ id: string }> }) {
  const params = await paramsPromise;
  if (!(await isAdminAuthed())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const id = Number(params.id);
  if (!Number.isSafeInteger(id) || id <= 0) return NextResponse.json({ error: 'Order not found' }, { status: 404 });

  const body = await req.json().catch(() => ({}));
  if (body?.for === 'supplier' || body?.for === 'supplier-order') {
    const supplierId = Number(body.supplierId);
    if (body.for === 'supplier' && (!Number.isSafeInteger(supplierId) || supplierId <= 0)) {
      return NextResponse.json({ error: 'Choose the supplier.' }, { status: 400 });
    }
    const result = body.for === 'supplier' ? await supplierPdfForOrder(id, supplierId) : await supplierPdfForSupplierOrder(id);
    if ('error' in result) return NextResponse.json({ error: result.error }, { status: result.status });
    return new NextResponse(new Uint8Array(result.buffer), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${result.fileName}"`,
        'Cache-Control': 'no-store'
      }
    });
  }

  catalogueChanged();
  const result = await generateOrderPdf(id);
  if ('error' in result) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ url: result.url });
}

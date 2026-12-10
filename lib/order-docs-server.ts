import 'server-only';
import { supabaseAdmin, PHOTOS_BUCKET } from '@/lib/supabase-admin';
import { ORDER_DOCS_BUCKET, orderDocFileName, type OrderDocKind } from './order-docs';

// Storage for order PDFs: a private bucket, read and written only with the
// service-role key. See lib/order-docs.ts.

let bucketReady = false;
async function ensureBucket() {
  if (bucketReady) return;
  const { data } = await supabaseAdmin.storage.getBucket(ORDER_DOCS_BUCKET);
  if (!data) {
    const { error } = await supabaseAdmin.storage.createBucket(ORDER_DOCS_BUCKET, { public: false });
    if (error && !/already exists/i.test(error.message)) throw new Error(`Could not create the private order-documents storage: ${error.message}`);
  } else if (data.public) {
    throw new Error('The "order-docs" storage bucket is public. Make it private in Supabase before generating order PDFs.');
  }
  bucketReady = true;
}

export async function saveOrderDoc(orderId: number, kind: OrderDocKind, bytes: Buffer) {
  await ensureBucket();
  const { error } = await supabaseAdmin.storage
    .from(ORDER_DOCS_BUCKET)
    .upload(orderDocFileName(orderId, kind), bytes, { contentType: 'application/pdf', upsert: true, cacheControl: '0' });
  if (error) throw new Error(error.message);
}

/**
 * The PDF's bytes, or null. A PDF made before the move still sits in the
 * public bucket: it is moved into the private one the first time it is opened,
 * and the public copy deleted.
 */
export async function readOrderDoc(orderId: number, kind: OrderDocKind): Promise<Buffer | null> {
  const name = orderDocFileName(orderId, kind);
  const { data } = await supabaseAdmin.storage.from(ORDER_DOCS_BUCKET).download(name);
  if (data) return Buffer.from(await data.arrayBuffer());

  const legacyPath = `order-pdfs/${name}`;
  const { data: legacy } = await supabaseAdmin.storage.from(PHOTOS_BUCKET).download(legacyPath);
  if (!legacy) return null;
  const bytes = Buffer.from(await legacy.arrayBuffer());
  try {
    await saveOrderDoc(orderId, kind, bytes);
    await supabaseAdmin.storage.from(PHOTOS_BUCKET).remove([legacyPath]);
  } catch (e) {
    console.error('Could not move an old order PDF into private storage:', e);
  }
  return bytes;
}

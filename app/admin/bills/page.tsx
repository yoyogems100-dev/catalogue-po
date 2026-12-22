import { loadAll } from '@/lib/gst-bill/store';
import BillsApp from './BillsApp';
import './bills.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'GST bills · Admin · YOYO GEMS', robots: { index: false, follow: false } };

// Admin > GST bills: make tax invoices in the bill book's own layout, from a
// saved customer, working the quantity back from the bill amount. The admin
// layout already requires the admin login; the actions check it again.
export default async function BillsPage() {
  const data = await loadAll();
  return <BillsApp initial={data} />;
}

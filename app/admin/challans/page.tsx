import { loadAll } from '@/lib/gst-bill/store';
import BillsApp from '../bills/BillsApp';
import '../bills/bills.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Delivery challans · Admin · YOYO GEMS', robots: { index: false, follow: false } };

// Admin > Delivery challans: the GST bill maker with the challan's own numbers,
// wording and PDF. The admin layout requires the login; the actions check it again.
export default async function ChallansPage() {
  const data = await loadAll('challan');
  return <BillsApp initial={data} kind="challan" />;
}

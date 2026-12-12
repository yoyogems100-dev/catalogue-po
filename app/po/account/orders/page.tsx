import { redirect } from 'next/navigation';
import { getQuantityFields } from '@/lib/quantity-fields-server';
import { formatQtyTotals } from '@/lib/quantity-field';
import Link from 'next/link';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { buyerPaymentStatus, paymentStatusLabel } from '@/lib/payment-status';
import { getStageSets, jaipurOrderIds } from '@/lib/order-stages-server';
import { stagesFor } from '@/lib/order-milestones';
import { getCustomerId } from '@/lib/customer-auth';
import AccountHeader from '@/components/AccountHeader';
import BreadcrumbHome from '@/components/BreadcrumbHome';
import OrderStepper from '@/components/OrderStepper';
import ProfileGate from './ProfileGate';
import RepeatOrderButton from './RepeatOrderButton';

export default async function AccountOrdersPage() {
  const stageSets = await getStageSets();
  const customerId = await getCustomerId();
  if (!customerId) redirect('/po/account/login');

  const { data: customer } = await supabaseAdmin.from('customers').select('name, company, phone, email').eq('id', customerId).maybeSingle();
  if (!customer?.name && !customer?.company) {
    return (
      <>
        <AccountHeader />
        <div className="container" style={{ padding: '28px 20px 80px' }}>
          <ProfileGate needsPhone={!customer?.phone} showEmail={!customer?.email} />
        </div>
      </>
    );
  }

  const { data: orders } = await supabaseAdmin
    .from('orders')
    .select('id, status, created_at, payment_status')
    .eq('customer_id', customerId)
    .is('deleted_at', null)
    .order('created_at', { ascending: false });

  const orderIds = (orders || []).map((o) => o.id);
  const fromJaipur = await jaipurOrderIds(orderIds);
  const { data: items } = orderIds.length
    ? await supabaseAdmin.from('order_items').select('order_id, category_id, quantity').in('order_id', orderIds)
    : { data: [] };

  const fieldOf = await getQuantityFields();
  const statsByOrder: Record<number, { lines: number; qty: { qty: number; unit: string | null }[] }> = {};
  (items || []).forEach((it: any) => {
    if (!statsByOrder[it.order_id]) statsByOrder[it.order_id] = { lines: 0, qty: [] };
    statsByOrder[it.order_id].lines += 1;
    statsByOrder[it.order_id].qty.push({ qty: it.quantity, unit: fieldOf(it.category_id).unit });
  });

  return (
    <>
      <AccountHeader />
      <div className="container" style={{ padding: '28px 20px 80px' }}>
        <nav className="breadcrumb-nav" aria-label="Breadcrumb">
          <BreadcrumbHome />
          <span className="breadcrumb-sep" aria-hidden="true">/</span>
          <span className="breadcrumb-current" aria-current="page">My Orders</span>
        </nav>
        <h1 style={{ fontSize: 26, color: 'var(--ink)', marginBottom: 18 }}>My Orders</h1>

        {(orders || []).length === 0 ? (
          <div style={{ padding: 60, textAlign: 'center', color: '#756e5c', border: '1px dashed var(--line)' }}>
            You haven't placed any orders yet. <Link href="/po" style={{ color: 'var(--navy)' }}>Browse the catalogue &rarr;</Link>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {(orders || []).map((o) => {
              const stats = statsByOrder[o.id] || { lines: 0, qty: [] };
              return (
                <Link key={o.id} href={`/po/account/orders/${o.id}`} className="account-order-row card">
                  <div className="account-order-row-top">
                    <span className="account-order-id">Order #{o.id}</span>
                    <span className="account-order-date">
                      {new Date(o.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                    </span>
                  </div>
                  <OrderStepper status={o.status} stages={stagesFor(stageSets, fromJaipur.has(o.id))} compact />
                  <div className="account-order-row-bottom">
                    <span>{stats.lines} item{stats.lines !== 1 ? 's' : ''} · {formatQtyTotals(stats.qty)}</span>
                    {/* Nothing about payment while it is N/A (not set by the team yet). */}
                    {buyerPaymentStatus(o.payment_status) && (
                      <span className={`payment-badge payment-${buyerPaymentStatus(o.payment_status)}`}>{paymentStatusLabel(o.payment_status)}</span>
                    )}
                    <RepeatOrderButton orderId={o.id} />
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}

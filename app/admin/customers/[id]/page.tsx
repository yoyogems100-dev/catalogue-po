import Link from 'next/link';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { paymentStatusLabel } from '@/lib/payment-status';
import CustomerProfileEditor from './CustomerProfileEditor';
import CustomerColourSetup from './CustomerColourSetup';
import CustomerPasswordPanel from './CustomerPasswordPanel';
import CustomerOrderForOthers from './CustomerOrderForOthers';
import CustomerDiscussions from './CustomerDiscussions';
import { getDiscussions, getDiscussionPlaces } from '@/lib/discussions-server';
import { getCredentials } from '@/lib/customer-credentials';
import { placeSuggestions } from '@/lib/customer-places';
import { getUsedPlaces } from '@/lib/customer-places-server';
import { COLOR_BUTTONS_SETTING_KEY, COLOR_NAMES_SETTING_KEY, parseColorButtons, parseColorNames, sanitizeColorButtons } from '@/lib/color-family';
import { DEFAULT_PICKS_SETTING_KEY, parseDefaultPreferences, sanitizePreferences } from '@/lib/customer-preferences';
import CategoryChips from '@/components/admin/CategoryChips';
import StatusTag from '@/components/admin/StatusTag';
import { getOrderStages } from '@/lib/order-stages-server';
import { CANCELLED_STATUS } from '@/lib/order-milestones';

export const dynamic = 'force-dynamic';

export default async function CustomerDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const stages = await getOrderStages();
  const customerId = Number((await params).id);
  const requested = (await searchParams).tab;
  const tab = requested === 'orders' || requested === 'colours' || requested === 'discussions' ? requested : 'details';
  const [{ data: customer }, { data: orders }, creds, usedPlaces, discussions, discussionPlaces] = await Promise.all([
    supabaseAdmin.from('customers').select('*').eq('id', customerId).maybeSingle(),
    supabaseAdmin.from('orders').select('id,status,payment_status,request_type,created_at').eq('customer_id', customerId).is('deleted_at', null).order('created_at', { ascending: false }),
    getCredentials(customerId),
    getUsedPlaces(),
    getDiscussions(customerId),
    getDiscussionPlaces(),
  ]);
  // Only whether a password exists and when -- the password itself is fetched
  // by the panel's Show button, so it is never part of this page.
  const passwordStatus = { hasPassword: !!creds, setAt: creds?.set_at ?? null, setBy: creds?.set_by ?? null };
  if (!customer) return <p>Customer not found. <Link href="/admin/customers">Back to customers</Link></p>;

  const orderIds = (orders || []).map((order: any) => order.id);
  const [{ data: items }, { data: categories }, { data: settings }] = await Promise.all([
    orderIds.length ? supabaseAdmin.from('order_items').select('order_id,quantity,category_id').in('order_id', orderIds) : Promise.resolve({ data: [] as any[] }),
    supabaseAdmin.from('categories').select('id,name,slug,archived_at').order('num'),
    supabaseAdmin.from('settings').select('key, value').in('key', [COLOR_BUTTONS_SETTING_KEY, DEFAULT_PICKS_SETTING_KEY, COLOR_NAMES_SETTING_KEY])
  ]);
  const setting = (key: string) => (settings || []).find((s: { key: string }) => s.key === key)?.value as string | undefined;
  const categoryNameById: Record<number, string> = Object.fromEntries((categories || []).map((c: any) => [c.id, c.name]));
  const counts = new Map<number, { lines: number; pieces: number; categoryNames: string[] }>();
  for (const item of items || []) {
    const value = counts.get(item.order_id) || { lines: 0, pieces: 0, categoryNames: [] };
    value.lines += 1; value.pieces += item.quantity;
    const name = categoryNameById[item.category_id];
    if (name && !value.categoryNames.includes(name)) value.categoryNames.push(name);
    counts.set(item.order_id, value);
  }

  // Cancelled orders are archived, as on the Orders page: folded away below.
  const openOrders = (orders || []).filter((order: any) => order.status !== CANCELLED_STATUS.key);
  const archivedOrders = (orders || []).filter((order: any) => order.status === CANCELLED_STATUS.key);
  const orderCard = (order: any) => {
    const summary = counts.get(order.id);
    return (
      <article className="card admin-record-card" key={order.id}>
        <Link className="admin-record-main" href={`/admin/orders/${order.id}`}>
          <strong>Order #{order.id}</strong>
          <span>{new Date(order.created_at).toLocaleDateString('en-IN')}{order.request_type && order.request_type !== 'Place Order' ? ` · ${order.request_type}` : ''}</span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><StatusTag status={order.status} stages={stages} /> · Payment {paymentStatusLabel(order.payment_status)}</span>
        </Link>
        {/* Outside the record-main link -- CategoryChips' "+N more"
            is a real button, and nesting it inside that whole-card
            link would make clicking it also navigate away. */}
        <CategoryChips names={summary?.categoryNames || []} />
        <div className="admin-record-actions"><Link className="btn-ghost" href={`/admin/orders/${order.id}`}>View order</Link><Link className="btn-ghost" href={`/admin/orders/${order.id}?edit=1`}>Edit order</Link><Link className="btn-ghost" href={`/admin/orders/new?customer=${customer.id}&from=${order.id}`}>Repeat order</Link></div>
      </article>
    );
  };

  return <>
    <Link className="back-link" href="/admin/customers">← All customers</Link>
    <div className="admin-page-head"><div><h1>{customer.name || 'Unnamed customer'}</h1><p>{customer.company || 'No company added'} · {customer.phone || customer.email || 'No contact added'}{customer.place ? ` · ${customer.place}` : ''}</p></div><Link className="btn" href={`/admin/orders/new?customer=${customer.id}`}>+ New order</Link></div>
    <nav className="admin-coverage-filters" aria-label="Customer sections">
      <Link href={`/admin/customers/${customerId}`} className={`tag-chip ${tab === 'details' ? 'active' : ''}`} aria-current={tab === 'details' ? 'page' : undefined}>Details</Link>
      <Link href={`/admin/customers/${customerId}?tab=colours`} className={`tag-chip ${tab === 'colours' ? 'active' : ''}`} aria-current={tab === 'colours' ? 'page' : undefined}>Colour buttons &amp; picks</Link>
      <Link href={`/admin/customers/${customerId}?tab=orders`} className={`tag-chip ${tab === 'orders' ? 'active' : ''}`} aria-current={tab === 'orders' ? 'page' : undefined}>Order history ({openOrders.length})</Link>
      <Link href={`/admin/customers/${customerId}?tab=discussions`} className={`tag-chip ${tab === 'discussions' ? 'active' : ''}`} aria-current={tab === 'discussions' ? 'page' : undefined}>Discussions ({discussions.discussions.length})</Link>
    </nav>
    {tab === 'details' ? (
      <>
        <CustomerProfileEditor customer={customer} placeSuggestions={placeSuggestions(usedPlaces)} categories={(categories || []).filter((c: any) => !c.archived_at)} />
        <CustomerPasswordPanel customerId={customer.id} name={customer.name} phone={customer.phone} status={passwordStatus} />
        <CustomerOrderForOthers customerId={customer.id} initial={customer.can_order_for_others === true} />
      </>
    ) : tab === 'discussions' ? (
      <CustomerDiscussions
        customerId={customer.id}
        initialDiscussions={discussions.discussions}
        initialPlaces={discussionPlaces}
        categories={(categories || []).filter((c: any) => !c.archived_at).map((c: any) => ({ id: c.id, name: c.name }))}
        tableMissing={discussions.missing}
      />
    ) : tab === 'colours' ? (
      <CustomerColourSetup
        customerId={customer.id}
        categories={categories || []}
        initialButtons={sanitizeColorButtons(customer.color_buttons)}
        initialPicks={sanitizePreferences(customer.order_preferences)}
        shopButtons={parseColorButtons(setting(COLOR_BUTTONS_SETTING_KEY))}
        shopPicks={parseDefaultPreferences(setting(DEFAULT_PICKS_SETTING_KEY))}
        shopNames={parseColorNames(setting(COLOR_NAMES_SETTING_KEY))}
      />
    ) : (
      <section className="admin-linked-records">
        <div className="admin-section-head"><div><h2>Order history</h2><p>Every order and quotation linked to this customer.</p></div></div>
        <div className="admin-record-grid">
          {openOrders.map(orderCard)}
          {!openOrders.length && <p>{archivedOrders.length ? 'No open orders.' : 'No orders have been linked to this customer yet.'}</p>}
        </div>
        {archivedOrders.length > 0 && (
          <details style={{ marginTop: 16 }}>
            <summary style={{ cursor: 'pointer', minHeight: 44, display: 'list-item', lineHeight: '44px' }}>Archived (cancelled) · {archivedOrders.length}</summary>
            <div className="admin-record-grid">{archivedOrders.map(orderCard)}</div>
          </details>
        )}
      </section>
    )}
  </>;
}

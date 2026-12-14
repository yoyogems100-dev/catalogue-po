import { supabaseAdmin } from '@/lib/supabase-admin';
import { CANCELLED_STATUS, ORDER_STATUS_OPTIONS, statusChoices, stagesFor } from '@/lib/order-milestones';
import { getStageSets, jaipurOrderIds } from '@/lib/order-stages-server';
import { getUsedPlaces } from '@/lib/customer-places-server';
import OrderRowStatus from '@/components/admin/OrderRowStatus';
import { OrderSelection, OrderSelectBox, OrderSelectAll } from '@/components/admin/OrderBulkStatus';
import DeleteRowButton from '@/components/admin/DeleteRowButton';
import { Fragment } from 'react';
import Link from 'next/link';
import Form from 'next/form';
import CustomerNameDisplay from '@/components/admin/CustomerNameDisplay';
import CategoryChips from '@/components/admin/CategoryChips';
import AutoSubmitField from '@/components/admin/AutoSubmitField';
import DebouncedSearchField from '@/components/admin/DebouncedSearchField';
import MultiSelectFilter from '@/components/admin/MultiSelectFilter';
import { normalizePaymentStatus } from '@/lib/payment-status';
import { countOrderDrafts } from '@/lib/order-drafts';
import { findOrders } from './find-orders';

// See app/admin/categories/page.tsx for why this is needed on every admin page.
// (searchParams usage likely already forces this dynamic, but making it
// explicit removes any doubt.)
export const dynamic = 'force-dynamic';

const PURCHASE_TYPES = ['Place Order'];
// A "Mixed" order has at least one quotation line in it, so it still needs
// quotation follow-up -- it belongs in the RQ table, not just the purchase one.
const RQ_TYPES = ['Request Quotation', 'Mixed'];
const PAYMENT_FILTERS = [
  { key: 'na', label: 'Payment N/A' },
  { key: 'pending', label: 'Payment outstanding' },
  { key: 'partial', label: 'Partial payment' },
  { key: 'paid', label: 'Paid' }
];
const PAYMENT_LABEL: Record<string, string> = { na: 'N/A', pending: 'Outstanding', partial: 'Partial', paid: 'Paid' };
const PAGE_SIZE = 50;

export default async function AdminOrdersPage({ searchParams: searchParamsPromise }: { searchParams: Promise<{ status?: string; page?: string; rqPage?: string; q?: string; from?: string; to?: string; sort?: string; place?: string; payment?: string }> }) {
  const [stageSets, draftCount] = await Promise.all([getStageSets(), countOrderDrafts()]);
  const stages = stageSets.china;
  const searchParams = await searchParamsPromise;
  // Status and payment are multi-select: comma lists in the URL. Cancelled
  // orders are archived: left out of every view unless "Archived" is ticked.
  const listParam = (raw: string | undefined, allowed: string[]) => [...new Set((raw || '').split(',').map((v) => v.trim()).filter((v) => allowed.includes(v)))];
  const statuses = listParam(searchParams.status, ORDER_STATUS_OPTIONS.map((m) => m.key));
  const statusFilter = statuses.length ? statuses.join(',') : undefined;
  const ARCHIVED = CANCELLED_STATUS.key;
  // The Overview's "Payment outstanding" and "Partial payment" cards open these.
  const payments = listParam(searchParams.payment, PAYMENT_FILTERS.map((p) => p.key));
  const paymentFilter = payments.length ? payments.join(',') : undefined;
  const toggled = (list: string[], key: string) => (list.includes(key) ? list.filter((v) => v !== key) : [...list, key]).join(',') || undefined;
  const search = (searchParams.q || '').trim().slice(0, 80);
  const usedPlaces = await getUsedPlaces();
  const places = (searchParams.place || '').split(',').map((v) => v.trim()).filter((v) => usedPlaces.includes(v));
  const validDate = (value?: string) => value && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value ? value : undefined;
  const from = validDate(searchParams.from), to = validDate(searchParams.to);
  const filtersActive = Boolean(statusFilter || paymentFilter || search || places.length || from || to);
  const oldest = searchParams.sort === 'oldest';
  const parsePage = (raw: string | undefined) => {
    const n = Number(raw || 1);
    return Number.isSafeInteger(n) && n > 0 ? Math.min(n, 100000) : 1;
  };
  const page = parsePage(searchParams.page);
  const rqPage = parsePage(searchParams.rqPage);
  function filterUrl(status: string | undefined, targetPage = 1, targetRqPage = 1, sortOldest = oldest, payment = paymentFilter) {
    const params = new URLSearchParams();
    if (payment) params.set('payment', payment);
    if (search) params.set('q', search);
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    if (places.length) params.set('place', places.join(','));
    if (sortOldest) params.set('sort', 'oldest');
    if (status) params.set('status', status);
    if (targetPage > 1) params.set('page', String(targetPage));
    if (targetRqPage > 1) params.set('rqPage', String(targetRqPage));
    return `/admin/orders${params.size ? `?${params}` : ''}`;
  }

  // The search covers the order, its buyer and every line on it (lib/order-search.ts).
  const [found, placeMatches] = await Promise.all([
    search ? findOrders(search) : Promise.resolve(null),
    places.length
      ? supabaseAdmin.from('customers').select('id').in('place', places).limit(1000)
      : Promise.resolve(null)
  ]);
  if (search && !found) return <p role="alert">Orders could not be searched. Please refresh and try again.</p>;
  const placeCustomerIds: number[] | null = placeMatches ? (placeMatches.data || []).map((row: any) => row.id) : null;

  function baseQuery() {
    let q = supabaseAdmin
      .from('orders')
      .select('id, customer_id, status, payment_status, created_at, contact_name, request_type', { count: 'exact' })
      .is('deleted_at', null)
      .order('created_at', { ascending: oldest }).order('id', { ascending: oldest });
    if (statuses.length) q = q.in('status', statuses);
    else q = q.neq('status', ARCHIVED);
    if (payments.length) q = q.in('payment_status', payments);
    if (from) q = q.gte('created_at', `${from}T00:00:00+05:30`);
    if (to) q = q.lte('created_at', `${to}T23:59:59.999+05:30`);
    if (found) q = q.in('id', found.size ? [...found.keys()] : [-1]);
    if (placeCustomerIds) q = q.in('customer_id', placeCustomerIds.length ? placeCustomerIds : [-1]);
    return q;
  }

  const [{ data: purchaseOrders, error: purchaseError, count: purchaseCount }, { data: rqOrders, error: rqError, count: rqCount }, { count: archivedCount }] = await Promise.all([
    baseQuery().in('request_type', PURCHASE_TYPES).range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1),
    baseQuery().in('request_type', RQ_TYPES).range((rqPage - 1) * PAGE_SIZE, rqPage * PAGE_SIZE - 1),
    supabaseAdmin.from('orders').select('id', { count: 'exact', head: true }).is('deleted_at', null).eq('status', ARCHIVED)
  ]);
  if (purchaseError || rqError) return <p role="alert">Orders could not be loaded. Please refresh and try again.</p>;

  const allOrders = [...(purchaseOrders || []), ...(rqOrders || [])];
  const customerIds = [...new Set(allOrders.map((o: any) => o.customer_id).filter(Boolean))];
  const { data: customers } = customerIds.length
    ? await supabaseAdmin.from('customers').select('id, name, company, phone').in('id', customerIds)
    : { data: [] };
  const custMap: Record<number, any> = Object.fromEntries((customers || []).map((c: any) => [c.id, c]));

  const orderIds = allOrders.map((o: any) => o.id);
  const fromJaipur = await jaipurOrderIds(orderIds);
  const [{ data: items }, { data: categories }] = await Promise.all([
    orderIds.length
      ? supabaseAdmin.from('order_items').select('order_id, quantity, unit_price, request_type, category_id').in('order_id', orderIds)
      : Promise.resolve({ data: [] as any[] }),
    supabaseAdmin.from('categories').select('id, name')
  ]);
  const categoryNameById: Record<number, string> = Object.fromEntries((categories || []).map((c: any) => [c.id, c.name]));
  // Per order: its categories, line count, and the value of the lines that
  // have a price (with how many don't yet), so the list answers "how big is
  // this and is it paid" without opening each order.
  type Stats = { unpricedQuotes: number; categoryNames: string[]; lines: number; value: number; unpriced: number };
  const emptyStats: Stats = { unpricedQuotes: 0, categoryNames: [], lines: 0, value: 0, unpriced: 0 };
  const stats: Record<number, Stats> = {};
  (items || []).forEach((it: any) => {
    if (!stats[it.order_id]) stats[it.order_id] = { ...emptyStats, categoryNames: [] };
    stats[it.order_id].lines += 1;
    if (it.unit_price != null) stats[it.order_id].value += Number(it.unit_price) * Number(it.quantity || 0);
    else stats[it.order_id].unpriced += 1;
    if (it.request_type === 'Request Quotation' && it.unit_price == null) stats[it.order_id].unpricedQuotes += 1;
    const name = categoryNameById[it.category_id];
    if (name && !stats[it.order_id].categoryNames.includes(name)) stats[it.order_id].categoryNames.push(name);
  });

  function OrderValue({ s }: { s: Stats }) {
    if (!s.lines) return <>—</>;
    if (s.value === 0) return <span className="admin-muted">Not priced</span>;
    return <>₹{Math.round(s.value).toLocaleString('en-IN')}{s.unpriced > 0 && <span className="admin-muted"> + {s.unpriced} unpriced</span>}</>;
  }
  // Why a search brought this order up, when it was something on its lines.
  function MatchedLines({ orderId }: { orderId: number }) {
    const labels = found?.get(orderId) || [];
    if (!labels.length) return null;
    return (
      <div className="admin-order-matches">
        {labels.slice(0, 3).map((label, i) => <span key={i}>{label}</span>)}
        {labels.length > 3 && <span>+ {labels.length - 3} more matching {labels.length === 4 ? 'line' : 'lines'}</span>}
      </div>
    );
  }
  function PaymentTag({ status }: { status: string | null }) {
    const key = normalizePaymentStatus(status);
    return <span className={`payment-badge payment-${key}`}>{PAYMENT_LABEL[key] || key}</span>;
  }

  function OrdersTable({ orders, count, currentPage, pageParam, title, emptyText, anchorId, headerExtra }: { orders: any[]; count: number; currentPage: number; pageParam: 'page' | 'rqPage'; title: string; emptyText: string; anchorId?: string; headerExtra?: React.ReactNode }) {
    return (
      <section id={anchorId} style={{ marginBottom: 28 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
          <h2 style={{ fontSize: 15, color: 'var(--gold)', textTransform: 'uppercase', letterSpacing: 0.5, margin: 0 }}>{title}{filtersActive && <span style={{ color: '#756e5c', textTransform: 'none', letterSpacing: 0, fontSize: 12.5 }}> ({count} matching)</span>}</h2>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <OrderSelectAll orderIds={orders.map((o: any) => o.id)} />
            {headerExtra}
          </span>
        </div>
        {/* Card grid is the mobile layout (table is display:none under 700px,
            see globals.css) -- kept in sync here in one component instead of
            two hand-duplicated blocks. */}
        <div className="admin-order-cards">
          {orders.map((o: any) => {
            const cust = custMap[o.customer_id];
            const s = stats[o.id] || emptyStats;
            return (
              <article key={o.id} className="card admin-order-card">
                <Link href={`/admin/orders/${o.id}`} className="admin-order-card-hit" aria-label={`Open order ${o.id}`} />
                <DeleteRowButton endpoint={`/api/admin/orders/${o.id}`} label={`Move order ${o.id} to bin`} confirmText={`Move order #${o.id} to the bin? You can restore it later from Admin → Bin.`} />
                <h2><OrderSelectBox orderId={o.id} />Order #{o.id}</h2>
                <p>
                  {cust ? <Link className="admin-card-customer-link" href={`/admin/customers/${cust.id}`}><CustomerNameDisplay name={cust.name} company={cust.company} /></Link> : (o.contact_name || 'No contact name')}
                </p>
                <dl>
                  <div><dt>Placed</dt><dd>{new Date(o.created_at).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}</dd></div>
                  <div><dt>Status</dt><dd><OrderRowStatus orderId={o.id} status={o.status} stages={stagesFor(stageSets, fromJaipur.has(o.id))} isQuotation={o.request_type === 'Request Quotation' || o.request_type === 'Mixed'} customerName={cust?.name || o.contact_name || null} customerPhone={cust?.phone || null} /></dd></div>
                  <div><dt>Category</dt><dd><CategoryChips names={s.categoryNames} /></dd></div>
                  <div><dt>Lines</dt><dd>{s.lines}</dd></div>
                  <div><dt>Value</dt><dd><OrderValue s={s} /></dd></div>
                  <div><dt>Payment</dt><dd><PaymentTag status={o.payment_status} /></dd></div>
                </dl>
                <MatchedLines orderId={o.id} />
                {!!s.unpricedQuotes && <p>{s.unpricedQuotes} quotation lines need pricing</p>}
                <span className="admin-card-open-label">Open order →</span>
                <Link href={`/admin/orders/${o.id}?edit=1`} className="btn-ghost admin-card-edit-link" aria-label={`Edit order ${o.id}`}>Edit order</Link>
              </article>
            );
          })}
          {orders.length === 0 && <p>{emptyText}</p>}
        </div>
        <div className="admin-orders-table-wrap" tabIndex={0} role="region" aria-label={`${title} table`}>
          <table>
            <thead>
              <tr><th aria-label="Select"></th><th>#</th><th>Customer</th><th>Date</th><th>Category</th><th>Lines</th><th>Value</th><th>Payment</th><th>Status</th><th></th></tr>
            </thead>
            <tbody>
              {orders.map((o: any) => {
                const cust = custMap[o.customer_id];
                const s = stats[o.id] || emptyStats;
                return (
                  <Fragment key={o.id}>
                  <tr className={found?.get(o.id)?.length ? 'has-matches' : undefined}>
                    <td style={{ width: 1 }}><OrderSelectBox orderId={o.id} /></td>
                    <td>{o.id}</td>
                    <td>
                      {cust ? <Link className="admin-table-link" href={`/admin/customers/${cust.id}`}><CustomerNameDisplay name={cust.name} company={cust.company} /></Link> : (o.contact_name || '—')}
                    </td>
                    <td>{new Date(o.created_at).toLocaleDateString('en-IN')}</td>
                    <td><CategoryChips names={s.categoryNames} />{s.unpricedQuotes > 0 && <p className="admin-coverage-note">{s.unpricedQuotes} quote {s.unpricedQuotes === 1 ? 'line needs' : 'lines need'} pricing</p>}</td>
                    <td>{s.lines}</td>
                    <td style={{ whiteSpace: 'nowrap' }}><OrderValue s={s} /></td>
                    <td><PaymentTag status={o.payment_status} /></td>
                    <td><OrderRowStatus orderId={o.id} status={o.status} stages={stagesFor(stageSets, fromJaipur.has(o.id))} isQuotation={o.request_type === 'Request Quotation' || o.request_type === 'Mixed'} customerName={cust?.name || o.contact_name || null} customerPhone={cust?.phone || null} /></td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      <Link href={`/admin/orders/${o.id}`} aria-label={`Manage order ${o.id}`} className="btn-ghost" style={{ display: 'inline-block' }}>Manage &rarr;</Link>
                      <Link href={`/admin/orders/${o.id}?edit=1`} aria-label={`Edit order ${o.id}`} className="btn-ghost" style={{ display: 'inline-block', marginLeft: 6 }}>Edit</Link>
                      <DeleteRowButton endpoint={`/api/admin/orders/${o.id}`} label={`Move order ${o.id} to bin`} confirmText={`Move order #${o.id} to the bin? You can restore it later from Admin → Bin.`} />
                    </td>
                  </tr>
                  {!!found?.get(o.id)?.length && <tr><td></td><td></td><td colSpan={8} style={{ paddingTop: 0 }}><MatchedLines orderId={o.id} /></td></tr>}
                  </Fragment>
                );
              })}
              {orders.length === 0 && (
                <tr><td colSpan={10} style={{ textAlign: 'center', color: '#756e5c', padding: 30 }}>{emptyText}</td></tr>
              )}
            </tbody>
          </table>
        </div>
        <nav className="admin-coverage-filters" aria-label={`${title} pages`}>
          {currentPage > 1 && <Link className="btn-ghost" href={pageParam === 'page' ? filterUrl(statusFilter, currentPage - 1, rqPage) : filterUrl(statusFilter, page, currentPage - 1)}>← Previous</Link>}
          {currentPage * PAGE_SIZE < count && <Link className="btn-ghost" href={pageParam === 'page' ? filterUrl(statusFilter, currentPage + 1, rqPage) : filterUrl(statusFilter, page, currentPage + 1)}>Next →</Link>}
        </nav>
      </section>
    );
  }

  return (
    <OrderSelection stages={stages}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 4 }}>
        <h1>Orders</h1>
        <span style={{ display: 'inline-flex', gap: 8, flexWrap: 'wrap' }}>
          <Link href="/admin/orders/stages" className="btn-ghost" style={{ display: 'inline-block' }}>Stages &amp; messages</Link>
          <Link href="/admin/orders/drafts" className="btn-ghost orders-drafts-link" style={{ display: 'inline-block' }}>
            Draft orders{draftCount > 0 && <span className="orders-drafts-count" aria-label={`${draftCount} drafts`}>{draftCount}</span>}
          </Link>
          <Link href="/admin/orders/new" className="btn" style={{ display: 'inline-block' }}>+ New order</Link>
        </span>
      </div>
      <Form action="" replace scroll={false} id="admin-order-search-form" className="admin-order-search">
        {statusFilter && <input type="hidden" name="status" value={statusFilter} />}
        {paymentFilter && <input type="hidden" name="payment" value={paymentFilter} />}
        <label>Search<DebouncedSearchField name="q" defaultValue={search} placeholder="Buyer, order no., category, size, color…" /></label>
        <AutoSubmitField>
          <label style={{ flex: '0 1 200px' }}>
            Date range
            <span style={{ display: 'flex', gap: 4 }}>
              <input type="date" name="from" defaultValue={from} aria-label="From date" style={{ minHeight: 44 }} />
              <input type="date" name="to" defaultValue={to} aria-label="To date" style={{ minHeight: 44 }} />
            </span>
          </label>
        </AutoSubmitField>
        <MultiSelectFilter name="place" label="Place" options={usedPlaces} selected={places} />
        {filtersActive && <Link href="/admin/orders" style={{ fontSize: 12.5, color: '#756e5c', textDecoration: 'underline', alignSelf: 'center', marginLeft: 'auto' }}>Clear filters</Link>}
      </Form>
      {/* Eight statuses wrap to three rows on a phone, pushing the first order
          most of a screen further down. One swipeable row keeps the filter
          within reach without hiding it behind a disclosure. */}
      <div className="admin-status-chips">
        <Link href={filterUrl(undefined)} className={`tag-chip ${!statusFilter ? 'active' : ''}`} aria-current={!statusFilter ? 'page' : undefined}>All open</Link>
        {statusChoices(stages).filter((m) => m.key !== ARCHIVED).map((m) => {
          const on = statuses.includes(m.key);
          return (
            <Link key={m.key} href={filterUrl(toggled(statuses, m.key))} className={`tag-chip ${on ? 'active' : ''}`} aria-pressed={on}>
              {m.label}{on && <span aria-hidden="true"> ×</span>}
            </Link>
          );
        })}
        <Link
          href={filterUrl(toggled(statuses, ARCHIVED))}
          className={`tag-chip admin-archived-chip ${statuses.includes(ARCHIVED) ? 'active' : ''}`}
          aria-pressed={statuses.includes(ARCHIVED)}
          title="Cancelled orders are archived: hidden from every other view"
        >
          Archived (cancelled){archivedCount ? ` · ${archivedCount}` : ''}{statuses.includes(ARCHIVED) && <span aria-hidden="true"> ×</span>}
        </Link>
      </div>
      <div className="admin-status-chips" aria-label="Payment">
        {PAYMENT_FILTERS.map((p) => {
          const on = payments.includes(p.key);
          return (
            <Link key={p.key} href={filterUrl(statusFilter, 1, 1, oldest, toggled(payments, p.key))} className={`tag-chip ${on ? 'active' : ''}`} aria-pressed={on}>
              {p.label}{on && <span aria-hidden="true"> ×</span>}
            </Link>
          );
        })}
      </div>
      <OrdersTable
        orders={purchaseOrders || []} count={purchaseCount || 0} currentPage={page} pageParam="page" title="Orders" emptyText="No orders match this filter."
        headerExtra={
          <div className="cat-view-toggle" role="group" aria-label="Sort">
            <Link href={filterUrl(statusFilter, 1, 1, false)} className={!oldest ? 'active' : ''} aria-current={!oldest ? 'true' : undefined} title="Newest first">↓ Newest</Link>
            <Link href={filterUrl(statusFilter, 1, 1, true)} className={oldest ? 'active' : ''} aria-current={oldest ? 'true' : undefined} title="Oldest first">↑ Oldest</Link>
          </div>
        }
      />
      {/* Older quotation requests only -- new orders are all purchases. */}
      {(rqCount || 0) > 0 && <OrdersTable orders={rqOrders || []} count={rqCount || 0} currentPage={rqPage} pageParam="rqPage" title="Request quotations" emptyText="No quotation requests match this filter." anchorId="request-quotations" />}
    </OrderSelection>
  );
}

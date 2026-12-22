'use client';

// The Tally home page: the month at a glance, then the lists that need action
// (who to collect from, who should be ordering again, who has gone quiet,
// what is selling, what stock is sitting still), then the latest entries.
import { useMemo, useState } from 'react';
import type { TallyIndex } from '@/lib/tally/query';
import { change, homeStats, prevMonthOf } from '@/lib/tally/home';
import { day, daysBetween, month, qty, rupeesShort, since } from '@/lib/tally/format';
import { MonthChart, PartyButton, Recent, Tile } from './views';
import type { Go } from './TallyPortal';
import { InventoryTiles } from './inventory';
import { ListCheck } from './check';

const short = (ym: string) => month(ym).split(' ')[0];

function Trend({ now, before, label }: { now: number; before: number; label: string }) {
  const c = change(now, before);
  // Nothing entered yet is not a 100% drop.
  if (!c || !now) return <>{now ? '' : 'None entered yet · '}{label}: {rupeesShort(before)}</>;
  return <><span className={`tp-trend ${c.dir}`}>{c.text}</span> vs {label}</>;
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="tp-home-empty">{children}</p>;
}

export function HomeTab({ ix, go, onAsk }: { ix: TallyIndex; go: Go; onAsk: (q: string) => void }) {
  const h = useMemo(() => homeStats(ix), [ix]);
  const sinceStart = since(ix.data.meta.firstDate);
  const [q, setQ] = useState('');
  const { parties, items, stock } = ix.data;
  const lastM = short(h.prevMonth);
  const beforeM = short(prevMonthOf(h.prevMonth));
  const thisM = short(h.month);
  const dayN = Number(h.today.slice(8, 10));
  const soFar = `${thisM} 1–${dayN}`;

  return (
    <section className="tp-home">
      <form className="tp-askbox" role="search" onSubmit={(e) => { e.preventDefault(); onAsk(q); setQ(''); }}>
        <svg className="tp-askicon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask about a customer, a stone, or anything…" aria-label="Ask a question about your Tally data" enterKeyHint="search" />
        <button className="btn tp-askgo" disabled={!q.trim()}>Ask</button>
      </form>
      <ListCheck ix={ix} go={go} />
      <p className="tp-home-asof">Figures up to the last entry in Tally, <strong>{day(h.today)}</strong>.</p>

      <div className="tp-tiles tp-home-kpis">
        <Tile label={`Sales in ${lastM}`} value={rupeesShort(h.sales.lastMonth)} sub={<Trend now={h.sales.lastMonth} before={h.sales.monthBefore} label={beforeM} />} onClick={() => onAsk('Sales last month')} />
        <Tile label={`Sales ${soFar}`} value={rupeesShort(h.sales.thisMonth)} sub={<Trend now={h.sales.thisMonth} before={h.sales.sameDaysLastMonth} label={`${lastM} 1–${dayN}`} />} onClick={() => onAsk('Sales this month')} />
        <Tile label="Last 30 days" value={rupeesShort(h.recent.amount)} sub={`${h.recent.orders} orders · ${h.recent.customers} customers`} onClick={() => onAsk('Top customers last 30 days')} />
        <Tile label={`Received from customers, ${lastM}`} value={rupeesShort(h.received.lastMonth)} sub={`${soFar}: ${rupeesShort(h.received.thisMonth)}`} tone="owes-you" />
        <Tile label="Customers owe you" value={rupeesShort(h.owedToYou)} sub={h.slowPayers.count ? <><span className="tp-trend down">{h.slowPayers.count} unpaid 60+ days</span></> : 'Tap to see who'} tone="owes-you" onClick={() => go({ tab: 'dues' })} />
        <Tile label="You owe" value={rupeesShort(h.youOwe)} sub={h.youOweRmb ? `+ ${rupeesShort(h.youOweRmb, '¥')} to China suppliers` : 'Tap to see who'} tone="you-owe" onClick={() => onAsk('Who do I owe?')} />
        <Tile label="Stock value" value={rupeesShort(h.stockValue)} sub="At cost" onClick={() => go({ tab: 'items' })} />
        <Tile label="Bad debts" value={rupeesShort(h.badDebt)} sub="Still unpaid" tone="bad" onClick={() => onAsk('Bad debts')} />
        <InventoryTiles ix={ix} go={go} />
      </div>

      <section className="tp-card">
        <div className="tp-card-head"><h2>Month by month</h2><span className="tp-dim">{thisM} is up to the {dayN}{dayN === 1 ? 'st' : dayN === 2 ? 'nd' : dayN === 3 ? 'rd' : 'th'}</span></div>
        <MonthChart name="Sales (goods billed)" cls="sale" data={h.salesByMonth} months={h.months} />
        <MonthChart name="Money received from customers" cls="received" data={h.receivedByMonth} months={h.months} />
      </section>

      <div className="tp-home-grid">
        <section className="tp-card">
          <h2>Collect next</h2>
          <p className="tp-card-sub">Biggest balances first.{h.slowPayers.count > 0 && <> {h.slowPayers.count} customers owing {rupeesShort(h.slowPayers.amount)} have paid nothing in 60 days or more.</>}</p>
          {h.collect.length ? (
            <ol className="tp-rank">
              {h.collect.map((c) => {
                const days = c.lastPaid ? daysBetween(c.lastPaid, h.today) : null;
                return (
                  <li key={c.party}>
                    <span className="tp-rank-name"><PartyButton ix={ix} i={c.party} go={go} />
                      <span className={`tp-dim${days === null || days >= 60 ? ' tp-late' : ''}`}>
                        {days === null ? `No payment ${sinceStart}` : `Last paid ${day(c.lastPaid)} · ${days} days ago`}
                        {c.billedSince > 0 && ` · ${rupeesShort(c.billedSince)} billed since`}
                      </span></span>
                    <span className="tp-rank-val owes-you">{rupeesShort(c.balance)}</span>
                  </li>
                );
              })}
            </ol>
          ) : <Empty>No customer owes you money.</Empty>}
          <button className="tp-more" onClick={() => go({ tab: 'dues' })}>Everyone who owes you, by how old →</button>
        </section>

        <section className="tp-card">
          <h2>Due to order again</h2>
          <p className="tp-card-sub">Regular customers who are well past their usual gap between orders.</p>
          {h.reorder.length ? (
            <ol className="tp-rank">
              {h.reorder.map((r) => (
                <li key={r.party}>
                  <span className="tp-rank-name"><PartyButton ix={ix} i={r.party} go={go} />
                    <span className="tp-dim">Usually every {r.gap} day{r.gap === 1 ? '' : 's'} · last order {r.days} days ago</span></span>
                  <span className="tp-rank-val">{rupeesShort(r.salesAmt)}<small>{sinceStart}</small></span>
                </li>
              ))}
            </ol>
          ) : <Empty>Every regular customer has ordered on time.</Empty>}
        </section>

        <section className="tp-card">
          <h2>Gone quiet</h2>
          <p className="tp-card-sub">Bought from you {sinceStart}, nothing in the last 45 days. Biggest buyers first.</p>
          {h.quiet.length ? (
            <ol className="tp-rank">
              {h.quiet.map((r) => (
                <li key={r.party}>
                  <span className="tp-rank-name"><PartyButton ix={ix} i={r.party} go={go} />
                    <span className="tp-dim">Last bought {day(r.lastSale)} · {r.days} days ago</span></span>
                  <span className="tp-rank-val">{rupeesShort(r.salesAmt)}<small>{sinceStart}</small></span>
                </li>
              ))}
            </ol>
          ) : <Empty>Nobody has gone quiet.</Empty>}
          {h.quietCount > h.quiet.length && <button className="tp-more" onClick={() => onAsk('Customers who have gone quiet')}>See all {h.quietCount} →</button>}
        </section>

        <section className="tp-card">
          <h2>Top customers · last 30 days</h2>
          <p className="tp-card-sub">{day(h.recent.from)} to {day(h.today)}.{h.recent.newCustomers.length > 0 && <> New customers: {h.recent.newCustomers.slice(0, 3).map((p, k) => <span key={p}>{k ? ', ' : ' '}<PartyButton ix={ix} i={p} go={go} /></span>)}{h.recent.newCustomers.length > 3 && ` and ${h.recent.newCustomers.length - 3} more`}.</>}</p>
          {h.topCustomers.length ? (
            <ol className="tp-rank">
              {h.topCustomers.map((c, k) => (
                <li key={c.party}>
                  <span className="tp-rank-n">{k + 1}</span>
                  <span className="tp-rank-name"><PartyButton ix={ix} i={c.party} go={go} /><span className="tp-dim">{c.orders} order{c.orders === 1 ? '' : 's'}</span></span>
                  <span className="tp-rank-val">{rupeesShort(c.amount)}</span>
                </li>
              ))}
            </ol>
          ) : <Empty>No sales in the last 30 days.</Empty>}
        </section>

        <section className="tp-card">
          <h2>Best sellers · last 30 days</h2>
          <p className="tp-card-sub">By value billed. Tap a stone for its rates, buyers and stock.</p>
          {h.topItems.length ? (
            <ol className="tp-rank">
              {h.topItems.map((t, k) => (
                <li key={t.item}>
                  <span className="tp-rank-n">{k + 1}</span>
                  <span className="tp-rank-name"><button className="tp-namelink" onClick={() => go({ item: items[t.item] })}>{items[t.item]}</button>
                    <span className="tp-dim">{qty(t.qty, t.unit)} · {t.customers} customer{t.customers === 1 ? '' : 's'}</span></span>
                  <span className="tp-rank-val">{rupeesShort(t.amount)}</span>
                </li>
              ))}
            </ol>
          ) : <Empty>No sales in the last 30 days.</Empty>}
        </section>

        <section className="tp-card">
          <h2>Stock not moving</h2>
          <p className="tp-card-sub">{h.slowStock.count ? <>{h.slowStock.count} items in stock have not sold in 90 days: {rupeesShort(h.slowStock.value)} at cost.</> : 'Everything in stock has sold in the last 90 days.'}</p>
          {h.slowStock.rows.length > 0 && (
            <ol className="tp-rank">
              {h.slowStock.rows.map(({ stock: si, lastSold }) => {
                const s = stock[si];
                return (
                  <li key={si}>
                    <span className="tp-rank-name"><button className="tp-namelink" onClick={() => go({ item: s[0] })}>{s[0]}</button>
                      <span className="tp-dim">{qty(s[5], s[2])} in stock · {lastSold ? `last sold ${day(lastSold)}` : `not sold ${sinceStart}`}</span></span>
                    <span className="tp-rank-val">{rupeesShort(s[6])}</span>
                  </li>
                );
              })}
            </ol>
          )}
          <button className="tp-more" onClick={() => go({ tab: 'items' })}>All items and stock →</button>
        </section>
      </div>

      <Recent ix={ix} go={go} />
      <p className="tp-home-foot">Names open the full customer page. Parties: {parties.length} · items: {items.length}.</p>
    </section>
  );
}

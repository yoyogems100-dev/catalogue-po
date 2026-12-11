'use client';

// What you paid China suppliers for an item. Tally holds China suppliers'
// figures in RMB, so prices are shown in ¥, with a rough rupee figure at the
// book rate of the "Rmb" stock item (see lib/tally/china.ts).
import { useMemo, useState } from 'react';
import { chinaPrices, saleRates, rmbRate, type ChinaPrice } from '@/lib/tally/china';
import type { TallyIndex } from '@/lib/tally/query';
import { day, qty, qtyByUnit, rate, since } from '@/lib/tally/format';
import type { Go } from './TallyPortal';
import './china.css';

function Supplier({ ix, i, go }: { ix: TallyIndex; i: number; go: Go }) {
  return <button className="tp-namelink" onClick={() => go({ party: ix.data.parties[i].name })}>{ix.data.parties[i].name}</button>;
}

const unitWord = (u: string) => (u ? `/${u.replace(/s$/i, '').toLowerCase()}` : '');

/** "≈ ₹1.02" at the Rmb book rate, or '' when Tally has no Rmb rate. */
function inr(n: number, fx: number | null) {
  return fx ? `≈ ${rate(n * fx)}` : '';
}

export function ChinaPriceCard({ ix, items, go }: { ix: TallyIndex; items: number[]; go: Go }) {
  const [n, setN] = useState(12);
  const fx = useMemo(() => rmbRate(ix.data), [ix]);
  const rows = useMemo(() => {
    const m = chinaPrices(ix);
    return items.map((i) => m.get(i)).filter((x): x is ChinaPrice => !!x).sort((a, b) => (a.last.date < b.last.date ? 1 : a.last.date > b.last.date ? -1 : 0));
  }, [ix, items]);
  if (!rows.length) return null;
  const fxNote = fx
    ? <>₹ figures use ₹{fx.toFixed(2)} per ¥, the book rate of the “Rmb” stock item in Tally, and leave out freight and duty.</>
    : <>Tally has no “Rmb” stock rate, so no rupee estimate is shown.</>;

  if (rows.length === 1) {
    const c = rows[0];
    const u = unitWord(c.last.unit);
    const sold = saleRates(ix, c.item, c.last.unit);
    return (
      <section className="tp-card tp-china">
        <h3>China purchase price</h3>
        <div className="tp-china-hero">
          <span className="tp-china-rate">{rate(c.last.rate, '¥')}<small>{u}</small></span>
          {fx && <span className="tp-china-inr">{inr(c.last.rate, fx)}{u}</span>}
        </div>
        <p className="tp-china-sub">
          Last bought {day(c.last.date)} from <Supplier ix={ix} i={c.last.party} go={go} />
          {c.last.bill ? ` · bill ${c.last.bill}` : ''} · {qty(c.last.qty, c.last.unit)}
        </p>
        <dl className="tp-china-facts">
          <div><dt>Range</dt><dd>{c.min === c.max ? rate(c.min, '¥') : `${rate(c.min, '¥')} – ${rate(c.max, '¥')}`}</dd></div>
          <div><dt>Average</dt><dd>{rate(c.avg, '¥')} <span className="tp-dim">over {c.buys.length} buy{c.buys.length === 1 ? '' : 's'}</span></dd></div>
          <div><dt>Bought {since(ix.data.meta.firstDate)}</dt><dd>{qtyByUnit(c.qty)}</dd></div>
          {sold && <div><dt>You sell it at</dt><dd>{sold.min === sold.max ? rate(sold.min) : `${rate(sold.min)} – ${rate(sold.max)}`}{u} <span className="tp-dim">last {rate(sold.rate)} on {day(sold.date)}</span></dd></div>}
        </dl>
        {c.suppliers.length > 1 && (
          <>
            <h4>By supplier</h4>
            <ol className="tp-rank">{c.suppliers.map((s) => (
              <li key={s.party}><span className="tp-rank-name"><Supplier ix={ix} i={s.party} go={go} /><span className="tp-dim">{s.times}× · last {day(s.lastDate)}</span></span><span className="tp-rank-val">{rate(s.lastRate, '¥')}</span></li>
            ))}</ol>
          </>
        )}
        {c.buys.length > 1 && (
          <>
            <h4>Every China buy</h4>
            <div className="tp-lines">{c.buys.slice(0, n).map((b, k) => (
              <div className="tp-line" key={k}>
                <span className="tp-dim">{day(b.date)}</span>
                <Supplier ix={ix} i={b.party} go={go} />
                <span className="tp-line-nums">{qty(b.qty, b.unit)} × {rate(b.rate, '¥')}{fx ? <span className="tp-dim"> ({inr(b.rate, fx)})</span> : null}</span>
              </div>
            ))}</div>
            {c.buys.length > n && <button className="tp-more" onClick={() => setN(n + 50)}>Show {Math.min(c.buys.length - n, 50)} more</button>}
          </>
        )}
        <p className="tp-fine">{fxNote}</p>
      </section>
    );
  }

  return (
    <section className="tp-card tp-china">
      <h3>China purchase prices <span className="tp-dim">({rows.length} items)</span></h3>
      <ol className="tp-rank">{rows.slice(0, n).map((c) => (
        <li key={c.item}>
          <span className="tp-rank-name">
            <button className="tp-namelink" onClick={() => go({ item: ix.data.items[c.item] })}>{ix.data.items[c.item]}</button>
            <span className="tp-dim">{day(c.last.date)} · {ix.data.parties[c.last.party].name}{c.min !== c.max ? ` · ${rate(c.min, '¥')}–${rate(c.max, '¥')}` : ''}</span>
          </span>
          <span className="tp-rank-val"><span>{rate(c.last.rate, '¥')}<small className="tp-dim">{unitWord(c.last.unit)}</small></span>{fx && <small className="tp-china-inr-sm">{inr(c.last.rate, fx)}</small>}</span>
        </li>
      ))}</ol>
      {rows.length > n && <button className="tp-more" onClick={() => setN(n + 50)}>Show {Math.min(rows.length - n, 50)} more <span>({rows.length - n} left)</span></button>}
      <p className="tp-fine">{fxNote}</p>
    </section>
  );
}

/** One line under a stock item: "China ¥0.075/pc · 7 Apr 2026 · Shu". */
export function ChinaStockNote({ ix, name }: { ix: TallyIndex; name: string }) {
  const byName = useMemo(() => {
    const m = chinaPrices(ix);
    const out = new Map<string, ChinaPrice>();
    m.forEach((c) => out.set(ix.data.items[c.item].toLowerCase(), c));
    return out;
  }, [ix]);
  const c = byName.get(name.toLowerCase());
  if (!c) return null;
  return <span className="tp-china-note">China {rate(c.last.rate, '¥')}{unitWord(c.last.unit)} · {day(c.last.date)} · {ix.data.parties[c.last.party].name}</span>;
}

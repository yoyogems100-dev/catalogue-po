'use client';

// "Check prices": one box to type a stone (with suggestions) or paste a whole
// list. Every line shows what the chosen customer paid, what others paid, our
// cost and the stock in hand. The customer is optional. On Home, on each
// customer's page (that customer already chosen) and on Inventory (stock
// first). Nothing is saved or sent: it only reads the Tally data on the page.
import { useDeferredValue, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { isCustomerParty, searchParties, type TallyIndex } from '@/lib/tally/query';
import { checkList, stoneIndex, stonePrices, suggestStones, type CheckRow, type Sale, type Stone } from '@/lib/tally/list-check';
import { day, qty, rate, rupees } from '@/lib/tally/format';
import { useKept } from './kept';
import type { Go } from './TallyPortal';
import './check.css';

const unitOf = (u: string) => (u || 'pcs').toLowerCase();
const range = (r: { min: number; max: number }) => (r.min === r.max ? rate(r.min) : `${rate(r.min)}–${rate(r.max, '')}`);
/** Quantities on a list are pieces: a stone billed by carat or kilo is never multiplied or compared with them. */
const byPiece = (u: string) => /^(pcs?|nos?)?$/i.test(u || '');
/** "3 Oct" this year, "3 Oct 2025" before. */
const shortDay = (d: string, now: string) => (d.slice(0, 4) === now.slice(0, 4) ? day(d).replace(/ \d{4}$/, '') : day(d));

export function ListCheck({ ix, go, party, stockFirst }: { ix: TallyIndex; go: Go; party?: number; stockFirst?: boolean }) {
  const fixed = party !== undefined;
  const scope = fixed ? `check.${ix.data.parties[party].name}` : stockFirst ? 'check.inv' : 'check.home';
  const [text, setText] = useKept(`${scope}.text`, '');
  const [picks, setPicks] = useKept<Record<string, string>>(`${scope}.picks`, {});
  const [who, setWho] = useKept(`${scope}.who`, '');
  const [caret, setCaret] = useState(0);
  const [typing, setTyping] = useState(false);
  const [active, setActive] = useState(-1);
  const [copied, setCopied] = useState('');
  const box = useRef<HTMLTextAreaElement>(null);
  // Where the cursor goes once a chosen name is in the box, before anything else is typed.
  const moveTo = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (moveTo.current === null) return;
    box.current?.focus(); box.current?.setSelectionRange(moveTo.current, moveTo.current);
    moveTo.current = null;
  });
  const id = useId();

  const si = useMemo(() => stoneIndex(ix), [ix]);
  const customer = useMemo(() => {
    if (fixed) return party;
    const i = who ? ix.data.parties.findIndex((p) => p.name === who) : -1;
    return i >= 0 ? i : null;
  }, [fixed, party, who, ix]);

  const lineStart = text.lastIndexOf('\n', caret - 1) + 1;
  const lineEnd = text.indexOf('\n', caret) < 0 ? text.length : text.indexOf('\n', caret);
  const current = text.slice(lineStart, lineEnd);
  const lineNo = text.slice(0, lineStart).split('\n').length - 1;
  const suggestions = useMemo(() => {
    if (!typing || !current.trim()) return [];
    const list = suggestStones(si, current, customer);
    // Nothing left to complete once the line is a stone's own name.
    return list.some((s) => s.names.some((n) => n.toLowerCase() === current.trim().toLowerCase())) ? [] : list;
  }, [typing, current, si, customer]);

  const listed = useDeferredValue(text);
  const rows = useMemo(() => {
    const byStone: Record<string, number> = {};
    for (const [k, name] of Object.entries(picks)) { const s = si.stones.find((x) => x.names.includes(name)); if (s) byStone[k] = s.id; }
    return checkList(si, listed, customer, byStone);
  }, [si, listed, customer, picks]);
  // The line still being typed waits until a suggestion is chosen or the box is left.
  const shown = suggestions.length ? rows.filter((r) => r.line !== lineNo) : rows;
  const priced = useMemo(() => shown.map((r) => ({ r, p: r.stone ? stonePrices(r.stone, customer, r.qty) : null })), [shown, customer]);

  const total = priced.reduce((t, { r, p }) => t + (p?.rate && r.qty && byPiece(p.unit) ? p.rate * r.qty : 0), 0);
  const toCheck = shown.filter((r) => !r.stone || r.unsure).length;

  function choose(s: Stone) {
    const next = `${text.slice(0, lineStart)}${s.name} ${text.slice(lineEnd)}`;
    const at = lineStart + s.name.length + 1;
    setText(next); setCaret(at); setActive(-1); setTyping(false);
    moveTo.current = at;
  }
  function onKey(e: React.KeyboardEvent) {
    if (!suggestions.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => (a + 1) % suggestions.length); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => (a <= 0 ? suggestions.length - 1 : a - 1)); }
    else if ((e.key === 'Enter' || e.key === 'Tab') && active >= 0) { e.preventDefault(); choose(suggestions[active]); }
    else if (e.key === 'Escape') setTyping(false);
  }
  const pick = (r: CheckRow, s: Stone) => setPicks((cur) => ({ ...cur, [r.key]: s.name }));

  async function copy() {
    const name = customer !== null ? ix.data.parties[customer].name : '';
    const lines = priced.map(({ r, p }, i) => `${i + 1}. ${r.stone?.name || r.raw}${r.qty ? ` — ${qty(r.qty, p && !byPiece(p.unit) ? '' : 'pcs')}` : ''} — ${p?.rate ? `${rate(p.rate)}/${unitOf(p.unit).replace(/s$/, '')}` : 'on request'}`);
    const out = [`YOYO GEMS — Price list${name ? ` for ${name}` : ''}`, '', ...lines, '', 'Price and availability confirmed on order. E. & O.E.'].join('\n');
    try { await navigator.clipboard.writeText(out); setCopied('Copied'); } catch { setCopied('Couldn’t copy'); }
    setTimeout(() => setCopied(''), 2000);
  }

  const lineCount = text ? text.split('\n').length : 1;
  return (
    <section className="tp-card tp-lc" aria-labelledby={`${id}-h`}>
      <div className="tp-lc-head">
        <h2 id={`${id}-h`}>{stockFirst ? 'Check stock and prices' : fixed ? 'Check prices for them' : 'Check prices'}</h2>
        {!fixed && <CustomerPick ix={ix} value={customer} onChange={setWho} />}
      </div>
      <div className="tp-lc-box">
        <textarea
          ref={box} value={text} rows={Math.min(Math.max(lineCount, 2), 10)} spellCheck={false} autoCapitalize="off" autoCorrect="off"
          role="combobox" aria-expanded={suggestions.length > 0} aria-controls={`${id}-s`} aria-autocomplete="list" aria-activedescendant={active >= 0 ? `${id}-s${active}` : undefined}
          aria-label="Type a stone or paste a list"
          placeholder={'Type a stone, or paste a list\nRuby pear 6x8 1000'}
          onChange={(e) => {
            const pasted = (e.nativeEvent as InputEvent).inputType === 'insertFromPaste';
            setText(e.target.value); setCaret(e.target.selectionStart); setActive(-1); setTyping(!pasted);
          }}
          onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
          onKeyDown={onKey} onBlur={() => setTyping(false)}
        />
        {text && <button type="button" className="tp-lc-clear" onClick={() => { setText(''); setPicks({}); setTyping(false); box.current?.focus(); }}>Clear</button>}
      </div>
      {suggestions.length > 0 && (
        <ul className="tp-lc-sug" id={`${id}-s`} role="listbox" aria-label="Stones in Tally">
          {suggestions.map((s, k) => {
            const p = stonePrices(s, customer);
            return (
              <li key={s.id} id={`${id}-s${k}`} role="option" aria-selected={k === active} className={k === active ? 'on' : ''}
                onMouseDown={(e) => { e.preventDefault(); choose(s); }}>
                <span>{s.name}</span>
                <small>{p.rate ? `${p.basis === 'theirs' ? 'Paid ' : ''}${rate(p.rate)}` : 'No sale yet'} · {stockText(s)}</small>
              </li>
            );
          })}
        </ul>
      )}

      {priced.length > 0 && (
        <>
          <p className="tp-count" role="status">
            {priced.length} line{priced.length === 1 ? '' : 's'}{toCheck > 0 && <> · <strong className="tp-lc-warn">{toCheck} to check</strong></>}
          </p>
          <ol className="tp-lc-rows">
            {priced.map(({ r, p }, i) => <Row key={r.key} n={i + 1} ix={ix} r={r} p={p} customer={customer} go={go} stockFirst={stockFirst} onPick={(s) => pick(r, s)} />)}
          </ol>
          <div className="tp-lc-foot">
            <span>{total > 0 && <>Total <strong>{rupees(total)}</strong></>}</span>
            <button type="button" className="btn-ghost" onClick={copy}>{copied || 'Copy price list'}</button>
          </div>
        </>
      )}
    </section>
  );
}

const stockText = (s: Stone) => (s.inHand === null ? 'stock not known' : s.inHand > 0 ? `${qty(Math.round(s.inHand * 100) / 100, unitOf(s.unit))} in stock` : 'none in stock');

function Row({ ix, n, r, p, customer, go, stockFirst, onPick }: {
  ix: TallyIndex; n: number; r: CheckRow; p: ReturnType<typeof stonePrices> | null; customer: number | null; go: Go; stockFirst?: boolean; onPick: (s: Stone) => void;
}) {
  const [open, setOpen] = useState(false);
  const [kinds, setKinds] = useState(false);
  const s = r.stone;
  const asking = !s || r.unsure;
  const party = (x: Sale) => ix.data.parties[x.party]?.name || '';
  const when = (x: Sale) => shortDay(x.date, ix.today);
  const short = s && r.qty && s.inHand !== null && byPiece(s.unit) ? r.qty - Math.max(0, s.inHand) : 0;
  const mine = p?.mine[0];
  const latest = p?.others[0];

  const paid = p && customer !== null && (
    <div key="paid"><dt>They paid</dt><dd>{mine ? <>{rate(mine.rate)} <small>{when(mine)} · {qty(mine.qty, unitOf(mine.unit))}</small></> : <small>Never bought</small>}</dd></div>
  );
  const others = p && (
    <div key="others"><dt>{customer !== null ? 'Others paid' : 'Customers paid'}</dt><dd>
      {p.range && latest ? <>{range(p.range)} <small>latest {rate(latest.rate)}, {party(latest)}, {when(latest)}</small></> : <small>No sale yet</small>}
    </dd></div>
  );
  const stock = s && (
    <div key="stock"><dt>In stock</dt><dd className={short > 0 || (s.inHand !== null && s.inHand <= 0) ? 'low' : ''}>
      {s.inHand === null ? <small>Not known</small> : s.inHand > 0 ? qty(Math.round(s.inHand * 100) / 100, unitOf(s.unit)) : 'None'}
      {short > 0 && s.inHand !== null && s.inHand > 0 && <small> short by {qty(Math.round(short * 100) / 100)}</small>}
    </dd></div>
  );
  const cost = p && (
    <div key="cost"><dt>Our cost</dt><dd>{p.cost ? <>{rate(p.cost.rate, p.cost.rmb ? '¥' : '₹')} <small>{party(p.cost)}, {when(p.cost)}</small></> : <small>Not in Tally</small>}</dd></div>
  );

  return (
    <li className={`tp-lc-row${asking ? ' ask' : ''}`}>
      <div className="tp-lc-top">
        <span className="tp-lc-n">{n}</span>
        <div className="tp-lc-name">
          {s ? <button className="tp-namelink" onClick={() => go({ item: s.name })}>{s.name}</button> : <strong>{r.carried ? `${r.carried} ` : ''}{r.raw}</strong>}
          <span className="tp-dim">{r.qty ? qty(r.qty, p && !byPiece(p.unit) ? '' : 'pcs') : 'No quantity'}{s && !r.raw.toLowerCase().startsWith(s.name.toLowerCase()) && <> · from “{r.carried ? `${r.carried} ` : ''}{r.raw}”</>}</span>
        </div>
        {p && (
          <div className="tp-lc-rate">
            <strong>{p.rate ? rate(p.rate) : '—'}</strong>
            <small>{p.basis === 'theirs' ? 'their last rate' : p.basis === 'others' ? 'usual rate' : 'no rate yet'}{p.rate && !byPiece(p.unit) ? ` per ${unitOf(p.unit)}` : ''}</small>
          </div>
        )}
      </div>

      {(r.problem || r.unsure) && <p className="tp-lc-ask">{r.problem || 'Fits more than one kind. Is this the right one?'}{!s && r.others.length > 0 && (/\?$/.test(r.problem) ? '' : '. Did you mean:')}{!s && !r.others.length && '. Try another spelling.'}</p>}
      {r.others.length > 0 && (asking || kinds) && (
        <div className="tp-lc-kinds">
          {s && r.unsure && <button type="button" className="yes" onClick={() => onPick(s)}>Yes, {s.name}</button>}
          {r.others.map((o) => { const op = stonePrices(o, customer, r.qty); return (
            <button key={o.id} type="button" onClick={() => { onPick(o); setKinds(false); }}>{o.name}<small>{op.rate ? rate(op.rate) : 'no sale'}</small></button>
          ); })}
        </div>
      )}

      {p && <dl className="tp-lc-facts">{stockFirst ? [stock, paid, others, cost] : [paid, others, stock, cost]}</dl>}
      {p?.versus === 'higher' && <p className="tp-lc-note">Others now pay more than they do.</p>}
      {p?.versus === 'lower' && <p className="tp-lc-note">Others now pay less than they do.</p>}

      {p && (
        <div className="tp-lc-links">
          {p.others.length + p.mine.length > 1 && <button className="tp-link" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide bills' : 'Who paid what'}</button>}
          {!asking && r.others.length > 0 && <button className="tp-link" aria-expanded={kinds} onClick={() => setKinds(!kinds)}>{kinds ? 'Keep this one' : 'Other kinds'}</button>}
        </div>
      )}
      {open && p && (
        <ul className="tp-lc-bills">
          {[...p.mine.slice(0, 5), ...p.others.slice(0, 12)].map((x, k) => (
            <li key={k} className={x.party === customer ? 'mine' : ''}>
              <button className="tp-namelink" onClick={() => go({ party: party(x) })}>{party(x)}</button>
              <span className="tp-dim">{when(x)} · {qty(x.qty, unitOf(x.unit))}</span>
              <strong>{rate(x.rate)}</strong>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function CustomerPick({ ix, value, onChange }: { ix: TallyIndex; value: number | null; onChange: (name: string) => void }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const id = useId();
  const hits = useMemo(() => {
    if (!open || !q.trim()) return [];
    return searchParties(ix, q, 40).filter((i) => isCustomerParty(ix.data.parties[i]) || ix.agg[i].sales.length > 0).slice(0, 7);
  }, [ix, q, open]);
  const choose = (i: number) => { onChange(ix.data.parties[i].name); setQ(''); setOpen(false); setActive(-1); };
  if (value !== null) {
    return <button type="button" className="tp-lc-who" onClick={() => onChange('')} aria-label={`Remove customer ${ix.data.parties[value].name}`}>{ix.data.parties[value].name} <span aria-hidden>×</span></button>;
  }
  return (
    <div className="tp-lc-pick">
      <input value={q} placeholder="Customer (optional)" aria-label="Customer (optional)" role="combobox" aria-expanded={hits.length > 0} aria-controls={id} aria-autocomplete="list" autoComplete="off"
        onChange={(e) => { setQ(e.target.value); setOpen(true); setActive(-1); }} onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && hits.length) { e.preventDefault(); setActive((a) => (a + 1) % hits.length); }
          else if (e.key === 'ArrowUp' && hits.length) { e.preventDefault(); setActive((a) => (a <= 0 ? hits.length - 1 : a - 1)); }
          else if (e.key === 'Enter' && hits.length) { e.preventDefault(); choose(hits[Math.max(0, active)]); }
          else if (e.key === 'Escape') setOpen(false);
        }} />
      {hits.length > 0 && (
        <ul id={id} className="tp-lc-sug pop" role="listbox" aria-label="Customers">
          {hits.map((i, k) => <li key={i} role="option" aria-selected={k === active} className={k === active ? 'on' : ''} onMouseDown={(e) => { e.preventDefault(); choose(i); }}><span>{ix.data.parties[i].name}</span></li>)}
        </ul>
      )}
    </div>
  );
}

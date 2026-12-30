'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import IconSelect from '@/components/IconSelect';
import PriceListDownloadButton from '@/components/admin/PriceListDownloadButton';
import CustomerNamesInput from '@/components/admin/CustomerNamesInput';
import type { GSeriesGrid } from '@/lib/g-series-grid';
import { topView } from '@/lib/three-view';
import { todayIso } from '@/lib/price-list-options';
import { colourMatches, searchTokens, sizeMatches } from '@/lib/price-filter';
import { increaseLabel, percentText, type ListComparison } from '@/lib/price-compare';
import { adjustColumns, parsePercent, ROUNDING_OPTIONS, type PriceRounding } from '@/lib/price-adjust';

type SavedList = { id: number; customerName: string; priceDate: string; updatedAt: string };
type Colour = { code: string; name: string; url: string | null };
type Loaded = { grid: GSeriesGrid; list: { id: number; customerName: string; priceDate: string } | null; lists: SavedList[]; photos: Record<number, Colour[]>; buyers?: string[]; comparison?: ListComparison | null };

const shortDate = (iso: string) => new Date(iso.length === 10 ? iso + 'T00:00:00' : iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const asCells = (g: GSeriesGrid) => g.rows.map((r) => r.prices.map((p) => (p === null ? '' : String(p))));
const toPrices = (cells: string[][]) => cells.map((row) => row.map((v) => (v.trim() === '' ? null : Number(v))));

function ShapeMark({ name, iconKey }: { name: string; iconKey: string | null }) {
  const view = topView(iconKey);
  return (
    <span className="gs-shape">
      <svg width={(20 * view.width) / view.height} height={20} viewBox={`0 0 ${view.width} ${view.height}`} fill="none" stroke="currentColor" strokeWidth={0.8} strokeLinejoin="round" aria-hidden="true">
        <path d={view.d} />
      </svg>
      <span>{name}</span>
    </span>
  );
}

/**
 * Crushed Ice G-Series prices, laid out like the printed price list: size
 * rows, one column per colour group A..E. Shows the default prices or a
 * customer's own saved prices (picked at the top, newest first); edit any
 * cell and Save. "Download price list" prints what is on screen.
 */
export default function GSeriesPricing({ categoryId }: { categoryId: number }) {
  const [listId, setListId] = useState<number | null>(null);
  const [data, setData] = useState<Loaded | null>(null);
  const [cells, setCells] = useState<string[][]>([]);
  // The first name is the copy on screen; any more get the same prices saved.
  const [customerNames, setCustomerNames] = useState<string[]>([]);
  const customerName = customerNames[0] || '';
  const setCustomerName = (name: string) => setCustomerNames(name ? [name] : []);
  const [priceDate, setPriceDate] = useState(todayIso());
  const [creating, setCreating] = useState(false); // a new customer's prices, not saved yet
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  // Search: colour codes/names ("G-47, g5, mint"), one shape, a size.
  const [colourQuery, setColourQuery] = useState('');
  const [shapeFilter, setShapeFilter] = useState('');
  const [sizeQuery, setSizeQuery] = useState('');
  // Change by %: whole columns up or down at once (A, B, C +25%, say).
  const [adjOpen, setAdjOpen] = useState(false);
  const [adjCols, setAdjCols] = useState<number[]>([]);
  const [adjPct, setAdjPct] = useState('');
  const [adjError, setAdjError] = useState('');
  const [adjRound, setAdjRound] = useState<PriceRounding>('whole');

  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(''), 2500); return () => clearTimeout(t); }, [toast]);

  const load = useCallback(async (id: number | null) => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`/api/admin/pricing/grid?category_id=${categoryId}${id ? `&list_id=${id}` : ''}`);
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.grid) throw new Error(body.error || 'Prices could not be loaded. Please reload.');
      setData(body);
      setListId(id);
      setCells(asCells(body.grid));
      setCustomerName(body.list?.customerName || '');
      setPriceDate(body.list?.priceDate || todayIso());
      setCreating(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [categoryId]);

  useEffect(() => { load(null); }, [load]);

  const savedCells = useMemo(() => (data ? asCells(data.grid) : []), [data]);
  const changedCount = cells.reduce((n, row, ri) => n + row.filter((v, ci) => v !== savedCells[ri]?.[ci]).length, 0);
  const isCustomer = listId !== null || creating;
  const detailsChanged = listId !== null && data?.list && (customerNames.length !== 1 || customerName.trim() !== data.list.customerName || priceDate !== data.list.priceDate);
  const dirty = changedCount > 0 || creating || Boolean(detailsChanged);
  const badCell = cells.some((row) => row.some((v) => v.trim() !== '' && !(Number(v) >= 0)));

  function confirmLeave() {
    return !dirty || window.confirm('You have unsaved price changes. Leave without saving?');
  }

  function choose(v: number | 'all') {
    if (!confirmLeave()) return;
    load(v === 'all' ? null : v);
  }

  function startNewCustomer() {
    if (!confirmLeave()) return;
    // Starts from the defaults on screen; nothing is stored until Save.
    if (listId !== null) { load(null).then(() => { setCreating(true); setCustomerName(''); setPriceDate(todayIso()); }); return; }
    setCreating(true);
    setCustomerName('');
    setPriceDate(todayIso());
  }

  function setCell(ri: number, ci: number, value: string) {
    setCells((cur) => cur.map((row, r) => (r !== ri ? row : row.map((v, c) => (c === ci ? value.replace(/[^\d.]/g, '') : v)))));
  }

  function applyPercent() {
    // An empty percent (or 0) only rounds the ticked columns.
    const roundOnly = /^[+-]?0*\.?0*%?$/.test(adjPct.trim());
    const pct = roundOnly ? 0 : parsePercent(adjPct);
    if (!adjCols.length) { setAdjError('Tick at least one column (A to E) first.'); return; }
    if (pct === null) { setAdjError('Type a percent like 25 or -10, or leave it empty to only round.'); return; }
    if (roundOnly && adjRound === 'exact') { setAdjError('Type a percent, or choose how to round.'); return; }
    const next = adjustColumns(cells, adjCols, pct, adjRound);
    const changed = next.reduce((n, row, ri) => n + row.filter((v, ci) => v !== cells[ri][ci]).length, 0);
    if (!changed) { setAdjError('Nothing to change: these prices are already at that rounding.'); return; }
    setAdjError('');
    setCells(next);
    const letters = adjCols.map((ci) => data?.grid.columns[ci]?.letter).filter(Boolean).join(', ');
    setToast(`${letters}: ${changed} price${changed === 1 ? '' : 's'} ${roundOnly ? 'rounded up' : `changed ${pct > 0 ? '+' : ''}${pct}%`}. Check, then Save.`);
    setAdjOpen(false);
  }

  async function save() {
    if (!data) return;
    if (badCell) { setError('Check the highlighted prices: each should be a number, or empty for “–”.'); return; }
    if (isCustomer && !customerName.trim()) { setError('Enter the customer’s name.'); return; }
    setSaving(true);
    setError('');
    try {
      const res = await fetch('/api/admin/pricing/grid', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(isCustomer
          ? { category_id: categoryId, source_list_id: listId, prices: toPrices(cells), target: 'customer', customer_name: customerName, customer_names: customerNames, date: priceDate }
          : { category_id: categoryId, source_list_id: null, prices: toPrices(cells), target: 'default' })
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'The prices could not be saved. Please retry.');
      await load(body.listId ?? null);
      setToast(isCustomer ? (customerNames.length > 1 ? `Saved for ${customerNames.length} customers.` : `Saved ${customerName.trim()}’s prices.`) : 'All customers prices saved.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!data?.list || !window.confirm(`Remove ${data.list.customerName}’s saved prices? The default prices stay.`)) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/pricing/grid?category_id=${categoryId}&list_id=${data.list.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error();
      await load(null);
      setToast('Customer prices removed.');
    } catch {
      setError('The customer’s prices could not be removed. Please retry.');
    } finally {
      setSaving(false);
    }
  }

  if (!data) return loading ? <p className="gs-dim">Loading prices…</p> : <p role="alert">{error}</p>;
  const { grid, lists, photos, comparison } = data;

  // Each list against the lowest one, as saved: on this screen only.
  const letters = grid.columns.map((c) => c.letter);
  const menuNote = (id: number) => {
    if (!comparison) return '';
    const text = comparison.base.includes(id) ? 'lowest' : increaseLabel(comparison.increase[id], letters);
    return text ? ` (${text})` : '';
  };
  const openIncrease = comparison && !dirty && !comparison.base.includes(listId ?? 0) ? comparison.increase[listId ?? 0] : null;
  const baseNames = (comparison?.base || []).map((id) => (id === 0 ? 'All customers' : lists.find((l) => l.id === id)?.customerName)).filter(Boolean).join(', ');

  // What the search leaves on screen. Cells keep their real row/column index
  // so typing a price into a filtered grid edits the right price.
  const tokens = searchTokens(colourQuery);
  const matchedColours = tokens.length
    ? grid.columns.flatMap((c) => (photos[c.id] || []).filter((p) => colourMatches(p, tokens)).map((p) => ({ ...p, letter: c.letter })))
    : [];
  const visibleCols = grid.columns
    .map((c, ci) => ({ c, ci }))
    .filter(({ c }) => !tokens.length || matchedColours.some((m) => m.letter === c.letter));
  const visibleFamilies = grid.families
    .map((f, fi) => ({ f, fi }))
    .filter(({ f }) => !shapeFilter || f.shapes.some((sh) => sh.name === shapeFilter));
  const visibleRows = grid.rows
    .map((row, ri) => ({ row, ri }))
    .filter(({ row }) => visibleFamilies.some(({ fi }) => (row.sizes[fi] || []).length > 0 && (!sizeQuery.trim() || row.sizes[fi].some((k) => sizeMatches(k, sizeQuery)))));
  const filtering = tokens.length > 0 || shapeFilter !== '' || sizeQuery.trim() !== '';
  const shapeNames = grid.families.flatMap((f) => f.shapes.map((sh) => sh.name));

  return (
    <section className="gs-pricing">
      <div className="gs-toolbar">
        <div className="gs-picker">
          <label>Prices for</label>
          <IconSelect
            options={lists.map((l) => ({ id: l.id, name: `${l.customerName}${menuNote(l.id)} · ${shortDate(l.priceDate)}` }))}
            value={creating ? 'all' : listId ?? 'all'}
            onChange={choose}
            allLabel={`All customers${menuNote(0) || ' (default)'}`}
            leading="none"
            searchable
          />
        </div>
        <button type="button" className="btn-ghost" onClick={startNewCustomer} disabled={saving || loading}>+ Customer prices</button>
        <PriceListDownloadButton
          categoryId={categoryId}
          className="btn"
          disabled={saving || loading || badCell}
          current={{ sourceListId: listId, prices: toPrices(cells), customerName: customerName.trim(), date: priceDate }}
          onSaved={(id) => { load(id); setToast('Downloaded, and saved as the customer’s prices.'); }}
        />
      </div>

      {isCustomer ? (
        <div className="gs-customer">
          <label>
            <span>{customerNames.length > 1 ? `Customers (${customerNames.length})` : 'Customer'}</span>
            <CustomerNamesInput names={customerNames} onChange={setCustomerNames} suggestions={[...new Set([...(data.buyers || []), ...data.lists.map((l) => l.customerName)])]} autoFocus={creating} disabled={saving} />
          </label>
          <label>
            <span>Prices dated</span>
            <input type="date" value={priceDate} onChange={(e) => setPriceDate(e.target.value)} />
          </label>
          {data.list && !creating && <button type="button" className="btn-link gs-remove" onClick={remove} disabled={saving}>Remove customer prices</button>}
          <p className="gs-dim">{creating ? 'Starts from the default prices. Change what this customer pays, then Save.' : `Only ${data.list?.customerName}’s prices change here. Last saved ${shortDate(lists.find((l) => l.id === listId)?.updatedAt || priceDate)}.`}{!creating && data.list && customerNames.length > 0 && !customerNames.some((n) => n.trim().toLowerCase() === data.list.customerName.trim().toLowerCase()) && <b> {data.list.customerName}’s own list stays as it was; Save makes a separate list for the new name.</b>}</p>
        </div>
      ) : (
        <p className="gs-dim gs-default-note">All customers: the default price list, and the starting point for any customer’s own prices. {lists.length ? `${lists.length} other price list${lists.length === 1 ? '' : 's'} for chosen buyers; pick one above.` : 'Use “+ Customer prices” to keep different prices for some buyers.'}</p>
      )}

      {comparison && !dirty && (
        <p className="gs-compare">
          {openIncrease
            ? <><b>Compared with the lowest list</b> ({baseNames}): {grid.columns.map((c, ci) => (openIncrease[ci] === null ? null : <span key={c.id}><b>{c.letter}</b> {percentText(openIncrease[ci]!)}</span>))}</>
            : <><b>This is the lowest list.</b> The others are compared with it.</>}
        </p>
      )}

      <div className="price-adjust">
        <button type="button" className="btn-ghost" aria-expanded={adjOpen} onClick={() => { setAdjError(''); setAdjOpen((o) => !o); }} disabled={saving || loading}>Change by % / Round</button>
        {adjOpen && (
          <div className="price-adjust-panel" role="group" aria-label="Change prices by percent or round them">
            <fieldset>
              <legend>Columns</legend>
              {grid.columns.map((c, ci) => (
                <label key={c.id} className="price-adjust-col">
                  <input type="checkbox" checked={adjCols.includes(ci)} onChange={(e) => setAdjCols((cur) => (e.target.checked ? [...cur, ci].sort((a, b) => a - b) : cur.filter((x) => x !== ci)))} />
                  <b>{c.letter}</b>
                </label>
              ))}
            </fieldset>
            <label>
              <span>Percent (optional)</span>
              <input inputMode="decimal" value={adjPct} onChange={(e) => setAdjPct(e.target.value.replace(/[^\d.+-]/g, ''))} placeholder="25 or -10" />
            </label>
            <label>
              <span>Round up</span>
              <select value={adjRound} onChange={(e) => setAdjRound(e.target.value as PriceRounding)}>
                {ROUNDING_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </label>
            <button type="button" className="btn" onClick={applyPercent}>Apply</button>
            {adjError && <p className="price-list-error" role="alert">{adjError}</p>}
            <p className="gs-dim">Leave Percent empty to only round. Changes every size in the ticked columns of {isCustomer ? `${customerName || 'this customer'}’s prices` : 'the All customers list'}, on screen only. Nothing is saved until you press Save.</p>
          </div>
        )}
      </div>

      <div className="price-filter" role="search" aria-label="Find in price list">
        <label>
          <span>Colour code</span>
          <input type="search" value={colourQuery} onChange={(e) => setColourQuery(e.target.value)} placeholder="G-47, G-05, mint…" autoComplete="off" />
        </label>
        <label>
          <span>Shape</span>
          <select value={shapeFilter} onChange={(e) => setShapeFilter(e.target.value)}>
            <option value="">All shapes</option>
            {shapeNames.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <label>
          <span>Size</span>
          <input type="search" value={sizeQuery} onChange={(e) => setSizeQuery(e.target.value)} placeholder="6x8, 4…" autoComplete="off" inputMode="decimal" />
        </label>
        {filtering && <button type="button" className="btn-link" onClick={() => { setColourQuery(''); setShapeFilter(''); setSizeQuery(''); }}>Clear</button>}
      </div>
      {tokens.length > 0 && (
        <p className="price-filter-found" aria-live="polite">
          {matchedColours.length
            ? matchedColours.map((m) => <span key={m.code} className="gs-chip">{m.url && <img src={m.url} alt="" />}{m.code} <small>{m.name}</small> → <b>{m.letter}</b></span>)
            : 'No colour matches that code or name.'}
        </p>
      )}

      <div className="gs-scroll">
        <table className="gs-grid">
          <thead>
            <tr>
              {visibleFamilies.map(({ f, fi: i }) => (
                <th key={i} className="gs-family">
                  <span className="gs-shapes">{f.shapes.map((s) => <ShapeMark key={s.name} name={s.name} iconKey={s.iconKey} />)}</span>
                </th>
              ))}
              {visibleCols.map(({ c }) => (
                <th key={c.id} className={`gs-col gs-col-${c.letter}`}>
                  <b>{c.letter}</b>
                  <small>{c.title || `${photos[c.id]?.length || 0} colours`}</small>
                  <span className="gs-thumbs">{(photos[c.id] || []).filter((p) => p.url).slice(0, 5).map((p) => <img key={p.code} src={p.url!} alt="" title={p.code} />)}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visibleRows.length === 0 && (
              <tr><td colSpan={visibleFamilies.length + visibleCols.length} className="gs-dim">No size matches.</td></tr>
            )}
            {visibleRows.map(({ row, ri }) => (
              <tr key={ri}>
                {visibleFamilies.map(({ fi }) => { const list = row.sizes[fi] || []; return <td key={fi} className="gs-size">{list.length ? list.map((k) => k.replace(/x/g, '×')).join(', ') : '–'}</td>; })}
                {visibleCols.map(({ c, ci }) => {
                  const v = cells[ri]?.[ci] ?? '';
                  const changed = v !== savedCells[ri]?.[ci];
                  const bad = v.trim() !== '' && !(Number(v) >= 0);
                  return (
                    <td key={c.id} className={`gs-cell gs-col-${c.letter}`}>
                      <input
                        inputMode="decimal"
                        value={v}
                        placeholder="–"
                        aria-label={`${row.sizes.flat().join(', ')} mm, column ${c.letter}`}
                        className={bad ? 'bad' : changed ? 'changed' : undefined}
                        onChange={(e) => setCell(ri, ci, e.target.value)}
                        disabled={saving}
                      />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <details className="gs-key">
        <summary>Colour codes in each column</summary>
        {grid.columns.map((c) => (
          <div key={c.id} className={`gs-key-row gs-col-${c.letter}`}>
            <b>{c.letter}</b>
            <span>{(photos[c.id] || []).map((p) => <span key={p.code} className="gs-chip">{p.url && <img src={p.url} alt="" />}{p.code} <small>{p.name}</small></span>)}</span>
          </div>
        ))}
      </details>

      {error && <p className="price-list-error" role="alert">{error}</p>}
      {dirty && (
        <div className="gs-savebar" role="region" aria-label="Unsaved changes">
          <span>{creating ? 'New customer prices' : changedCount ? `${changedCount} price${changedCount === 1 ? '' : 's'} changed` : 'Details changed'}</span>
          <button type="button" className="btn-ghost" onClick={() => load(listId)} disabled={saving}>Discard</button>
          <button type="button" className="btn" onClick={save} disabled={saving || badCell}>{saving ? 'Saving…' : isCustomer ? 'Save customer prices' : 'Save default prices'}</button>
        </div>
      )}
      {toast && <p className="po-toast" role="status" aria-live="polite">{toast}</p>}
    </section>
  );
}

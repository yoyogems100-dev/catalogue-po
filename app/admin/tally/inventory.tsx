'use client';

// Inventory: stock in hand from Tally, a minimum to keep for every item (the
// owner's own, else one suggested from its sales pace), and what to order --
// with a China order list grouped by supplier, ready to copy.
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { TallyIndex } from '@/lib/tally/query';
import { searchStock } from '@/lib/tally/query';
import { DEFAULT_SETTINGS, WINDOW_DAYS, inventory, inventorySummary, needsOrder, orderText, type InvRow, type InventorySettings } from '@/lib/tally/inventory';
import { day, qty, rate, rupeesShort } from '@/lib/tally/format';
import { useKept } from './kept';
import { Tile } from './views';
import { ListCheck } from './check';
import type { Go } from './TallyPortal';
import './inventory.css';

/* ---------- settings, shared by Home and the Inventory tab ---------- */

let shared: InventorySettings | null = null;
const listeners = new Set<(s: InventorySettings) => void>();
function publish(s: InventorySettings) { shared = s; listeners.forEach((l) => l(s)); }

async function call(body?: unknown): Promise<InventorySettings> {
  const res = await fetch('/api/admin/tally/inventory', body
    ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
    : { cache: 'no-store' });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || 'Could not reach the inventory settings.');
  return json as InventorySettings;
}

/** The owner's minimums and lead times; `null` until loaded. */
export function useInventorySettings() {
  const [s, setS] = useState<InventorySettings | null>(shared);
  const [error, setError] = useState('');
  useEffect(() => {
    listeners.add(setS);
    if (!shared) call().then(publish).catch((e) => setError(e instanceof Error ? e.message : 'Failed.'));
    return () => { listeners.delete(setS); };
  }, []);
  const save = useCallback(async (body: unknown) => { publish(await call(body)); }, []);
  return { settings: s, error, save };
}

/* ---------- Home tiles ---------- */

export function InventoryTiles({ ix, go }: { ix: TallyIndex; go: Go }) {
  const { settings } = useInventorySettings();
  const sum = useMemo(() => (settings ? inventorySummary(inventory(ix, settings)) : null), [ix, settings]);
  if (!sum) return null;
  return (
    <>
      <Tile label="To order from China" value={String(sum.china)} sub={sum.china ? 'Below minimum stock · tap for the list' : 'Nothing below minimum'} tone={sum.china ? 'bad' : ''} onClick={() => go({ tab: 'inventory' })} />
      <Tile label="Below minimum stock" value={String(sum.low + sum.out)} sub={sum.out ? <span className="tp-trend down">{sum.out} out of stock</span> : `${sum.tracked} items watched`} tone={sum.low + sum.out ? 'you-owe' : ''} onClick={() => go({ tab: 'inventory' })} />
    </>
  );
}

/* ---------- the tab ---------- */

type View = 'china' | 'order' | 'tracked' | 'all';
const VIEWS: { key: View; label: string }[] = [
  { key: 'china', label: 'China order list' },
  { key: 'order', label: 'Below minimum' },
  { key: 'tracked', label: 'All watched' },
  { key: 'all', label: 'All items' }
];

const unitShort = (u: string) => (u ? u.toLowerCase() : '');
const STATUS: Record<InvRow['status'], string> = { out: 'Out of stock', low: 'Below minimum', ok: 'OK', untracked: 'Not watched' };

export function InventoryTab({ ix, go }: { ix: TallyIndex; go: Go }) {
  const { settings, error, save } = useInventorySettings();
  const [view, setView] = useKept<View>('inv.view', 'china');
  const [q, setQ] = useKept('inv.q', '');
  const [n, setN] = useState(60);

  const rows = useMemo(() => (settings ? inventory(ix, settings) : []), [ix, settings]);
  const sum = useMemo(() => inventorySummary(rows), [rows]);

  const shown = useMemo(() => {
    let r = rows;
    if (q.trim()) {
      const hits = new Set(searchStock(ix, q, 5000));
      r = r.filter((x) => hits.has(x.stock));
    }
    if (view === 'china') return r.filter((x) => needsOrder(x) && x.fromChina);
    if (view === 'order') return r.filter(needsOrder);
    if (view === 'tracked') return r.filter((x) => x.status !== 'untracked');
    return r;
  }, [rows, view, q, ix]);

  if (error) return <p className="tp-error">{error}</p>;
  if (!settings) return <div className="tp-loading"><span className="tp-spinner" aria-hidden /> Working out stock levels…</div>;

  return (
    <section className="tp-inv">
      <p className="tp-home-asof">Stock in hand up to the last entry in Tally, <strong>{day(ix.data.meta.lastDate)}</strong>. Sales pace is the last {WINDOW_DAYS} days.</p>
      <ListCheck ix={ix} go={go} stockFirst />
      <div className="tp-tiles tp-inv-kpis">
        <Tile label="To order from China" value={String(sum.china)} sub="Below minimum" tone={sum.china ? 'bad' : ''} onClick={() => setView('china')} />
        <Tile label="Below minimum" value={String(sum.low)} sub="All suppliers" tone={sum.low ? 'you-owe' : ''} onClick={() => setView('order')} />
        <Tile label="Out of stock" value={String(sum.out)} sub="Still selling" tone={sum.out ? 'you-owe' : ''} onClick={() => setView('order')} />
        <Tile label="Items watched" value={String(sum.tracked)} sub="Have a minimum" onClick={() => setView('tracked')} />
      </div>

      <nav className="tp-inv-views" aria-label="Inventory lists">
        {VIEWS.map((v) => <button key={v.key} className={view === v.key ? 'on' : ''} aria-pressed={view === v.key} onClick={() => { setView(v.key); setN(60); }}>{v.label}</button>)}
      </nav>
      <div className="tp-toolbar">
        <input className="tp-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search an item — e.g. wrd 1.50, nano ps" aria-label="Search items" type="search" />
      </div>

      {view === 'china'
        ? <ChinaOrders ix={ix} rows={shown} go={go} save={save} />
        : (
          <>
            <p className="tp-count">{shown.length} item{shown.length === 1 ? '' : 's'}</p>
            <ul className="tp-inv-list">{shown.slice(0, n).map((r) => <ItemRow key={r.stock} ix={ix} r={r} go={go} save={save} />)}</ul>
            {shown.length > n && <button className="tp-more" onClick={() => setN(n + 100)}>Show {Math.min(shown.length - n, 100)} more <span>({shown.length - n} left)</span></button>}
            {!shown.length && <p className="tp-home-empty">{view === 'order' ? 'Nothing is below its minimum.' : 'No items here.'}</p>}
          </>
        )}

      <SettingsCard settings={settings} save={save} />
    </section>
  );
}

function ChinaOrders({ ix, rows, go, save }: { ix: TallyIndex; rows: InvRow[]; go: Go; save: (b: unknown) => Promise<void> }) {
  const groups = useMemo(() => {
    const m = new Map<number, InvRow[]>();
    for (const r of rows) { const p = r.china!.party; const a = m.get(p); if (a) a.push(r); else m.set(p, [r]); }
    return [...m.entries()].sort((a, b) => b[1].length - a[1].length);
  }, [rows]);
  const [copied, setCopied] = useState<number | null>(null);
  if (!rows.length) return <p className="tp-home-empty">Nothing bought from China is below its minimum right now.</p>;
  return (
    <>
      <p className="tp-count">{rows.length} item{rows.length === 1 ? '' : 's'} to order, grouped by the China supplier you last bought each from.</p>
      {groups.map(([party, list]) => {
        const name = ix.data.parties[party]?.name || 'Supplier';
        return (
          <section className="tp-card tp-inv-supplier" key={party}>
            <div className="tp-card-head">
              <h3><button className="tp-namelink" onClick={() => go({ party: name })}>{name}</button> <span className="tp-dim">· {list.length} item{list.length === 1 ? '' : 's'}</span></h3>
              <button className="btn-ghost tp-inv-copy" onClick={async () => { await navigator.clipboard.writeText(orderText(list, name)).catch(() => {}); setCopied(party); setTimeout(() => setCopied(null), 2000); }}>
                {copied === party ? 'Copied' : 'Copy order list'}
              </button>
            </div>
            <ul className="tp-inv-list">{list.map((r) => <ItemRow key={r.stock} ix={ix} r={r} go={go} save={save} grouped />)}</ul>
          </section>
        );
      })}
    </>
  );
}

function ItemRow({ ix, r, go, save, grouped }: { ix: TallyIndex; r: InvRow; go: Go; save: (b: unknown) => Promise<void>; grouped?: boolean }) {
  const u = unitShort(r.unit);
  const [edit, setEdit] = useState('');
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function setMin(value: number | null) {
    setBusy(true); setErr('');
    try { await save({ min: { name: r.name, value } }); setEditing(false); }
    catch (e) { setErr(e instanceof Error ? e.message : 'Could not save.'); }
    finally { setBusy(false); }
  }

  return (
    <li className={`tp-inv-row ${r.status}`}>
      <div className="tp-inv-main">
        <button className="tp-namelink" onClick={() => go({ item: r.name })}>{r.name}</button>
        <span className={`tp-inv-badge ${r.status}`}>{STATUS[r.status]}</span>
      </div>
      <dl className="tp-inv-facts">
        <div><dt>In hand</dt><dd className={r.inHand <= 0 ? 'neg' : ''}>{qty(Math.round(r.inHand * 100) / 100, u)}</dd></div>
        <div><dt>Sells</dt><dd>{r.perMonth ? `~${qty(Math.round(r.perMonth), u)}/month` : 'Not sold lately'}</dd></div>
        <div><dt>Lasts</dt><dd>{r.daysLeft === null ? '—' : r.daysLeft === 0 ? 'Out' : `~${r.daysLeft} days`}</dd></div>
        <div>
          <dt>Minimum</dt>
          <dd>
            {editing ? (
              <form className="tp-inv-edit" onSubmit={(e) => { e.preventDefault(); const v = Number(edit); if (edit.trim() === '' || !Number.isFinite(v) || v < 0) { setErr('Enter 0 or more.'); return; } setMin(v); }}>
                <input inputMode="decimal" value={edit} onChange={(e) => setEdit(e.target.value)} aria-label={`Minimum stock for ${r.name}`} autoFocus />
                <button className="btn" disabled={busy}>{busy ? '…' : 'Save'}</button>
                <button type="button" className="tp-link" onClick={() => { setEditing(false); setErr(''); }}>Cancel</button>
              </form>
            ) : (
              <button className="tp-inv-min" onClick={() => { setEdit(r.min ? String(r.min) : r.suggested ? String(r.suggested) : ''); setEditing(true); }} title="Change the minimum">
                {r.min ? qty(r.min, u) : 'Set'}
                {r.minSource === 'suggested' && <span className="tp-inv-auto">suggested</span>}
                {r.minSource === 'you' && r.min === 0 && <span className="tp-inv-auto">not watched</span>}
              </button>
            )}
          </dd>
        </div>
      </dl>
      {err && <p className="tp-error">{err}</p>}
      {editing && (
        <p className="tp-dim tp-inv-hint">
          {r.suggested ? <>Suggested {qty(r.suggested, u)} from its sales pace. </> : 'Not enough sales for a suggestion. '}
          Enter 0 to stop watching this item.
          {r.minSource === 'you' && <> <button type="button" className="tp-link" disabled={busy} onClick={() => setMin(null)}>Use the suggestion instead</button></>}
        </p>
      )}
      {(r.orderQty > 0 || r.china) && (
        <p className="tp-inv-order">
          {r.orderQty > 0 && <strong>Order ~{qty(r.orderQty, u)}</strong>}
          {r.china && <span className="tp-dim">{r.orderQty > 0 ? ' · ' : ''}China {rate(r.china.rate, '¥')}{r.china.unit ? `/${r.china.unit.replace(/s$/i, '').toLowerCase()}` : ''} · {day(r.china.date)}{grouped ? '' : ` · ${ix.data.parties[r.china.party]?.name}`}</span>}
          {!r.china && r.lastBought && <span className="tp-dim"> · last bought {day(r.lastBought)}</span>}
          {r.value > 0 && <span className="tp-dim"> · stock worth {rupeesShort(r.value)}</span>}
        </p>
      )}
    </li>
  );
}

function SettingsCard({ settings, save }: { settings: InventorySettings; save: (b: unknown) => Promise<void> }) {
  const [f, setF] = useState({ chinaLeadDays: settings.chinaLeadDays, leadDays: settings.leadDays, safetyDays: settings.safetyDays, coverDays: settings.coverDays });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const own = Object.keys(settings.mins).length;
  const field = (k: keyof typeof f, label: string, help: string) => (
    <label>{label}
      <input type="number" min={0} max={365} inputMode="numeric" value={f[k]} onChange={(e) => setF({ ...f, [k]: Number(e.target.value) })} />
      <span className="tp-dim">{help}</span>
    </label>
  );
  return (
    <details className="tp-card tp-inv-settings">
      <summary>How minimums are worked out</summary>
      <p className="tp-muted">
        Every item that sold on at least two bills in the last {WINDOW_DAYS} days gets a suggested minimum:
        what it sells per day × (days for new stock to arrive + safety days). When stock in hand goes below the minimum,
        the next Tally sync sends you a notification and the item shows here with a quantity to order
        (enough for the minimum plus {settings.coverDays} more days of sales). Tap any minimum to set your own.
        {own > 0 && <> You have set your own minimum on {own} item{own === 1 ? '' : 's'}.</>}
      </p>
      <form className="tp-form tp-inv-form" onSubmit={async (e) => {
        e.preventDefault(); setBusy(true); setMsg(null);
        try { await save(f); setMsg({ ok: true, text: 'Saved. Suggested minimums are updated.' }); }
        catch (err) { setMsg({ ok: false, text: err instanceof Error ? err.message : 'Could not save.' }); }
        finally { setBusy(false); }
      }}>
        {field('chinaLeadDays', 'Days for China stock to arrive', `Default ${DEFAULT_SETTINGS.chinaLeadDays}`)}
        {field('leadDays', 'Days for India stock to arrive', `Default ${DEFAULT_SETTINGS.leadDays}`)}
        {field('safetyDays', 'Safety days', `Extra cushion · default ${DEFAULT_SETTINGS.safetyDays}`)}
        {field('coverDays', 'Order enough for (days)', `On top of the minimum · default ${DEFAULT_SETTINGS.coverDays}`)}
        {msg && <p className={msg.ok ? 'tp-ok' : 'tp-error'} role="status">{msg.text}</p>}
        <button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
      </form>
    </details>
  );
}

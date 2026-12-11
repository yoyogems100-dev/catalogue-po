'use client';

// Dues: who owes you, how old it is, and a ready WhatsApp reminder.
// The ageing rule is explained in lib/tally/dues.ts. Nothing is ever sent from
// here: "Open in WhatsApp" opens a draft and the team presses Send themselves.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { BUCKETS, duesReport, partyDues, reminderText, type BucketKey, type PartyDues } from '@/lib/tally/dues';
import { norm, type TallyIndex } from '@/lib/tally/query';
import { buildWhatsAppUrl } from '@/lib/whatsapp';
import { day, rupees, rupeesShort } from '@/lib/tally/format';
import type { Go } from './TallyPortal';
import { useKept } from './kept';
import './dues.css';

const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/* ---------------- phone numbers ---------------- */

type Contact = { phone: string; from: 'saved' | 'linked' | 'name' };
type Contacts = { phones: Record<string, Contact>; ours: string; save: (party: string, phone: string) => Promise<void> };

function useContacts(): Contacts {
  const [phones, setPhones] = useState<Record<string, Contact>>({});
  const [ours, setOurs] = useState('');
  useEffect(() => {
    let live = true;
    fetch('/api/admin/tally/contacts', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (live && j) { setPhones(j.phones || {}); setOurs(j.ours || ''); } })
      .catch(() => {});
    return () => { live = false; };
  }, []);
  const save = useCallback(async (party: string, phone: string) => {
    const res = await fetch('/api/admin/tally/contacts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ party, phone }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.error || 'Could not save the number.');
    setPhones((p) => {
      const next = { ...p };
      if (j.phone) next[party] = { phone: j.phone, from: 'saved' }; else delete next[party];
      return next;
    });
  }, []);
  return { phones, ours, save };
}

const showPhone = (p: string) => (/^\d{10}$/.test(p) ? `+91 ${p.slice(0, 5)} ${p.slice(5)}` : p ? `+${p}` : '');

/* ---------------- the age bar ---------------- */

export function AgeBar({ buckets, total, big }: { buckets: Record<BucketKey, number>; total: number; big?: boolean }) {
  return (
    <span className={`tp-age${big ? ' big' : ''}`} role="img"
      aria-label={BUCKETS.filter((b) => buckets[b.key] > 0).map((b) => `${b.label}: ${rupees(buckets[b.key])}`).join(', ')}>
      {BUCKETS.map((b) => buckets[b.key] > 0 && (
        <i key={b.key} className={`tp-age-${b.key}`} style={{ width: `${Math.max(2, (buckets[b.key] / Math.max(1, total)) * 100)}%` }} />
      ))}
    </span>
  );
}

/* ---------------- Dues tab ---------------- */

type Sort = 'overdue' | 'balance' | 'oldest' | 'unpaid';

function paidText(d: PartyDues, asOf: string) {
  if (!d.lastPaid) return 'No payment in these books';
  const days = Math.max(0, Math.round((Date.parse(asOf) - Date.parse(d.lastPaid)) / 86_400_000));
  return `Paid ${rupeesShort(d.lastPaidAmount)} on ${day(d.lastPaid)} · ${days} days ago`;
}

export function DuesTab({ ix, go }: { ix: TallyIndex; go: Go }) {
  const asOf = useMemo(todayIso, []);
  const report = useMemo(() => duesReport(ix, asOf), [ix, asOf]);
  const contacts = useContacts();
  const [bucket, setBucket] = useKept<BucketKey | 'over90' | ''>('dues.bucket', '');
  const [showBad, setShowBad] = useKept('dues.showBad', false);
  const [sort, setSort] = useKept<Sort>('dues.sort', 'overdue');
  const [q, setQ] = useKept('dues.q', '');
  const [n, setN] = useKept('dues.n', 30);
  const [remind, setRemind] = useState<PartyDues | null>(null);

  const over90 = report.buckets.b180 + report.buckets.old;
  const rows = useMemo(() => {
    const k = norm(q);
    const f = report.rows.filter((r) => r.badDebt === showBad
      && (!bucket || (bucket === 'over90' ? r.over90 > 0 : r.buckets[bucket] > 0))
      && (!k || norm(ix.data.parties[r.party].name).includes(k)));
    const lastPaidKey = (r: PartyDues) => r.lastPaid || '0000';
    const by: Record<Sort, (a: PartyDues, b: PartyDues) => number> = {
      overdue: (a, b) => (bucket && bucket !== 'over90' ? b.buckets[bucket] - a.buckets[bucket] : b.over90 - a.over90) || b.total - a.total,
      balance: (a, b) => b.total - a.total,
      oldest: (a, b) => b.oldestDays - a.oldestDays || b.total - a.total,
      unpaid: (a, b) => (lastPaidKey(a) < lastPaidKey(b) ? -1 : lastPaidKey(a) > lastPaidKey(b) ? 1 : b.total - a.total)
    };
    return f.sort(by[sort]);
  }, [report, ix, q, bucket, showBad, sort]);
  const shownTotal = rows.reduce((t, r) => t + r.total, 0);

  return (
    <section className="tp-dues">
      <div className="tp-tiles">
        <button className="tp-tile owes-you" onClick={() => { setBucket(''); setShowBad(false); }}>
          <span className="tp-tile-label">Customers owe you</span>
          <span className="tp-tile-value">{rupeesShort(report.total)}</span>
          <span className="tp-tile-sub">{report.rows.filter((r) => !r.badDebt).length} customers · as on {day(asOf)}</span>
        </button>
        <button className="tp-tile you-owe" onClick={() => { setBucket('over90'); setShowBad(false); setSort('overdue'); }}>
          <span className="tp-tile-label">Unpaid for over 90 days</span>
          <span className="tp-tile-value">{rupeesShort(over90)}</span>
          <span className="tp-tile-sub">{report.total ? Math.round((over90 / report.total) * 100) : 0}% of what is owed</span>
        </button>
      </div>

      <section className="tp-card">
        <h3>How old the dues are</h3>
        <AgeBar buckets={report.buckets} total={report.total} big />
        <p className="tp-age-caption">Days since the bill · tap one to see those customers</p>
        <div className="tp-age-legend" role="group" aria-label="Show customers with dues of this age">
          {BUCKETS.map((b) => (
            <button key={b.key} className={bucket === b.key ? 'on' : ''} aria-pressed={bucket === b.key}
              onClick={() => { setBucket(bucket === b.key ? '' : b.key); setShowBad(false); setN(30); }}>
              <i className={`tp-age-${b.key}`} aria-hidden />
              <span className="tp-age-l">{b.short}</span>
              <strong>{rupeesShort(report.buckets[b.key])}</strong>
            </button>
          ))}
        </div>
        <p className="tp-dim tp-age-note">
          Bill-by-bill tracking is off in Tally, so payments are taken to clear the oldest bills first, and what is still owed belongs to the newest bills.
          {report.badDebt > 0 && <> Bad debts ({rupeesShort(report.badDebt)}) are not included.</>}
        </p>
      </section>

      <div className="tp-toolbar">
        <input className="tp-search" type="search" value={q} onChange={(e) => { setQ(e.target.value); setN(30); }} placeholder="Search a customer" aria-label="Search customers who owe you" />
        <label className="tp-sort">Sort
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            <option value="overdue">Most overdue</option>
            <option value="balance">Biggest balance</option>
            <option value="oldest">Oldest bill</option>
            <option value="unpaid">Longest without paying</option>
          </select>
        </label>
      </div>
      <div className="tp-seg wrap" role="group" aria-label="Show">
        <button className={!showBad && !bucket ? 'on' : ''} onClick={() => { setShowBad(false); setBucket(''); setN(30); }}>Everyone who owes</button>
        <button className={!showBad && bucket === 'over90' ? 'on' : ''} onClick={() => { setShowBad(false); setBucket('over90'); setN(30); }}>Over 90 days</button>
        {report.badDebt > 0 && <button className={showBad ? 'on' : ''} onClick={() => { setShowBad(true); setBucket(''); setN(30); }}>Bad debts</button>}
      </div>
      <p className="tp-count">
        {rows.length} {rows.length === 1 ? 'customer' : 'customers'} · {rupees(shownTotal)}
        {bucket && bucket !== 'over90' && <> · {rupees(rows.reduce((t, r) => t + r.buckets[bucket], 0))} of it {BUCKETS.find((b) => b.key === bucket)!.short} days old</>}
      </p>

      <ul className="tp-duelist">
        {rows.slice(0, n).map((r) => {
          const p = ix.data.parties[r.party];
          return (
            <li key={r.party}>
              <div className="tp-due-top">
                <button className="tp-namelink tp-due-name" onClick={() => go({ party: p.name })}>{p.name}</button>
                <span className="tp-due-amt">{rupees(r.total)}</span>
              </div>
              <AgeBar buckets={r.buckets} total={r.total} />
              <div className="tp-due-meta">
                <span>
                  {r.over90 > 0 ? <strong className="tp-due-late">{rupeesShort(r.over90)} over 90 days</strong> : <>Nothing over 90 days</>}
                  {' · '}oldest {r.oldestDays} days
                  <br />{paidText(r, asOf)}
                </span>
                <button className="btn-ghost tp-due-remind" onClick={() => setRemind(r)}>Reminder</button>
              </div>
            </li>
          );
        })}
      </ul>
      {rows.length > n && <button className="tp-more" onClick={() => setN(n + 50)}>Show {Math.min(rows.length - n, 50)} more <span>({rows.length - n} left)</span></button>}
      {!rows.length && <p className="tp-card tp-dim">Nobody matches.</p>}

      {remind && <ReminderSheet ix={ix} d={remind} asOf={asOf} contacts={contacts} onClose={() => setRemind(null)} />}
    </section>
  );
}

/* ---------------- one customer's dues (on their page) ---------------- */

export function PartyDuesCard({ ix, i }: { ix: TallyIndex; i: number }) {
  const asOf = useMemo(todayIso, []);
  const d = useMemo(() => partyDues(ix, i, asOf), [ix, i, asOf]);
  const [all, setAll] = useState(false);
  const [remind, setRemind] = useState(false);
  const contacts = useContacts();
  if (!d) return null;
  const oldestFirst = [...d.bills].reverse();
  const bills = all ? oldestFirst : oldestFirst.slice(0, 6);
  return (
    <section className="tp-card tp-partydues">
      <div className="tp-card-head">
        <h3>Unpaid bills <span className="tp-dim">— oldest first</span></h3>
        <button className="btn tp-due-remind" onClick={() => setRemind(true)}>Send reminder</button>
      </div>
      <AgeBar buckets={d.buckets} total={d.total} big />
      <div className="tp-age-legend static">
        {BUCKETS.map((b) => (
          <span key={b.key}><i className={`tp-age-${b.key}`} aria-hidden /><span className="tp-age-l">{b.short} d</span><strong>{rupeesShort(d.buckets[b.key])}</strong></span>
        ))}
      </div>
      <ul className="tp-bills">
        {bills.map((b, k) => (
          <li key={k}>
            <span className={`tp-bill-dot tp-age-${BUCKETS.find((x) => b.days <= x.upTo)!.key}`} aria-hidden />
            <span className="tp-bill-what">
              {b.opening ? <>Balance from before {day(b.date)}</> : <>{b.vno ? `Bill ${b.vno} · ` : ''}{day(b.date)}</>}
              <span className="tp-dim">{b.opening ? 'carried into these books' : `${b.days} days${b.open < b.billed - 0.5 ? ` · part of ${rupees(b.billed)}` : ''}`}</span>
            </span>
            <strong>{rupees(b.open)}</strong>
          </li>
        ))}
      </ul>
      {d.bills.length > 6 && <button className="tp-link" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${d.bills.length} unpaid bills`}</button>}
      <p className="tp-dim">{paidText(d, asOf)}</p>
      {remind && <ReminderSheet ix={ix} d={d} asOf={asOf} contacts={contacts} onClose={() => setRemind(false)} />}
    </section>
  );
}

/* ---------------- the reminder sheet ---------------- */

function ReminderSheet({ ix, d, asOf, contacts, onClose }: { ix: TallyIndex; d: PartyDues; asOf: string; contacts: Contacts; onClose: () => void }) {
  const name = ix.data.parties[d.party].name;
  const known = contacts.phones[name];
  const [phone, setPhone] = useState(known?.phone || '');
  const [text, setText] = useState(() => reminderText(ix, d, { asOf, contact: showPhone(contacts.ours) }));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [copied, setCopied] = useState(false);

  // The number can arrive after the sheet opens.
  useEffect(() => { if (known?.phone) setPhone((p) => p || known.phone); }, [known?.phone]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const digits = phone.replace(/\D/g, '');
  const usable = digits.length >= 10;
  const href = usable ? buildWhatsAppUrl(digits, text) : `https://wa.me/?text=${encodeURIComponent(text)}`;
  const changed = usable && digits.slice(-10) !== (known?.phone || '').slice(-10);

  async function saveNumber() {
    setMsg(null);
    try { await contacts.save(name, phone); setMsg({ ok: true, text: 'Number saved for next time.' }); }
    catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : 'Could not save the number.' }); }
  }

  return (
    <div className="tp-modal" role="dialog" aria-modal="true" aria-label={`Payment reminder for ${name}`} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="tp-modal-card tp-remind">
        <button className="tp-close" onClick={onClose} aria-label="Close">×</button>
        <h2>Payment reminder</h2>
        <p className="tp-muted">{name} · {rupees(d.total)} due{d.over90 > 0 ? ` · ${rupees(d.over90)} over 90 days` : ''}</p>
        <label className="tp-remind-field">WhatsApp number
          <input type="tel" inputMode="tel" value={phone} onChange={(e) => { setPhone(e.target.value); setMsg(null); }} placeholder="10-digit mobile number" autoComplete="off" />
        </label>
        <p className="tp-dim tp-remind-src">
          {known && !changed ? (known.from === 'saved' ? 'Saved number for this Tally name.' : known.from === 'linked' ? 'From the website customer linked to this Tally name.' : 'From the website customer with this name.')
            : usable ? <button className="tp-link" onClick={saveNumber}>Save this number for {name}</button>
            : 'No number on file. Type one, or open WhatsApp and pick the contact there.'}
        </p>
        {msg && <p className={msg.ok ? 'tp-ok' : 'tp-error'} role="status">{msg.text}</p>}
        <label className="tp-remind-field">Message
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={12} />
        </label>
        <div className="tp-remind-actions">
          <a className="btn" href={href} target="_blank" rel="noopener noreferrer">Open in WhatsApp</a>
          <button className="btn-ghost" onClick={async () => { await navigator.clipboard.writeText(text).catch(() => {}); setCopied(true); }}>{copied ? 'Copied' : 'Copy message'}</button>
        </div>
        <p className="tp-dim">WhatsApp opens with the message ready. Nothing is sent until you press Send there.</p>
      </div>
    </div>
  );
}

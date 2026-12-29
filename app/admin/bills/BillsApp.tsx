'use client';

import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import PdfPreviewDialog, { saveBlobUrl, type PdfPreviewFile } from '@/components/admin/PdfPreview';
import { confirmAction, notify } from '@/components/admin/AdminDialogs';
import {
  amountInWords, billFileName, billTotals, cleanFileName, cleanGstin, financialYear, isPieceUnit, money, qtyText, rateText,
  renumberFileName, shortNameFor, solveForTarget, taxKindFor, type BillLine, type TaxKind
} from '@/lib/gst-bill/calc';
import { DOC, refsForNewCustomer, startParty, type DocKind } from '@/lib/gst-bill/doc';
import { parseBillBook, partyKey, type SheetLike } from '@/lib/gst-bill/excel';
import { goodsFor, goodsOf, withDescription } from '@/lib/gst-bill/goods';
import { EMPTY_SELLER, REF_FIELDS, type Bill, type BillBuyer, type BillContact, type BillRefs, type BillSeller, type ImportedBill, type Party } from '@/lib/gst-bill/types';
import {
  cancelBillAction, deleteBillAction, renameBillFileAction, deletePartyAction, importBookAction, reloadAction,
  saveBillAction, savePartyAction, saveSellerAction
} from './actions';

type Data = { bills: Bill[]; parties: Party[]; contacts: BillContact[]; seller: BillSeller | null; missingTables: boolean };
type Tab = 'new' | 'bills' | 'customers' | 'settings';

/** GST bill or delivery challan: same form, own words, numbers and PDF (lib/gst-bill/doc.ts). */
const KindContext = createContext<DocKind>('bill');
function useDoc() { const kind = useContext(KindContext); return { kind, W: DOC[kind] }; }

/** The bill form. Numbers are kept as typed text so half-typed values ("5166.") survive. */
type Draft = {
  id: number | null;
  invoiceNo: string;
  numberTouched: boolean;
  date: string;
  partyId: number | null;
  buyer: BillBuyer;
  lines: { description: string; hsn: string; qty: string; rate: string; unit: string; disc: string }[];
  taxKind: TaxKind;
  taxRate: string;
  /** '' = round to the nearest rupee. */
  roundOff: string;
  refs: BillRefs;
  /** PDF file name as typed; '' = the usual "283- Name (GST-E)". */
  fileName: string;
  /** The amount to fit, '' when the quantity and rate are typed by hand. */
  target: string;
  basis: 'total' | 'taxable';
  adjust: 'qty' | 'rate';
  note: string;
  /** Which step of the form is open: 1 customer, 2 invoice & date, 3 amount & goods, 4 check & save. */
  step: Step;
  /** "No. 283 · 14/12/2026" when goods and terms were filled from the customer's last bill. */
  filledFrom: string;
  /** The boxes filled in from the customer, so they go again if another customer is picked. */
  filledRefs: BillRefs;
  /** The customer was put there by the page, not picked: typing another name then never renames them. */
  preselected: boolean;
};

type Step = 1 | 2 | 3 | 4;

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const num = (s: string) => Number(String(s).replace(/,/g, '')) || 0;
const ddmmyyyy = (iso: string) => iso.split('-').reverse().join('/');
const inr = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** What a new one starts with: CZ on a bill, emerald on a challan. */
const emptyLine = (kind: DocKind) => { const g = goodsFor(kind)[0]; return { description: g.description, hsn: g.hsn, qty: '', rate: g.rate, unit: g.unit, disc: '' }; };

function nextNumber(bills: Bill[], date: string) {
  const fy = financialYear(date);
  return bills.filter((b) => b.fy === fy).reduce((m, b) => Math.max(m, b.invoiceNo), 0) + 1;
}

/** Terms that usually stay the same for a customer; order numbers, notes and dates don't carry over. */
const CARRY_REFS: (keyof BillRefs)[] = ['paymentTerms', 'dispatchThrough', 'destination', 'termsOfDelivery'];

/** Challans are sent on approval, so "Other Reference(s)" says so unless changed. */
const startRefs = (kind: DocKind): BillRefs => (kind === 'challan' ? { otherRefs: 'APPROVAL' } : {});

/** The customer's most recent bill that isn't cancelled. */
function lastBillOf(bills: Bill[], partyId: number | null | undefined): Bill | null {
  if (partyId == null) return null;
  let best: Bill | null = null;
  for (const b of bills) {
    if (b.partyId !== partyId || b.cancelled) continue;
    if (!best || b.date > best.date || (b.date === best.date && b.invoiceNo > best.invoiceNo)) best = b;
  }
  return best;
}

/** "Again" on a challan keeps the approval and dispatch lines, not order numbers or dates. */
function prefillRefs(b: Bill, kind: DocKind): BillRefs {
  const refs = startRefs(kind);
  if (kind === 'challan' && b.refs?.otherRefs) refs.otherRefs = b.refs.otherRefs;
  for (const k of CARRY_REFS) if (b.refs?.[k]) refs[k] = b.refs[k];
  return refs;
}

/** Goods lines, GST and steady terms from the customer's last bill (quantities left blank), else their saved defaults. */
function prefillFor(bills: Bill[], p: Party, kind: DocKind): Pick<Draft, 'lines' | 'taxKind' | 'taxRate' | 'refs' | 'filledFrom'> {
  const last = lastBillOf(bills, p.id);
  // Saved defaults come from their GST bills (often CZ), so a first challan doesn't use them.
  const d = kind === 'challan' ? {} as Party['defaults'] : p.defaults || {};
  const empty = emptyLine(kind);
  const taxKindOf = (k?: TaxKind) => (p.gstin ? taxKindFor(p.gstin, p.address) : k || taxKindFor('', p.address));
  if (last && last.lines.length) {
    const refs = prefillRefs(last, kind);
    return {
      lines: last.lines.map((l) => ({ description: l.description, hsn: l.hsn, qty: '', rate: String(l.rate), unit: l.unit, disc: l.disc ? String(l.disc) : '' })),
      taxKind: taxKindOf(last.taxKind), taxRate: String(last.taxRate), refs,
      filledFrom: `No. ${last.invoiceNo} · ${ddmmyyyy(last.date)}`
    };
  }
  return {
    lines: [{
      description: d.description || empty.description, hsn: d.hsn || empty.hsn, qty: '',
      rate: d.rate != null ? String(d.rate) : empty.rate, unit: d.unit || empty.unit, disc: ''
    }],
    taxKind: taxKindOf(d.taxKind), taxRate: String(d.taxRate ?? 0.25), refs: startRefs(kind), filledFrom: ''
  };
}

function newDraft(bills: Bill[], kind: DocKind, party?: Party | null, preselected = false): Draft {
  const date = today();
  const pre = party ? prefillFor(bills, party, kind) : { lines: [emptyLine(kind)], taxKind: 'igst' as TaxKind, taxRate: '0.25', refs: startRefs(kind), filledFrom: '' };
  return {
    id: null, invoiceNo: String(nextNumber(bills, date)), numberTouched: false, date,
    partyId: party?.id ?? null,
    buyer: party ? { name: party.name, address: party.address, gstin: party.gstin, email: party.email } : { name: '', address: '', gstin: '', email: '' },
    ...pre, filledRefs: pre.refs, preselected: !!party && preselected,
    roundOff: '', fileName: '', target: '', basis: 'total', adjust: 'qty', note: '', step: party && !preselected ? 2 : 1
  };
}

function draftFromBill(b: Bill, asCopy: boolean, bills: Bill[], copyRefs: BillRefs = {}): Draft {
  const auto = billTotals(b.lines, b.taxRate, b.taxKind).roundOff;
  const date = asCopy ? today() : b.date;
  return {
    id: asCopy ? null : b.id,
    invoiceNo: String(asCopy ? nextNumber(bills, date) : b.invoiceNo), numberTouched: !asCopy, date,
    partyId: b.partyId, buyer: { ...b.buyer },
    lines: b.lines.map((l) => ({ description: l.description, hsn: l.hsn, qty: asCopy ? '' : String(l.qty), rate: String(l.rate), unit: l.unit, disc: l.disc ? String(l.disc) : '' })),
    taxKind: b.taxKind, taxRate: String(b.taxRate),
    roundOff: !asCopy && Math.abs(auto - b.roundOff) > 0.001 ? String(b.roundOff) : '',
    refs: asCopy ? copyRefs : { ...b.refs }, fileName: asCopy ? '' : b.fileName, target: '', basis: 'total', adjust: 'qty', note: '', step: asCopy ? 3 : 4, filledFrom: '',
    filledRefs: asCopy ? copyRefs : {}, preselected: false
  };
}

const linesOf = (d: Draft): BillLine[] => d.lines.map((l) => ({ description: l.description.trim(), hsn: l.hsn.trim(), qty: num(l.qty), rate: num(l.rate), unit: l.unit.trim(), disc: num(l.disc) }));

/** Re-fits the first line to the typed amount, when there is one. */
function fit(d: Draft): Draft {
  if (!d.target.trim()) return { ...d, note: '' };
  const r = solveForTarget({ target: num(d.target), basis: d.basis, adjust: d.adjust, lines: linesOf(d), index: 0, taxRate: num(d.taxRate), kind: d.taxKind });
  if (!r.ok) return { ...d, note: r.error };
  const lines = d.lines.slice();
  lines[0] = { ...lines[0], qty: String(r.line.qty), rate: String(r.line.rate) };
  const note = r.rateChanged && d.adjust === 'qty' ? `Whole ${lines[0].unit || 'units'} can't reach it exactly, so the rate moved to ${rateText(r.line.rate)}.` : '';
  return { ...d, lines, roundOff: '', note };
}

/** The customer's short name for files: as saved on the customer, else made from their name. */
function shortFor(buyerName: string, partyId: number | null, parties: Party[]) {
  return parties.find((p) => p.id === partyId)?.defaults?.fileShort || shortNameFor(buyerName);
}

/** "283- Gold Prince (GST-E)": the bill's own name when one was typed. */
function fileNameFor(b: Pick<Bill, 'invoiceNo' | 'buyer' | 'partyId' | 'fileName'>, parties: Party[], kind: DocKind) {
  return b.fileName || billFileName(b.invoiceNo, shortFor(b.buyer.name, b.partyId, parties), DOC[kind].fileTag);
}

async function makePdf(bill: Bill, parties: Party[], kind: DocKind): Promise<PdfPreviewFile> {
  const [{ pdf }, mod] = await Promise.all([import('@react-pdf/renderer'), import('@/lib/pdf/GstInvoiceDocument')]);
  const blob = await pdf(React.createElement(mod.default, { bill, kind }) as any).toBlob();
  return { url: URL.createObjectURL(blob), fileName: `${fileNameFor(bill, parties, kind)}.pdf`, title: `${DOC[kind].numberLabel} ${bill.invoiceNo} · ${bill.buyer.name} · ₹${inr(bill.total)}` };
}

export default function BillsApp({ initial, kind = 'bill' }: { initial: Data; kind?: DocKind }) {
  const W = DOC[kind];
  const [data, setData] = useState<Data>(initial);
  const [tab, setTab] = useState<Tab>('new');
  const [draft, setDraft] = useState<Draft>(() => newDraft(initial.bills, kind, startParty(initial.parties, kind), true));
  const [preview, setPreview] = useState<PdfPreviewFile | null>(null);
  const [busy, setBusy] = useState('');
  /** The saved bill on show in the preview (0 = an unsaved draft). */
  const [previewBill, setPreviewBill] = useState<Bill | null>(null);

  async function showPdf(bill: Bill) {
    setBusy('pdf');
    try { setPreview(await makePdf(bill, data.parties, kind)); setPreviewBill(bill); } catch (e) { notify((e as Error).message || 'Could not make the PDF.'); } finally { setBusy(''); }
  }
  function closePreview() {
    if (preview) { const url = preview.url; setTimeout(() => URL.revokeObjectURL(url), 10_000); }
    setPreview(null);
  }
  /** Downloads under the name in the preview's box; a new name typed there is kept on the saved bill. */
  function download(fileName: string) {
    if (!preview) return;
    saveBlobUrl(preview.url, fileName);
    const b = previewBill;
    const name = cleanFileName(fileName);
    if (!b?.id || !name || name === fileNameFor(b, data.parties, kind)) return;
    renameBillFileAction(b.id, name, kind).then((res) => {
      if (!res.ok) { notify(res.error); return; }
      upsertBill(res.bill);
      if (res.party) upsertParty(res.party);
      setDraft((d) => (d.id === res.bill.id ? { ...d, fileName: res.bill.fileName } : d));
    }).catch(() => notify('Downloaded, but the new file name was not saved.'));
  }
  function startBill(d: Draft) { setDraft(d); setTab('new'); window.scrollTo({ top: 0 }); }

  function upsertBill(b: Bill) {
    setData((x) => ({ ...x, bills: [b, ...x.bills.filter((o) => o.id !== b.id)].sort((p, q) => q.date.localeCompare(p.date) || q.invoiceNo - p.invoiceNo) }));
  }
  function upsertParty(p: Party) {
    setData((x) => {
      const old = x.parties.find((o) => o.id === p.id);
      const phone = (p.customerId && x.contacts.find((c) => c.customerId === p.customerId)?.phone) || old?.phone || '';
      const merged = { ...p, phone, billCount: old?.billCount ?? 0, lastBill: old?.lastBill ?? null };
      return { ...x, parties: [merged, ...x.parties.filter((o) => o.id !== p.id)].sort((a, b) => a.name.localeCompare(b.name)) };
    });
  }

  if (data.missingTables) {
    return (
      <div>
        <div className="admin-page-head"><div><h1>{W.page}</h1></div></div>
        <div className="card bills-card"><p>The {W.one} tables are not in the database yet. Run the migration <code>{W.migration}</code>, then reload this page.</p></div>
      </div>
    );
  }

  return (
    <KindContext.Provider value={kind}>
    <div className={tab === 'new' ? 'bills is-split' : 'bills'}>
      <div className="admin-page-head">
        <div><h1>{W.page}</h1><p>{W.intro}</p></div>
      </div>
      <div className="bills-tabs" role="tablist">
        {([['new', draft.id ? `Edit ${W.one} ${draft.invoiceNo}` : `New ${W.one}`], ['bills', `${W.Many} (${data.bills.length})`], ['customers', `Customers (${data.parties.length})`], ['settings', 'Details & import']] as [Tab, string][]).map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{label}</button>
        ))}
      </div>

      {tab === 'new' && (
        <BillForm
          draft={draft} setDraft={setDraft} data={data} busy={busy}
          onSaved={(bill, party) => { upsertBill(bill); upsertParty(party); setDraft(draftFromBill(bill, false, data.bills)); }}
          onPdf={showPdf}
          onParty={upsertParty}
          onNew={() => setDraft(newDraft(data.bills, kind, startParty(data.parties, kind), true))}
          setBusy={setBusy}
        />
      )}
      {tab === 'bills' && (
        <BillList
          bills={data.bills} busy={busy} onPdf={showPdf}
          onEdit={(b) => startBill(draftFromBill(b, false, data.bills))}
          onCopy={(b) => startBill(fit(draftFromBill(b, true, data.bills, kind === 'challan' ? prefillRefs(b, kind) : {})))}
          onChange={upsertBill}
          onDelete={(id) => setData((x) => ({ ...x, bills: x.bills.filter((b) => b.id !== id) }))}
        />
      )}
      {tab === 'customers' && (
        <PartyList
          parties={data.parties}
          onBill={(p) => startBill(newDraft(data.bills, kind, p))}
          onSaved={upsertParty}
          onDelete={(id) => setData((x) => ({ ...x, parties: x.parties.filter((p) => p.id !== id) }))}
        />
      )}
      {tab === 'settings' && (
        <Settings seller={data.seller} onSeller={(seller) => setData((x) => ({ ...x, seller }))} onReload={(d) => setData(d)} />
      )}
      <PdfPreviewDialog file={preview} onClose={closePreview} onDownload={download} />
    </div>
    </KindContext.Provider>
  );
}

/* ---------------------------------------------------------------- New / edit bill */

function BillForm({ draft, setDraft, data, busy, setBusy, onSaved, onPdf, onParty, onNew }: {
  draft: Draft; setDraft: React.Dispatch<React.SetStateAction<Draft>>; data: Data; busy: string;
  setBusy: (s: string) => void; onSaved: (b: Bill, p: Party) => void; onPdf: (b: Bill) => void; onParty: (p: Party) => void; onNew: () => void;
}) {
  const { kind, W } = useDoc();
  const [query, setQuery] = useState('');
  /** The "new customer" popup: open with what's known so far (typed name, or a customer from Admin > Customers). */
  const [adding, setAdding] = useState<(BillBuyer & { from?: string; customerId?: string }) | null>(null);
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState('');
  const [showRefs, setShowRefs] = useState(false);
  const lines = linesOf(draft);
  const goods = goodsFor(kind);
  const taxRate = num(draft.taxRate);
  const ro = draft.roundOff.trim() === '' ? null : num(draft.roundOff);
  const t = billTotals(lines, taxRate, draft.taxKind, ro);
  const saved = draft.id ? data.bills.find((b) => b.id === draft.id) : null;
  const dirty = !saved || JSON.stringify(draftFromBill(saved, false, data.bills).lines) !== JSON.stringify(draft.lines)
    || saved.date !== draft.date || String(saved.invoiceNo) !== draft.invoiceNo || saved.taxKind !== draft.taxKind
    || String(saved.taxRate) !== draft.taxRate || JSON.stringify(saved.buyer) !== JSON.stringify(draft.buyer) || JSON.stringify(saved.refs) !== JSON.stringify(draft.refs) || saved.fileName !== draft.fileName;

  // Everything that changes the arithmetic re-fits the quantity to the typed amount.
  const set = (patch: Partial<Draft>, refit = true) => setDraft((d) => (refit ? fit({ ...d, ...patch }) : { ...d, ...patch }));
  const setLine = (i: number, patch: Partial<Draft['lines'][number]>, refit = true) => setDraft((d) => {
    const next = { ...d, lines: d.lines.map((l, k) => (k === i ? { ...l, ...patch } : l)) };
    return refit ? fit(next) : next;
  });

  /** A new description; naming other goods brings their HSN, unit and rate too. */
  const setDescription = (i: number, description: string) => setDraft((d) => {
    const line = withDescription(d.lines[i], description, data.bills, d.partyId, goods);
    const next = { ...d, lines: d.lines.map((l, k) => (k === i ? line : l)) };
    return line.hsn === d.lines[i].hsn ? next : fit(next);
  });

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q ? data.parties.filter((p) => p.name.toLowerCase().includes(q) || p.gstin.toLowerCase().includes(q) || p.address.toLowerCase().includes(q) ||
      (q.replace(/\D/g, '').length >= 4 && (p.phone || '').replace(/\D/g, '').includes(q.replace(/\D/g, '')))) : data.parties;
    return [...list].sort((a, b) => (b.lastBill || '').localeCompare(a.lastBill || '')).slice(0, q ? 20 : 30);
  }, [query, data.parties]);
  /** Admin > Customers who aren't bill customers yet (linked, or the same firm name = same customer), shown once something is typed. */
  const contactMatches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const known = new Set(data.parties.map((p) => partyKey({ name: p.name, gstin: '' })));
    const linked = new Set(data.parties.map((p) => p.customerId).filter(Boolean));
    const qDigits = q.replace(/\D/g, '');
    return (data.contacts || []).filter((c) => !linked.has(c.customerId) && !known.has(partyKey({ name: c.name, gstin: '' })) && (
      c.name.toLowerCase().includes(q) || c.person.toLowerCase().includes(q) || c.address.toLowerCase().includes(q) ||
      (qDigits.length >= 4 && c.phone.replace(/\D/g, '').includes(qDigits))
    )).slice(0, 10);
  }, [query, data.parties, data.contacts]);
  function startNew(from?: BillContact) {
    setPicking(false);
    setAdding(from
      ? { name: from.name, address: from.address, gstin: '', email: from.email, from: [from.person, from.phone].filter(Boolean).join(' · '), customerId: from.customerId }
      : { name: query.trim(), address: '', gstin: '', email: '' });
  }

  function pickParty(p: Party) {
    const pre = prefillFor(data.bills, p, kind);
    setDraft((x) => fit({
      ...x, partyId: p.id, fileName: '',
      buyer: { name: p.name, address: p.address, gstin: p.gstin, email: p.email },
      ...pre,
      // Keep a quantity already typed on line 1 when the amount isn't driving it.
      lines: pre.lines.map((l, i) => (i === 0 && !x.target && x.lines[0]?.qty ? { ...l, qty: x.lines[0].qty } : l)),
      refs: refsForNewCustomer(x.refs, x.filledRefs, pre.refs), filledRefs: pre.refs, preselected: false
    }));
    setQuery(''); setPicking(false);
    setDraft((x) => (x.step === 1 ? { ...x, step: 2 } : x));
  }
  function setBuyer(patch: Partial<BillBuyer>) {
    setDraft((d) => {
      // Another name typed over the customer the page chose is another customer, not a new name for them:
      // their address and GSTIN go too (saving matches customers by GSTIN).
      const detach = d.preselected && 'name' in patch;
      const buyer = { ...d.buyer, ...(detach ? { address: '', gstin: '', email: '' } : {}), ...patch };
      // A new GSTIN or address decides IGST vs CGST+SGST again.
      const taxKind = !detach && ('gstin' in patch || 'address' in patch) ? taxKindFor(cleanGstin(buyer.gstin), buyer.address) : d.taxKind;
      return fit({ ...d, buyer, taxKind, ...(detach ? { partyId: null, preselected: false, fileName: '', refs: refsForNewCustomer(d.refs, d.filledRefs, startRefs(kind)), filledRefs: startRefs(kind) } : {}) });
    });
  }

  /** Empties the customer the page chose, with everything filled in from them. */
  function clearCustomer() {
    setDraft((x) => {
      const blank = newDraft(data.bills, kind);
      return fit({ ...x, partyId: null, buyer: blank.buyer, lines: blank.lines, taxKind: blank.taxKind, taxRate: blank.taxRate, fileName: '', filledFrom: '', preselected: false,
        refs: refsForNewCustomer(x.refs, x.filledRefs, blank.refs), filledRefs: blank.refs });
    });
    setQuery('');
  }

  async function save(thenPdf: boolean) {
    setError(''); setBusy('save');
    try {
      const res = await saveBillAction({
        id: draft.id, invoiceNo: num(draft.invoiceNo), date: draft.date, partyId: draft.partyId, buyer: draft.buyer,
        lines, taxKind: draft.taxKind, taxRate, roundOff: ro, refs: draft.refs, fileName: cleanFileName(draft.fileName) === autoName ? '' : cleanFileName(draft.fileName)
      }, kind);
      if (!res.ok) { setError(res.error); return; }
      onSaved(res.bill, res.party);
      notify(`${W.numberLabel} ${res.bill.invoiceNo} saved.`, 'ok');
      if (thenPdf) onPdf(res.bill);
    } catch (e) {
      setError((e as Error).message || 'Could not save.');
    } finally { setBusy(''); }
  }
  const draftBill = (): Bill => ({
      id: draft.id ?? 0, fy: financialYear(draft.date), invoiceNo: num(draft.invoiceNo), date: draft.date, partyId: draft.partyId,
      buyer: { ...draft.buyer, gstin: cleanGstin(draft.buyer.gstin) }, lines, taxKind: draft.taxKind, taxRate, roundOff: t.roundOff, total: t.total,
      refs: draft.refs, fileName: cleanFileName(draft.fileName), seller: saved?.seller || data.seller || EMPTY_SELLER, source: 'app', cancelled: !!saved?.cancelled
  });
  const previewDraft = () => onPdf(draftBill());
  const wide = useWide();
  const [pdfOn, setPdfOn] = useState(true);
  useEffect(() => { setPdfOn(localStorage.getItem('gst-bills:live-pdf') !== 'off'); }, []);
  const togglePdf = (on: boolean) => { setPdfOn(on); try { localStorage.setItem('gst-bills:live-pdf', on ? 'on' : 'off'); } catch { /* private mode */ } };
  const live = wide && pdfOn;
  const splitRef = useFitToScreen(live);

  const descriptions = useMemo(() => [...new Set([...goodsFor(kind).map((g) => g.description), ...data.bills.flatMap((b) => b.lines.map((l) => l.description))])], [data.bills, kind]);
  const units = useMemo(() => [...new Set(['GM', 'CT', 'Pcs', 'Kg', ...data.bills.flatMap((b) => b.lines.map((l) => l.unit))].filter(Boolean))], [data.bills]);
  const hsns = useMemo(() => [...new Set([...goodsFor(kind).map((g) => g.hsn), ...data.bills.flatMap((b) => b.lines.map((l) => l.hsn))].filter(Boolean))], [data.bills, kind]);
  const autoName = billFileName(draft.invoiceNo || '?', shortFor(draft.buyer.name, draft.partyId, data.parties), W.fileTag);
  const used = data.bills.find((b) => b.fy === financialYear(draft.date) && String(b.invoiceNo) === draft.invoiceNo.trim() && b.id !== draft.id);

  return (
    <div className={live ? 'bills-split' : 'bills-split no-pdf'} ref={splitRef}>
    <div className="bills-form">
      {draft.id && <div className="bills-editing">Editing {W.numberLabel} {saved?.invoiceNo} · <button type="button" className="bills-link" onClick={onNew}>Start a new {W.one} instead</button></div>}

      {wide && !pdfOn && <button type="button" className="btn-ghost bills-pdf-toggle" onClick={() => togglePdf(true)}>Show PDF preview</button>}
      <Stepper draft={draft} total={t.total} used={!!used} saved={!!saved && !dirty} go={(step) => set({ step }, false)} />

      {draft.step === 1 && <>
      <section className="card bills-card">
        <h2>Customer</h2>
        {draft.preselected && <p className="bills-muted"><strong>{draft.buyer.name}</strong> is already selected. For someone else, search below or <button type="button" className="bills-link" onClick={clearCustomer}>clear the customer</button>.</p>}
        <div className="bills-picker">
          <input
            type="search" placeholder={`Search ${data.parties.length} saved customers by name, GSTIN or city`}
            value={query} onChange={(e) => { setQuery(e.target.value); setPicking(true); }}
            onFocus={() => setPicking(true)} onBlur={() => setTimeout(() => setPicking(false), 150)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return;
              e.preventDefault();
              if (matches[0]) pickParty(matches[0]); else if (contactMatches[0]) startNew(contactMatches[0]); else startNew();
            }}
          />
          {picking && (
            <ul className="bills-picker-list" role="listbox">
              {matches.length ? matches.map((p) => (
                <li key={p.id} role="option" aria-selected={p.id === draft.partyId} onMouseDown={(e) => { e.preventDefault(); pickParty(p); }}>
                  <strong>{p.name}</strong>
                  <span>{p.gstin || 'Unregistered'} · {p.address.split('\n').slice(-1)[0] || '—'}{p.phone ? ` · ${p.phone}` : ''}{p.billCount ? ` · ${p.billCount} ${p.billCount > 1 ? W.many : W.one}` : ''}</span>
                </li>
              )) : !contactMatches.length && <li className="bills-muted">No saved customer matches “{query.trim()}”.</li>}
              {contactMatches.length > 0 && <li className="bills-picker-head" aria-hidden="true">From your customer list · not added here yet</li>}
              {contactMatches.map((c) => (
                <li key={`c${c.customerId}`} role="option" aria-selected={false} onMouseDown={(e) => { e.preventDefault(); startNew(c); }}>
                  <strong>{c.name}</strong>
                  <span>{[c.person, c.phone, c.address.split('\n').slice(-1)[0]].filter(Boolean).join(' · ')} · add GSTIN</span>
                </li>
              ))}
              <li role="option" aria-selected={false} className="bills-picker-new" onMouseDown={(e) => { e.preventDefault(); startNew(); }}>
                <strong>+ Create new customer{query.trim() ? ` “${query.trim()}”` : ''}</strong>
              </li>
            </ul>
          )}
        </div>
        <div className="bills-grid">
          <label className="span2">Name<input value={draft.buyer.name} onChange={(e) => setBuyer({ name: e.target.value })} placeholder="Customer or firm name" /></label>
          <label className="span2">Address <small>one line per line on the {W.one}</small><textarea rows={3} value={draft.buyer.address} onChange={(e) => setBuyer({ address: e.target.value })} /></label>
          <label>GSTIN <small>blank = unregistered</small><input value={draft.buyer.gstin} onChange={(e) => setBuyer({ gstin: e.target.value.toUpperCase() })} placeholder="15 characters, e.g. 08…" /></label>
          <label>E-mail<input value={draft.buyer.email} onChange={(e) => setBuyer({ email: e.target.value })} /></label>
        </div>
        {draft.partyId
          ? <p className="bills-muted">Saved customer. Changes here also update their saved details when you save the {W.one}. <button type="button" className="bills-link" onClick={() => set({ partyId: null }, false)}>Save as a different customer</button></p>
          : draft.buyer.name.trim() && <p className="bills-muted">New customer: saved with this {W.one}.</p>}
      </section>
      <StepNav step={1} go={(step) => set({ step }, false)} canNext={!!draft.buyer.name.trim()} hint="Choose or type the customer" />
      </>}

      {draft.step === 2 && <>
      <section className="card bills-card">
        <h2>{W.One}</h2>
        <div className="bills-grid">
          <label>{W.numberLabel}
            <input inputMode="numeric" value={draft.invoiceNo} onChange={(e) => { const no = e.target.value.replace(/\D/g, ''); set({ invoiceNo: no, numberTouched: true, fileName: renumberFileName(draft.fileName, no) }, false); }} />
            {used && <small className="bills-warn">No. {draft.invoiceNo} is already used ({used.buyer.name})</small>}
          </label>
          <label>Date
            <input type="date" value={draft.date} onChange={(e) => {
              const date = e.target.value;
              const no = String(nextNumber(data.bills, date || today()));
              set({ date, ...(draft.numberTouched || draft.id ? {} : { invoiceNo: no, fileName: renumberFileName(draft.fileName, no) }) }, false);
            }} />
          </label>
          <label className="span2">PDF file name <small>.pdf is added; the customer part is remembered for next time</small>
            <input value={draft.fileName || autoName} onChange={(e) => set({ fileName: e.target.value }, false)}
              onBlur={() => { if (!cleanFileName(draft.fileName) || cleanFileName(draft.fileName) === autoName) set({ fileName: '' }, false); }} />
          </label>
          <label>GST
            <select value={draft.taxKind} onChange={(e) => set({ taxKind: e.target.value as TaxKind })}>
              <option value="igst">IGST (outside Rajasthan)</option>
              <option value="cgst_sgst">CGST + SGST (Rajasthan)</option>
            </select>
          </label>
          <label>GST rate %
            <input inputMode="decimal" value={draft.taxRate} onChange={(e) => set({ taxRate: e.target.value })} list="bills-rates" />
            <datalist id="bills-rates"><option value="0.25" /><option value="3" /></datalist>
          </label>
        </div>
      </section>

      <section className="card bills-card">
        <button type="button" className="bills-link" onClick={() => setShowRefs((v) => !v)} aria-expanded={showRefs}>
          {showRefs ? '−' : '+'} Other details (delivery note, payment terms, order no., dispatch…){Object.keys(draft.refs).length ? ` · ${Object.keys(draft.refs).length} filled` : ''}
        </button>
        {showRefs && (
          <div className="bills-grid" style={{ marginTop: 10 }}>
            {REF_FIELDS.map((f) => (
              <label key={f.key}>{f.key === 'buyerOrderDate' ? "Buyer's order dated" : f.label}
                <input value={draft.refs[f.key] || ''} onChange={(e) => set({ refs: { ...draft.refs, [f.key]: e.target.value } }, false)} />
              </label>
            ))}
          </div>
        )}
      </section>
      <StepNav step={2} go={(step) => set({ step }, false)} canNext={!!draft.invoiceNo && !!draft.date && !used} hint={used ? `That ${W.numberWord} is already used` : `Type the ${W.numberWord} and date`} />
      </>}

      {draft.step === 3 && <>
      <section className="card bills-card bills-fit">
        <h2>{W.One} amount</h2>
        <div className="bills-grid">
          <label className="span2">Amount ₹
            <input inputMode="decimal" className="bills-big" placeholder="e.g. 250000" value={draft.target} onChange={(e) => set({ target: e.target.value.replace(/[^\d.]/g, '') })} />
          </label>
          <label>This amount is
            <select value={draft.basis} onChange={(e) => set({ basis: e.target.value as Draft['basis'] })}>
              <option value="total">Final total (with GST)</option>
              <option value="taxable">Taxable value (before GST)</option>
            </select>
          </label>
          <label>Work out the
            <select value={draft.adjust} onChange={(e) => set({ adjust: e.target.value as Draft['adjust'] })}>
              <option value="qty">Quantity (keep the rate)</option>
              <option value="rate">Rate (keep the quantity)</option>
            </select>
          </label>
        </div>
        {draft.note && <p className="bills-warn">{draft.note}</p>}
        {!draft.target && <p className="bills-muted">Leave blank to type the quantity and rate yourself.</p>}
      </section>

      <section className="card bills-card">
        <h2>Goods</h2>
        {draft.filledFrom && <p className="bills-muted bills-filled">Filled from their last {W.one} ({draft.filledFrom}). Change anything as needed.</p>}
        {draft.lines.map((l, i) => (
          <div className="bills-line" key={i}>
            <div className="bills-desc">
              <div className="bills-desc-head">
                <label htmlFor={`bills-desc-${i}`}>Description</label>
                <div className="bills-goods" role="group" aria-label={`Goods on line ${i + 1}`}>
                  {goods.map((g) => {
                    const on = goodsOf(l.description, goods) === g;
                    return <button type="button" key={g.key} className={on ? 'on' : ''} aria-pressed={on} onClick={() => { if (!on) setDescription(i, g.description); }}>{g.label} <small>{g.hsn}</small></button>;
                  })}
                </div>
              </div>
              <input id={`bills-desc-${i}`} list="bills-descs" value={l.description} onChange={(e) => setDescription(i, e.target.value)} />
            </div>
            <label>HSN/SAC<input list="bills-hsns" inputMode="numeric" value={l.hsn} onChange={(e) => setLine(i, { hsn: e.target.value }, false)} /></label>
            <label>Quantity
              <input inputMode="decimal" value={l.qty} className={i === 0 && draft.target && draft.adjust === 'qty' ? 'bills-auto' : ''}
                onChange={(e) => setDraft((d) => ({ ...d, target: i === 0 && d.adjust === 'qty' ? '' : d.target, note: '', lines: d.lines.map((x, k) => (k === i ? { ...x, qty: e.target.value } : x)) }))} />
            </label>
            <label>Rate
              <input inputMode="decimal" value={l.rate} className={i === 0 && draft.target && draft.adjust === 'rate' ? 'bills-auto' : ''}
                onChange={(e) => {
                  const v = e.target.value;
                  if (i === 0 && draft.adjust === 'rate') setDraft((d) => ({ ...d, target: '', note: '', lines: d.lines.map((x, k) => (k === i ? { ...x, rate: v } : x)) }));
                  else setLine(i, { rate: v });
                }} />
            </label>
            <label>Per<input list="bills-units" value={l.unit} onChange={(e) => setLine(i, { unit: e.target.value })} /></label>
            <label>Disc %<input inputMode="decimal" value={l.disc} onChange={(e) => setLine(i, { disc: e.target.value })} /></label>
            <div className="bills-line-amt"><span>Amount</span><strong>{money(t.lineAmounts[i] || 0)}</strong></div>
            {draft.lines.length > 1 && <button type="button" className="bills-x" aria-label={`Remove line ${i + 1}`} onClick={() => setDraft((d) => fit({ ...d, lines: d.lines.filter((_, k) => k !== i) }))}>×</button>}
          </div>
        ))}
        {draft.lines.length < 8 && <button type="button" className="btn-ghost" onClick={() => setDraft((d) => ({ ...d, lines: [...d.lines, { ...d.lines[d.lines.length - 1], qty: '', disc: '' }] }))}>+ Add line</button>}
        {draft.target && draft.lines.length > 1 && <p className="bills-muted">The amount is fitted on line 1; the other lines stay as typed.</p>}
        {isPieceUnit(draft.lines[0]?.unit || '') && <p className="bills-muted">Pieces are counted whole, so the rate may move by a few paise to reach the amount.</p>}
        <datalist id="bills-descs">{descriptions.map((d) => <option key={d} value={d} />)}</datalist>
        <datalist id="bills-units">{units.map((d) => <option key={d} value={d} />)}</datalist>
        <datalist id="bills-hsns">{hsns.map((d) => <option key={d} value={d} />)}</datalist>
      </section>
      <div className="bills-mini">
        <span>Taxable <b>{inr(t.taxable)}</b></span>
        <span>{draft.taxKind === 'igst' ? 'IGST' : 'CGST+SGST'} <b>{inr(t.tax)}</b></span>
        <span>Rounded off <b>{money(t.roundOff)}</b></span>
        <span className="bills-mini-total">Total <b>₹{inr(t.total)}</b></span>
      </div>
      <StepNav step={3} go={(step) => set({ step }, false)} canNext={t.total > 0} hint="Type the amount, or the quantity and rate" />
      </>}

      {draft.step === 4 && <>
      <div className="bills-review card bills-card">
        <div><span>Customer</span><b>{draft.buyer.name || '—'}</b><small>{draft.buyer.gstin || 'Unregistered'}</small><button type="button" className="bills-link" onClick={() => set({ step: 1 }, false)}>Change</button></div>
        <div><span>{W.One}</span><b>No. {draft.invoiceNo || '—'} · {ddmmyyyy(draft.date)}</b><small>{cleanFileName(draft.fileName) || autoName}.pdf</small><button type="button" className="bills-link" onClick={() => set({ step: 2 }, false)}>Change</button></div>
        <div><span>Goods</span><b>{lines.map((l) => `${qtyText(l.qty)} ${l.unit} @ ${rateText(l.rate)}`).join(' + ') || '—'}</b><small>{lines[0]?.description}</small><button type="button" className="bills-link" onClick={() => set({ step: 3 }, false)}>Change</button></div>
      </div>


      <section className="card bills-card bills-sum">
        <dl>
          <div><dt>Taxable value</dt><dd>{inr(t.taxable)}</dd></div>
          {draft.taxKind === 'igst'
            ? <div><dt>IGST {taxRate}%</dt><dd>{inr(t.igst)}</dd></div>
            : <><div><dt>CGST {taxRate / 2}%</dt><dd>{inr(t.cgst)}</dd></div><div><dt>SGST {taxRate / 2}%</dt><dd>{inr(t.sgst)}</dd></div></>}
          <div>
            <dt>Rounded off</dt>
            <dd>
              <input className="bills-ro" inputMode="decimal" placeholder={money(t.roundOff)} value={draft.roundOff} aria-label="Rounded off (blank = automatic)"
                onChange={(e) => setDraft((d) => ({ ...d, roundOff: e.target.value.replace(/[^\d.-]/g, '') }))} />
            </dd>
          </div>
          <div className="bills-total"><dt>Total · {qtyText(t.totalQty)} {draft.lines[0]?.unit}</dt><dd>₹{inr(t.total)}</dd></div>
        </dl>
        <p className="bills-muted">{amountInWords(t.total)}</p>
        {Math.abs(t.total - Math.round(t.total)) > 0.001 && <p className="bills-warn">The total has paise: clear Rounded off to make it whole rupees.</p>}
        {draft.target && draft.basis === 'total' && t.total !== Math.round(num(draft.target)) && <p className="bills-warn">The total is not the amount typed: check the rounded off.</p>}
        {error && <p className="bills-error" role="alert">{error}</p>}
        <div className="bills-actions">
          <button type="button" className="btn" disabled={!!busy || !!used} onClick={() => save(true)}>{busy === 'save' ? 'Saving…' : draft.id ? 'Save changes & PDF' : `Save ${W.one} & PDF`}</button>
          <button type="button" className="btn-ghost" disabled={!!busy || !!used} onClick={() => save(false)}>Save only</button>
          <button type="button" className="btn-ghost" disabled={!!busy} onClick={previewDraft}>{busy === 'pdf' ? 'Making PDF…' : dirty ? 'Preview PDF' : 'PDF'}</button>
          {draft.id && <button type="button" className="btn-ghost" onClick={onNew}>New {W.one}</button>}
        </div>
      </section>
      <StepNav step={4} go={(step) => set({ step }, false)} canNext={false} hint="" />
      </>}
    </div>
    {live && <LivePdf bill={draftBill()} onHide={() => togglePdf(false)} />}
    {adding && (
      <NewCustomerDialog
        initial={adding} parties={data.parties} onClose={() => setAdding(null)}
        onDone={(p, isNew) => { if (isNew) onParty(p); setAdding(null); pickParty(p); if (isNew) notify(`${p.name} added to your saved customers.`, 'ok'); }}
      />
    )}
    </div>
  );
}

/** Step 2's title depends on the paper (Invoice & date / Challan & date). */
const stepTitle = (n: Step, W: { stepTitle: string }) => (n === 2 ? W.stepTitle : STEPS[n - 1].title);
const STEPS: { n: Step; title: string }[] = [
  { n: 1, title: 'Customer' }, { n: 2, title: '' }, { n: 3, title: 'Amount & goods' }, { n: 4, title: 'Check & save' }
];

/** The four milestones across the top: each shows what's filled in and opens on click. */
function Stepper({ draft, total, used, saved, go }: { draft: Draft; total: number; used: boolean; saved: boolean; go: (s: Step) => void }) {
  const { W } = useDoc();
  const done: Record<Step, boolean> = {
    1: !!draft.buyer.name.trim(),
    2: !!draft.invoiceNo && !!draft.date && !used,
    3: total > 0,
    4: saved
  };
  const summary: Record<Step, string> = {
    1: draft.buyer.name.trim() || 'Choose',
    2: draft.invoiceNo ? `No. ${draft.invoiceNo} · ${ddmmyyyy(draft.date)}` : 'Number & date',
    3: total > 0 ? `₹${inr(total)}` : 'Type amount',
    4: saved ? 'Saved' : 'Not saved yet'
  };
  return (
    <ol className="bills-steps">
      {STEPS.map(({ n }) => (
        <li key={n}>
          <button type="button" className={`${draft.step === n ? 'on' : ''} ${done[n] ? 'done' : ''}`} aria-current={draft.step === n ? 'step' : undefined} onClick={() => go(n)}>
            <i>{done[n] && draft.step !== n ? '✓' : n}</i>
            <span><b>{stepTitle(n, W)}</b><small>{summary[n]}</small></span>
          </button>
        </li>
      ))}
    </ol>
  );
}

function StepNav({ step, go, canNext, hint }: { step: Step; go: (s: Step) => void; canNext: boolean; hint: string }) {
  const { W } = useDoc();
  return (
    <div className="bills-stepnav">
      {step > 1 ? <button type="button" className="btn-ghost" onClick={() => go((step - 1) as Step)}>← Back</button> : <span />}
      {step < 4 && (
        <span className="bills-stepnav-next">
          {!canNext && hint && <small className="bills-muted">{hint}</small>}
          <button type="button" className="btn" disabled={!canNext} onClick={() => go((step + 1) as Step)}>Next: {stepTitle((step + 1) as Step, W)} →</button>
        </span>
      )}
    </div>
  );
}

/** On a laptop, makes the form + PDF exactly fill the screen below the page title, so no step needs the page scrolled. */
function useFitToScreen(on: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!on) { el.style.height = ''; return; }
    const fitIt = () => {
      const top = el.getBoundingClientRect().top + window.scrollY;
      el.style.height = `${Math.max(520, window.innerHeight - top - 12)}px`;
    };
    fitIt();
    window.addEventListener('resize', fitIt);
    return () => window.removeEventListener('resize', fitIt);
  }, [on]);
  return ref;
}

/** True on a laptop-wide screen, where the PDF sits beside the form. */
function useWide() {
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1180px)');
    const on = () => setWide(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return wide;
}

/** The bill's PDF, remade a moment after each change, beside the form. */
function LivePdf({ bill, onHide }: { bill: Bill; onHide: () => void }) {
  const { kind, W } = useDoc();
  const key = JSON.stringify(bill);
  const [url, setUrl] = useState('');
  const [state, setState] = useState<'making' | 'ready' | 'error'>('making');
  const last = useRef('');
  useEffect(() => {
    let stale = false;
    setState('making');
    const timer = setTimeout(async () => {
      try {
        const [{ pdf }, mod] = await Promise.all([import('@react-pdf/renderer'), import('@/lib/pdf/GstInvoiceDocument')]);
        const blob = await pdf(React.createElement(mod.default, { bill: JSON.parse(key), kind }) as any).toBlob();
        if (stale) return;
        const next = URL.createObjectURL(blob);
        const old = last.current;
        last.current = next;
        setUrl(next);
        setState('ready');
        if (old) setTimeout(() => URL.revokeObjectURL(old), 5000);
      } catch {
        if (!stale) setState('error');
      }
    }, 500);
    return () => { stale = true; clearTimeout(timer); };
  }, [key, kind]);
  useEffect(() => () => { if (last.current) URL.revokeObjectURL(last.current); }, []);
  return (
    <aside className="bills-live" aria-label="PDF preview">
      <div className="bills-live-head">
        <strong>PDF preview</strong>
        <span className="bills-muted">{state === 'making' ? 'Updating…' : state === 'error' ? 'Could not make the PDF' : 'Up to date'}</span>
        <button type="button" className="bills-link bills-live-hide" onClick={onHide}>Hide</button>
      </div>
      {url ? <iframe key={url} src={`${url}#toolbar=0&navpanes=0&view=FitH`} title={`${W.One} PDF preview`} /> : <div className="bills-live-empty">Making the PDF…</div>}
    </aside>
  );
}

/* ---------------------------------------------------------------- Bills list */

function BillList({ bills, busy, onPdf, onEdit, onCopy, onChange, onDelete }: {
  bills: Bill[]; busy: string; onPdf: (b: Bill) => void; onEdit: (b: Bill) => void; onCopy: (b: Bill) => void;
  onChange: (b: Bill) => void; onDelete: (id: number) => void;
}) {
  const { kind, W } = useDoc();
  const years = [...new Set(bills.map((b) => b.fy))].sort().reverse();
  const [fy, setFy] = useState(years[0] || '');
  const [q, setQ] = useState('');
  const shown = bills.filter((b) => (!fy || b.fy === fy) && (!q.trim() || `${b.invoiceNo} ${b.buyer.name} ${b.buyer.gstin} ${b.buyer.address}`.toLowerCase().includes(q.trim().toLowerCase())));
  const sum = shown.filter((b) => !b.cancelled).reduce((a, b) => a + b.total, 0);

  async function cancel(b: Bill) {
    if (!b.cancelled && !(await confirmAction(`Mark ${W.numberLabel} ${b.invoiceNo} as cancelled? It stays in the list and its PDF says CANCELLED.`, { label: 'Mark cancelled', danger: true }))) return;
    const res = await cancelBillAction(b.id, !b.cancelled, kind);
    if (!res.ok) return notify(res.error);
    onChange({ ...b, cancelled: !b.cancelled });
  }
  async function remove(b: Bill) {
    if (!(await confirmAction(`Delete ${W.numberLabel} ${b.invoiceNo} (${b.buyer.name}, ₹${inr(b.total)}) for good? This can't be undone. To keep a record, mark it cancelled instead.`, { label: 'Delete for good', danger: true }))) return;
    const res = await deleteBillAction(b.id, kind);
    if (!res.ok) return notify(res.error);
    onDelete(b.id);
  }

  return (
    <section className="card bills-card">
      <div className="bills-toolbar">
        <input type="search" placeholder="Search number, customer, GSTIN, city" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={fy} onChange={(e) => setFy(e.target.value)} aria-label="Financial year">
          <option value="">All years</option>
          {years.map((y) => <option key={y} value={y}>FY {y}</option>)}
        </select>
        <span className="bills-muted">{shown.length} {shown.length === 1 ? W.one : W.many} · ₹{inr(sum)}</span>
      </div>
      {!bills.length && <p className="bills-muted">No {W.many} yet. Make one in New {W.one}, or bring in your {W.book} under Details &amp; import.</p>}
      <div className="bills-rows">
        {shown.slice(0, 300).map((b) => (
          <div key={b.id} className={`bills-row ${b.cancelled ? 'is-cancelled' : ''}`}>
            <div className="bills-row-no">{b.invoiceNo}</div>
            <div className="bills-row-main">
              <strong>{b.buyer.name}</strong>
              <span>{ddmmyyyy(b.date)} · {b.lines.map((l) => `${qtyText(l.qty)} ${l.unit} @ ${rateText(l.rate)}`).join(', ')} · {b.taxKind === 'igst' ? 'IGST' : 'CGST+SGST'} {b.taxRate}%{b.cancelled ? ' · CANCELLED' : ''}</span>
            </div>
            <div className="bills-row-amt">₹{inr(b.total)}</div>
            <div className="bills-row-actions">
              <button type="button" className="btn-ghost" disabled={!!busy} onClick={() => onPdf(b)}>PDF</button>
              <button type="button" className="btn-ghost" onClick={() => onEdit(b)}>Edit</button>
              <button type="button" className="btn-ghost" title={`New ${W.one} for the same customer and goods`} onClick={() => onCopy(b)}>Again</button>
              <button type="button" className="btn-ghost" onClick={() => cancel(b)}>{b.cancelled ? 'Restore' : 'Cancel'}</button>
              <button type="button" className="btn-ghost bills-danger" onClick={() => remove(b)}>Delete</button>
            </div>
          </div>
        ))}
      </div>
      {shown.length > 300 && <p className="bills-muted">Showing the newest 300. Search to find older {W.many}.</p>}
    </section>
  );
}

/* ---------------------------------------------------------------- Customers */

function PartyList({ parties, onBill, onSaved, onDelete }: {
  parties: Party[]; onBill: (p: Party) => void; onSaved: (p: Party) => void; onDelete: (id: number) => void;
}) {
  const { kind, W } = useDoc();
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<Party | null>(null);
  const shown = parties.filter((p) => !q.trim() || `${p.name} ${p.gstin} ${p.address}`.toLowerCase().includes(q.trim().toLowerCase()));

  async function remove(p: Party) {
    if (!(await confirmAction(`Delete customer ${p.name}? Their ${p.billCount || 0} ${W.many} are kept. Saved customers are shared, so they also go from ${DOC[kind === 'bill' ? 'challan' : 'bill'].page}.`, { label: 'Delete', danger: true }))) return;
    const res = await deletePartyAction(p.id);
    if (!res.ok) return notify(res.error);
    onDelete(p.id);
  }

  if (edit) return <PartyEditor party={edit} onClose={() => setEdit(null)} onSaved={(p) => { onSaved(p); setEdit(null); }} />;
  return (
    <section className="card bills-card">
      <div className="bills-toolbar">
        <input type="search" placeholder="Search name, GSTIN, city" value={q} onChange={(e) => setQ(e.target.value)} />
        <button type="button" className="btn" onClick={() => setEdit({ id: 0, name: '', address: '', gstin: '', email: '', defaults: {} })}>+ Add customer</button>
      </div>
      <div className="bills-rows">
        {shown.map((p) => (
          <div key={p.id} className="bills-row">
            <div className="bills-row-main">
              <strong>{p.name}</strong>
              <span>{p.gstin || 'Unregistered'} · {p.address.replace(/\n/g, ', ') || '—'}</span>
              <span>{p.billCount ? `${p.billCount} ${p.billCount > 1 ? W.many : W.one}, last ${ddmmyyyy(p.lastBill || '')}` : `No ${W.many} yet`}{p.defaults.rate ? ` · usually ${p.defaults.description || ''} @ ${p.defaults.rate}/${p.defaults.unit || ''}` : ''}</span>
            </div>
            <div className="bills-row-actions">
              <button type="button" className="btn" onClick={() => onBill(p)}>New {W.one}</button>
              <button type="button" className="btn-ghost" onClick={() => setEdit(p)}>Edit</button>
              <button type="button" className="btn-ghost bills-danger" onClick={() => remove(p)}>Delete</button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

/** Popup for a customer who isn't saved yet: name, address, GSTIN, e-mail. Saves them and puts them on the bill. */
function NewCustomerDialog({ initial, parties, onClose, onDone }: {
  initial: BillBuyer & { from?: string; customerId?: string }; parties: Party[]; onClose: () => void; onDone: (p: Party, isNew: boolean) => void;
}) {
  const { W } = useDoc();
  const ref = useRef<HTMLDialogElement>(null);
  const [b, setB] = useState<BillBuyer>({ name: initial.name, address: initial.address, gstin: initial.gstin, email: initial.email });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => { const d = ref.current; if (d && !d.open) d.showModal(); }, []);
  const gstin = cleanGstin(b.gstin);
  // Same GSTIN, or the same firm name, is the same customer.
  const nameKey = partyKey({ name: b.name, gstin: '' });
  const same = b.name.trim() ? parties.find((p) => (gstin && cleanGstin(p.gstin) === gstin) || partyKey({ name: p.name, gstin: '' }) === nameKey) : undefined;
  const kind = taxKindFor(gstin, b.address);
  async function save() {
    if (!b.name.trim()) return setError('Type the customer or firm name.');
    if (gstin && gstin.length !== 15) return setError('A GSTIN has 15 characters. Leave it blank for an unregistered customer.');
    if (same) return onDone(same, false);
    setSaving(true); setError('');
    const res = await savePartyAction({ id: 0, name: b.name.trim(), address: b.address.trim(), gstin, email: b.email.trim(), defaults: {}, customerId: initial.customerId || null });
    setSaving(false);
    if (!res.ok) return setError(res.error);
    onDone({ ...res.party, billCount: 0, lastBill: null }, true);
  }
  return (
    <dialog ref={ref} className="bills-new-dialog" onCancel={(e) => { e.preventDefault(); onClose(); }} aria-labelledby="bills-new-title">
      <form method="dialog" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <div className="bills-new-head">
          <h2 id="bills-new-title">New customer</h2>
          <button type="button" className="bills-x" aria-label="Close" onClick={onClose}>×</button>
        </div>
        {initial.from && <p className="bills-muted">From your customer list{initial.from ? `: ${initial.from}` : ''}. Add their GSTIN for a registered firm.</p>}
        <div className="bills-grid">
          <label className="span2">Name on the {W.one}<input autoFocus={!initial.name} value={b.name} onChange={(e) => setB({ ...b, name: e.target.value })} placeholder="Customer or firm name" /></label>
          <label className="span2">Address <small>one line per line on the {W.one}</small><textarea rows={3} value={b.address} onChange={(e) => setB({ ...b, address: e.target.value })} /></label>
          <label>GSTIN <small>blank = unregistered</small>
            <input autoFocus={!!initial.name} value={b.gstin} onChange={(e) => setB({ ...b, gstin: e.target.value.toUpperCase() })} placeholder="15 characters, e.g. 08…" />
          </label>
          <label>E-mail<input type="email" value={b.email} onChange={(e) => setB({ ...b, email: e.target.value })} /></label>
        </div>
        <p className="bills-muted">GST: {kind === 'igst' ? 'IGST (outside Rajasthan)' : 'CGST + SGST (Rajasthan)'}{gstin || b.address.trim() ? '' : ', until a GSTIN or address says otherwise'}.</p>
        {same && <p className="bills-warn">{same.name} is already a saved customer: they’ll be used instead of adding a second one.</p>}
        {error && <p className="bills-error" role="alert">{error}</p>}
        <div className="bills-actions">
          <button type="submit" className="btn" disabled={saving}>{saving ? 'Saving…' : same ? 'Use this customer' : `Save & use on this ${W.one}`}</button>
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </dialog>
  );
}

function PartyEditor({ party, onClose, onSaved }: { party: Party; onClose: () => void; onSaved: (p: Party) => void }) {
  const [p, setP] = useState(party);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const d = p.defaults || {};
  const setD = (patch: Partial<Party['defaults']>) => setP((x) => ({ ...x, defaults: { ...x.defaults, ...patch } }));
  async function save() {
    setSaving(true); setError('');
    const res = await savePartyAction(p);
    setSaving(false);
    if (!res.ok) return setError(res.error);
    notify(`${res.party.name} saved.`, 'ok');
    onSaved(res.party);
  }
  return (
    <section className="card bills-card">
      <h2>{party.id ? `Edit ${party.name}` : 'New customer'}</h2>
      <div className="bills-grid">
        <label className="span2">Name<input value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} /></label>
        <label className="span2">Address<textarea rows={3} value={p.address} onChange={(e) => setP({ ...p, address: e.target.value })} /></label>
        <label>GSTIN <small>blank = unregistered</small><input value={p.gstin} onChange={(e) => setP({ ...p, gstin: e.target.value.toUpperCase() })} /></label>
        <label>E-mail<input value={p.email} onChange={(e) => setP({ ...p, email: e.target.value })} /></label>
      </div>
      <h3>Their next GST bill starts with</h3>
      <div className="bills-grid">
        <label className="span2">Description<input value={d.description || ''} onChange={(e) => setD({ description: e.target.value })} /></label>
        <label>HSN/SAC<input value={d.hsn || ''} onChange={(e) => setD({ hsn: e.target.value })} /></label>
        <label>Per<input value={d.unit || ''} onChange={(e) => setD({ unit: e.target.value })} /></label>
        <label>Rate<input inputMode="decimal" value={d.rate ?? ''} onChange={(e) => setD({ rate: e.target.value === '' ? undefined : Number(e.target.value) || 0 })} /></label>
        <label>GST rate %<input inputMode="decimal" value={d.taxRate ?? ''} onChange={(e) => setD({ taxRate: e.target.value === '' ? undefined : Number(e.target.value) || 0 })} /></label>
        <label className="span2">Name in PDF file names <small>e.g. Gold Prince → “283- Gold Prince (GST-E).pdf”</small>
          <input value={d.fileShort || ''} placeholder={shortNameFor(p.name)} onChange={(e) => setD({ fileShort: cleanFileName(e.target.value) || undefined })} /></label>
      </div>
      {error && <p className="bills-error" role="alert">{error}</p>}
      <div className="bills-actions">
        <button type="button" className="btn" disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save customer'}</button>
        <button type="button" className="btn-ghost" onClick={onClose}>Back</button>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- Seller details & Excel import */

function Settings({ seller, onSeller, onReload }: { seller: BillSeller | null; onSeller: (s: BillSeller) => void; onReload: (d: Data) => void }) {
  const { kind, W } = useDoc();
  const [s, setS] = useState<BillSeller>(seller || EMPTY_SELLER);
  const [saving, setSaving] = useState(false);
  const [book, setBook] = useState<{ name: string; bills: ImportedBill[]; seller: BillSeller | null; skipped: string[] } | null>(null);
  const [replaceSeller, setReplaceSeller] = useState(!seller || kind === 'challan');
  const [status, setStatus] = useState('');

  async function save() {
    setSaving(true);
    const res = await saveSellerAction(s, kind);
    setSaving(false);
    if (!res.ok) return notify(res.error);
    onSeller(res.seller);
    notify('Your details are saved.', 'ok');
  }
  async function read(file: File) {
    setStatus('Reading the workbook…'); setBook(null);
    try {
      const ExcelJS = (await import('exceljs')).default;
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(await file.arrayBuffer());
      const parsed = parseBillBook(wb.worksheets as unknown as SheetLike[], kind);
      setBook({ name: file.name, ...parsed });
      setStatus('');
    } catch (e) {
      setStatus(`Could not read that file: ${(e as Error).message}`);
    }
  }
  async function runImport() {
    if (!book?.bills.length) return;
    setStatus('Importing…');
    const res = await importBookAction(book.bills, book.seller, replaceSeller, kind);
    if (!res.ok) { setStatus(res.error); return; }
    const fresh = await reloadAction(kind);
    if (fresh.ok) { onReload(fresh); if (fresh.seller) setS(fresh.seller); }
    setStatus(`Imported ${res.bills} ${W.many} and ${res.newParties} new customers.${res.skipped.length ? ` Skipped ${res.skipped.length} already made here: No. ${res.skipped.join(', ')}.` : ''}`);
    setBook(null);
  }

  const parties = book ? new Set(book.bills.map((b) => `${b.buyer.gstin || b.buyer.name.toUpperCase()}`)).size : 0;
  return (
    <>
      <section className="card bills-card">
        <h2>Bring in the {W.book}</h2>
        <p className="bills-muted">Choose the workbook with one sheet per {W.one} (like “{W.bookExample}”). Every {W.one} and customer is read in this browser first; nothing is saved until you press Import. Importing the same book again updates those {W.many}; {W.many} made on this page are never overwritten.</p>
        <input type="file" accept=".xlsx" onChange={(e) => { const f = e.target.files?.[0]; if (f) read(f); }} />
        {book && (
          <div className="bills-import">
            <p><strong>{book.name}</strong>: {book.bills.length} {W.many}{book.bills.length ? ` (No. ${Math.min(...book.bills.map((b) => b.invoiceNo))}–${Math.max(...book.bills.map((b) => b.invoiceNo))}), about ${parties} customers` : ''}{book.skipped.length ? `; ${book.skipped.length} sheets aren't {W.many} (${book.skipped.slice(0, 5).join(', ')})` : ''}.</p>
            {book.seller && (
              <label className="bills-check"><input type="checkbox" checked={replaceSeller} onChange={(e) => setReplaceSeller(e.target.checked)} /> Also use the book’s seller, bank and footer lines as my details below</label>
            )}
            {kind === 'challan' && book.bills.length > 0 && <p className="bills-muted">Check the dates: {book.bills.map((b) => `No. ${b.invoiceNo} is ${ddmmyyyy(b.date)}`).slice(0, 12).join(', ')}. A wrong one can be changed with Edit after importing.</p>}
            {book.bills.length > 0 && <button type="button" className="btn" onClick={runImport}>Import {book.bills.length} {W.many}</button>}
          </div>
        )}
        {status && <p className="bills-muted" role="status">{status}</p>}
      </section>

      <section className="card bills-card">
        <h2>Your details on the {W.one}</h2>
        <p className="bills-muted">Printed on every new {W.one}. {W.Many} already made keep the details they were made with.</p>
        <div className="bills-grid">
          <label className="span2">Business name<input value={s.name} onChange={(e) => setS({ ...s, name: e.target.value })} /></label>
          <label className="span2">Lines under the name <small>address, GSTIN, e-mail, MSME</small><textarea rows={5} value={s.headerLines} onChange={(e) => setS({ ...s, headerLines: e.target.value })} /></label>
          <label className="span2">Bank details <small>one per line</small><textarea rows={5} value={s.bankLines} onChange={(e) => setS({ ...s, bankLines: e.target.value })} /></label>
          <label className="span2">Signature line<input value={s.signFor} onChange={(e) => setS({ ...s, signFor: e.target.value })} /></label>
          <label className="span2">Declaration<textarea rows={2} value={s.declaration} onChange={(e) => setS({ ...s, declaration: e.target.value })} /></label>
          <label className="span2">Footer lines<textarea rows={2} value={s.footerLines} onChange={(e) => setS({ ...s, footerLines: e.target.value })} /></label>
        </div>
        <div className="bills-actions"><button type="button" className="btn" disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save my details'}</button></div>
      </section>
    </>
  );
}

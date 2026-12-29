import 'server-only';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { fetchAllRows } from '@/lib/fetch-all-rows';
import { billTotals, fileShortOf, financialYear, type BillLine, type TaxKind } from './calc';
import { challanSellerFrom, DOC, type DocKind } from './doc';
import { partyKey } from './excel';
import { EMPTY_SELLER, type Bill, type BillContact, type BillSeller, type ImportedBill, type Party, type PartyDefaults } from './types';
import { cleanBuyer, cleanDefaults, cleanLine, cleanRefs, cleanSeller, defaultsFrom, type CleanBill } from './validate';

// Database side of Admin > GST bills and Admin > Delivery challans. Service-role
// only: the tables are closed to the public (migrations 20261218100000_gst_bills.sql,
// 20261229100000_gst_challans.sql). Both share the customers; `kind` picks the table.

type BillRow = {
  id: number; fy: string; invoice_no: number; bill_date: string; party_id: number | null;
  buyer: Bill['buyer']; lines: BillLine[]; tax_kind: TaxKind; tax_rate: number | string;
  round_off: number | string; total: number | string; refs: Bill['refs']; seller: Partial<BillSeller>;
  source: 'app' | 'excel'; cancelled: boolean; file_name: string;
};
type PartyRow = { id: number; name: string; address: string; gstin: string; email: string; defaults: PartyDefaults; customer_id?: number | string | null };
const PARTY_COLS = 'id, name, address, gstin, email, defaults, customer_id';

/** Every row (past Supabase's 1000-row page), or throws. */
async function rows<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const { data, error } = await fetchAllRows<T>(page);
  if (error) throw new Error(error.message);
  return data || [];
}

const BILL_COLS = 'id, fy, invoice_no, bill_date, party_id, buyer, lines, tax_kind, tax_rate, round_off, total, refs, seller, source, cancelled, file_name';

export function billFromRow(r: BillRow): Bill {
  return {
    id: r.id, fy: r.fy, invoiceNo: r.invoice_no, date: r.bill_date, partyId: r.party_id,
    buyer: cleanBuyer(r.buyer), lines: (r.lines || []).map(cleanLine),
    taxKind: r.tax_kind, taxRate: Number(r.tax_rate), roundOff: Number(r.round_off), total: Number(r.total),
    refs: r.refs || {}, fileName: r.file_name || '', seller: { ...EMPTY_SELLER, ...(r.seller || {}) }, source: r.source, cancelled: r.cancelled
  };
}

const partyFromRow = (r: PartyRow): Party => ({ id: r.id, name: r.name, address: r.address, gstin: r.gstin, email: r.email, defaults: r.defaults || {}, customerId: r.customer_id == null ? null : String(r.customer_id) });

export async function loadSeller(kind: DocKind = 'bill'): Promise<BillSeller | null> {
  const { data, error } = await supabaseAdmin.from('gst_bill_settings').select('value').eq('key', DOC[kind].settingsKey).maybeSingle();
  if (error) throw new Error(error.message);
  if (data) return { ...EMPTY_SELLER, ...(data.value as Partial<BillSeller>) };
  return kind === 'challan' ? challanSellerFrom(await loadSeller('bill')) : null;
}

export async function saveSeller(s: BillSeller, kind: DocKind = 'bill') {
  const { error } = await supabaseAdmin.from('gst_bill_settings').upsert({ key: DOC[kind].settingsKey, value: cleanSeller(s), updated_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
}

/** Everything the page needs: bills newest first, customers by name with their bill counts. */
export async function loadAll(kind: DocKind = 'bill'): Promise<{ bills: Bill[]; parties: Party[]; contacts: BillContact[]; seller: BillSeller | null; missingTables: boolean }> {
  const probe = await supabaseAdmin.from(DOC[kind].table).select('id', { head: true, count: 'exact' });
  if (probe.error) {
    // Before the migration runs the page still opens and says so.
    if (/gst_bills|gst_challans|relation|schema cache/i.test(probe.error.message)) return { bills: [], parties: [], contacts: [], seller: null, missingTables: true };
    throw new Error(probe.error.message);
  }
  const [billRows, partyRows, seller, contacts] = await Promise.all([
    rows<BillRow>((from, to) => supabaseAdmin.from(DOC[kind].table).select(BILL_COLS).order('bill_date', { ascending: false }).order('invoice_no', { ascending: false }).range(from, to)),
    rows<PartyRow>((from, to) => supabaseAdmin.from('gst_bill_parties').select(PARTY_COLS).order('name').range(from, to)),
    loadSeller(kind),
    loadContacts()
  ]);
  const bills = billRows.map(billFromRow);
  const stats = new Map<number, { n: number; last: string }>();
  for (const b of bills) {
    if (b.partyId == null) continue;
    const s = stats.get(b.partyId) || { n: 0, last: '' };
    s.n++;
    if (b.date > s.last) s.last = b.date;
    stats.set(b.partyId, s);
  }
  const phones = new Map(contacts.map((c) => [c.customerId, c.phone]));
  const parties = partyRows.map((r) => {
    const p = partyFromRow(r);
    return { ...p, phone: (p.customerId && phones.get(p.customerId)) || '', billCount: stats.get(r.id)?.n || 0, lastBill: stats.get(r.id)?.last || null };
  });
  return { bills, parties, contacts, seller, missingTables: false };
}

type CustomerRow = { id: string | number; name: string | null; company: string | null; address: string | null; place: string | null; email: string | null; phone: string | null };

/** Admin > Customers (not deleted), shaped for the bill's customer search. Firm name first: bills are made out to the firm. */
async function loadContacts(): Promise<BillContact[]> {
  const list = await rows<CustomerRow>((from, to) => supabaseAdmin.from('customers').select('id, name, company, address, place, email, phone').is('deleted_at', null).order('id').range(from, to));
  return list.map((c) => {
    const company = (c.company || '').trim();
    const person = (c.name || '').trim();
    const address = (c.address || '').trim();
    const place = (c.place || '').trim();
    return {
      customerId: String(c.id),
      name: company || person,
      person: company && person && person.toLowerCase() !== company.toLowerCase() ? person : '',
      address: place && !address.toLowerCase().includes(place.toLowerCase()) ? [address, place].filter(Boolean).join('\n') : address,
      email: (c.email || '').trim(),
      phone: (c.phone || '').trim()
    };
  }).filter((c) => c.name);
}

/** Finds the customer for a bill (by id, else GSTIN / name), creating or updating it. */
async function upsertPartyFor(b: Pick<CleanBill, 'partyId' | 'buyer' | 'lines' | 'taxKind' | 'taxRate' | 'fileName'>, kind: DocKind): Promise<Party> {
  let id = b.partyId ?? null;
  let before: PartyDefaults = {};
  if (id == null) {
    const all = await rows<PartyRow>((from, to) => supabaseAdmin.from('gst_bill_parties').select(PARTY_COLS).range(from, to));
    const found = all.find((p) => partyKey(p) === partyKey(b.buyer));
    id = found?.id ?? null;
    before = found?.defaults || {};
  } else {
    const cur = await supabaseAdmin.from('gst_bill_parties').select('defaults').eq('id', id).maybeSingle();
    if (cur.error) throw new Error(cur.error.message);
    if (!cur.data) id = null;
    else before = (cur.data.defaults as PartyDefaults) || {};
  }
  // A challan doesn't change what a known customer's next GST bill starts from, only their file name.
  const known = kind === 'challan' && id != null;
  const fileShort = fileShortOf(b.fileName || '') || before.fileShort;
  const defaults = known ? { ...before, ...(fileShort ? { fileShort } : {}) } : defaultsFrom(b, before);
  const row = { ...b.buyer, defaults, updated_at: new Date().toISOString() };
  const res = id != null
    ? await supabaseAdmin.from('gst_bill_parties').update(row).eq('id', id).select(PARTY_COLS).single()
    : await supabaseAdmin.from('gst_bill_parties').insert(row).select(PARTY_COLS).single();
  if (res.error) throw new Error(res.error.message);
  return partyFromRow(res.data as PartyRow);
}

export async function saveBill(b: CleanBill, kind: DocKind = 'bill'): Promise<{ bill: Bill; party: Party } | { error: string }> {
  const { table, numberLabel, one } = DOC[kind];
  // The number must be free in its financial year (another bill may have taken it meanwhile).
  const clash = await supabaseAdmin.from(table).select('id').eq('fy', b.fy).eq('invoice_no', b.invoiceNo).maybeSingle();
  if (clash.error) throw new Error(clash.error.message);
  if (clash.data && clash.data.id !== b.id) return { error: `${numberLabel} ${b.invoiceNo} is already used in ${b.fy}. Pick another number.` };

  const party = await upsertPartyFor(b, kind);
  let seller: BillSeller;
  if (b.id) {
    // An edited bill keeps the seller details it was made with.
    const old = await supabaseAdmin.from(table).select('seller').eq('id', b.id).maybeSingle();
    if (old.error) throw new Error(old.error.message);
    if (!old.data) return { error: `This ${one} was deleted. Save it as a new ${one}.` };
    seller = { ...EMPTY_SELLER, ...(old.data.seller as Partial<BillSeller>) };
  } else {
    seller = (await loadSeller(kind)) || EMPTY_SELLER;
  }
  const row = {
    fy: b.fy, invoice_no: b.invoiceNo, bill_date: b.date, party_id: party.id, buyer: b.buyer, lines: b.lines,
    tax_kind: b.taxKind, tax_rate: b.taxRate, round_off: b.totals.roundOff, total: b.totals.total,
    refs: b.refs, file_name: b.fileName || '', seller, updated_at: new Date().toISOString()
  };
  const res = b.id
    ? await supabaseAdmin.from(table).update(row).eq('id', b.id).select(BILL_COLS).single()
    : await supabaseAdmin.from(table).insert({ ...row, source: 'app' }).select(BILL_COLS).single();
  if (res.error) {
    if (/duplicate key/i.test(res.error.message)) return { error: `${numberLabel} ${b.invoiceNo} is already used in ${b.fy}.` };
    throw new Error(res.error.message);
  }
  return { bill: billFromRow(res.data as BillRow), party: { ...party } };
}

/** A new PDF file name for a saved bill (typed when downloading); the customer remembers its name part. */
export async function setFileName(id: number, fileName: string, kind: DocKind = 'bill'): Promise<{ bill: Bill; party: Party | null }> {
  const res = await supabaseAdmin.from(DOC[kind].table).update({ file_name: fileName, updated_at: new Date().toISOString() }).eq('id', id).select(BILL_COLS).single();
  if (res.error) throw new Error(res.error.message);
  const bill = billFromRow(res.data as BillRow);
  const short = fileShortOf(fileName);
  if (!short || bill.partyId == null) return { bill, party: null };
  const cur = await supabaseAdmin.from('gst_bill_parties').select('defaults').eq('id', bill.partyId).maybeSingle();
  if (cur.error) throw new Error(cur.error.message);
  if (!cur.data) return { bill, party: null };
  const p = await supabaseAdmin.from('gst_bill_parties').update({ defaults: { ...((cur.data.defaults as PartyDefaults) || {}), fileShort: short }, updated_at: new Date().toISOString() })
    .eq('id', bill.partyId).select(PARTY_COLS).single();
  if (p.error) throw new Error(p.error.message);
  return { bill, party: partyFromRow(p.data as PartyRow) };
}

export async function setCancelled(id: number, cancelled: boolean, kind: DocKind = 'bill') {
  const { error } = await supabaseAdmin.from(DOC[kind].table).update({ cancelled, updated_at: new Date().toISOString() }).eq('id', id);
  if (error) throw new Error(error.message);
}

export async function deleteBill(id: number, kind: DocKind = 'bill') {
  const { error } = await supabaseAdmin.from(DOC[kind].table).delete().eq('id', id);
  if (error) throw new Error(error.message);
}

export async function saveParty(p: Pick<Party, 'id' | 'name' | 'address' | 'gstin' | 'email' | 'defaults' | 'customerId'>): Promise<Party> {
  // Only ever sets the link; saving without one keeps whatever link is there.
  const link: { customer_id?: number } = Number(p.customerId) > 0 ? { customer_id: Math.trunc(Number(p.customerId)) } : {};
  const row = { ...cleanBuyer(p), ...link, defaults: cleanDefaults(p.defaults), updated_at: new Date().toISOString() };
  if (!row.name) throw new Error('Type the customer name.');
  const res = p.id > 0
    ? await supabaseAdmin.from('gst_bill_parties').update(row).eq('id', p.id).select(PARTY_COLS).single()
    : await supabaseAdmin.from('gst_bill_parties').insert(row).select(PARTY_COLS).single();
  if (res.error) throw new Error(res.error.message);
  return partyFromRow(res.data as PartyRow);
}

export async function deleteParty(id: number) {
  // Their bills stay (party_id becomes null; each bill keeps its own copy of the buyer).
  const { error } = await supabaseAdmin.from('gst_bill_parties').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

/**
 * Brings in the Excel bill book. Adds customers it hasn't seen (matched by
 * GSTIN, else name), adds the bills, and refreshes bills that came from an
 * earlier import. A bill made here in the app is never overwritten: its
 * number is reported back as skipped.
 */
export async function importBook(bills: ImportedBill[], seller: BillSeller | null, replaceSeller: boolean, kind: DocKind = 'bill') {
  const clean = bills.map((b) => ({
    ...b,
    fy: financialYear(b.date),
    buyer: cleanBuyer(b.buyer),
    lines: b.lines.map(cleanLine).filter((l) => l.description),
    refs: cleanRefs(b.refs)
  })).filter((b) => b.buyer.name && b.lines.length && b.invoiceNo > 0 && /^\d{4}-\d{2}-\d{2}$/.test(b.date));

  // Customers: the latest bill's details win.
  const existing = await rows<PartyRow>((from, to) => supabaseAdmin.from('gst_bill_parties').select(PARTY_COLS).range(from, to));
  const byKey = new Map(existing.map((p) => [partyKey(p), p.id]));
  const latest = new Map<string, (typeof clean)[number]>();
  for (const b of [...clean].sort((x, y) => (x.date + String(x.invoiceNo).padStart(6, '0')).localeCompare(y.date + String(y.invoiceNo).padStart(6, '0')))) latest.set(partyKey(b.buyer), b);
  const fresh = [...latest.entries()].filter(([k]) => !byKey.has(k));
  if (fresh.length) {
    const res = await supabaseAdmin.from('gst_bill_parties').insert(fresh.map(([, b]) => ({ ...b.buyer, defaults: defaultsFrom(b) }))).select('id, name, gstin');
    if (res.error) throw new Error(res.error.message);
    for (const p of res.data as { id: number; name: string; gstin: string }[]) byKey.set(partyKey(p), p.id);
  }

  const appMade = await rows<{ fy: string; invoice_no: number }>((from, to) => supabaseAdmin.from(DOC[kind].table).select('fy, invoice_no').eq('source', 'app').range(from, to));
  const taken = new Set(appMade.map((r) => `${r.fy}#${r.invoice_no}`));
  const skipped: number[] = [];
  const upserts = [];
  const keep = (seller && cleanSeller(seller)) || (await loadSeller(kind)) || EMPTY_SELLER;
  for (const b of clean) {
    if (taken.has(`${b.fy}#${b.invoiceNo}`)) { skipped.push(b.invoiceNo); continue; }
    const t = billTotals(b.lines, b.taxRate, b.taxKind, b.roundOff);
    upserts.push({
      fy: b.fy, invoice_no: b.invoiceNo, bill_date: b.date, party_id: byKey.get(partyKey(b.buyer)) ?? null,
      buyer: b.buyer, lines: b.lines, tax_kind: b.taxKind, tax_rate: b.taxRate, round_off: t.roundOff,
      // The book's own total when it has one (a hand-typed round-off is kept as it was).
      total: b.total || t.total, refs: b.refs, seller: keep, source: 'excel' as const, updated_at: new Date().toISOString()
    });
  }
  // Two sheets with the same number in one year: the later sheet wins.
  const unique = [...new Map(upserts.map((r) => [`${r.fy}#${r.invoice_no}`, r])).values()];
  for (let i = 0; i < unique.length; i += 200) {
    const { error } = await supabaseAdmin.from(DOC[kind].table).upsert(unique.slice(i, i + 200), { onConflict: 'fy,invoice_no' });
    if (error) throw new Error(error.message);
  }
  if (seller && (replaceSeller || !(await loadSeller(kind)))) await saveSeller(seller, kind);
  return { bills: unique.length, newParties: fresh.length, skipped };
}

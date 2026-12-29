'use server';

import { isAdminAuthed } from '@/lib/auth';
import { docKind, type DocKind } from '@/lib/gst-bill/doc';
import * as store from '@/lib/gst-bill/store';
import { checkBill, cleanSeller, type BillInput } from '@/lib/gst-bill/validate';
import { cleanFileName } from '@/lib/gst-bill/calc';
import type { Bill, BillSeller, ImportedBill, Party } from '@/lib/gst-bill/types';

// Admin > GST bills and Admin > Delivery challans (`kind` says which). Server Actions rather than new /api routes: the Vercel
// Hobby plan allows 12 functions per deployment and main is near that, and
// actions run inside this page's own function. Every one checks the admin
// login itself; the page being admin-only is not enough.

type Fail = { ok: false; error: string };
export type Result<T> = ({ ok: true; error?: undefined } & T) | (Fail & Partial<T>);

async function guard<R>(run: () => Promise<R | Fail>): Promise<R | Fail> {
  if (!(await isAdminAuthed())) return { ok: false, error: 'Your admin login has expired. Sign in again.' };
  try {
    return await run();
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'Something went wrong.' };
  }
}

const id = (v: unknown) => {
  const n = Math.trunc(Number(v));
  if (!(n > 0)) throw new Error('Unknown bill or customer.');
  return n;
};

export async function saveBillAction(input: BillInput, kind: DocKind = 'bill'): Promise<Result<{ bill: Bill; party: Party }>> {
  return guard(async () => {
    const checked = checkBill(input, docKind(kind));
    if (!checked.ok) return { ok: false, error: checked.error };
    const saved = await store.saveBill(checked.bill, docKind(kind));
    return 'error' in saved ? { ok: false as const, error: saved.error } : { ok: true as const, ...saved };
  });
}

export async function cancelBillAction(billId: number, cancelled: boolean, kind: DocKind = 'bill'): Promise<Result<object>> {
  return guard(async () => { await store.setCancelled(id(billId), !!cancelled, docKind(kind)); return { ok: true as const }; });
}

export async function renameBillFileAction(billId: number, fileName: string, kind: DocKind = 'bill'): Promise<Result<{ bill: Bill; party: Party | null }>> {
  return guard(async () => {
    const name = cleanFileName(fileName);
    if (!name) return { ok: false as const, error: 'Type a file name.' };
    return { ok: true as const, ...(await store.setFileName(id(billId), name, docKind(kind))) };
  });
}

export async function deleteBillAction(billId: number, kind: DocKind = 'bill'): Promise<Result<object>> {
  return guard(async () => { await store.deleteBill(id(billId), docKind(kind)); return { ok: true as const }; });
}

export async function savePartyAction(p: Pick<Party, 'id' | 'name' | 'address' | 'gstin' | 'email' | 'defaults' | 'customerId'>): Promise<Result<{ party: Party }>> {
  return guard(async () => ({ ok: true as const, party: await store.saveParty({ ...p, id: Number(p.id) > 0 ? Math.trunc(Number(p.id)) : 0 }) }));
}

export async function deletePartyAction(partyId: number): Promise<Result<object>> {
  return guard(async () => { await store.deleteParty(id(partyId)); return { ok: true as const }; });
}

export async function saveSellerAction(s: BillSeller, kind: DocKind = 'bill'): Promise<Result<{ seller: BillSeller }>> {
  return guard(async () => {
    const seller = cleanSeller(s);
    if (!seller.name) return { ok: false as const, error: 'Type the business name.' };
    await store.saveSeller(seller, docKind(kind));
    return { ok: true as const, seller };
  });
}

export async function importBookAction(bills: ImportedBill[], seller: BillSeller | null, replaceSeller: boolean, kind: DocKind = 'bill'): Promise<Result<{ bills: number; newParties: number; skipped: number[] }>> {
  return guard(async () => {
    if (!Array.isArray(bills) || bills.length > 5000) return { ok: false as const, error: 'Nothing to import.' };
    return { ok: true as const, ...(await store.importBook(bills, seller ? cleanSeller(seller) : null, !!replaceSeller, docKind(kind))) };
  });
}

/** Fresh copy of everything, after an import. */
export async function reloadAction(kind: DocKind = 'bill'): Promise<Result<Awaited<ReturnType<typeof store.loadAll>>>> {
  return guard(async () => ({ ok: true as const, ...(await store.loadAll(docKind(kind))) }));
}

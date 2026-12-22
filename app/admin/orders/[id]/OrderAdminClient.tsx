'use client';
import OrderPhotosEditor from '@/components/admin/OrderPhotosEditor';
import LineFulfilment from '@/components/admin/LineFulfilment';
import DispatchSummaryDialog, { type DispatchSource } from '@/components/admin/DispatchSummaryDialog';
import { LINE_STATUSES, LINE_STATUS_LABEL, type LineStatus } from '@/lib/line-fulfilment';
import PdfPreviewDialog, { PdfPreviewLink, fetchPdf, saveBlobUrl, type PdfPreviewFile } from '@/components/admin/PdfPreview';
import PdfAudienceDialog from '@/components/admin/PdfAudienceDialog';
import SpecialOrderComposer from '@/components/SpecialOrderComposer';
import PacketWeights from '@/components/admin/PacketWeights';
import type { PacketWeights as PacketWeightsValue } from '@/lib/packet-weights';
import { orderQtyText, type WeightUnit } from '@/lib/quantity-field';
import { ANY_CATEGORY_ID, ANY_CATEGORY_NAME } from '@/lib/cart-storage';
import { adminColorLabel } from '@/lib/color-admin-codes';
import { EARLIEST_ORDER_DATE, todayInIndia } from '@/lib/order-date';
import {specialCategory,specKey,specText,quantityFactor,type OrderSpecs,isRainbowStrip} from '@/lib/order-specs';
import IconSelect from '@/components/IconSelect';
import UsualOptions from '@/components/admin/UsualOptions';
import { lastOrderInCategory, usualCategoryIds, usualInCategory, usualSizeIds, EMPTY_USUAL, type UsualSource } from '@/lib/usual-picks';
import AddOptionDialog from '@/components/admin/AddOptionDialog';
import CustomerNameDisplay from '@/components/admin/CustomerNameDisplay';
import StatusTag from '@/components/admin/StatusTag';

import { useEffect, useMemo, useState } from 'react';
import { TallyPartyBar, TallyPriceHint, useTallyPrices } from '@/components/admin/TallyPriceHints';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { buildWhatsAppUrl } from '@/lib/whatsapp';
import { milestoneLabel, statusChoices, renderStageMessage, orderPageUrl, stageUsesPin, stagesFor, type OrderStage } from '@/lib/order-milestones';
import WhatsAppIcon from '@/components/admin/WhatsAppIcon';
import { confirmAction } from '@/components/admin/AdminDialogs';
import LineFilterBar from '@/components/admin/LineFilterBar';
import LineBulkUpdate from '@/components/admin/LineBulkUpdate';
import LineBulkChange from '@/components/admin/LineBulkChange';
import { applyBulkChange, type BulkChange, type BulkTarget } from '@/lib/bulk-line-change';
import { isFiltered, matchesLineFilter, NO_LINE_FILTER, type LineFilter } from '@/lib/line-filter';
import { PAYMENT_STATUS_OPTIONS, normalizePaymentStatus } from '@/lib/payment-status';

// Shown both as the disabled button's tooltip and as text beside it, so the
// reason is readable on touch devices too -- a title attribute never appears
// without a mouse to hover with.
const INVOICE_BLOCKED_HINT = 'Please enter all the prices to generate the invoice in the order list';

type Item = {
  orderSpecs?: OrderSpecs;
  sentQty?: number;
  needsCheck?: boolean;
  lineStatus?: LineStatus | null;
  /** China orders this line is linked to (read-only). */
  china?: DispatchSource[];
  /** False until the delivery-tracking columns exist in the database. */
  tracked?: boolean;
  note?: string | null;
  id: number;
  categoryId: number;
  categoryName: string;
  shapeId: number | null;
  shapeName: string;
  sizeId: number | null;
  sizeMm: string;
  colorId: number | null;
  colorName: string;
  colorHex: string;
  quantity: number;
  /** "lines" for Semi Precious Beads; null means pieces. */
  qtyUnit?: string | null;
  unitPrice: number | null;
  costPrice: number | null;
  supplierId: number | null;
  requestType: string;
};
type CategoryOption = {
  shapes: { id: number; name: string }[];
  colors: { id: number; name: string; hex: string | null }[];
  sizes: { id: number; shapeId: number; sizeMm: string }[];
};
type NewLine = { orderSpecs?: OrderSpecs; tempId: string; categoryId: number; shapeId: number | ''; sizeId: number | ''; colorId: number | ''; quantity: string };
type HistoryEntry = { id: number; status: string; changed_at: string; message_sent: boolean };
type Note = { id: number; author_type: string; message: string; internal_only: boolean; created_at: string };
type Customer = { id: number; name: string | null; phone: string | null; email: string | null; company?: string | null; phone_verified: boolean; place?: string | null } | null;
type CustomerOrder = { id: number; status: string; created_at: string };

function fmtDate(iso: string) {
  return new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function money(n: number) {
  return `₹${n.toLocaleString('en-IN')}`;
}

// A little padding, not the cramped 3px/6px this started at -- too tight
// made the shared input/select border-radius and border color (both set
// globally, untouched here) look off rather than just compact.
const rowInputStyle = { fontSize: 12.5, padding: '6px 9px', borderRadius: 5, border: '1px solid var(--line)' };

export default function OrderAdminClient({
  orderId,
  status,
  stageSets,
  fromJaipur = false,
  courier = null,
  couriers = [],
  dispatchReady = true,
  customerPin = null,
  paymentStatus,
  pdfUrl,
  invoiceUrl,
  createdAt,
  comment,
  photos = [],
  photosReady = false,
  requestType,
  contactName,
  customer,
  usual = EMPTY_USUAL,
  customerOrderHistory,
  items,
  categoryOptions,
  allCategories = [],
  history,
  notes,
  suppliers,
  tallySuppliers = [],
  startEditing = false,
  packetWeights = null,
  weightUnitOf = {}
}: {
  orderId: number;
  status: string;
  stageSets: { china: OrderStage[]; jaipur: OrderStage[] };
  /** Ships straight from Jaipur stock: skips the China stages. Admin only. */
  fromJaipur?: boolean;
  courier?: string | null;
  couriers?: string[];
  /** False until the courier/Jaipur columns exist in the database. */
  dispatchReady?: boolean;
  customerPin?: string | null;
  paymentStatus: string | null;
  pdfUrl: string | null;
  invoiceUrl: string | null;
  createdAt: string;
  comment: string | null;
  /** Photos attached to the order (storage paths). */
  photos?: string[];
  /** False until orders.photos exists in the database. */
  photosReady?: boolean;
  requestType: string | null;
  contactName: string | null;
  customer: Customer;
  /** This buyer's go-to categories, usual picks and last order, listed first in the line editor. */
  usual?: UsualSource;
  customerOrderHistory: CustomerOrder[];
  items: Item[];
  categoryOptions: Record<number, CategoryOption>;
  /** Every category, for moving a line to another one (0 = Stone to confirm). */
  allCategories?: { id: number; name: string }[];
  history: HistoryEntry[];
  notes: Note[];
  suppliers: { id: number; name: string; categoryIds: number[] }[];
  /** Creditor ledgers from the last Tally upload not saved as suppliers yet; saved on first pick. */
  tallySuppliers?: { name: string; country: string | null }[];
  /** Open with every line in edit mode (the "Edit order" links use ?edit=1). */
  startEditing?: boolean;
  packetWeights?: PacketWeightsValue | null;
  weightUnitOf?: Record<number, WeightUnit>;
}) {
  const router = useRouter();
  const [statusValue, setStatusValue] = useState(status);
  const [jaipurValue, setJaipurValue] = useState(fromJaipur);
  const [courierValue, setCourierValue] = useState(courier || '');
  // Follows the switch straight away, so the status choices change with it.
  const stages = stagesFor(stageSets, jaipurValue);
  const [paymentValue, setPaymentValue] = useState<string>(normalizePaymentStatus(paymentStatus));
  const [noteText, setNoteText] = useState('');
  const [internalOnly, setInternalOnly] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState('');
  const [dispatchOpen, setDispatchOpen] = useState(false);
  const [justUpdated, setJustUpdated] = useState(false);

  const [editingRowIds, setEditingRowIds] = useState<Set<number>>(new Set());
  const [lineFilter, setLineFilter] = useState<LineFilter>(NO_LINE_FILTER);
  const [quantities, setQuantities] = useState<Record<number, number>>(Object.fromEntries(items.map((i) => [i.id, i.quantity])));
  const [shapeIds, setShapeIds] = useState<Record<number, number>>(Object.fromEntries(items.filter((i) => i.shapeId).map((i) => [i.id, i.shapeId as number])));
  const [sizeIds, setSizeIds] = useState<Record<number, number>>(Object.fromEntries(items.filter((i) => i.sizeId).map((i) => [i.id, i.sizeId as number])));
  const [colorIds, setColorIds] = useState<Record<number, number>>(Object.fromEntries(items.filter((i) => i.colorId).map((i) => [i.id, i.colorId as number])));
  const [newLines, setNewLines] = useState<NewLine[]>([]);
  // A line moved to another category while editing (0 = no category).
  // Order date: can be changed any time, for past orders too.
  const [editingDate, setEditingDate] = useState(false);
  const [dateValue, setDateValue] = useState(() => todayInIndia(new Date(createdAt)));
  const [savingDate, setSavingDate] = useState(false);
  async function saveOrderDate() {
    setSavingDate(true);
    try {
      const res = await fetch(`/api/admin/orders/${orderId}/date`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ date: dateValue }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { setToast(d.error || 'Could not change the order date.'); return; }
      setEditingDate(false);
      setToast('Order date changed.');
      router.refresh();
    } catch { setToast('Connection failed. Please check the order date before retrying.'); }
    finally { setSavingDate(false); }
  }
  const [rowCategoryIds, setRowCategoryIds] = useState<Record<number, number>>({});
  // Shape/colour/size lists for categories not already on the order, and for
  // "Stone to confirm" (the whole catalogue), read when first needed.
  const [loadedOptions, setLoadedOptions] = useState<Record<number, CategoryOption>>({});
  const [loadingOptionIds, setLoadingOptionIds] = useState<number[]>([]);
  // The full list read here (every size of each shape, ?allSizes=1) wins over
  // the page's linked-only list once it has loaded.
  const optionsFor = (categoryId: number): CategoryOption | undefined => loadedOptions[categoryId] ?? categoryOptions[categoryId];
  async function loadOptions(categoryId: number, fresh = false): Promise<CategoryOption | undefined> {
    const have = fresh ? undefined : loadedOptions[categoryId];
    if (have) return have;
    setLoadingOptionIds((cur) => [...cur, categoryId]);
    try {
      const res = await fetch(`/api/admin/categories/${categoryId}/options?allSizes=1`);
      const data = res.ok ? await res.json().catch(() => null) : null;
      if (!data || !Array.isArray(data.sizes)) { setToast('Could not load the shapes and colours. Please retry.'); return undefined; }
      const opts: CategoryOption = {
        shapes: data.shapes.map((x: any) => ({ id: x.id, name: x.name })),
        colors: data.colors.map((c: any) => ({ id: c.id, name: adminColorLabel(c.name, c.adminCode), hex: c.hex })),
        sizes: data.sizes
      };
      setLoadedOptions((cur) => ({ ...cur, [categoryId]: opts }));
      return opts;
    } finally {
      setLoadingOptionIds((cur) => cur.filter((id) => id !== categoryId));
    }
  }
  const categoryChoiceList = [{ id: ANY_CATEGORY_ID, name: `${ANY_CATEGORY_NAME} (no category)` }, ...allCategories];
  // Move an editing line to another category: keep the shape, size and colour
  // when that category has them too, else ask for them again.
  async function changeRowCategory(item: Item, categoryId: number) {
    setRowCategoryIds((cur) => ({ ...cur, [item.id]: categoryId }));
    const opts = await loadOptions(categoryId);
    if (!opts) return;
    const shape = shapeIds[item.id], size = sizeIds[item.id], color = colorIds[item.id];
    if (shape && !opts.shapes.some((x) => x.id === shape)) setShapeIds((cur) => { const n = { ...cur }; delete n[item.id]; return n; });
    if (size && !opts.sizes.some((x) => x.id === size)) setSizeIds((cur) => { const n = { ...cur }; delete n[item.id]; return n; });
    if (color && !opts.colors.some((x) => x.id === color)) setColorIds((cur) => { const n = { ...cur }; delete n[item.id]; return n; });
  }
  function startRowEdit(item: Item) {
    setEditingRowIds((cur) => new Set(cur).add(item.id));
    if (!loadedOptions[item.categoryId]) void loadOptions(item.categoryId);
  }
  const [savingRowId, setSavingRowId] = useState<number | null>(null);
  const [removingRowId, setRemovingRowId] = useState<number | null>(null);

  // `items` only changes after router.refresh() following a successful save
  // elsewhere in this component -- this component itself is never remounted for
  // that (same order id, same position in the tree), so without this, a
  // previously-saved new line stays sitting in `newLines` and gets re-inserted
  // as a duplicate on the next edit, and quantities[id] for that new item is
  // simply missing (renders the quantity input as NaN) since it was never in
  // the map this state was originally seeded from.
  useEffect(() => {
    setQuantities(Object.fromEntries(items.map((i) => [i.id, i.quantity])));
    setShapeIds(Object.fromEntries(items.filter((i) => i.shapeId).map((i) => [i.id, i.shapeId as number])));
    setSizeIds(Object.fromEntries(items.filter((i) => i.sizeId).map((i) => [i.id, i.sizeId as number])));
    setColorIds(Object.fromEntries(items.filter((i) => i.colorId).map((i) => [i.id, i.colorId as number])));
    setNewLines([]);
    setEditingRowIds(new Set());
    setRowCategoryIds({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);

  const [prices, setPrices] = useState<Record<number, string>>(
    Object.fromEntries(items.map((i) => [i.id, i.unitPrice != null ? String(i.unitPrice) : '']))
  );
  const [costPrices, setCostPrices] = useState<Record<number, string>>(Object.fromEntries(items.map((i) => [i.id, i.costPrice != null ? String(i.costPrice) : ''])));
  // Past Tally rates for each saved line (what this customer and others paid).
  const priceLines = useMemo(() => items.filter((i) => i.categoryId > 0).map((i) => ({
    key: String(i.id), categoryId: i.categoryId, shapeId: i.shapeId,
    sizeMm: i.sizeId ? i.sizeMm : null, colorId: i.colorId,
    grade: i.orderSpecs?.kind === 'grade' ? i.orderSpecs.grade ?? null : null
  })), [items]);
  const tally = useTallyPrices(customer?.id ?? null, priceLines);
  // Suppliers added from a line's picker join this list straight away, so the
  // pick shows by name before the page refreshes.
  const [addedSuppliers, setAddedSuppliers] = useState<{ id: number; name: string }[]>([]);
  const supplierList = [...suppliers, ...addedSuppliers.filter((a) => !suppliers.some((s) => s.id === a.id)).map((a) => ({ ...a, categoryIds: [] as number[] }))];
  const savedSupplierNames = new Set(supplierList.map((s) => s.name.toLowerCase()));
  const tallyChoices = tallySuppliers.filter((t) => !savedSupplierNames.has(t.name.toLowerCase()));
  const [addingSupplier, setAddingSupplier] = useState(false);
  // Saves a supplier by name (a Tally ledger, or a new name typed in the
  // search box). The server returns the existing supplier when the name is
  // already saved, so nothing is duplicated.
  async function resolveSupplier(typed: string): Promise<{ id: number; name: string; existing?: boolean; fromTally?: boolean } | null> {
    const name = (typed || window.prompt('New supplier name') || '').trim();
    if (!name || addingSupplier) return null;
    setAddingSupplier(true);
    try {
      const res = await fetch('/api/admin/suppliers/quick-add', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.id) { setToast(d.error || 'Could not add the supplier.'); return null; }
      setAddedSuppliers((list) => list.some((a) => a.id === d.id) ? list : [...list, { id: d.id, name: d.name }]);
      return d;
    } catch {
      setToast('Connection failed. Please retry.');
      return null;
    } finally {
      setAddingSupplier(false);
    }
  }
  async function pickNewSupplier(itemId: number, typed: string) {
    const d = await resolveSupplier(typed);
    if (!d) return;
    setSupplierIds((ids) => ({ ...ids, [itemId]: d.id }));
    setToast(d.existing ? `${d.name} picked. Save the line to keep it.` : `${d.name} added as a supplier${d.fromTally ? ' from Tally' : ''}. Save the line to keep it.`);
  }
  // One supplier for every line of the order (most orders go to one
  // supplier), or, with the line filters set, for just the lines that match.
  // Saved straight away; only the supplier changes, never prices.
  const [savingOrderSupplier, setSavingOrderSupplier] = useState(false);
  async function setOrderSupplier(choice: number | 'all' | { typed: string }) {
    const targets = supplierTargets;
    if (!targets.length) { setToast('No lines match the filters.'); return; }
    const scoped = targets.length < items.length;
    const lineWord = `${targets.length} line${targets.length === 1 ? '' : 's'}`;
    const scope = scoped ? `the ${lineWord} shown` : `all ${lineWord}`;
    let id: number | null; let name = '';
    if (typeof choice === 'object') {
      const d = await resolveSupplier(choice.typed); if (!d) return; id = d.id; name = d.name;
    } else if (typeof choice === 'number' && choice < 0) {
      const t = tallyChoices[-choice - 1]; if (!t) return;
      const d = await resolveSupplier(t.name); if (!d) return; id = d.id; name = d.name;
    } else {
      id = choice === 'all' ? null : choice;
      name = id ? supplierList.find((s) => s.id === id)?.name || 'this supplier' : '';
    }
    const targetIds = new Set(targets.map((i) => i.id));
    const applyLocal = () => setSupplierIds((cur) => ({ ...cur, ...Object.fromEntries([...targetIds].map((tid) => [tid, id || ''])) }));
    // While lines are being edited, apply here and let "Save changes" save it
    // with the rest (a save now would refresh the page and drop other edits).
    if (editingRowIds.size > 0 || newLines.length > 0) {
      applyLocal();
      setToast(id ? `${name} applied to ${scope}. Press Save changes to keep it.` : `Supplier cleared on ${scope}. Press Save changes to keep it.`);
      return;
    }
    if (targets.every((i) => (i.supplierId || null) === id)) return;
    const differing = targets.filter((i) => i.supplierId && i.supplierId !== id).length;
    if (differing && !(await confirmAction(id ? `Use ${name} for ${scope}? ${differing} of them ${differing === 1 ? 'has' : 'have'} a different supplier now.` : `Remove the supplier from ${scope}?`, { label: id ? (scoped ? `Use for ${lineWord}` : 'Use for all lines') : 'Remove' }))) return;
    setSavingOrderSupplier(true);
    try {
      const res = await fetch(`/api/admin/orders/${orderId}/prices`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ supplierForAll: id, ...(scoped ? { itemIds: [...targetIds] } : {}) }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { setToast(d.error || 'Could not set the supplier.'); return; }
      applyLocal();
      setToast(id ? `${name} set as the supplier for ${scope}.` : `Supplier removed from ${scope}.`);
      router.refresh();
    } catch {
      setToast('Connection failed. Please check the order before retrying.');
    } finally {
      setSavingOrderSupplier(false);
    }
  }
  const [supplierIds, setSupplierIds] = useState<Record<number, number | ''>>(Object.fromEntries(items.map((i) => [i.id, i.supplierId || ''])));
  useEffect(() => {
    setPrices(Object.fromEntries(items.map((i) => [i.id, i.unitPrice != null ? String(i.unitPrice) : ''])));
    setCostPrices(Object.fromEntries(items.map((i) => [i.id, i.costPrice != null ? String(i.costPrice) : ''])));
    setSupplierIds(Object.fromEntries(items.map((i) => [i.id, i.supplierId || ''])));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);

  // ---- The whole order editable at once ----
  const editingAll = items.length > 0 && items.every((i) => editingRowIds.has(i.id));
  const hasOpenEdits = editingRowIds.size > 0 || newLines.length > 0;
  const [savingAll, setSavingAll] = useState(false);
  function startEditAll() {
    setEditingRowIds(new Set(items.map((i) => i.id)));
    for (const cid of new Set(items.map((i) => i.categoryId))) if (!loadedOptions[cid]) void loadOptions(cid);
  }
  // Declared after the effects that reset the editors when `items` changes,
  // so ?edit=1 still opens with every line editable.
  useEffect(() => {
    if (startEditing) startEditAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  function cancelAllEdits() {
    setQuantities(Object.fromEntries(items.map((i) => [i.id, i.quantity])));
    setShapeIds(Object.fromEntries(items.filter((i) => i.shapeId).map((i) => [i.id, i.shapeId as number])));
    setSizeIds(Object.fromEntries(items.filter((i) => i.sizeId).map((i) => [i.id, i.sizeId as number])));
    setColorIds(Object.fromEntries(items.filter((i) => i.colorId).map((i) => [i.id, i.colorId as number])));
    setPrices(Object.fromEntries(items.map((i) => [i.id, i.unitPrice != null ? String(i.unitPrice) : ''])));
    setCostPrices(Object.fromEntries(items.map((i) => [i.id, i.costPrice != null ? String(i.costPrice) : ''])));
    setSupplierIds(Object.fromEntries(items.map((i) => [i.id, i.supplierId || ''])));
    setRowCategoryIds({});
    setNewLines([]);
    setEditingRowIds(new Set());
  }
  // One save for everything changed: line details (/edit, one call) and
  // supplier/CP/SP (/prices, one call, only for lines that changed). Supplier
  // and CP never go into a customer-visible note.
  async function saveAllChanges() {
    const updates: Record<string, unknown>[] = [];
    const priceRows: { itemId: number; unitPrice: string; costPrice: string; supplierId: number | null }[] = [];
    for (const item of items) {
      if (editingRowIds.has(item.id)) {
        const rowCategory = rowCategoryIds[item.id] ?? item.categoryId;
        const categoryChanged = rowCategory !== item.categoryId;
        const quantityChanged = quantities[item.id] !== item.quantity;
        const shapeChanged = shapeIds[item.id] !== (item.shapeId ?? undefined);
        const sizeChanged = sizeIds[item.id] !== (item.sizeId ?? undefined);
        const colorChanged = colorIds[item.id] !== (item.colorId ?? undefined);
        if ((categoryChanged || shapeChanged || sizeChanged || colorChanged) && (!shapeIds[item.id] || !sizeIds[item.id] || (!colorIds[item.id] && !(item.orderSpecs?.kind === 'rainbow' && !categoryChanged)))) {
          setToast(`Choose the shape, size and colour for ${item.categoryName} ${item.shapeName} before saving.`);
          return;
        }
        if (categoryChanged || quantityChanged || shapeChanged || sizeChanged || colorChanged) {
          updates.push({
            id: item.id,
            quantity: quantities[item.id],
            ...(categoryChanged ? { categoryId: rowCategory } : {}),
            ...(shapeChanged ? { shapeId: shapeIds[item.id] } : {}),
            ...(sizeChanged ? { sizeId: sizeIds[item.id] } : {}),
            ...(colorChanged ? { colorId: colorIds[item.id] } : {})
          });
        }
      }
      const sp = (prices[item.id] ?? '').trim(), cp = (costPrices[item.id] ?? '').trim();
      const supplier = supplierIds[item.id] || null;
      if (sp !== (item.unitPrice != null ? String(item.unitPrice) : '') || cp !== (item.costPrice != null ? String(item.costPrice) : '') || supplier !== (item.supplierId || null)) {
        priceRows.push({ itemId: item.id, unitPrice: sp, costPrice: cp, supplierId: supplier });
      }
    }
    const newItems = newLines
      .filter((l) => l.shapeId && l.sizeId && (l.colorId || l.orderSpecs?.kind === 'rainbow'))
      .map((l) => ({ orderSpecs: l.orderSpecs, categoryId: l.categoryId, shapeId: l.shapeId, sizeId: l.sizeId, colorId: l.colorId, quantity: parseInt(l.quantity, 10) || 0 }));
    if (newItems.length !== newLines.length) { setToast('Choose a shape, size and colour for each new line, or remove the unfinished line.'); return; }
    if (!updates.length && !priceRows.length && !newItems.length) { cancelAllEdits(); setToast('No changes to save.'); return; }
    setSavingAll(true);
    try {
      if (updates.length || newItems.length) {
        const res = await fetch(`/api/admin/orders/${orderId}/edit`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ updates, removedIds: [], newItems }) });
        if (!res.ok) { const d = await res.json().catch(() => ({})); setToast(d.error || 'Line changes could not be saved. Nothing else was saved.'); return; }
      }
      if (priceRows.length) {
        const res = await fetch(`/api/admin/orders/${orderId}/prices`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prices: priceRows }) });
        if (!res.ok) { const d = await res.json().catch(() => ({})); setToast(d.error || 'Supplier, CP or SP could not be saved. Please review and retry.'); router.refresh(); return; }
      }
      const changed = new Set([...updates.map((u) => u.id as number), ...priceRows.map((p) => p.itemId)]).size + newItems.length;
      setJustUpdated(true);
      setToast(`Order saved: ${changed} line${changed === 1 ? '' : 's'} changed. Generate a fresh PDF to include the changes.`);
      router.refresh();
    } catch {
      setToast('Connection failed. Please check the saved order before retrying.');
    } finally {
      setSavingAll(false);
    }
  }
  const [currentPdfUrl, setCurrentPdfUrl] = useState(pdfUrl);
  const [generatingPdf, setGeneratingPdf] = useState(false);
  const [pdfPreview, setPdfPreview] = useState<PdfPreviewFile | null>(null);
  // The order PDF's Download asks: for the customer, or a supplier's copy.
  const [previewIsOrder, setPreviewIsOrder] = useState(false);
  const [askAudience, setAskAudience] = useState(false);
  // The file name typed in the preview, for the customer copy saved after "Download for…".
  const [chosenPdfName, setChosenPdfName] = useState('');
  const [currentInvoiceUrl, setCurrentInvoiceUrl] = useState(invoiceUrl);
  const [generatingInvoice, setGeneratingInvoice] = useState(false);
  const allItemsPriced = items.length > 0 && items.every((i) => i.unitPrice != null);

  const orderCategories = [...new Map(items.map((i) => [i.categoryId, i.categoryName])).entries()];
  // "+ Add a colour…" in a line's colour list: opens the same dialog as the
  // new-order builder, then picks the colour on that line once the lists reload.
  const ADD_COLOR = '__add-color';
  const [addingColor, setAddingColor] = useState<{ categoryId: number; row?: number; tempId?: string } | null>(null);
  function colorAdded(id: number) {
    if (!addingColor) return;
    if (addingColor.row !== undefined) setColorIds((cur) => ({ ...cur, [addingColor.row!]: id }));
    if (addingColor.tempId) updateNewLine(addingColor.tempId, { colorId: id });
  }
  const hasPricing = items.some((i) => prices[i.id]);
  const grandTotal = items.reduce((sum, i) => sum + (parseFloat(prices[i.id]) || 0) * i.quantity, 0);
  // Lines as the filters see them: supplier as it stands with unsaved edits.
  const filterLines = items.map((i) => ({ ...i, supplierId: (supplierIds[i.id] || null) as number | null }));
  const filtersOn = isFiltered(lineFilter);
  const visibleItems = filtersOn ? items.filter((_, n) => matchesLineFilter(filterLines[n], lineFilter)) : items;
  // Ticked lines, kept only while they are still on the order.
  const [pickedLineIds, setPickedLineIds] = useState<Set<number>>(new Set());
  const pickedItems = items.filter((i) => pickedLineIds.has(i.id));
  const togglePicked = (ids: number[], on: boolean) => setPickedLineIds((cur) => {
    const next = new Set(cur);
    ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
    return next;
  });
  const allShownPicked = visibleItems.length > 0 && visibleItems.every((i) => pickedLineIds.has(i.id));
  // The supplier picker and "Update lines" apply to these: the ticked lines,
  // else the filtered ones, else every line.
  const supplierTargets = pickedItems.length ? pickedItems : filtersOn ? visibleItems : items;
  const targetScope = pickedItems.length
    ? `the ${pickedItems.length} ticked line${pickedItems.length === 1 ? '' : 's'}`
    : filtersOn ? `the ${visibleItems.length} filtered line${visibleItems.length === 1 ? '' : 's'}` : `all ${items.length} line${items.length === 1 ? '' : 's'}`;
  const targetSuppliers = [...new Set(supplierTargets.map((i) => (hasOpenEdits ? supplierIds[i.id] : i.supplierId) || 0))];
  const targetSupplierId = targetSuppliers.length === 1 && targetSuppliers[0] ? targetSuppliers[0] : null;
  // "Change lines": the same lines as above, as they stand with unsaved edits.
  const bulkTargets: BulkTarget[] = supplierTargets.map((i) => {
    const categoryId = rowCategoryIds[i.id] ?? i.categoryId;
    return {
      id: i.id,
      categoryId,
      shapeId: shapeIds[i.id] ?? null,
      sizeId: sizeIds[i.id] ?? null,
      colorId: colorIds[i.id] ?? null,
      fixedPick: categoryId === i.categoryId && !!specialCategory(i.categoryId),
      fixedColor: categoryId === 34,
      fixedQty: isRainbowStrip(i.orderSpecs) || i.orderSpecs?.kind === 'carat'
    };
  });
  const bulkCategoryKey = [...new Set(bulkTargets.filter((t) => !t.fixedPick).map((t) => t.categoryId))].sort().join(',');
  useEffect(() => {
    if (!bulkCategoryKey) return;
    for (const cid of bulkCategoryKey.split(',').map(Number)) if (!optionsFor(cid) && !loadingOptionIds.includes(cid)) void loadOptions(cid);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bulkCategoryKey]);
  // Puts the change into each line's edit boxes (opening the lines for
  // editing); "Save changes" then saves it like a hand edit.
  function stageBulkChange(change: BulkChange, priceChange: { cp?: string; sp?: string }) {
    const sizeMmOf = (sizeId: number | null, cid: number) =>
      sizeId == null ? null : optionsFor(cid)?.sizes.find((s) => s.id === sizeId)?.sizeMm ?? items.find((i) => i.sizeId === sizeId)?.sizeMm ?? null;
    const results = applyBulkChange(bulkTargets, change, optionsFor, sizeMmOf);
    const nextQty = { ...quantities }, nextShape = { ...shapeIds }, nextSize = { ...sizeIds }, nextColor = { ...colorIds };
    let skippedLines = 0, sizeCleared = 0;
    for (const r of results) {
      const item = items.find((i) => i.id === r.id)!;
      if (r.qty !== undefined) nextQty[r.id] = r.qty * quantityFactor(item.orderSpecs);
      if (r.shapeId !== undefined) nextShape[r.id] = r.shapeId;
      if (r.sizeId === null) { delete nextSize[r.id]; sizeCleared++; } else if (r.sizeId !== undefined) nextSize[r.id] = r.sizeId;
      if (r.colorId !== undefined) nextColor[r.id] = r.colorId;
      if (r.skipped.length) skippedLines++;
    }
    setQuantities(nextQty); setShapeIds(nextShape); setSizeIds(nextSize); setColorIds(nextColor);
    if (priceChange.cp !== undefined) setCostPrices((cur) => ({ ...cur, ...Object.fromEntries(results.map((r) => [r.id, priceChange.cp!])) }));
    if (priceChange.sp !== undefined) setPrices((cur) => ({ ...cur, ...Object.fromEntries(results.map((r) => [r.id, priceChange.sp!])) }));
    setEditingRowIds((cur) => { const next = new Set(cur); results.forEach((r) => next.add(r.id)); return next; });
    const n = results.length;
    setToast([
      `${n} line${n === 1 ? '' : 's'} changed below. Check them, then press Save changes.`,
      sizeCleared ? `${sizeCleared} line${sizeCleared === 1 ? '' : 's'} need a size for the new shape.` : '',
      skippedLines ? `${skippedLines} line${skippedLines === 1 ? '' : 's'} could not take every change (not in that category, or a special line) and kept those values.` : ''
    ].filter(Boolean).join(' '));
  }
  const regularItems = visibleItems.filter((i) => i.requestType !== 'Request Quotation');
  const quotationItems = visibleItems.filter((i) => i.requestType === 'Request Quotation');

  async function updateStatus(next: string) {
    setStatusValue(next);
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/orders/${orderId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: next })
      });
      if (res.ok) { setToast('Status updated.'); router.refresh(); }
      else { const d = await res.json().catch(() => ({})); setToast(d.error || 'Failed to update status.'); setStatusValue(status); }
    } catch { setToast('Connection failed. Please check the saved order before retrying.'); setStatusValue(status); }
    finally { setBusy(false); }
  }

  // Admin-only: Jaipur dispatch switch and courier. Saved on change.
  async function updateDispatch(patch: { fromJaipur?: boolean; courier?: string }) {
    const prevJaipur = jaipurValue;
    const prevCourier = courierValue;
    if (patch.fromJaipur !== undefined) setJaipurValue(patch.fromJaipur);
    if (patch.courier !== undefined) setCourierValue(patch.courier);
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/orders/${orderId}/dispatch`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch)
      });
      if (res.ok) {
        setToast(patch.fromJaipur !== undefined ? (patch.fromJaipur ? 'Set to dispatch from Jaipur.' : 'Set to the usual China route.') : 'Courier saved.');
        router.refresh();
      } else {
        const d = await res.json().catch(() => ({}));
        setToast(d.error || 'Could not save.');
        setJaipurValue(prevJaipur); setCourierValue(prevCourier);
      }
    } catch {
      setToast('Connection failed. Please check the saved order before retrying.');
      setJaipurValue(prevJaipur); setCourierValue(prevCourier);
    } finally { setBusy(false); }
  }

  async function updatePayment(next: string) {
    setPaymentValue(next);
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/orders/${orderId}/payment-status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paymentStatus: next })
      });
      if (res.ok) { setToast('Payment status updated.'); router.refresh(); }
      else { const d = await res.json().catch(() => ({})); setToast(d.error || 'Failed to update payment status.'); setPaymentValue(normalizePaymentStatus(paymentStatus)); }
    } catch { setToast('Connection failed. Please check the saved order before retrying.'); setPaymentValue(normalizePaymentStatus(paymentStatus)); }
    finally { setBusy(false); }
  }

  async function addNote() {
    if (!noteText.trim()) return;
    setBusy(true);
    try {
    const res = await fetch(`/api/admin/orders/${orderId}/notes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: noteText, internalOnly })
    });
    setBusy(false);
    if (res.ok) { setNoteText(''); setInternalOnly(false); router.refresh(); }
    else { const d = await res.json().catch(() => ({})); setToast(d.error || 'Failed to add note.'); }
    } catch { setToast('Connection failed. Please check the saved order before retrying.'); }
    finally { setBusy(false); }
  }

  // Notifying is a separate, manual action the admin triggers whenever they choose --
  // not tied to the moment the status is changed. Opens a pre-filled wa.me link for
  // the admin to send themselves, then marks it on record (best-effort; there's no
  // way to confirm the message was actually sent, only that this was clicked).
  function notifyViaWhatsApp() {
    if (!manualWaUrl) return;
    window.open(manualWaUrl, '_blank', 'noopener,noreferrer');
    fetch(`/api/admin/orders/${orderId}/mark-notified`, { method: 'POST' }).then(() => router.refresh());
  }

  // Same manual wa.me mechanism as the status notify above, but with a
  // message describing that the order's line items themselves changed --
  // used by the "send updated order to customer" prompt after a line-item
  // edit/removal/addition is saved.
  function sendUpdatedOrderViaWhatsApp() {
    if (!customer?.phone) return;
    const url = buildWhatsAppUrl(
      customer.phone,
      [
        `Hi ${customer.name || ''}, your YOYO GEMS ${isQuotation ? 'quotation' : 'order'} #${orderId} has been updated.`,
        currentPdfUrl ? `\n${isQuotation ? 'View your quotation' : 'View your order summary'}: ${currentPdfUrl}` : '',
        '\nLog in to your account to view full details.'
      ].join('')
    );
    if (!url) return;
    window.open(url, '_blank', 'noopener,noreferrer');
    fetch(`/api/admin/orders/${orderId}/mark-notified`, { method: 'POST' }).then(() => router.refresh());
    setJustUpdated(false);
  }

  // A freshly made PDF opens in a preview first; a new tab if it can't be fetched.
  async function previewSaved(url: string, title: string, fileName: string) {
    try {
      const pdf = await fetchPdf(url);
      setPdfPreview({ url: pdf.url, fileName, title });
    } catch {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  }

  function closePdfPreview() {
    if (pdfPreview) { const url = pdfPreview.url; setTimeout(() => URL.revokeObjectURL(url), 10_000); }
    setPdfPreview(null);
  }

  async function generatePdf() {
    setGeneratingPdf(true);
    try {
    const res = await fetch(`/api/admin/orders/${orderId}/pdf`, { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    setGeneratingPdf(false);
    if (res.ok && data.url) {
      setCurrentPdfUrl(data.url);
      setPreviewIsOrder(true);
      await previewSaved(data.url, `${isQuotation ? 'Quotation' : 'Order'} #${orderId} preview`, `YOYO-GEMS-${isQuotation ? 'Quotation' : 'Order'}-${orderId}.pdf`);
      setJustUpdated(false);
    } else {
      setToast(data.error || 'Failed to generate PDF.');
    }
    } catch { setToast('Connection failed. Please check the saved order before retrying.'); }
    finally { setGeneratingPdf(false); }
  }

  async function generateInvoice() {
    setGeneratingInvoice(true);
    try {
    const res = await fetch(`/api/admin/orders/${orderId}/invoice`, { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    setGeneratingInvoice(false);
    if (res.ok && data.url) {
      setCurrentInvoiceUrl(data.url);
      setPreviewIsOrder(false);
      await previewSaved(data.url, `Invoice for order #${orderId}`, `YOYO-GEMS-Invoice-${orderId}.pdf`);
    } else {
      setToast(data.error || 'Failed to generate invoice.');
    }
    } catch { setToast('Connection failed. Please check the saved order before retrying.'); }
    finally { setGeneratingInvoice(false); }
  }

  function addNewLine() {
    // The order's first category, or no category when it has none yet.
    const categoryId = orderCategories[0]?.[0] ?? ANY_CATEGORY_ID;
    if (!loadedOptions[categoryId]) void loadOptions(categoryId);
    setNewLines([
      ...newLines,
      { tempId: `${Date.now()}-${Math.random().toString(16).slice(2)}`, categoryId, shapeId: '', sizeId: '', colorId: categoryId === 34 ? optionsFor(34)?.colors[0]?.id || '' : '', quantity: '' }
    ]);
  }

  function updateNewLine(tempId: string, patch: Partial<NewLine>) {
    if (patch.categoryId !== undefined && !loadedOptions[patch.categoryId]) {
      void loadOptions(patch.categoryId).then((opts) => {
        if (patch.categoryId === 34 && opts) setNewLines((cur) => cur.map((l) => (l.tempId === tempId && l.categoryId === 34 ? { ...l, colorId: opts.colors[0]?.id || '' } : l)));
      });
    }
    setNewLines((cur) => cur.map((l) => (l.tempId === tempId ? { ...l, ...patch, ...((patch.categoryId ?? l.categoryId) === 34 ? { colorId: optionsFor(34)?.colors[0]?.id || '' } : {}) } : l)));
  }

  function removeNewLine(tempId: string) {
    setNewLines(newLines.filter((l) => l.tempId !== tempId));
  }

  // One row's full edit -- shape/size/color/quantity (order_items core fields,
  // via /edit) and supplier/CP/SP (pricing fields, via /prices) used to be two
  // separate save flows on this page; this combines them into the one save
  // icon a row's edit mode now shows, since from the admin's point of view
  // it's just "save this row".
  async function saveRow(item: Item) {
    setSavingRowId(item.id);
    try {
      const rowCategory = rowCategoryIds[item.id] ?? item.categoryId;
      const categoryChanged = rowCategory !== item.categoryId;
      const quantityChanged = quantities[item.id] !== item.quantity;
      const shapeChanged = shapeIds[item.id] !== (item.shapeId ?? undefined);
      const sizeChanged = sizeIds[item.id] !== (item.sizeId ?? undefined);
      const colorChanged = colorIds[item.id] !== (item.colorId ?? undefined);
      if ((categoryChanged || shapeChanged || sizeChanged || colorChanged) && (!shapeIds[item.id] || !sizeIds[item.id] || (!colorIds[item.id] && !(item.orderSpecs?.kind === 'rainbow' && !categoryChanged)))) {
        throw new Error('Choose the shape, size and colour for this line before saving.');
      }
      const requests: Promise<Response>[] = [];
      if (categoryChanged || quantityChanged || shapeChanged || sizeChanged || colorChanged) {
        requests.push(fetch(`/api/admin/orders/${orderId}/edit`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            updates: [{
              id: item.id,
              quantity: quantities[item.id],
              ...(categoryChanged ? { categoryId: rowCategory } : {}),
              ...(shapeChanged ? { shapeId: shapeIds[item.id] } : {}),
              ...(sizeChanged ? { sizeId: sizeIds[item.id] } : {}),
              ...(colorChanged ? { colorId: colorIds[item.id] } : {})
            }],
            removedIds: [],
            newItems: []
          })
        }));
      }
      requests.push(fetch(`/api/admin/orders/${orderId}/prices`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prices: [{ itemId: item.id, unitPrice: prices[item.id], costPrice: costPrices[item.id], supplierId: supplierIds[item.id] || null }] })
      }));
      const results = await Promise.all(requests);
      const failed = results.find((r) => !r.ok);
      if (failed) { const d = await failed.json().catch(() => ({})); throw new Error(d.error || 'Some changes could not be saved. Please review and retry.'); }
      setEditingRowIds((cur) => { const next = new Set(cur); next.delete(item.id); return next; });
      setJustUpdated(true);
      setToast('Line saved. Generate a fresh PDF to include the changes.');
      router.refresh();
    } catch (error) {
      setToast(error instanceof Error ? error.message : 'Could not save this line. Please retry.');
    } finally {
      setSavingRowId(null);
    }
  }

  async function removeRow(item: Item) {
    if (!(await confirmAction(`Remove ${item.shapeName} ${item.sizeMm}mm ${item.colorName} from this order?`))) return;
    setRemovingRowId(item.id);
    try {
      const res = await fetch(`/api/admin/orders/${orderId}/edit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ updates: [], removedIds: [item.id], newItems: [] })
      });
      if (res.ok) { setJustUpdated(true); router.refresh(); }
      else { const d = await res.json().catch(() => ({})); setToast(d.error || 'Failed to remove line.'); }
    } catch { setToast('Connection failed. Please check the saved order before retrying.'); }
    finally { setRemovingRowId(null); }
  }

  // Uses the saved status, not the (possibly unsaved) dropdown selection --
  // notifying should always reflect what's actually on record. When a PDF has been
  // generated, its link is included so the customer can view/download it -- no manual
  // file attachment needed, since wa.me only supports pre-filled text.
  const isQuotation = requestType === 'Request Quotation';
  // The message is the one set for this stage in Orders > Stages & messages.
  const stageMessage = renderStageMessage(stages, status, {
    name: customer?.name,
    order: orderId,
    link: orderPageUrl(orderId),
    login: customer?.phone,
    pin: customerPin,
    pdf: currentPdfUrl,
    courier: courierValue || null
  });
  const pinMissing = stageUsesPin(stages, status) && !customerPin;
  const manualWaUrl = customer?.phone ? buildWhatsAppUrl(customer.phone, stageMessage) : null;

  const timeline = [
    ...history.map((h) => ({ type: 'status' as const, at: h.changed_at, label: milestoneLabel(h.status, stages), messageSent: h.message_sent })),
    ...notes.map((n) => ({ type: 'note' as const, at: n.created_at, author: n.author_type, message: n.message, internalOnly: n.internal_only }))
  ].sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());

  return (
    <div style={{ marginTop: 16 }}>
      {addingColor && optionsFor(addingColor.categoryId) && (
        <AddOptionDialog
          kind="color"
          typed=""
          categoryId={addingColor.categoryId}
          categoryName={allCategories.find((c) => c.id === addingColor.categoryId)?.name || orderCategories.find(([id]) => id === addingColor.categoryId)?.[1] || 'this category'}
          categoryShapes={optionsFor(addingColor.categoryId)!.shapes}
          pickedShapeIds={[]}
          onClose={() => setAddingColor(null)}
          onAdded={(kind, id) => {
            if (kind === 'color') colorAdded(id);
            // A category read here (not on the order yet) re-reads its colours.
            const cid = addingColor.categoryId;
            if (loadedOptions[cid]) void loadOptions(cid, true);
            router.refresh();
          }}
        />
      )}
      {/* Order # and PDF controls share one row -- side by side on desktop,
          wraps to stacked on mobile (flex-wrap, no fixed widths). */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
        <h1 style={{ margin: 0 }}>Order #{orderId}</h1>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <button className="btn-ghost" onClick={generatePdf} disabled={generatingPdf}>
            {generatingPdf ? 'Generating…' : `Generate ${isQuotation ? 'quotation' : 'order'} PDF`}
          </button>
          <button
            className="btn-ghost"
            onClick={generateInvoice}
            disabled={generatingInvoice || !allItemsPriced}
            title={allItemsPriced ? undefined : INVOICE_BLOCKED_HINT}
          >
            {generatingInvoice ? 'Generating…' : 'Generate invoice'}
          </button>
          {!allItemsPriced && <span style={{ fontSize: 11, color: '#756e5c' }}>{INVOICE_BLOCKED_HINT}</span>}
          {currentInvoiceUrl && <PdfPreviewLink href={currentInvoiceUrl} title={`Invoice for order #${orderId}`}>View last invoice</PdfPreviewLink>}
        </div>
      </div>
      <PdfPreviewDialog file={pdfPreview} onClose={closePdfPreview} onDownload={previewIsOrder ? (name) => { setChosenPdfName(name); setAskAudience(true); } : undefined} />
      <DispatchSummaryDialog
        open={dispatchOpen}
        orderId={orderId}
        onClose={() => setDispatchOpen(false)}
        lines={items.filter((i) => i.quantity > 0 && i.requestType !== 'Request Quotation').map((i) => ({
          id: i.id,
          label: [i.colorName !== '—' ? i.colorName : null, [i.shapeName !== '—' ? i.shapeName : null, i.sizeMm !== '—' ? i.sizeMm : null].filter(Boolean).join(' '), i.categoryName].filter(Boolean).join(' · '),
          colorHex: i.colorId ? i.colorHex : null,
          quantity: i.quantity,
          unit: i.qtyUnit,
          sent: i.sentQty || 0,
          status: i.lineStatus || 'placed',
          china: i.china || []
        }))}
      />
      <PdfAudienceDialog
        open={askAudience}
        orderId={orderId}
        onClose={() => setAskAudience(false)}
        onCustomer={() => { if (pdfPreview) saveBlobUrl(pdfPreview.url, chosenPdfName || pdfPreview.fileName); }}
        onSupplierPdf={(file) => {
          // The supplier's copy replaces the customer one in the preview, to check and rename it too.
          if (pdfPreview) { const old = pdfPreview.url; setTimeout(() => URL.revokeObjectURL(old), 10_000); }
          setPreviewIsOrder(false);
          setPdfPreview(file);
        }}
        suppliers={supplierList
          .map((s) => ({ id: s.id, name: s.name, lines: items.filter((i) => i.supplierId === s.id).length }))
          .sort((a, b) => b.lines - a.lines || a.name.localeCompare(b.name))}
      />

      <section style={{ marginBottom: 20 }}>
        <p style={{ fontSize: 13, color: '#756e5c' }}>
          {editingDate ? (
            <span className="order-date-edit">
              <label>Order date <input type="date" value={dateValue} min={EARLIEST_ORDER_DATE} max={todayInIndia()} onChange={(e) => setDateValue(e.target.value)} /></label>
              <button type="button" className="btn" onClick={saveOrderDate} disabled={savingDate || !dateValue}>{savingDate ? 'Saving…' : 'Save'}</button>
              <button type="button" className="btn-ghost" onClick={() => { setEditingDate(false); setDateValue(todayInIndia(new Date(createdAt))); }}>Cancel</button>
            </span>
          ) : (
            <>Placed {fmtDate(createdAt)} <button type="button" className="order-date-change" onClick={() => setEditingDate(true)} aria-label="Change the order date">Change date</button></>
          )}
          {/* Every order is a purchase now; only an older quotation/mixed order says so. */}
          {requestType && requestType !== 'Place Order' && <> · <strong style={{ color: isQuotation ? 'var(--gold)' : undefined }}>{requestType}</strong></>}
          {customer && <> · <Link href={`/admin/customers/${customer.id}`} className="admin-table-link"><CustomerNameDisplay name={customer.name} company={customer.company} fallback={contactName || 'No name'} /></Link> · {customer.phone}{customer.phone_verified ? ' ✓' : ''}{customer.place ? ` · ${customer.place}` : ''}</>}
        </p>
        {comment && <p style={{ fontSize: 13, marginTop: 6 }}><strong>Comment:</strong> {comment}</p>}
        <OrderPhotosEditor orderId={orderId} initialPhotos={photos} ready={photosReady} />

        {customer && customerOrderHistory.length > 0 && (
          <div style={{ marginTop: 10 }}>
            <span style={{ fontSize: 11, color: 'var(--gold)', textTransform: 'uppercase', letterSpacing: 0.5 }}>
              This customer's last {customerOrderHistory.length} order{customerOrderHistory.length === 1 ? '' : 's'}
            </span>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
              {customerOrderHistory.map((o) => (
                <Link key={o.id} href={`/admin/orders/${o.id}`} className="tag-chip" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  #{o.id} <StatusTag status={o.status} stages={stages} />
                </Link>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Status, payment and notify consolidated into one row (was 3 separate
          sections with their own "Update" buttons) -- both selects auto-save
          on change, and the old Update-button slot is now the manual
          WhatsApp notify with its preview tucked directly below. */}
      {statusValue === 'cancelled' && (
        <p role="status" style={{ background: '#f8e2e0', color: '#a3372c', border: '1px solid #e9c1bc', borderRadius: 8, padding: '10px 14px', fontSize: 14, margin: '0 0 14px' }}>
          <strong>Cancelled and archived.</strong> Hidden from the Orders list and its filters. Pick another status below to reopen it.
        </p>
      )}
      <section style={{ marginBottom: 24 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 20, alignItems: 'flex-end' }}>
          <div>
            <h3 className="section-label">Status</h3>
            <select value={statusValue} onChange={(e) => updateStatus(e.target.value)} disabled={busy} style={{ fontSize: 13 }}>
              {statusChoices(stages, statusValue).map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
            </select>
          </div>
          {statusValue !== 'cancelled' && (
            <button
              type="button"
              className="btn-danger"
              disabled={busy}
              onClick={async () => {
                if (await confirmAction(`Cancel order #${orderId} and archive it? It leaves the Orders list and its filters; find it under “Archived (cancelled)”. Change the status back any time to reopen it.`, { label: 'Cancel & archive', danger: true })) updateStatus('cancelled');
              }}
            >
              Cancel &amp; archive
            </button>
          )}
          <div>
            <h3 className="section-label">Courier</h3>
            <select
              value={courierValue}
              onChange={(e) => updateDispatch({ courier: e.target.value })}
              disabled={busy || !dispatchReady}
              style={{ fontSize: 13, maxWidth: 200 }}
              aria-label="Courier"
            >
              <option value="">Not chosen</option>
              {/* A name since removed from the list still shows on this order. */}
              {courierValue && !couriers.includes(courierValue) && <option value={courierValue}>{courierValue}</option>}
              {couriers.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div>
            <h3 className="section-label">Payment status</h3>
            <select value={paymentValue} onChange={(e) => updatePayment(e.target.value)} disabled={busy} style={{ fontSize: 13 }}>
              {PAYMENT_STATUS_OPTIONS.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
            </select>
          </div>
          <div>
            <button className="btn-ghost" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }} onClick={notifyViaWhatsApp} disabled={!manualWaUrl} title={manualWaUrl ? undefined : 'No phone number on file for this order'}>
              <WhatsAppIcon size={14} /> Notify
            </button>
            {/* Silently doing nothing here read as "Notify is broken" -- this is
                the actual reason: a guest order with no linked customer phone
                has nothing to send a WhatsApp message to. */}
            {!manualWaUrl && <p style={{ fontSize: 11, color: '#756e5c', margin: '4px 0 0' }}>No phone number on file -- can't notify via WhatsApp.</p>}
            {manualWaUrl && pinMissing && customer && (
              <p style={{ fontSize: 11, color: '#a3341f', margin: '4px 0 0' }}>
                No login PIN set for this buyer, so the PIN line is left out. <a href={`/admin/customers/${customer.id}#pw-heading`}>Set PIN</a>
              </p>
            )}
          </div>
        </div>
        <label className="dispatch-jaipur">
          <input
            type="checkbox"
            checked={jaipurValue}
            onChange={(e) => updateDispatch({ fromJaipur: e.target.checked })}
            disabled={busy || !dispatchReady}
          />
          <span>
            <strong>Dispatch from Jaipur</strong>
            <small>Skips the China stages: Order received &rarr; Dispatched from Jaipur. Only you see this switch.</small>
          </span>
        </label>
        {!dispatchReady && <p style={{ fontSize: 11, color: '#756e5c', margin: '4px 0 0' }}>Courier and Jaipur dispatch need a database update before they can be saved.</p>}
        {manualWaUrl && (
          <details style={{ marginTop: 10 }}>
            <summary style={{ fontSize: 12, color: '#756e5c', cursor: 'pointer' }}>Preview WhatsApp update</summary>
            <p style={{ fontSize: 11.5, color: '#756e5c', margin: '6px 0 0' }}>Wording is set per stage in <a href="/admin/orders/stages">Stages &amp; messages</a>{jaipurValue ? ' (Jaipur dispatch)' : ''}.</p>
            <p style={{ fontSize: 12 }}>To: {customer?.phone}</p>
            <pre style={{ whiteSpace: 'pre-wrap', fontFamily: 'inherit', fontSize: 12.5 }}>{new URL(manualWaUrl).searchParams.get('text')}</pre>
          </details>
        )}
      </section>

      {toast && <p role="status" aria-live="polite" style={{ fontSize: 12.5, color: 'var(--gold)', marginBottom: 16 }}>{toast}</p>}

      <section style={{ marginBottom: 24 }}>
        <h3 style={{ fontSize: 14, color: 'var(--gold)', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 10 }}>Line items</h3>
        <p style={{ fontSize: 11.5, color: '#756e5c', marginBottom: 8 }}>Supplier and cost price (CP) stay internal: never shown to the customer, in the PDF or in their order history. Selling price (SP) is the customer price used in the PDF.</p>
        {items.length > 0 && !editingAll && (
          <button type="button" className="btn admin-order-edit-all" onClick={startEditAll}>Edit order</button>
        )}
        <LineFilterBar
          lines={filterLines}
          filter={lineFilter}
          onChange={setLineFilter}
          supplierName={(id) => supplierList.find((s) => s.id === id)?.name || 'Supplier'}
          matchCount={visibleItems.length}
        />
        {items.length > 1 && (
          <div className={`admin-order-supplier-all${filtersOn || pickedItems.length ? ' is-scoped' : ''}`}>
            <span>{filtersOn || pickedItems.length ? `Supplier for ${targetScope}` : 'Supplier for the whole order'}</span>
            <IconSelect
              options={[
                ...supplierList.map((s) => ({ id: s.id, name: s.name })),
                ...tallyChoices.map((t, n) => ({ id: -(n + 1), name: `${t.name} · Tally${t.country ? ` (${t.country})` : ''}` }))
              ]}
              value={targetSupplierId || 'all'}
              onChange={(v) => void setOrderSupplier(v)}
              allLabel={savingOrderSupplier ? 'Saving…' : !visibleItems.length ? 'No lines match' : targetSuppliers.length > 1 ? 'Different per line' : 'Not assigned'}
              searchable
              onAddNew={(typed) => void setOrderSupplier({ typed })}
              addNewNoun="supplier"
            />
            <small>{pickedItems.length
              ? `Only the ticked lines change.${hasOpenEdits ? ' Saved with Save changes.' : ''}`
              : filtersOn
              ? `Only the lines shown below change.${hasOpenEdits ? ' Saved with Save changes.' : ''}`
              : hasOpenEdits ? 'Applies to every line; saved with Save changes.' : 'Sets every line at once. Use Filter lines or tick lines to set a supplier for some lines only.'}</small>
          </div>
        )}
        {items.length > 0 && (
          <>
            {items.some((i) => i.lineStatus) && (
              <div className="line-status-counts" role="group" aria-label="Lines by status">
                {LINE_STATUSES.map((s) => {
                  const count = items.filter((i) => (i.lineStatus || 'placed') === s).length;
                  const on = lineFilter.status.length === 1 && lineFilter.status[0] === s;
                  return (
                    <button key={s} type="button" className={`line-status-count line-status--${s}${on ? ' is-on' : ''}`} aria-pressed={on} disabled={!count && !on}
                      onClick={() => setLineFilter({ ...lineFilter, status: on ? [] : [s] })}>
                      {LINE_STATUS_LABEL[s]} <strong>{count}</strong>
                    </button>
                  );
                })}
                {(() => {
                  const flagged = items.filter((i) => i.needsCheck).length;
                  const on = lineFilter.flag.length === 1 && lineFilter.flag[0] === 'flagged';
                  return flagged > 0 || on ? (
                    <button type="button" className={`line-status-count line-status--flag${on ? ' is-on' : ''}`} aria-pressed={on}
                      onClick={() => setLineFilter({ ...lineFilter, flag: on ? [] : ['flagged'] })}>
                      🚩 Flagged <strong>{flagged}</strong>
                    </button>
                  ) : null;
                })()}
                <button type="button" className="line-status-count line-status--view" onClick={() => setDispatchOpen(true)}>
                  📦 Dispatch view
                </button>
              </div>
            )}
            <div className="line-bulk-pick">
              <label>
                <input type="checkbox" checked={allShownPicked} onChange={(e) => togglePicked(visibleItems.map((i) => i.id), e.target.checked)} />
                {filtersOn ? `Tick all ${visibleItems.length} shown` : `Tick all ${items.length} lines`}
              </label>
              {pickedItems.length > 0 && (
                <button type="button" className="link-button" onClick={() => setPickedLineIds(new Set())}>Clear {pickedItems.length} ticked</button>
              )}
            </div>
            <LineBulkChange targets={bulkTargets} optionsFor={optionsFor} scopeText={targetScope} onApply={stageBulkChange} />
            {!hasOpenEdits && (
              <LineBulkUpdate
                orderId={orderId}
                targets={supplierTargets.map((i) => ({
                  id: i.id,
                  quantity: i.quantity,
                  unitPrice: i.unitPrice ?? null,
                  costPrice: i.costPrice ?? null,
                  supplierId: i.supplierId || null,
                  specialQty: isRainbowStrip(i.orderSpecs) || i.orderSpecs?.kind === 'carat'
                }))}
                scopeText={targetScope}
                statusReady={items.some((i) => i.lineStatus)}
                  onDone={(message, ok) => { setToast(message); if (ok) { setJustUpdated(true); router.refresh(); } }}
              />
            )}
          </>
        )}
        {(() => {
          const renderRow = (i: Item) => {
            const rowEditing = editingRowIds.has(i.id);
            const rowCategory = rowCategoryIds[i.id] ?? i.categoryId;
            // A strip or drill line keeps its own composer; moved elsewhere it is an ordinary line.
            const rowSpecial = rowCategory === i.categoryId ? specialCategory(i.categoryId) : null;
            const opts = optionsFor(rowCategory);
            const optsLoading = rowEditing && !opts && loadingOptionIds.includes(rowCategory);
            const sizesForShape = opts?.sizes.filter((s) => s.shapeId === shapeIds[i.id]) || [];
            const usualHere = usualInCategory(usual, rowCategory);
            const lastHere = lastOrderInCategory(usual, rowCategory);
            return (
              <tr key={i.id} className={pickedLineIds.has(i.id) ? 'line-picked' : undefined}>
                <td style={{ whiteSpace: 'nowrap' }}>
                  <input
                    type="checkbox"
                    className="line-pick-box"
                    checked={pickedLineIds.has(i.id)}
                    onChange={(e) => togglePicked([i.id], e.target.checked)}
                    aria-label={`Tick ${i.shapeName} ${i.sizeMm}mm ${i.colorName}`}
                  />
                  {/* Several lines open: one "Save changes" for all of them (a
                      single-line save would refresh and drop the others). */}
                  {rowEditing && (editingRowIds.size > 1 || newLines.length > 0) ? null : <button
                    type="button"
                    className="btn-ghost"
                    aria-label={rowEditing ? `Save ${i.shapeName} ${i.sizeMm}mm ${i.colorName}` : `Edit ${i.shapeName} ${i.sizeMm}mm ${i.colorName}`}
                    style={{ padding: '3px 7px', fontSize: 13 }}
                    disabled={savingRowId === i.id}
                    onClick={() => rowEditing ? saveRow(i) : startRowEdit(i)}
                  >
                    {savingRowId === i.id ? '…' : rowEditing ? '💾' : '✏️'}
                  </button>}
                </td>
                <td>
                  {/* Phones hide the first column; the tick sits in the pinned Category cell there. */}
                  <input
                    type="checkbox"
                    className="line-pick-box line-pick-box--phone"
                    checked={pickedLineIds.has(i.id)}
                    onChange={(e) => togglePicked([i.id], e.target.checked)}
                    aria-label={`Tick ${i.shapeName} ${i.sizeMm}mm ${i.colorName}`}
                  />
                  {rowEditing ? (
                    <select aria-label="Category" value={rowCategory} onChange={(e) => changeRowCategory(i, Number(e.target.value))} style={rowInputStyle}>
                      <UsualOptions options={categoryChoiceList} usualIds={usualCategoryIds(usual)} recentIds={usual.lastOrder?.categoryIds} render={(c) => <option key={c.id} value={c.id}>{c.name}</option>} />
                    </select>
                  ) : i.categoryName}
                  {optsLoading && <small style={{ display: 'block', color: '#756e5c' }}>Loading…</small>}
                </td>
                <td>
                  {rowEditing && !rowSpecial && opts ? (
                    <select value={shapeIds[i.id] ?? ''} onChange={(e) => { const id = Number(e.target.value); setShapeIds({ ...shapeIds, [i.id]: id }); if (!opts.sizes.some((x) => x.id === sizeIds[i.id] && x.shapeId === id)) setSizeIds((cur) => { const n = { ...cur }; delete n[i.id]; return n; }); }} style={rowInputStyle}>
                      {!shapeIds[i.id] && <option value="">Choose shape</option>}
                      <UsualOptions options={opts.shapes} usualIds={usualHere.shapeIds} recentIds={lastHere.shapeIds} render={(s) => <option key={s.id} value={s.id}>{s.name}</option>} />
                    </select>
                  ) : i.shapeName}
                </td>
                <td>
                  {rowEditing && !rowSpecial && opts ? (
                    <select value={sizeIds[i.id] ?? ''} onChange={(e) => setSizeIds({ ...sizeIds, [i.id]: Number(e.target.value) })} style={rowInputStyle}>
                      {!sizeIds[i.id] && <option value="">Choose size</option>}
                      <UsualOptions options={sizesForShape} usualIds={usualSizeIds(sizesForShape, usualHere.sizeKeys)} recentIds={usualSizeIds(sizesForShape, lastHere.sizeKeys)} render={(s) => <option key={s.id} value={s.id}>{s.sizeMm} mm</option>} />
                    </select>
                  ) : `${i.sizeMm} mm`}
                </td>
                <td>
                  {rowEditing && !rowSpecial && opts && rowCategory !== 34 ? (
                    <select value={colorIds[i.id] ?? ''} onChange={(e) => e.target.value === ADD_COLOR ? setAddingColor({ categoryId: rowCategory, row: i.id }) : setColorIds({ ...colorIds, [i.id]: Number(e.target.value) })} style={rowInputStyle}>
                      {!colorIds[i.id] && <option value="">Choose colour</option>}
                      <UsualOptions options={opts.colors} usualIds={usualHere.colorIds} recentIds={lastHere.colorIds} render={(c) => <option key={c.id} value={c.id}>{c.name}</option>} />
                      {rowCategory !== ANY_CATEGORY_ID && <option value={ADD_COLOR}>+ Add a colour…</option>}
                    </select>
                  ) : (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <i style={{ display: 'inline-block', width: 10, height: 10, borderRadius: '50%', background: i.colorHex }} />
                      {i.colorName}{i.orderSpecs && <small style={{display:"block"}}>{specText(i.orderSpecs,quantities[i.id] ?? i.quantity)}</small>}{i.note && <small className="po-line-note-text">Note: {i.note}</small>}
                    </span>
                  )}
                </td>
                <td>
                  {rowEditing ? (
                    <label>{isRainbowStrip(i.orderSpecs)?'Strips':i.orderSpecs?.kind==='carat'?'Carats (ct)':i.qtyUnit ? i.qtyUnit[0].toUpperCase() + i.qtyUnit.slice(1) : 'Pieces'}<input
                      type="text"
                      inputMode="numeric"
                      aria-label={isRainbowStrip(i.orderSpecs)?'Number of strips':i.orderSpecs?.kind==='carat'?'Weight in carats':`Quantity in ${i.qtyUnit || 'pieces'}`} value={quantities[i.id] ? quantities[i.id] / quantityFactor(i.orderSpecs) : ''} placeholder="Later"
                      onChange={(e) => setQuantities({ ...quantities, [i.id]: (parseInt(e.target.value.replace(/\D/g, ''), 10) || 0) * quantityFactor(i.orderSpecs) })}
                      style={{ maxWidth: 70, ...rowInputStyle }}
                    /></label>
                  ) : (
                    <>
                      {i.quantity === 0 ? <em style={{ color: 'var(--gold)' }}>{orderQtyText(0)}</em> : orderQtyText(i.quantity, i.qtyUnit)}
                      {i.tracked && i.quantity > 0 && i.requestType !== 'Request Quotation' && (
                        <LineFulfilment key={`${i.id}-${i.sentQty}-${i.needsCheck}-${i.lineStatus}`} itemId={i.id} quantity={i.quantity} initialSent={i.sentQty || 0} initialCheck={!!i.needsCheck} initialStatus={i.lineStatus ?? null} unit={i.qtyUnit} compact />
                      )}
                    </>
                  )}
                </td>
                <td>
                  {rowEditing ? (
                    <IconSelect
                      // Saved suppliers first, then Tally ledgers not saved yet
                      // (negative ids: picking one saves it, then assigns it).
                      options={[
                        ...supplierList.filter((supplier) => supplier.categoryIds.length === 0 || supplier.categoryIds.includes(i.categoryId)).map((s) => ({ id: s.id, name: s.name })),
                        ...tallyChoices.map((t, n) => ({ id: -(n + 1), name: `${t.name} · Tally${t.country ? ` (${t.country})` : ''}` }))
                      ]}
                      value={supplierIds[i.id] || 'all'}
                      onChange={(v) => {
                        if (typeof v === 'number' && v < 0) { const t = tallyChoices[-v - 1]; if (t) void pickNewSupplier(i.id, t.name); return; }
                        setSupplierIds({ ...supplierIds, [i.id]: v === 'all' ? '' : v });
                      }}
                      allLabel="Not assigned"
                      searchable
                      onAddNew={(typed) => void pickNewSupplier(i.id, typed)}
                      addNewNoun="supplier"
                      fixedPanel
                    />
                  ) : (
                    supplierList.find((s) => s.id === supplierIds[i.id])?.name || 'Not assigned'
                  )}
                </td>
                <td>
                  {rowEditing ? (
                    <input type="text" inputMode="decimal" placeholder="Optional" value={costPrices[i.id] ?? ''} onChange={(event) => setCostPrices({ ...costPrices, [i.id]: event.target.value.replace(/[^\d.]/g, '') })} aria-label={`Cost price for ${i.categoryName} ${i.shapeName}`} style={{ maxWidth: 70, ...rowInputStyle }} />
                  ) : (
                    costPrices[i.id] ? `₹${costPrices[i.id]}` : '—'
                  )}
                </td>
                <td>
                  {rowEditing ? (
                    <input
                      type="text"
                      inputMode="decimal"
                      placeholder="Optional"
                      value={prices[i.id] ?? ''}
                      onChange={(e) => setPrices({ ...prices, [i.id]: e.target.value.replace(/[^\d.]/g, '') })}
                      aria-label={`Selling price in INR for ${i.categoryName} ${i.shapeName} ${i.sizeMm} mm ${i.colorName}`}
                      style={{ maxWidth: 80, ...rowInputStyle }}
                    />
                  ) : (
                    prices[i.id] ? money(Number(prices[i.id])) : '—'
                  )}
                  <TallyPriceHint
                    prices={tally.reply?.results?.[String(i.id)]}
                    party={tally.reply?.party}
                    onUse={rowEditing ? (rate) => setPrices((p) => ({ ...p, [i.id]: String(rate) })) : undefined}
                  />
                </td>
                {hasPricing && (
                  <td>{prices[i.id] ? money((parseFloat(prices[i.id]) || 0) * i.quantity) : '—'}</td>
                )}
                <td>
                  <button type="button" className="btn-danger" style={{ padding: '3px 7px', fontSize: 11 }} disabled={removingRowId === i.id} onClick={() => removeRow(i)}>
                    {removingRowId === i.id ? '…' : '🗑'}
                  </button>
                </td>
              </tr>
            );
          };

          const renderTable = (rowItems: Item[], includeNewLines: boolean) => (
            <>
            <p className="admin-order-lines-hint">Scroll the table sideways for supplier, CP and SP. Category stays pinned.</p>
            <div className="admin-order-lines-table" tabIndex={0} role="region" aria-label="Order line items">
              <table>
                <thead>
                  <tr><th></th><th>Category</th><th>Shape/Cut</th><th>Size</th><th>Color</th><th>Qty</th><th>Supplier</th><th>CP (₹)</th><th>SP</th>{hasPricing && <th>Line total</th>}<th></th></tr>
                </thead>
                <tbody>
                  {rowItems.map(renderRow)}
                  {includeNewLines && newLines.map((l) => {
                    const opts = optionsFor(l.categoryId);
                    const sizesForShape = opts?.sizes.filter((s) => s.shapeId === l.shapeId) || [];
                    const usualHere = usualInCategory(usual, l.categoryId);
                    const lastHere = lastOrderInCategory(usual, l.categoryId);
                    const categoryChoices = <UsualOptions options={categoryChoiceList} usualIds={usualCategoryIds(usual)} recentIds={usual.lastOrder?.categoryIds} render={(c) => <option key={c.id} value={c.id}>{c.name}</option>} />;
                    if(specialCategory(l.categoryId)&&opts)return <tr key={l.tempId}><td colSpan={10 + (hasPricing ? 1 : 0)}>
                      <select aria-label="New line category" value={l.categoryId} onChange={e=>updateNewLine(l.tempId,{categoryId:Number(e.target.value),orderSpecs:undefined,shapeId:'',sizeId:'',colorId:'',quantity:''})}>{categoryChoices}</select>
                      {l.orderSpecs?<p>{specText(l.orderSpecs,Number(l.quantity))} · {l.quantity} pcs <button onClick={()=>updateNewLine(l.tempId,{orderSpecs:undefined})}>Change options</button></p>:<SpecialOrderComposer showRequestType={false} key={l.categoryId} categoryId={l.categoryId} categoryName={allCategories.find((c)=>c.id===l.categoryId)?.name||orderCategories.find(([id])=>id===l.categoryId)?.[1]||''} shapes={opts.shapes} sizes={opts.sizes} colors={opts.colors} onAdd={line=>updateNewLine(l.tempId,{shapeId:line.shapeId,sizeId:line.sizeId,colorId:line.colorId,quantity:String(line.qty),orderSpecs:line.orderSpecs})}/>}
                      <button type="button" onClick={()=>removeNewLine(l.tempId)}>Remove new line</button>
                    </td></tr>;
                    return (
                      <tr key={l.tempId}>
                        <td />
                        <td><select aria-label="New line category" value={l.categoryId} onChange={e=>updateNewLine(l.tempId,{categoryId:Number(e.target.value),shapeId:'',sizeId:'',colorId:'',quantity:'',orderSpecs:undefined})}>{categoryChoices}</select></td>
                        <td>
                          <select value={l.shapeId} onChange={(e) => updateNewLine(l.tempId, { shapeId: e.target.value ? Number(e.target.value) : '', sizeId: '' })} style={{ fontSize: 12 }}>
                            <option value="">Choose shape</option>
                            <UsualOptions options={opts?.shapes || []} usualIds={usualHere.shapeIds} recentIds={lastHere.shapeIds} render={(s) => <option key={s.id} value={s.id}>{s.name}</option>} />
                          </select>
                        </td>
                        <td>
                          <select value={l.sizeId} onChange={(e) => updateNewLine(l.tempId, { sizeId: e.target.value ? Number(e.target.value) : '' })} disabled={!l.shapeId} style={{ fontSize: 12 }}>
                            <option value="">Choose size</option>
                            <UsualOptions options={sizesForShape} usualIds={usualSizeIds(sizesForShape, usualHere.sizeKeys)} recentIds={usualSizeIds(sizesForShape, lastHere.sizeKeys)} render={(s) => <option key={s.id} value={s.id}>{s.sizeMm} mm</option>} />
                          </select>
                        </td>
                        <td>
                          <select disabled={l.categoryId === 34} value={l.colorId} onChange={(e) => e.target.value === ADD_COLOR ? setAddingColor({ categoryId: l.categoryId, tempId: l.tempId }) : updateNewLine(l.tempId, { colorId: e.target.value ? Number(e.target.value) : '' })} style={{ fontSize: 12 }}>
                            <option value="">Choose color</option>
                            <UsualOptions options={opts?.colors || []} usualIds={usualHere.colorIds} recentIds={lastHere.colorIds} render={(c) => <option key={c.id} value={c.id}>{c.name}</option>} />
                            {opts && l.categoryId !== ANY_CATEGORY_ID && <option value={ADD_COLOR}>+ Add a colour…</option>}
                          </select>
                        </td>
                        <td>
                          <input
                            type="text"
                            inputMode="numeric"
                            placeholder="Qty (later)"
                            aria-label="Quantity, can be left empty and added later"
                            value={l.quantity}
                            onChange={(e) => updateNewLine(l.tempId, { quantity: e.target.value.replace(/\D/g, '') })}
                            style={{ maxWidth: 80, fontSize: 13 }}
                          />
                        </td>
                        <td /><td /><td />
                        {hasPricing && <td />}
                        <td>
                          <button type="button" className="btn-danger" onClick={() => removeNewLine(l.tempId)}>Remove</button>
                        </td>
                      </tr>
                    );
                  })}
                  {rowItems.length === 0 && !(includeNewLines && newLines.length > 0) && (
                    <tr><td colSpan={10 + (hasPricing ? 1 : 0)} style={{ textAlign: 'center', color: '#756e5c', padding: 20 }}>{filtersOn ? 'No lines match the filters.' : 'No lines yet.'}</td></tr>
                  )}
                </tbody>
              </table>
            </div>
            </>
          );

          return (
            <>
              <TallyPartyBar customerId={customer?.id ?? null} {...tally} />
              {renderTable(regularItems, true)}
              {quotationItems.length > 0 && (
                <div style={{ marginTop: 20 }}>
                  <h4 style={{ fontSize: 13, color: 'var(--gold)', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 8 }}>Provide quotation</h4>
                  {renderTable(quotationItems, false)}
                </div>
              )}
              {hasPricing && (
                <p style={{ textAlign: 'right', fontSize: 13, marginTop: 10 }}>
                  <strong>{items.every(item => prices[item.id]?.trim()) ? 'Total' : 'Priced lines subtotal'}: {money(grandTotal)}</strong>
                </p>
              )}
            </>
          );
        })()}

        {hasOpenEdits && (
          <div className="admin-order-save-bar" role="region" aria-label="Unsaved order changes">
            <span>{editingAll ? 'Editing the whole order' : `Editing ${editingRowIds.size + newLines.length} line${editingRowIds.size + newLines.length === 1 ? '' : 's'}`}</span>
            <button type="button" className="btn" onClick={saveAllChanges} disabled={savingAll}>{savingAll ? 'Saving…' : 'Save changes'}</button>
            <button type="button" className="btn-ghost" onClick={cancelAllEdits} disabled={savingAll}>Cancel</button>
          </div>
        )}

        <div style={{ marginTop: 14, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <button type="button" className="btn-ghost" onClick={addNewLine}>+ Add line</button>
          <span style={{ fontSize: 11.5, color: '#756e5c' }}>Category and quantity are optional: leave them for later and edit the line any time.</span>
        </div>

        <PacketWeights
          key={JSON.stringify(packetWeights)}
          orderId={orderId}
          lines={items.filter((i) => i.requestType !== 'Request Quotation')}
          saved={packetWeights}
          defaultUnitOf={weightUnitOf}
          onSaved={(message) => { setToast(message); setJustUpdated(true); router.refresh(); }}
        />

        {justUpdated && (
          <div className="card" style={{ marginTop: 16, padding: 14 }}>
            <p style={{ fontSize: 13, marginBottom: 8 }}>This order was just updated. Send the customer the latest version?</p>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="btn-ghost" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }} onClick={sendUpdatedOrderViaWhatsApp} disabled={!manualWaUrl}><WhatsAppIcon size={14} /> Send via WhatsApp</button>
              <button className="btn-ghost" onClick={generatePdf} disabled={generatingPdf}>{generatingPdf ? 'Generating…' : 'Send PDF'}</button>
              <button className="btn-ghost" onClick={() => setJustUpdated(false)}>Dismiss</button>
            </div>
          </div>
        )}
      </section>

      <section>
        <h3 style={{ fontSize: 14, color: 'var(--gold)', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 10 }}>Notes &amp; timeline</h3>
        <div style={{ display: 'flex', gap: 8, marginBottom: 14, maxWidth: 520 }}>
          <textarea rows={2} placeholder="Add a note..." value={noteText} onChange={(e) => setNoteText(e.target.value)} style={{ flex: 1, fontSize: 13 }} />
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 18 }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5 }}>
            <input type="checkbox" checked={internalOnly} onChange={(e) => setInternalOnly(e.target.checked)} />
            Internal only (hidden from customer)
          </label>
          <button className="btn" onClick={addNote} disabled={busy || !noteText.trim()}>Add note</button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {timeline.length === 0 && <p style={{ fontSize: 12.5, color: '#756e5c' }}>No history yet.</p>}
          {timeline.map((t, i) => (
            <div key={i} className="card" style={{ padding: '10px 14px', fontSize: 13 }}>
              {t.type === 'status' ? (
                <span><strong>Status updated:</strong> {t.label} {t.messageSent && <span style={{ fontSize: 11, color: '#756e5c' }}>(WhatsApp action recorded; delivery unverified)</span>}</span>
              ) : (
                <span>
                  <strong>{t.author === 'admin' ? 'Admin' : t.author === 'customer' ? 'Customer' : 'System'}:</strong> {t.message}
                  {t.internalOnly && <span className="tag-chip" style={{ marginLeft: 8, fontSize: 10 }}>Internal only</span>}
                </span>
              )}
              <div style={{ fontSize: 11, color: '#756e5c', marginTop: 3 }}>{fmtDate(t.at)}</div>
            </div>
          ))}
        </div>
      </section>
      {hasOpenEdits && <div className="admin-order-save-bar-space" aria-hidden="true" />}
    </div>
  );
}

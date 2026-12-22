'use client';
import { QUOTATIONS_ENABLED, ANY_CATEGORY_ID, ANY_CATEGORY_NAME } from '@/lib/cart-storage';
import { orderQtyText } from '@/lib/quantity-field';
import SpecialOrderComposer from '@/components/SpecialOrderComposer';
import PasteListDialog from '@/components/PasteListDialog';
import type { PastedLine } from '@/lib/paste-order';
import { cleanLineNote } from '@/lib/line-note';
import {specialCategory,specKey,specText,gradeSpec,specGrade,type OrderSpecs} from '@/lib/order-specs';
import { weightText } from '@/lib/size-weights';

import IconSelect from '@/components/IconSelect';
import { facetAvailability, pickedSizeRows, sizeGroupsOf } from '@/lib/faceted-picker';
import { incompatibleShapeIds, NO_SHARED_SIZE_NOTE, NO_SHARED_SIZE_REASON } from '@/lib/shape-size-compat';
import { cleanLastOrder, usualDropdownIds, EMPTY_USUAL, type LastOrder, type UsualSource } from '@/lib/usual-picks';
import { categoryIconUrl } from '@/lib/category-icons';
import { useEffect, useMemo, useRef, useState } from 'react';
import { TallyPartyBar, TallyPriceHint, useTallyPrices } from '@/components/admin/TallyPriceHints';
import TallyPriceList from '@/components/admin/TallyPriceList';
import { useRouter } from 'next/navigation';
import type { CategoryPricing } from '@/lib/pricing-calc';
import { lineInrPrice } from '@/lib/pricing-calc';
import { maskPhone } from '@/lib/mask';
import SimilarCustomers from '@/components/admin/SimilarCustomers';
import { findSimilarCustomers } from '@/lib/customer-match';
import MatchText from '@/components/MatchText';
import { adminColorLabel } from '@/lib/color-admin-codes';
import ColorSwatch from '@/components/ColorSwatch';
import { planQuantities } from '@/lib/qty-mode';
import { expandQtyShorthand } from '@/lib/quantity';
import { shapeAbbrevs } from '@/lib/shape-abbrev';
import { groupSizeLabel, shapeSizeLabel } from '@/lib/size-label';
import AddOptionDialog, { type AddKind } from '@/components/admin/AddOptionDialog';
import AddCategoryDialog from '@/components/admin/AddCategoryDialog';
import { confirmAction, notify } from '@/components/admin/AdminDialogs';
import type { DraftPayload } from '@/lib/order-draft-payload';
import { EARLIEST_ORDER_DATE, todayInIndia } from '@/lib/order-date';
import OrderPhotoPicker from '@/components/OrderPhotoPicker';
import LineFilterBar from '@/components/admin/LineFilterBar';
import { isFiltered, matchesLineFilter, NO_LINE_FILTER, type LineFilter } from '@/lib/line-filter';
import { ownColorsBySize } from '@/lib/shape-colors';
import { categoriesForPicks, colorsBySizeRow, type CategoryCarries } from '@/lib/any-category-facets';

type Category = { id: number; num: number; name: string; slug: string | null };
type Customer = { id: number; name: string | null; phone: string | null; company: string | null; place: string | null };

const CUSTOMER_LIMIT = 20;
const customerTitle = (c: Customer) => c.name?.trim() || c.company?.trim() || 'No name';
/** The muted second line: phone, company (unless it is already the title) and place. */
const customerDetails = (c: Customer) => {
  const company = c.company?.trim();
  const showCompany = company && company.toLowerCase() !== customerTitle(c).toLowerCase();
  return [maskPhone(c.phone), showCompany ? company : null, c.place?.trim()].filter(Boolean) as string[];
};
type Options = {
  shapes: { id: number; name: string; iconKey?: string | null; refPhotoUrl?: string | null; notLinked?: boolean }[];
  colors: { id: number; name: string; hex: string | null; refPhotoUrl?: string | null; adminCode?: string | null }[];
  sizes: { id: number; shapeId: number; sizeMm: string; weightOptions?: string[] }[];
  pricing?: CategoryPricing;
  /** Whole-catalogue lists only: what each category carries. */
  categories?: CategoryCarries[];
};

// Matches a plain "1" / "1.5", or a compound "AxB"/"A*B" -- same rule as the
// customer-facing pickers, so a mixed size list sorts identically everywhere.
function strictSizeNum(s: string): number {
  const m = s.trim().match(/^(\d+(?:\.\d+)?)\s*(?:[xX*]\s*\d+(?:\.\d+)?)?$/);
  return m ? parseFloat(m[1]) : NaN;
}
type CartItem = {
  orderSpecs?: OrderSpecs;
  id: string;
  categoryId: number;
  categoryName: string;
  shapeId: number;
  shapeName: string;
  sizeId: number;
  sizeMm: string;
  colorId: number;
  colorName: string;
  /** The owner's own code, shown here only -- never sent with the order. */
  colorCode?: string | null;
  qty: number;
  note?: string | null;
  /** Internal only: who this line is bought from. Never shown to the buyer. */
  supplierId?: number | null;
  /** Selling rate in ₹ per piece, set from the price list; saved as the line's price. */
  rate?: number | null;
};
type SupplierChoice = { id: number; name: string; categoryIds: number[] };

export default function AdminOrderBuilder({ allCategories: initialCategories, allCustomers, initialCustomerId = null, repeatItems = [], initialRequestType = 'Place Order', usualByCustomer = {}, initialDraft = null, suppliers = [], tallySuppliers = [], categoryTypes = {}, initialFor = 'customer', initialSupplierId = null }: { initialFor?: 'customer' | 'supplier'; initialSupplierId?: number | null; categoryTypes?: Record<number, string[]>; suppliers?: SupplierChoice[]; tallySuppliers?: { name: string; country: string | null }[]; allCategories: Category[]; allCustomers: Customer[]; initialCustomerId?: number | null; repeatItems?: CartItem[]; initialRequestType?: string; usualByCustomer?: Record<number, UsualSource>; initialDraft?: { id: number; payload: DraftPayload } | null }) {
  const router = useRouter();
  const draft = initialDraft?.payload;

  // Who the order is for: a buyer (an order in Orders) or a supplier (an
  // order placed with them, saved under China orders & dispatch).
  const [orderFor, setOrderFor] = useState<'customer' | 'supplier'>(draft ? 'customer' : initialFor);
  const forSupplier = orderFor === 'supplier';
  const [orderSupplierId, setOrderSupplierId] = useState<number | null>(initialSupplierId);
  const [customerMode, setCustomerMode] = useState<'existing' | 'new'>(draft?.customerMode ?? 'existing');
  const [customerSearch, setCustomerSearch] = useState('');
  const [selectedCustomerId, setSelectedCustomerId] = useState<number | null>(draft ? draft.selectedCustomerId : initialCustomerId);
  const [newName, setNewName] = useState(draft?.newName ?? '');
  const [newPhone, setNewPhone] = useState(draft?.newPhone ?? '');

  const [pickCategoryId, setPickCategoryId] = useState<number | 'all'>('all');
  // Type within the category (Ruby: TSP, OSP, Chatam, Pota, Glass Filled),
  // starting on the first -- the default the server also applies.
  const pickTypes = pickCategoryId === 'all' ? [] : categoryTypes[pickCategoryId] || [];
  const [pickType, setPickType] = useState('');
  const lineType = pickTypes.includes(pickType) ? pickType : pickTypes[0] || '';
  const [optionsCache, setOptionsCache] = useState<Record<number, Options>>({});
  const [loadingOptions, setLoadingOptions] = useState(false);
  // Multi-select, matching the customer-facing pickers: one pass can add every
  // shape x colour x size the buyer asked for over the phone, instead of
  // re-picking the category for each line.
  const [pickShapeIds, setPickShapeIds] = useState<number[]>([]);
  const [pickSizeIdxs, setPickSizeIdxs] = useState<number[]>([]);
  const [pickColorIds, setPickColorIds] = useState<number[]>([]);
  const [pickQty, setPickQty] = useState('');
  // Same as the buyer's order form: one quantity for every line the picks
  // make, or a different quantity against each.
  const [qtyEach, setQtyEach] = useState(false);
  const [lineQty, setLineQty] = useState<Record<string, string>>({});

  const [cart, setCart] = useState<CartItem[]>((draft?.cart as CartItem[] | undefined) ?? repeatItems);
  // Lines just added: listed first and briefly highlighted, with the list
  // scrolled back to the top so they are in view (owner, 2026-12-07).
  const [freshIds, setFreshIds] = useState<Set<string>>(new Set());
  const cartListRef = useRef<HTMLDivElement>(null);
  const seenIds = useRef<Set<string>>(new Set(cart.map((i) => i.id)));
  useEffect(() => {
    const added = cart.filter((i) => !seenIds.current.has(i.id)).map((i) => i.id);
    seenIds.current = new Set(cart.map((i) => i.id));
    if (!added.length) return;
    setFreshIds(new Set(added));
    cartListRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    const t = window.setTimeout(() => setFreshIds(new Set()), 2500);
    return () => window.clearTimeout(t);
  }, [cart]);
  const cartPieces = cart.reduce((n, i) => n + (i.qty || 0), 0);

  // ---- Suppliers (internal; saved on each line when the order is created) ----
  const [addedSuppliers, setAddedSuppliers] = useState<SupplierChoice[]>([]);
  const supplierList = [...suppliers, ...addedSuppliers.filter((a) => !suppliers.some((x) => x.id === a.id))];
  const savedSupplierNames = new Set(supplierList.map((x) => x.name.toLowerCase()));
  const tallyChoices = tallySuppliers.filter((t) => !savedSupplierNames.has(t.name.toLowerCase()));
  const supplierName = (id: number) => supplierList.find((x) => x.id === id)?.name || 'Supplier';
  const supplierOptions = (categoryId?: number) => [
    ...supplierList.filter((x) => categoryId === undefined || x.categoryIds.length === 0 || x.categoryIds.includes(categoryId)).map((x) => ({ id: x.id, name: x.name })),
    ...tallyChoices.map((t, n) => ({ id: -(n + 1), name: `${t.name} · Tally${t.country ? ` (${t.country})` : ''}` }))
  ];
  const [addingSupplier, setAddingSupplier] = useState(false);
  // A Tally ledger or a newly typed name is saved as a supplier first (the
  // server returns the existing one for a name already saved).
  async function resolveSupplier(choice: number | 'all' | { typed: string }): Promise<number | null | undefined> {
    if (choice === 'all') return null;
    if (typeof choice === 'number' && choice > 0) return choice;
    const typed = typeof choice === 'object' ? choice.typed : tallyChoices[-choice - 1]?.name || '';
    const name = (typed || window.prompt('New supplier name') || '').trim();
    if (!name || addingSupplier) return undefined;
    setAddingSupplier(true);
    try {
      const res = await fetch('/api/admin/suppliers/quick-add', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.id) { setToast(d.error || 'Could not add the supplier.'); return undefined; }
      setAddedSuppliers((list) => list.some((a) => a.id === d.id) ? list : [...list, { id: d.id, name: d.name, categoryIds: [] }]);
      if (!d.existing) notify(`${d.name} added as a supplier.`, 'ok');
      return d.id as number;
    } catch {
      setToast('Connection failed. Please retry.');
      return undefined;
    } finally {
      setAddingSupplier(false);
    }
  }
  // One supplier for the whole order unless the owner asks for different
  // suppliers on some lines (owner, 2026-12-18): only then does each line get
  // its own supplier picker. Opens split when a draft already mixes them.
  const startSuppliers = [...new Set(cart.map((i) => i.supplierId || 0))];
  const [supplierPerLine, setSupplierPerLine] = useState(startSuppliers.length > 1);
  const [commonSupplierId, setCommonSupplierId] = useState<number | null>(startSuppliers.length === 1 && startSuppliers[0] ? startSuppliers[0] : null);
  // While common, every line -- including ones added later -- carries it.
  useEffect(() => {
    if (supplierPerLine || forSupplier) return;
    if (cart.some((i) => (i.supplierId || null) !== commonSupplierId)) {
      setCart((current) => current.map((i) => (i.supplierId || null) === commonSupplierId ? i : { ...i, supplierId: commonSupplierId }));
    }
  }, [cart, supplierPerLine, commonSupplierId, forSupplier]);
  function chooseOneSupplier() {
    // Keep the supplier most lines already have.
    const counts = new Map<number, number>();
    cart.forEach((i) => { if (i.supplierId) counts.set(i.supplierId, (counts.get(i.supplierId) || 0) + 1); });
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    setCommonSupplierId(top);
    setSupplierPerLine(false);
    setLineFilter(NO_LINE_FILTER);
    notify(top ? `${supplierName(top)} set for all lines.` : 'One supplier for all lines.', 'ok');
  }
  const [lineFilter, setLineFilter] = useState<LineFilter>(NO_LINE_FILTER);
  const filterLines = cart.map((i) => ({ categoryId: i.categoryId, categoryName: i.categoryName, shapeId: i.shapeId, shapeName: i.shapeName, sizeMm: i.sizeMm, colorId: i.colorId, colorName: i.colorName, supplierId: i.supplierId || null }));
  const filtersOn = isFiltered(lineFilter);
  const shownIds = new Set(cart.filter((_, n) => !filtersOn || matchesLineFilter(filterLines[n], lineFilter)).map((i) => i.id));
  const targetLines = cart.filter((i) => shownIds.has(i.id));
  const targetSuppliers = [...new Set(targetLines.map((i) => i.supplierId || 0))];
  const targetSupplierId = targetSuppliers.length === 1 && targetSuppliers[0] ? targetSuppliers[0] : null;
  async function setLinesSupplier(choice: number | 'all' | { typed: string }) {
    if (!targetLines.length) { setToast('No lines match the filters.'); return; }
    const id = await resolveSupplier(choice);
    if (id === undefined) return;
    setCart((current) => current.map((i) => shownIds.has(i.id) ? { ...i, supplierId: id } : i));
    // Filtered: only some lines change, so suppliers now differ by line.
    // Unfiltered: one supplier for the whole order, kept on lines added later.
    if (filtersOn && targetLines.length < cart.length) setSupplierPerLine(true);
    else { setCommonSupplierId(id); setSupplierPerLine(false); }
    const scope = filtersOn ? `the ${targetLines.length} filtered line${targetLines.length === 1 ? '' : 's'}` : `all ${targetLines.length} lines`;
    notify(id ? `${supplierName(id)} set for ${scope}.` : `Supplier cleared on ${scope}.`, 'ok');
  }
  async function setLineSupplier(lineId: string, choice: number | 'all' | { typed: string }) {
    const id = await resolveSupplier(choice);
    if (id === undefined) return;
    setCart((current) => current.map((i) => i.id === lineId ? { ...i, supplierId: id } : i));
  }
  const qtyLaterCount = cart.filter((i) => !i.qty).length;
  const [requestType, setRequestType] = useState(draft?.requestType ?? initialRequestType);
  const [comment, setComment] = useState(draft?.comment ?? '');
  const [fromJaipur, setFromJaipur] = useState(draft?.fromJaipur ?? false);
  // Order date: today unless an old order is being entered with its real day.
  const [today] = useState(() => todayInIndia());
  const [orderDate, setOrderDate] = useState(draft?.orderDate && draft.orderDate < todayInIndia() ? draft.orderDate : todayInIndia());
  const pastOrder = orderDate < today;
  const [photos, setPhotos] = useState<string[]>(draft?.photos ?? []);
  const [photosUploading, setPhotosUploading] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [toast, setToast] = useState('');
  // "+ Add" in the Shape, Color or Size list: what to add, and what was typed.
  const [adding, setAdding] = useState<{ kind: AddKind; typed: string } | null>(null);
  // Categories, plus any made here with "+ Add category".
  const [allCategories, setAllCategories] = useState<Category[]>(initialCategories);
  const [addingCategory, setAddingCategory] = useState<string | null>(null);

  // Draft orders: "Save as draft" keeps everything below without making an
  // order (no number, no notification, no WhatsApp, not in any order list).
  // The draft is placed from here later, which deletes it.
  const [draftId, setDraftId] = useState<number | null>(initialDraft?.id ?? null);
  const [savingDraft, setSavingDraft] = useState(false);
  const draftState: DraftPayload = { customerMode, selectedCustomerId: customerMode === 'existing' ? selectedCustomerId : null, newName: customerMode === 'new' ? newName : '', newPhone: customerMode === 'new' ? newPhone : '', requestType, comment, fromJaipur, cart, ...(pastOrder ? { orderDate } : {}), ...(photos.length ? { photos } : {}) };
  const snapshot = JSON.stringify(draftState);
  // What was last saved (or what the page opened with): anything else is unsaved work.
  const [savedSnapshot, setSavedSnapshot] = useState(snapshot);
  const dirty = snapshot !== savedSnapshot;
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;

  // Warn before the work is lost: closing or reloading the tab, or following
  // any link in the admin (side pane, "All orders", the header).
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!dirtyRef.current) return;
      e.preventDefault();
      e.returnValue = '';
    };
    const onClick = async (e: MouseEvent) => {
      if (!dirtyRef.current || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download')) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      e.preventDefault();
      e.stopPropagation();
      const leave = await confirmAction('Leave this order without saving? Your lines and customer will be lost. Use “Save as draft” to keep them.', { label: 'Leave without saving', danger: true });
      if (leave) { dirtyRef.current = false; router.push(url.pathname + url.search + url.hash); }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    document.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      document.removeEventListener('click', onClick, true);
    };
  }, [router]);

  async function saveDraft() {
    setToast('');
    if (!cart.length && !draftState.selectedCustomerId && !draftState.newName.trim() && !draftState.newPhone.trim() && !comment.trim() && !photos.length) {
      setToast('Pick a customer or add a line before saving a draft.');
      return;
    }
    setSavingDraft(true);
    const send = (id: number | null) => fetch(id ? `/api/admin/order-drafts/${id}` : '/api/admin/order-drafts', {
      method: id ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: snapshot
    });
    let res = await send(draftId).catch(() => null);
    let data = res ? await res.json().catch(() => ({})) : {};
    // Deleted or placed from another tab meanwhile: keep this work as a new draft.
    if (res?.status === 404 && data.gone) {
      res = await send(null).catch(() => null);
      data = res ? await res.json().catch(() => ({})) : {};
    }
    setSavingDraft(false);
    if (!res?.ok) {
      setToast(data.error || 'Could not save the draft. Check your connection and try again.');
      return;
    }
    setDraftId(data.id);
    setSavedSnapshot(snapshot);
    // Reloading the page (or sharing the link) reopens this draft.
    window.history.replaceState(window.history.state, '', `/admin/orders/new?draft=${data.id}`);
    notify(`Draft saved. Find it under Orders › Draft orders.`, 'ok');
  }

  // UI/UX audit ("Make customer lookup search-first instead of immediately
  // exposing the entire customer list"): an empty query now shows nothing
  // rather than the first 20 customers by default.
  // Every typed word must appear in the name, company or place, or (3+ digits)
  // in the phone -- so "ravi jaipur" or "4601" both find the buyer. Names that
  // start with the query come first.
  const customerMatches = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    if (!q) return [];
    const words = q.split(/\s+/);
    const digits = q.replace(/\D/g, '');
    return allCustomers
      .filter((c) => {
        const hay = `${c.name || ''} ${c.company || ''} ${c.place || ''}`.toLowerCase();
        return words.every((w) => hay.includes(w) || (digits.length >= 3 && (c.phone || '').replace(/\D/g, '').includes(digits)));
      })
      .sort((a, b) => Number(customerTitle(b).toLowerCase().startsWith(words[0])) - Number(customerTitle(a).toLowerCase().startsWith(words[0])));
  }, [allCustomers, customerSearch]);
  const filteredCustomers = customerMatches.slice(0, CUSTOMER_LIMIT);
  const [activeCustomer, setActiveCustomer] = useState(0);
  useEffect(() => { setActiveCustomer(0); }, [customerSearch]);

  function pickCustomer(id: number) {
    setSelectedCustomerId(id);
    setCustomerSearch('');
  }
  function onCustomerKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!filteredCustomers.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setActiveCustomer((i) => Math.min(filteredCustomers.length - 1, i + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActiveCustomer((i) => Math.max(0, i - 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); pickCustomer(filteredCustomers[activeCustomer]?.id ?? filteredCustomers[0].id); }
  }
  useEffect(() => {
    document.getElementById(`cust-pick-${activeCustomer}`)?.scrollIntoView({ block: 'nearest' });
  }, [activeCustomer]);
  // "No match" offers the typed text as a new customer: digits become the
  // phone, anything else the name.
  function addAsNewCustomer() {
    const q = customerSearch.trim();
    if (/^[\d\s+()-]{6,}$/.test(q)) setNewPhone(q); else setNewName(q);
    setCustomerMode('new');
  }

  // While a new customer's name or number is typed, show the buyers already
  // on file that look like them, with a one-tap switch to that record.
  const similarToNew = useMemo(
    () => (customerMode === 'new' ? findSimilarCustomers(allCustomers, { name: newName, phone: newPhone }) : []),
    [customerMode, allCustomers, newName, newPhone]
  );
  function switchToExistingCustomer(id: number) {
    setNewName('');
    setNewPhone('');
    setCustomerMode('existing');
    pickCustomer(id);
  }

  const selectedCustomer = allCustomers.find((c) => c.id === selectedCustomerId) || null;
  // Past Tally rates for each line, for this customer (once chosen) and others.
  const tallyCustomerId = customerMode === 'existing' && !forSupplier ? selectedCustomerId : null;
  const priceLines = useMemo(() => cart.filter((item) => item.categoryId > 0).map((item) => ({
    key: item.id, categoryId: item.categoryId, shapeId: item.shapeId || null, sizeMm: item.sizeId ? item.sizeMm : null,
    colorId: item.colorId || null, grade: specGrade(item.orderSpecs)
  })), [cart]);
  const tally = useTallyPrices(tallyCustomerId, priceLines);
  // "Get price list": every line with a suggested rate; chosen rates go on the lines.
  const [priceListOpen, setPriceListOpen] = useState(false);
  const priceListLines = useMemo(() => cart.filter((item) => item.categoryId > 0).map((item) => ({
    key: item.id,
    label: `${item.colorName} · ${item.shapeName}${item.sizeMm ? ` ${shapeSizeLabel(item.shapeName, item.sizeMm)}` : ''}`,
    note: [specGrade(item.orderSpecs), item.note].filter(Boolean).join(' · ') || null,
    qty: item.qty, categoryId: item.categoryId, shapeId: item.shapeId || null, sizeMm: item.sizeId ? item.sizeMm : null,
    colorId: item.colorId || null, grade: specGrade(item.orderSpecs), rate: item.rate ?? null
  })), [cart]);
  const applyRates = (rates: Record<string, number | null>) =>
    setCart((current) => current.map((i) => (i.id in rates ? { ...i, rate: rates[i.id] } : i)));
  const setLineRate = (id: string, text: string) => {
    const n = Number(text.replace(/[₹,\s]/g, ''));
    setCart((current) => current.map((i) => (i.id === id ? { ...i, rate: text.trim() && Number.isFinite(n) && n > 0 ? n : null } : i)));
  };
  // No category chosen: the category is optional (owner, 2026-12-07), so the
  // lists offer every shape, colour and size in the catalogue and the line is
  // saved as "Stone to confirm". A category can be set later on the order.
  const optionsKey = pickCategoryId === 'all' ? ANY_CATEGORY_ID : pickCategoryId;
  const currentOptions = optionsCache[optionsKey] || null;
  useEffect(() => {
    if (pickCategoryId !== 'all' || optionsCache[ANY_CATEGORY_ID]) return;
    let live = true;
    setLoadingOptions(true);
    fetch(`/api/admin/categories/${ANY_CATEGORY_ID}/options`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => { if (live && data && Array.isArray(data.sizes)) setOptionsCache((prev) => ({ ...prev, [ANY_CATEGORY_ID]: data })); })
      .catch(() => {})
      .finally(() => { if (live) setLoadingOptions(false); });
    return () => { live = false; };
  }, [pickCategoryId, optionsCache]);
  useEffect(() => {
    if (pickCategoryId === 34 && currentOptions?.colors.length === 1) setPickColorIds([currentOptions.colors[0].id]);
  }, [pickCategoryId, currentOptions]);

  // Only sizes every picked shape actually offers, grouped by the millimetre
  // label -- picking Round + Oval should not offer a size only Round has.
  // Shape and size can be picked in either order: each list offers only what
  // goes with the other's picks (lib/faceted-picker). Sizes index into the
  // category's full size list, so a size picked first survives a shape pick.
  const sizeGroups = useMemo(() => sizeGroupsOf(currentOptions?.sizes || []), [currentOptions]);
  // No category: a size comes in the colours of the stones that carry it, so
  // colour, shape and size narrow each other as they would inside one stone.
  const allowedColors = useMemo(() => {
    if (currentOptions?.categories) return colorsBySizeRow(currentOptions.categories);
    return currentOptions && typeof pickCategoryId === 'number' ? ownColorsBySize(pickCategoryId, currentOptions.sizes, currentOptions.colors) : null;
  }, [currentOptions, pickCategoryId]);
  const available = useMemo(
    () => facetAvailability((currentOptions?.shapes || []).map((s) => s.id), (currentOptions?.colors || []).map((c) => c.id), sizeGroups, allowedColors,
      { shapeIds: pickShapeIds, sizeIdxs: pickSizeIdxs, colorIds: pickColorIds }),
    [currentOptions, sizeGroups, allowedColors, pickShapeIds, pickSizeIdxs, pickColorIds]
  );
  // ...and the category list shows only the stones carrying every pick.
  const anyPicks = pickShapeIds.length + pickColorIds.length + pickSizeIdxs.length > 0;
  const matchingCategoryIds = useMemo(
    () => (pickCategoryId === 'all' && anyPicks && currentOptions?.categories
      ? new Set(categoriesForPicks(currentOptions.categories, sizeGroups, { shapeIds: pickShapeIds, colorIds: pickColorIds, sizeIdxs: pickSizeIdxs }))
      : null),
    [pickCategoryId, anyPicks, currentOptions, sizeGroups, pickShapeIds, pickColorIds, pickSizeIdxs]
  );
  const categoryList = matchingCategoryIds && matchingCategoryIds.size ? allCategories.filter((c) => matchingCategoryIds.has(c.id)) : allCategories;
  const shapeOptions = useMemo(() => (currentOptions?.shapes || []).filter((s) => available.shapeIds.has(s.id)), [currentOptions, available]);
  // The chosen buyer's go-to categories and usual picks lead each list
  // ("Their usual"), then what they ordered last ("Their last order").
  const buyerId = customerMode === 'existing' && !forSupplier ? selectedCustomerId : null;
  const [lastOrders, setLastOrders] = useState<Record<number, LastOrder>>({});
  useEffect(() => {
    if (!buyerId || lastOrders[buyerId]) return;
    let live = true;
    fetch(`/api/admin/customers/${buyerId}/last-order`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => { if (live && data) setLastOrders((cur) => ({ ...cur, [buyerId]: cleanLastOrder(data.lastOrder) })); })
      .catch(() => {});
    return () => { live = false; };
  }, [buyerId, lastOrders]);
  const usualSource = useMemo<UsualSource | undefined>(
    () => (buyerId ? { ...(usualByCustomer[buyerId] || EMPTY_USUAL), lastOrder: lastOrders[buyerId] } : undefined),
    [buyerId, usualByCustomer, lastOrders]
  );
  const usual = useMemo(() => usualDropdownIds(usualSource, pickCategoryId === 'all' ? null : pickCategoryId, sizeGroups), [usualSource, pickCategoryId, sizeGroups]);

  // After a line is added the picks stay; opening one field's list clears just
  // that field for a fresh pick (owner, 2026-11-23), as on /po.
  const [clearNext, setClearNext] = useState({ shape: false, color: false, size: false });
  const cartCount = useRef(cart.length);
  useEffect(() => {
    if (cart.length > cartCount.current) setClearNext({ shape: true, color: true, size: true });
    cartCount.current = cart.length;
  }, [cart.length]);
  const sizeOptions = useMemo(
    () => {
      const shapeName = new Map((currentOptions?.shapes || []).map((s) => [s.id, s.name]));
      return sizeGroups
        .map((g, i) => {
          const rows = g.rows.filter((r) => !pickShapeIds.length || pickShapeIds.includes(r.shapeId));
          // "3.00 mm" under Round, "3 x 3" under Square (lib/size-label).
          const name = groupSizeLabel((rows.length ? rows : g.rows).map((r) => ({ shapeName: shapeName.get(r.shapeId), sizeMm: r.sizeMm })));
          return { id: i, hotIds: rows.map((row) => row.id), name };
        })
        .filter((o) => available.sizeIdxs.has(o.id));
    },
    [sizeGroups, available, pickShapeIds, currentOptions]
  );

  // Weight of 1000 pcs, for stones whose sizes come in set weights (Swiss
  // HHW): one size at a time, then one of its weights -- same as the buyer's form.
  const weighted = useMemo(() => (currentOptions?.sizes || []).some((z) => (z.weightOptions?.length ?? 0) > 0), [currentOptions]);
  const weightChoices = useMemo(() => {
    if (!weighted || pickSizeIdxs.length !== 1) return [] as string[];
    const rows = (sizeGroups[pickSizeIdxs[0]]?.rows || []).filter((r) => !pickShapeIds.length || pickShapeIds.includes(r.shapeId));
    return rows.length === 1 ? rows[0].weightOptions ?? [] : [];
  }, [weighted, pickSizeIdxs, sizeGroups, pickShapeIds]);
  const weightKey = weightChoices.join('|');
  const [pickWeight, setPickWeight] = useState('');
  useEffect(() => { setPickWeight((w) => (w && weightChoices.includes(w) ? w : weightChoices.length === 1 ? weightChoices[0] : '')); }, [weightKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const weightMissing = weightChoices.length > 0 && !weightChoices.includes(pickWeight);
  const changeSizes = (idxs: number[]) => setPickSizeIdxs(weighted && idxs.length > 1 ? idxs.filter((i) => !pickSizeIdxs.includes(i)).slice(-1) : idxs);

  // After "+ Add": reload the category's lists and pick what was just added,
  // keeping the sizes already picked (their place in the list may move).
  // With no category the whole-catalogue lists reload instead, and the stone
  // the option went to has its own lists fetched afresh when next chosen.
  async function afterAdd(kind: AddKind, id: number, extra?: { shape?: { id: number }; categoryId?: number }) {
    const categoryId = pickCategoryId === 'all' ? ANY_CATEGORY_ID : pickCategoryId;
    const res = await fetch(`/api/admin/categories/${categoryId}/options?allSizes=1`);
    const data: Options | null = await res.json().catch(() => null);
    if (!data || !Array.isArray(data.sizes)) return;
    const pickedKeys = pickSizeIdxs.map((i) => sizeGroups[i]?.key).filter(Boolean);
    const groups = sizeGroupsOf(data.sizes);
    setOptionsCache((prev) => {
      const next = { ...prev, [categoryId]: data };
      if (extra?.categoryId && extra.categoryId !== categoryId) delete next[extra.categoryId];
      return next;
    });
    const keep = groups.map((g, i) => (pickedKeys.includes(g.key) ? i : -1)).filter((i) => i >= 0);
    if (kind === 'shape') {
      setPickShapeIds((cur) => (cur.includes(id) ? cur : [...cur, id]));
      setPickSizeIdxs(keep);
    } else if (kind === 'color') {
      setPickColorIds((cur) => (cur.includes(id) ? cur : [...cur, id]));
      setPickSizeIdxs(keep);
    } else {
      const idx = groups.findIndex((g) => g.rows.some((r) => r.id === id));
      const shapeId = extra?.shape?.id;
      if (shapeId) setPickShapeIds((cur) => (cur.includes(shapeId) ? cur : [...cur, shapeId]));
      setPickSizeIdxs(idx >= 0 && !keep.includes(idx) ? [...keep, idx] : keep);
    }
  }
  // A stone with just one shape, colour or size has it chosen already, so
  // nobody opens a list to pick the only thing in it (owner, 2026-12-08:
  // Laser Engraved). A shape with one size gets that size the same way.
  // Fills only an empty field, so the list stays open for "+ Add".
  useEffect(() => {
    if (pickCategoryId === 'all' || !currentOptions) return;
    // Counted among the stone's own shapes: the others from the catalogue
    // (offered so an unlinked shape can still be ordered) don't count.
    const ownShapes = currentOptions.shapes.filter((x) => !x.notLinked);
    if (!pickShapeIds.length && ownShapes.length === 1) setPickShapeIds([ownShapes[0].id]);
    if (!pickColorIds.length && currentOptions.colors.length === 1) setPickColorIds([currentOptions.colors[0].id]);
    if (!pickSizeIdxs.length && sizeOptions.length === 1 && (pickShapeIds.length > 0 || sizeGroups.length === 1)) setPickSizeIdxs([sizeOptions[0].id]);
  }, [pickCategoryId, currentOptions, pickShapeIds, pickColorIds, pickSizeIdxs, sizeOptions, sizeGroups]);
  // A category made (or matched) from the Category list: pick it, and for a
  // brand-new one go straight on to adding its shapes.
  async function afterAddCategory(category: Category, created: boolean) {
    setAddingCategory(null);
    if (created) setAllCategories((list) => (list.some((c) => c.id === category.id) ? list : [...list, category]));
    await handleCategoryChange(category.id);
    if (created) setAdding({ kind: 'shape', typed: '' });
  }
  // Offered with or without a category: with none, the dialog asks which
  // stone the new size, shape or colour belongs to (owner, 2026-12-08).
  const addNew = (kind: AddKind) => (typed: string) => setAdding({ kind, typed });

  // Picks made before (or without) a category carry over to the one chosen,
  // where that stone has them; the rest clear.
  async function handleCategoryChange(categoryId: number | 'all') {
    const keepShapes = pickShapeIds, keepColors = pickColorIds;
    const keepKeys = pickSizeIdxs.map((i) => sizeGroups[i]?.key).filter(Boolean);
    setPickCategoryId(categoryId);
    const key = categoryId === 'all' ? ANY_CATEGORY_ID : categoryId;
    let data: Options | null = optionsCache[key] || null;
    if (!data) {
      setPickShapeIds([]);
      setPickSizeIdxs([]);
      setPickColorIds([]);
      if (categoryId === 'all') return; // loaded by the effect above
      setLoadingOptions(true);
      const res = await fetch(`/api/admin/categories/${categoryId}/options?allSizes=1`).catch(() => null);
      data = res ? await res.json().catch(() => null) : null;
      setLoadingOptions(false);
      if (!data || !Array.isArray(data.sizes)) return;
      setOptionsCache((prev) => ({ ...prev, [categoryId]: data! }));
    }
    const shapes = new Set(data.shapes.map((x) => x.id)), colors = new Set(data.colors.map((x) => x.id));
    const nextShapes = keepShapes.filter((id) => shapes.has(id));
    setPickShapeIds(nextShapes);
    setPickColorIds(categoryId === 34 ? [] : keepColors.filter((id) => colors.has(id)));
    const groups = sizeGroupsOf(data.sizes);
    setPickSizeIdxs(groups.map((g, i) => (keepKeys.includes(g.key) && (!nextShapes.length || g.rows.some((r) => nextShapes.includes(r.shapeId))) ? i : -1)).filter((i) => i >= 0));
  }

  // A shape sharing no size with what's already picked is greyed out here,
  // rather than leaving the size list to go dead with no explanation.
  const incompatibleShapes = useMemo(
    () => incompatibleShapeIds(currentOptions?.shapes || [], currentOptions?.sizes || [], pickShapeIds),
    [currentOptions, pickShapeIds]
  );

  function clearSelection() {
    setPickCategoryId('all');
    setPickShapeIds([]);
    setPickSizeIdxs([]);
    setPickColorIds([]);
    setPickQty('');
    setLineQty({});
  }

  const hasSelection =
    pickCategoryId !== 'all' || pickShapeIds.length > 0 || pickColorIds.length > 0 ||
    pickSizeIdxs.length > 0 || pickQty !== '' || Object.keys(lineQty).length > 0;

  // Every shape x colour x size line the picks make.
  const combos = useMemo(() => {
    if (!currentOptions) return [];
    const list: { key: string; shape: Options['shapes'][number]; color: Options['colors'][number]; size: { id: number; sizeMm: string; weightOptions?: string[] } }[] = [];
    for (const shapeId of pickShapeIds) {
      const shape = currentOptions.shapes.find((s) => s.id === shapeId);
      if (!shape) continue;
      for (const colorId of pickColorIds) {
        const color = currentOptions.colors.find((c) => c.id === colorId);
        if (!color) continue;
        for (const sizeIdx of pickSizeIdxs) {
          const match = sizeGroups[sizeIdx]?.rows.find((r) => r.shapeId === shapeId);
          // Without a category, only what some stone carries (no red Round 0.7 mm if none has it).
          if (match && allowedColors && !allowedColors.get(match.id)?.has(colorId)) continue;
          if (match) list.push({ key: `${shapeId}-${match.id}-${colorId}`, shape, color, size: { id: match.id, sizeMm: match.sizeMm, weightOptions: match.weightOptions } });
        }
      }
    }
    return list;
  }, [currentOptions, pickShapeIds, pickColorIds, pickSizeIdxs, sizeGroups, allowedColors]);
  const perLineOffered = combos.length > 1;
  const perLine = perLineOffered && qtyEach;
  // An empty quantity adds the lines as "Qty to confirm" (saved as 0), to fill in later on the order.
  const qtyLater = !perLine && pickQty.trim() === '' && combos.length > 0;
  const plan = useMemo(
    () => (qtyLater ? { lines: combos.map((combo) => ({ combo, qty: 0 })), invalid: false, total: 0 } : planQuantities(combos, perLine, pickQty, lineQty)),
    [qtyLater, combos, perLine, pickQty, lineQty]
  );
  const lineText = (key: string) => lineQty[key] ?? pickQty;
  const shortShape = useMemo(() => shapeAbbrevs((currentOptions?.shapes || []).filter((x) => pickShapeIds.includes(x.id))), [currentOptions, pickShapeIds]);
  const qtyInvalid = !/^\d*$/.test(pickQty.trim());
  const canAdd = plan.lines.length > 0 && !weightMissing;

  // One line per shape x colour x size combination, at the one quantity or
  // each at its own -- same rule as the customer-facing builder.
  function addLine() {
    if (!canAdd) return;
    const category = pickCategoryId === 'all'
      ? { id: ANY_CATEGORY_ID, name: ANY_CATEGORY_NAME }
      : allCategories.find((c) => c.id === pickCategoryId)!;
    const stamp = Date.now();
    const added: CartItem[] = plan.lines.map(({ combo, qty }) => ({
      id: `${stamp}-${Math.random().toString(16).slice(2)}-${combo.key}`,
      categoryId: category.id,
      categoryName: category.name,
      shapeId: combo.shape.id,
      shapeName: combo.shape.name,
      sizeId: combo.size.id,
      sizeMm: combo.size.sizeMm,
      colorId: combo.color.id,
      colorName: combo.color.name,
      colorCode: combo.color.adminCode || null,
      qty,
      ...(lineType || (pickWeight && combo.size.weightOptions?.includes(pickWeight)) ? { orderSpecs: gradeSpec(null, lineType || null, combo.size.weightOptions?.includes(pickWeight) ? pickWeight : null) } : {})
    }));
    if (!added.length) return;
    setCart([...cart, ...added]);
    // The quantity stays for the next line; the sizes and per-line quantities clear.
    setPickSizeIdxs([]);
    setLineQty({});
  }

  // A list pasted from WhatsApp or the order sheet, already matched line by line.
  function addPasted(lines: PastedLine[], extra?: { remarks: string[] }) {
    // Words in the message that aren't lines ("Proper 7A", "Quality") go in the order note.
    const remarks = (extra?.remarks || []).join(' · ');
    if (remarks) setComment((c) => (c.includes(remarks) ? c : [c.trim(), remarks].filter(Boolean).join('\n')));
    setCart((current) => [...current, ...lines.map((l, i) => ({
      id: `${Date.now()}-${i}-${Math.random().toString(16).slice(2)}`,
      categoryId: l.categoryId,
      categoryName: l.categoryName,
      shapeId: l.shapeId,
      shapeName: l.shapeName,
      sizeId: l.sizeId,
      sizeMm: l.sizeMm,
      colorId: l.colorId,
      colorName: l.colorName,
      qty: l.qty,
      note: cleanLineNote(l.note),
      ...(l.grade ? { orderSpecs: gradeSpec(l.grade) } : {})
    }))]);
  }

  function removeLine(id: string) {
    setCart(cart.filter((i) => i.id !== id));
    if (editing?.id === id) setEditing(null);
  }

  // ---- Editing a line in place: tap its shape, size, colour or quantity ----
  type EditField = 'shape' | 'size' | 'color' | 'qty';
  const [editing, setEditing] = useState<{ id: string; field: EditField } | null>(null);
  const [editLoading, setEditLoading] = useState(false);
  // Special lines (Rainbow strips, drill, Moissanite…) keep their own rules: not edited here.
  const lineEditable = (item: CartItem) => !specialCategory(item.categoryId);
  async function openEdit(item: CartItem, field: EditField) {
    setEditing({ id: item.id, field });
    if (field === 'qty' || optionsCache[item.categoryId]) return;
    setEditLoading(true);
    const url = item.categoryId === ANY_CATEGORY_ID
      ? `/api/admin/categories/${ANY_CATEGORY_ID}/options`
      : `/api/admin/categories/${item.categoryId}/options?allSizes=1`;
    const res = await fetch(url).catch(() => null);
    const data: Options | null = res && res.ok ? await res.json().catch(() => null) : null;
    setEditLoading(false);
    if (data && Array.isArray(data.sizes)) setOptionsCache((prev) => ({ ...prev, [item.categoryId]: data }));
    else setToast('Could not load this line\'s shapes and sizes. Please retry.');
  }
  function patchLine(id: string, patch: Partial<CartItem>) {
    // A rate belongs to the stone it was set for: another shape, size or colour clears it.
    const newStone = (i: CartItem) => (['shapeId', 'sizeId', 'colorId'] as const).some((k) => k in patch && patch[k] !== i[k]);
    setCart((current) => current.map((i) => (i.id === id ? { ...i, ...patch, ...(newStone(i) ? { rate: null } : {}) } : i)));
  }
  function changeLineShape(item: CartItem, shapeId: number) {
    const opts = optionsCache[item.categoryId];
    const shape = opts?.shapes.find((x) => x.id === shapeId);
    if (!opts || !shape) return;
    // Same size on the new shape where it has one; otherwise the size is picked next.
    const size = opts.sizes.find((z) => z.shapeId === shapeId && z.sizeMm === item.sizeMm);
    patchLine(item.id, { shapeId, shapeName: shape.name, sizeId: (size?.id ?? null) as number, sizeMm: size?.sizeMm ?? '' });
    if (!size) setEditing({ id: item.id, field: 'size' });
  }
  function changeLineSize(item: CartItem, sizeId: number) {
    const size = optionsCache[item.categoryId]?.sizes.find((z) => z.id === sizeId);
    if (size) patchLine(item.id, { sizeId: size.id, sizeMm: size.sizeMm });
  }
  function changeLineColor(item: CartItem, colorId: number) {
    const color = optionsCache[item.categoryId]?.colors.find((c) => c.id === colorId);
    if (color) patchLine(item.id, { colorId: color.id, colorName: color.name, colorCode: color.adminCode || null });
  }
  function lineSizeOptions(item: CartItem) {
    return (optionsCache[item.categoryId]?.sizes || [])
      .filter((z) => z.shapeId === item.shapeId)
      .sort((a, b) => (strictSizeNum(a.sizeMm) || 0) - (strictSizeNum(b.sizeMm) || 0) || a.sizeMm.localeCompare(b.sizeMm))
      .map((z) => ({ id: z.id, name: shapeSizeLabel(item.shapeName, z.sizeMm) }));
  }

  // Looked up live from whichever category's options are cached, same as the
  // customer-facing builder -- not stored on the cart item itself.
  function unitPriceInr(item: CartItem): number | null {
    if (item.rate && item.rate > 0) return item.rate;
    if(item.orderSpecs) return null;
    const pricing = optionsCache[item.categoryId]?.pricing;
    if (!pricing) return null;
    return lineInrPrice(pricing, item.shapeId, item.sizeId, item.colorId);
  }
  const cartTotalInr = cart.reduce((sum, item) => {
    const unit = unitPriceInr(item);
    return unit === null ? sum : sum + unit * item.qty;
  }, 0);
  const hasAnyPricedLine = cart.some((item) => unitPriceInr(item) !== null);

  async function submit() {
    setToast('');
    if (cart.length === 0) {
      setToast('Add at least one line to the order first.');
      return;
    }
    if (forSupplier) { await submitSupplierOrder(); return; }
    if (customerMode === 'existing' && !selectedCustomerId) {
      setToast('Pick an existing customer, or switch to "New customer".');
      return;
    }
    if (customerMode === 'new' && !newPhone.trim()) {
      setToast('Enter a phone number for the new customer.');
      return;
    }

    setSubmitting(true);
    const res = await fetch('/api/admin/orders/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerId: customerMode === 'existing' ? selectedCustomerId : null,
        newCustomerPhone: customerMode === 'new' ? newPhone : null,
        newCustomerName: customerMode === 'new' ? newName : null,
        requestType,
        comment,
        fromJaipur,
        orderDate: pastOrder ? orderDate : null,
        photos,
        draftId,
        cart: cart.map((i) => ({
          orderSpecs: i.orderSpecs,
          categoryId: i.categoryId,
          categoryName: i.categoryName,
          shapeId: i.shapeId,
          shapeName: i.shapeName,
          sizeId: i.sizeId,
          sizeMm: i.sizeMm,
          colorId: i.colorId,
          colorName: i.colorName,
          qty: i.qty,
          note: i.note || null,
          supplierId: i.supplierId || null,
          rate: i.rate && i.rate > 0 ? i.rate : null
        }))
      })
    });
    const data = await res.json().catch(() => ({}));
    setSubmitting(false);

    if (res.ok) {
      dirtyRef.current = false;
      setSavedSnapshot(snapshot);
      router.push(`/admin/orders/${data.orderId}`);
    } else {
      setToast(data.error || 'Failed to create order.');
    }
  }

  // A supplier order is saved as a supplier order (China orders & dispatch),
  // one line per cart line, so it can be tracked, received and linked to
  // buyers' lines there like any other.
  async function submitSupplierOrder() {
    if (!orderSupplierId) { setToast('Pick the supplier this order is for.'); return; }
    setSubmitting(true);
    try {
      const res = await fetch('/api/admin/tracking/china', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          supplier_id: orderSupplierId,
          placed_on: orderDate,
          notes: comment.trim() || null,
          lines: cart.map((i) => ({
            description: supplierLineText(i),
            quantity: i.qty || 0,
            notes: i.note || null,
            category_id: i.categoryId > 0 ? i.categoryId : null,
            shape_id: i.shapeId || null,
            shape_size_id: i.sizeId || null,
            color_id: i.colorId || null
          }))
        })
      });
      const data = await res.json().catch(() => ({}));
      if (data.id) {
        dirtyRef.current = false;
        setSavedSnapshot(snapshot);
        router.push(`/admin/tracking/china/${data.id}${res.ok ? '' : '?warn=lines'}`);
        return;
      }
      setToast(data.error || 'Could not create the supplier order. Please retry.');
    } catch {
      setToast('Connection failed. Please retry.');
    } finally {
      setSubmitting(false);
    }
  }
  async function pickOrderSupplier(choice: number | 'all' | { typed: string }) {
    const id = await resolveSupplier(choice);
    if (id !== undefined) setOrderSupplierId(id);
  }

  return (
    <div className="po-wrap aob-layout">
      <section className="po-card aob-customer">
        {!draftId && (
          <div className="po-type-toggle aob-for-toggle" role="group" aria-label="Order for">
            <button type="button" aria-pressed={!forSupplier} className={!forSupplier ? 'active' : ''} onClick={() => setOrderFor('customer')}>For a customer</button>
            <button type="button" aria-pressed={forSupplier} className={forSupplier ? 'active' : ''} onClick={() => setOrderFor('supplier')}>For a supplier</button>
          </div>
        )}
        {forSupplier ? (
          <>
            <h2 className="po-heading">Supplier</h2>
            <IconSelect
              options={supplierOptions()}
              value={orderSupplierId || 'all'}
              onChange={(v) => void pickOrderSupplier(v)}
              allLabel={addingSupplier ? 'Adding…' : 'Choose the supplier'}
              searchable
              onAddNew={(typed) => void pickOrderSupplier({ typed })}
              addNewNoun="supplier"
            />
            <p className="cust-pick-hint">The order is saved under China orders &amp; dispatch, where you can download its PDF for the supplier. No customer is named on it.</p>
          </>
        ) : (<>
        <h2 className="po-heading">Customer</h2>
        <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
          <button
            type="button"
            className="btn-ghost"
            style={customerMode === 'existing' ? { background: 'var(--navy)', color: '#fff', borderColor: 'var(--navy)' } : undefined}
            onClick={() => setCustomerMode('existing')}
          >
            Existing customer
          </button>
          <button
            type="button"
            className="btn-ghost"
            style={customerMode === 'new' ? { background: 'var(--navy)', color: '#fff', borderColor: 'var(--navy)' } : undefined}
            onClick={() => setCustomerMode('new')}
          >
            New customer
          </button>
        </div>

        {customerMode === 'existing' ? (
          selectedCustomer ? (
            <div className="cust-pick-chosen">
              <span className="cust-pick-text">
                <strong>{customerTitle(selectedCustomer)}</strong>
                {customerDetails(selectedCustomer).length > 0 && <small>{customerDetails(selectedCustomer).join(' · ')}</small>}
              </span>
              <button type="button" className="btn-ghost cust-pick-change" onClick={() => setSelectedCustomerId(null)} aria-label="Change customer">Change</button>
            </div>
          ) : (
            <div className="cust-pick">
              <input
                type="search"
                placeholder="Search name, company, city or phone…"
                value={customerSearch}
                onChange={(e) => setCustomerSearch(e.target.value)}
                onKeyDown={onCustomerKeyDown}
                role="combobox"
                aria-expanded={filteredCustomers.length > 0}
                aria-controls="cust-pick-list"
                aria-activedescendant={filteredCustomers[activeCustomer] ? `cust-pick-${activeCustomer}` : undefined}
                aria-label="Search customers"
                autoComplete="off"
                enterKeyHint="go"
              />
              {!customerSearch.trim() ? (
                <p className="cust-pick-hint">Start typing a name, company, city or the last digits of a phone number.</p>
              ) : filteredCustomers.length === 0 ? (
                <div className="cust-pick-empty">
                  <span>No customer matches &ldquo;{customerSearch.trim()}&rdquo;.</span>
                  <button type="button" className="btn-ghost" onClick={addAsNewCustomer}>Add as new customer</button>
                </div>
              ) : (
                <>
                  <ul id="cust-pick-list" role="listbox" aria-label="Matching customers" className="cust-pick-list">
                    {filteredCustomers.map((c, i) => (
                      <li
                        key={c.id}
                        id={`cust-pick-${i}`}
                        role="option"
                        aria-selected={i === activeCustomer}
                        onMouseEnter={() => setActiveCustomer(i)}
                        onClick={() => pickCustomer(c.id)}
                      >
                        <strong><MatchText text={customerTitle(c)} query={customerSearch} /></strong>
                        {customerDetails(c).length > 0 && (
                          <small>
                            {customerDetails(c).map((d, j) => (
                              <span key={j}>{j > 0 && <span className="cust-pick-sep" aria-hidden="true"> · </span>}<MatchText text={d} query={customerSearch} /></span>
                            ))}
                          </small>
                        )}
                      </li>
                    ))}
                  </ul>
                  {customerMatches.length > CUSTOMER_LIMIT && (
                    <p className="cust-pick-hint">Showing {CUSTOMER_LIMIT} of {customerMatches.length} matches &mdash; keep typing to narrow down.</p>
                  )}
                </>
              )}
            </div>
          )
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxWidth: 480 }}>
            <div style={{ display: 'flex', gap: 8 }}>
              <input type="text" placeholder="Name (optional)" value={newName} onChange={(e) => setNewName(e.target.value)} />
              <input type="tel" placeholder="Phone number" value={newPhone} onChange={(e) => setNewPhone(e.target.value)} />
            </div>
            <SimilarCustomers matches={similarToNew} onUse={(c) => switchToExistingCustomer(c.id)} />
          </div>
        )}
        </>)}
      </section>

      <section className="po-card aob-compose">
        <div className="po-compose-head">
          <h2 className="po-heading">Add to Order</h2>
          <button type="button" className="po-paste-btn" onClick={() => setPasteOpen(true)}>Paste a list</button>
        </div>
        <PasteListDialog open={pasteOpen} onClose={() => setPasteOpen(false)} onAdd={addPasted} forAdmin />
        {addingCategory !== null && (
          <AddCategoryDialog typed={addingCategory} existing={allCategories} onClose={() => setAddingCategory(null)} onAdded={afterAddCategory} />
        )}
        {adding && (
          <AddOptionDialog
            kind={adding.kind}
            typed={adding.typed}
            categoryId={pickCategoryId === 'all' ? null : pickCategoryId}
            categoryName={allCategories.find((c) => c.id === pickCategoryId)?.name || 'this category'}
            categoryShapes={pickCategoryId === 'all' ? [] : currentOptions?.shapes || []}
            pickedShapeIds={pickShapeIds}
            categoryChoices={allCategories}
            suggestedCategoryIds={matchingCategoryIds ? [...matchingCategoryIds] : undefined}
            pickedShapes={pickCategoryId === 'all' ? (currentOptions?.shapes || []).filter((s) => pickShapeIds.includes(s.id)) : undefined}
            onClose={() => setAdding(null)}
            onAdded={afterAdd}
          />
        )}
        <div className="po-add-form" data-special-category={specialCategory(Number(pickCategoryId)) || undefined}>
          <div>
            <label className="po-label">Category <span className="po-label-note">· optional{matchingCategoryIds ? (matchingCategoryIds.size ? ` · ${matchingCategoryIds.size} match${matchingCategoryIds.size === 1 ? 'es' : ''} your picks` : ' · no stone has all these picks') : ''}</span></label>
            <IconSelect
              options={categoryList.map((c) => ({ id: c.id, name: c.name, refPhotoUrl: categoryIconUrl(c.slug) }))}
              value={pickCategoryId}
              onChange={handleCategoryChange}
              allLabel="Any (stone to confirm)"
              leading="photo"
              searchable
              onAddNew={(typed) => setAddingCategory(typed)}
              addNewNoun="category"
              usualIds={usual.categoryIds}
              usualLabel="Their usual"
              recentIds={usual.recent.categoryIds}
              recentLabel="Their last order"
            />
          </div>
          {pickTypes.length > 1 && (
            <div>
              <label className="po-label" id="aob-type-label">Type</label>
              <div className="po-type-toggle po-grade-toggle" role="group" aria-labelledby="aob-type-label">
                {pickTypes.map((t) => (
                  <button key={t} type="button" aria-pressed={lineType === t} className={lineType === t ? 'active' : ''} onClick={() => setPickType(t)}>{t}</button>
                ))}
              </div>
            </div>
          )}
          {/* Same IconSelect the customer-facing pickers use: shape icons and
              real gemstone photos, colour swatches, search, hot-selling first
              and multi-select. These were bare native selects, which made
              picking one of two dozen G-code colours by name alone harder for
              the team than it is for the buyer. */}
          <div>
            <label className="po-label">Shape{pickShapeIds.length > 1 ? 's' : ''}</label>
            <IconSelect
              categoryId={Number(pickCategoryId) || undefined}
              multiple
              options={shapeOptions}
              values={pickShapeIds}
              onChange={(ids) => { setClearNext((c) => ({ ...c, shape: false })); setPickShapeIds(ids); }}
              clearOnOpen={clearNext.shape}
              closeOnFirstPick={pickColorIds.length === 0}
              placeholder={!currentOptions ? (loadingOptions ? 'Loading…' : 'Could not load shapes') : 'Choose shape(s)'}
              leading="icon"
              usualIds={usual.shapeIds}
              usualLabel="Their usual"
              recentIds={usual.recent.shapeIds}
              recentLabel="Their last order"
              disabledIds={incompatibleShapes}
              disabledReason={NO_SHARED_SIZE_REASON}
              disabledNote={NO_SHARED_SIZE_NOTE}
              onAddNew={addNew('shape')}
              addNewNoun="shape"
            />
          </div>
          <div>
            <label className="po-label">Color{pickColorIds.length > 1 ? 's' : ''}</label>
            <IconSelect
              categoryId={Number(pickCategoryId) || undefined}
              multiple
              // "YOTCF-05 (#39)": the owner's code in the list, while the
              // line itself keeps the plain name the buyer and invoice see.
              options={(currentOptions?.colors || []).filter((c) => available.colorIds.has(c.id) || pickColorIds.includes(c.id)).map((c) => ({ ...c, name: adminColorLabel(c.name, c.adminCode) }))}
              locked={pickCategoryId === 34}
              values={pickColorIds}
              onChange={(ids) => { setClearNext((c) => ({ ...c, color: false })); setPickColorIds(ids); }}
              clearOnOpen={clearNext.color}
              closeOnFirstPick={pickShapeIds.length === 0}
              placeholder={!currentOptions ? 'Loading…' : 'Choose color(s)'}
              leading="swatch"
              usualIds={usual.colorIds}
              usualLabel="Their usual"
              recentIds={usual.recent.colorIds}
              recentLabel="Their last order"
              onAddNew={pickCategoryId === 34 ? undefined : addNew('color')}
              addNewNoun="color"
            />
          </div>
          <div>
            <label className="po-label">Size{pickSizeIdxs.length > 1 ? 's' : ''} (mm)</label>
            <IconSelect
              categoryId={Number(pickCategoryId) || undefined}
              multiple
              optionKind="size"
              options={sizeOptions}
              values={pickSizeIdxs}
              onChange={(idxs) => { setClearNext((c) => ({ ...c, size: false })); changeSizes(idxs); }}
              closeOnFirstPick={weighted || undefined}
              clearOnOpen={clearNext.size}
              usualIds={usual.sizeIdxs}
              recentIds={usual.recent.sizeIdxs}
              recentLabel="Their last order"
              usualLabel="Their usual"
              placeholder={!currentOptions ? 'Loading…' : sizeOptions.length === 0 ? 'No size matches these picks' : 'Choose size(s)'}
              onAddNew={addNew('size')}
              addNewNoun="size"
            />
          </div>
          {weighted && (
            <div>
              <label className="po-label" id="admin-weight-label">Weight of 1000 pcs (gm)</label>
              {weightChoices.length > 0
                ? <div className="po-type-toggle po-grade-toggle" role="group" aria-labelledby="admin-weight-label">
                    {weightChoices.map((w) => (
                      <button key={w} type="button" aria-pressed={pickWeight === w} className={pickWeight === w ? 'active' : ''} onClick={() => setPickWeight(w)} title={weightText(w)}>{w} gm</button>
                    ))}
                  </div>
                : <p className="po-carat-rate">{pickSizeIdxs.length ? 'No weight listed for this size.' : 'Choose a size to see its weights.'}</p>}
            </div>
          )}
          <div>
            <label className="po-label" htmlFor="admin-new-qty">Qty (pcs){perLine ? <span className="po-label-note"> · all lines</span> : <span className="po-label-note"> · optional</span>}</label>
            <input id="admin-new-qty" type="text" inputMode="numeric" className="po-qty-input" placeholder="Later" value={pickQty} aria-invalid={qtyInvalid || undefined} onChange={(e) => setPickQty(expandQtyShorthand(e.target.value).replace(/\D/g, ''))} />
          </div>
        </div>
        {perLineOffered && !specialCategory(Number(pickCategoryId)) && (
          <div className="po-qty-mode">
            <div className="po-type-toggle" role="group" aria-label="Quantity for these lines">
              <button type="button" aria-pressed={!qtyEach} className={!qtyEach ? 'active' : ''} onClick={() => setQtyEach(false)}>Same qty for all {combos.length}</button>
              <button type="button" aria-pressed={qtyEach} className={qtyEach ? 'active' : ''} onClick={() => setQtyEach(true)}>Different qty each</button>
            </div>
            {perLine && <>
              <div className="po-line-qty-head">
                <span>Type a quantity against each line; leave one empty to skip it.</span>
                {Object.keys(lineQty).length > 0 && (
                  <button type="button" className="po-clear-selection" onClick={() => setLineQty({})}>
                    {pickQty ? `Set all to ${Number(pickQty).toLocaleString('en-IN')}` : 'Clear all'}
                  </button>
                )}
              </div>
              {pickColorIds.map((colorId) => {
                const rows = combos.filter((c) => c.color.id === colorId);
                if (!rows.length) return null;
                return (
                  <div key={colorId} className="po-line-qty-group">
                    {pickColorIds.length > 1 && <p className="po-line-qty-colour"><ColorSwatch hex={rows[0].color.hex || '#ccc'} refPhotoUrl={rows[0].color.refPhotoUrl} size={14} /> {adminColorLabel(rows[0].color.name, rows[0].color.adminCode)}</p>}
                    <div className="po-line-qty-grid">
                      {rows.map((c) => {
                        const v = lineText(c.key);
                        const bad = !/^\d*$/.test(v.trim());
                        return (
                          <label key={c.key} className="po-line-qty-row">
                            <span className="po-line-qty-name" title={`${c.shape.name} ${shapeSizeLabel(c.shape.name, c.size.sizeMm)} · ${c.color.name}`}>
                              <b>{shortShape.get(c.shape.id)}</b> {shapeSizeLabel(c.shape.name, c.size.sizeMm)}
                            </span>
                            <input
                              type="text"
                              inputMode="numeric"
                              className="po-qty-input"
                              aria-label={`Quantity for ${c.shape.name} ${shapeSizeLabel(c.shape.name, c.size.sizeMm)} ${c.color.name}`}
                              aria-invalid={bad || undefined}
                              placeholder="0"
                              value={v}
                              onChange={(e) => setLineQty((cur) => ({ ...cur, [c.key]: expandQtyShorthand(e.target.value) }))}
                            />
                          </label>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
              {plan.invalid && <p className="po-field-error" role="alert">Whole numbers only — fix the highlighted line.</p>}
            </>}
          </div>
        )}
        {specialCategory(Number(pickCategoryId)) && currentOptions && <SpecialOrderComposer showRequestType={false} key={pickCategoryId} categoryId={Number(pickCategoryId)} categoryName={allCategories.find(c=>c.id===Number(pickCategoryId))?.name||''} shapes={currentOptions.shapes} colors={currentOptions.colors} sizes={currentOptions.sizes} onAdd={line=>setCart(current=>[...current,line])} />}
<div hidden={!!specialCategory(Number(pickCategoryId))}>
          <button type="button" className="po-add-line-btn" onClick={addLine} disabled={!canAdd}>+ Add {plan.lines.length > 1 ? `${plan.lines.length} lines` : 'line'} to order{perLine && plan.total > 0 ? ` · ${plan.total.toLocaleString('en-IN')} pcs` : ''}{qtyLater ? ' · qty later' : ''}</button>
          {hasSelection && <button type="button" className="po-clear-selection" onClick={clearSelection}>Clear selection</button>}
        </div>
      </section>

      <section className="po-card po-cart-card aob-cart" aria-label="Order lines">
        <div className="po-cart-head">
          <h2 className="po-heading">Order Lines</h2>
          <span className="po-cart-badge">
            {cart.length} {cart.length === 1 ? 'line' : 'lines'}
            {cartPieces > 0 && <> · {cartPieces.toLocaleString('en-IN')} pcs</>}
            {qtyLaterCount > 0 && <> · {qtyLaterCount} qty later</>}
          </span>
        </div>

        {cart.length > 0 && !forSupplier && <TallyPartyBar customerId={tallyCustomerId} {...tally} />}
        {priceListLines.length > 0 && !forSupplier && (
          <div className="tpl-open-row">
            <button type="button" className="po-paste-btn" onClick={() => setPriceListOpen(true)}>Get price list</button>
            <small>Suggested rates for every line from Tally history: copy them for the buyer or put them on the order.</small>
          </div>
        )}
        {!forSupplier && (
          <TallyPriceList open={priceListOpen} onClose={() => setPriceListOpen(false)} lines={priceListLines}
            customerId={tallyCustomerId} customerName={selectedCustomer ? (selectedCustomer.company || selectedCustomer.name) : newName || null} onApply={applyRates} />
        )}
        {cart.length > 0 && !forSupplier && (
          <div className="aob-supplier-tools">
            {cart.length > 1 && supplierPerLine && <LineFilterBar lines={filterLines} filter={lineFilter} onChange={setLineFilter} supplierName={supplierName} matchCount={targetLines.length} />}
            <div className={`admin-order-supplier-all${filtersOn ? ' is-scoped' : ''}`}>
              <span>{filtersOn ? `Supplier for the ${targetLines.length} filtered line${targetLines.length === 1 ? '' : 's'}` : supplierPerLine ? 'Supplier for all lines' : 'Supplier'}</span>
              <IconSelect
                options={supplierOptions()}
                value={targetSupplierId || 'all'}
                onChange={(v) => void setLinesSupplier(v)}
                allLabel={addingSupplier ? 'Adding…' : !targetLines.length ? 'No lines match' : targetSuppliers.length > 1 ? 'Different per line' : 'Not assigned'}
                searchable
                onAddNew={(typed) => void setLinesSupplier({ typed })}
                addNewNoun="supplier"
              />
              <small>
                Internal only: never shown to the customer. {supplierPerLine
                  ? <>{filtersOn ? 'Only the lines shown below change.' : 'Each line has its own supplier below.'} <button type="button" className="link-button" onClick={chooseOneSupplier}>Same supplier for all lines</button></>
                  : <>Used for every line. {cart.length > 1 && <button type="button" className="link-button" onClick={() => setSupplierPerLine(true)}>Different supplier for some lines</button>}</>}
              </small>
            </div>
          </div>
        )}
        {cart.length === 0 ? (
          <div className="po-empty po-empty-cart">No lines added yet. Lines you add appear here, newest first.</div>
        ) : (
          <div className="po-item-list aob-lines" ref={cartListRef} tabIndex={0} aria-label="Lines in this order, newest first">
            {filtersOn && !targetLines.length && <div className="po-empty">No lines match the filters.</div>}
            {cart.map((item, index) => ({ item, index })).reverse().filter(({ item }) => shownIds.has(item.id)).map(({ item, index }) => {
              const unit = unitPriceInr(item);
              return (
                <div key={item.id} className={`po-item-row po-item-row--simple${freshIds.has(item.id) ? ' aob-line-fresh' : ''}`}>
                  <span className="aob-line-no" aria-label={`Line ${index + 1}`}>{index + 1}</span>
                  <div className="po-item-main">
                    {(() => {
                      const editable = lineEditable(item);
                      const link = (field: EditField, text: string) => editable
                        ? <button type="button" className={`aob-edit-link${editing?.id === item.id && editing.field === field ? ' is-open' : ''}`} onClick={() => void openEdit(item, field)} title="Tap to change">{text}</button>
                        : <>{text}</>;
                      return <>
                        <strong>{link('shape', item.shapeName || 'Choose shape')} · {link('size', item.sizeMm ? shapeSizeLabel(item.shapeName, item.sizeMm) : 'Choose size')}</strong>
                        <span>{item.categoryName} · {link('color', adminColorLabel(item.colorName, item.colorCode) || 'Choose colour')}{item.orderSpecs && <small style={{display:"block"}}>{specText(item.orderSpecs,item.qty)}</small>} · {link('qty', orderQtyText(item.qty))}</span>
                      </>;
                    })()}
                    {editing?.id === item.id && (() => {
                      const opts = optionsCache[item.categoryId];
                      const f = editing.field;
                      return (
                        <div className="aob-line-edit" role="group" aria-label={`Change line ${index + 1}`}>
                          {f === 'qty' ? null : editLoading && !opts ? <small>Loading…</small> : !opts ? null : <>
                            <div className="aob-line-edit-field"><span>Shape</span>
                              <IconSelect key={`s${f}`} options={opts.shapes} leading="icon" value={item.shapeId || 'all'} allLabel="Choose shape" hideAllOption searchable fixedPanel defaultOpen={f === 'shape'}
                                onChange={(v) => { if (v !== 'all') changeLineShape(item, v); }} />
                            </div>
                            <div className="aob-line-edit-field"><span>Size</span>
                              <IconSelect key={`z${f}${item.shapeId}`} options={lineSizeOptions(item)} value={item.sizeMm ? item.sizeId || 'all' : 'all'} allLabel={lineSizeOptions(item).length ? 'Choose size' : 'No sizes for this shape'} hideAllOption searchable fixedPanel defaultOpen={f === 'size'}
                                onChange={(v) => { if (v !== 'all') changeLineSize(item, v); }} />
                            </div>
                            <div className="aob-line-edit-field"><span>Colour</span>
                              <IconSelect key={`c${f}`} options={opts.colors.map((c) => ({ ...c, name: adminColorLabel(c.name, c.adminCode) }))} leading="swatch" value={item.colorId || 'all'} allLabel="Choose colour" hideAllOption searchable fixedPanel defaultOpen={f === 'color'}
                                onChange={(v) => { if (v !== 'all') changeLineColor(item, v); }} />
                            </div>
                          </>}
                          <label className="aob-line-edit-qty"><span>Qty</span>
                            <input type="number" inputMode="numeric" min={0} step={1} autoFocus={f === 'qty'} placeholder="Later"
                              value={item.qty || ''}
                              onChange={(e) => { const n = Math.floor(Number(e.target.value)); patchLine(item.id, { qty: Number.isFinite(n) && n > 0 ? n : 0 }); }}
                              onKeyDown={(e) => { if (e.key === 'Enter') setEditing(null); }} />
                          </label>
                          <button type="button" className="aob-line-edit-done" onClick={() => setEditing(null)}>Done</button>
                        </div>
                      );
                    })()}
                    {item.note && <span className="po-line-note-text">Note: {item.note}</span>}
                    {!forSupplier && supplierPerLine && <div className="aob-line-supplier">
                      <span>Supplier</span>
                      <IconSelect
                        options={supplierOptions(item.categoryId > 0 ? item.categoryId : undefined)}
                        value={item.supplierId || 'all'}
                        onChange={(v) => void setLineSupplier(item.id, v)}
                        allLabel="Not assigned"
                        searchable
                        onAddNew={(typed) => void setLineSupplier(item.id, { typed })}
                        addNewNoun="supplier"
                        fixedPanel
                      />
                    </div>}
                    <TallyPriceHint prices={tally.reply?.results?.[item.id]} party={tally.reply?.party} />
                    {!forSupplier && (
                      <label className="aob-line-rate">
                        <span>Rate ₹</span>
                        <input inputMode="decimal" key={`${item.id}:${item.rate ?? ''}`} defaultValue={item.rate ?? ''} placeholder="—"
                          onBlur={(e) => setLineRate(item.id, e.target.value)} aria-label={`Selling rate for line ${index + 1}`} />
                      </label>
                    )}
                    {unit !== null && item.qty > 0 && (
                      <span className="mono po-item-price">&#8377;{unit.toFixed(2)} &times; {item.qty} = &#8377;{(unit * item.qty).toLocaleString('en-IN', { maximumFractionDigits: 0 })}</span>
                    )}
                  </div>
                  <button type="button" className="po-remove-btn" onClick={() => removeLine(item.id)}>&times;</button>
                </div>
              );
            })}
          </div>
        )}
        {hasAnyPricedLine && (
          <div className="po-cart-total mono">
            Estimated total: &#8377;{cartTotalInr.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
          </div>
        )}

        <div className="po-send-box">
          <div className="po-send-row" hidden={forSupplier || (!QUOTATIONS_ENABLED && requestType === 'Place Order')}>
            <label>
              Request type
              <select value={requestType} onChange={(e) => setRequestType(e.target.value)}>
                <option value="Place Order">Purchase</option>
                <option value="Request Quotation">Request Quotation</option>
              </select>
            </label>
          </div>
          <label className="po-block-label order-date-field">
            Order date
            <input type="date" value={orderDate} min={EARLIEST_ORDER_DATE} max={today}
              onChange={(e) => setOrderDate(e.target.value && e.target.value <= today ? e.target.value : today)} />
            {pastOrder
              ? <small>Past order: it will be dated {new Date(`${orderDate}T12:00:00+05:30`).toLocaleDateString('en-IN', { dateStyle: 'medium' })}. <button type="button" className="link-button" onClick={() => setOrderDate(today)}>Use today</button></small>
              : <small className="order-date-today-hint">Today. Pick an earlier day to enter a past order.</small>}
          </label>
          <label className="po-block-label">
            Note
            <textarea rows={2} placeholder="e.g. Taken over phone call" value={comment} onChange={(e) => setComment(e.target.value)} />
          </label>
          {!forSupplier && <OrderPhotoPicker photos={photos} onChange={setPhotos} uploadUrl="/api/admin/orders/photos" disabled={submitting}
            onError={(m) => setToast(m)} onBusy={setPhotosUploading} hint="Optional: the buyer's sample, design or reference picture." />}
          <label className="dispatch-jaipur" hidden={forSupplier} style={{ marginTop: 0, marginBottom: 10 }}>
            <input type="checkbox" checked={fromJaipur} onChange={(e) => setFromJaipur(e.target.checked)} />
            <span>
              <strong>Dispatch from Jaipur</strong>
              <small>Stock is in Jaipur: stages go Order received &rarr; Dispatched from Jaipur.</small>
            </span>
          </label>
          <div className="po-send-actions">
            <button type="button" className="po-draft-btn" hidden={forSupplier} onClick={saveDraft} disabled={savingDraft || submitting || photosUploading}>
              {savingDraft ? 'Saving…' : draftId && !dirty ? 'Draft saved' : draftId ? 'Save draft' : 'Save as draft'}
            </button>
            <button type="button" className="po-send-btn" onClick={submit} disabled={submitting || savingDraft || photosUploading}>
              {submitting ? 'Creating…' : forSupplier ? 'Create supplier order' : 'Create order'}
            </button>
          </div>
          <p className="po-draft-hint">
            {forSupplier ? 'Saved as a supplier order: no customer is told, and no customer is named on its PDF.' : draftId
              ? (dirty ? 'Unsaved changes to this draft.' : 'Saved as a draft — not an order yet. Create order places it.')
              : 'A draft is not an order: the customer is not told and it gets no order number.'}
          </p>
        </div>

        {toast && <p style={{ fontSize: 12.5, color: '#a3341f', marginTop: 10 }}>{toast}</p>}
      </section>
    </div>
  );
}

// One supplier-order line: "CZ · Round 3 mm · Red", plus any grade or spec.
function supplierLineText(i: CartItem): string {
  const size = i.sizeMm ? shapeSizeLabel(i.shapeName, i.sizeMm) : '';
  const parts = [i.categoryName, [i.shapeName, size].filter(Boolean).join(' '), i.colorName].map((p) => (p || '').trim()).filter(Boolean);
  const spec = i.orderSpecs ? specText(i.orderSpecs, i.qty) : '';
  return [parts.join(' · '), spec].filter(Boolean).join(' · ').slice(0, 300);
}

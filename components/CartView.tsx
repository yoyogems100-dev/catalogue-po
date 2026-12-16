'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import IconSelect from './IconSelect';
import ColorSwatch from './ColorSwatch';
import ShapeReferenceImage from './ShapeReferenceImage';
import QuantityInput from './QuantityInput';
import LoginForm from './LoginForm';
import QuickOrderButton from './QuickOrderButton';
import VoiceOrderButton from './VoiceOrderButton';
import PasteListDialog from './PasteListDialog';
import OrderPhotoPicker from './OrderPhotoPicker';
import type { PastedLine } from '@/lib/paste-order';
import { cleanLineNote, LINE_NOTE_MAX } from '@/lib/line-note';
import WhatsAppIcon from './admin/WhatsAppIcon';
import { specText, quantityFactor, drilledHoles, gradeSpec ,isRainbowStrip, withoutWeight} from '@/lib/order-specs';
import { photoForHoles, type HoleCount } from '@/lib/drill-data';
import { CATALOGUE_PRICES_ENABLED, cartLinePrice, type CategoryPricing } from '@/lib/pricing-calc';
import {
  CART_EVENT, ANY_CATEGORY_ID, loadCart, mergeIntoCart, saveCart, loadCartNote, saveCartNote,
  type CartItem, type RequestType
} from '@/lib/cart-storage';
import { formatRupees } from '@/lib/money';
import { groupLines, type LineGroupBy } from '@/lib/cart-grouping';

// Glass Pearls is always Round and never shows the shape to the customer, so
// the colour -- the thing that actually varies -- is the meaningful image.
const GLASS_PEARLS_CATEGORY_ID = 16;

type ShapeRef = { id: number; name: string; iconKey?: string | null; refPhotoUrl?: string | null; holePhotos?: Partial<Record<HoleCount, string>> };
type ColorRef = { id: number; name: string; hex?: string | null; refPhotoUrl?: string | null };
type SizeRef = { id: number; shape_id: number; size_mm: string };
type CategoryOptions = { name?: string; slug?: string; qtyUnit?: string | null; shapes: ShapeRef[]; colors: ColorRef[]; sizes: SizeRef[] };

type OptionEdit = { itemId: string; kind: 'size' | 'color'; values: number[] };

// Changing a line's size or colour. Declared out here, not inside CartView: as
// an inner component it was a new type on every render, so each tick remounted
// it and shut the list -- a second colour could not be added, and unticking the
// old one to switch left nothing chosen (owner, 2026-10-30).
function ItemOptionEditor({ item, opts, editing, onChange, onApply, onDiscard }: {
  item: CartItem;
  opts: CategoryOptions;
  editing: OptionEdit;
  onChange: (values: number[]) => void;
  onApply: () => void;
  onDiscard: () => void;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const applyRef = useRef(onApply);
  applyRef.current = onApply;
  useEffect(() => {
    function onDocMouseDown(e: MouseEvent) {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) applyRef.current();
    }
    document.addEventListener('mousedown', onDocMouseDown);
    return () => document.removeEventListener('mousedown', onDocMouseDown);
  }, []);

  const color = editing.kind === 'color';
  return (
    <div className="po-item-option-editor" ref={panelRef}>
      <button type="button" className="po-item-option-close" aria-label="Close without saving" onClick={onDiscard}>&times;</button>
      <div className="po-item-option-row">
        <IconSelect
          categoryId={item.categoryId}
          multiple
          defaultOpen
          doneBar
          onDone={onApply}
          optionKind={color ? undefined : 'size'}
          options={color
            ? opts.colors
            : opts.sizes.filter((o) => o.shape_id === item.shapeId).map((o) => ({ id: o.id, name: `${o.size_mm} mm` }))}
          values={editing.values}
          onChange={onChange}
          placeholder={color ? 'Choose colours' : 'Choose sizes'}
          leading={color ? 'swatch' : undefined}
        />
        <button type="button" className="btn" onClick={onApply}>Apply</button>
      </div>
      <p>{color
        ? 'Tick another colour to add it, untick one to drop it. Clearing all removes this line.'
        : 'Tick another size to add it, untick one to drop it. Clearing all removes this line.'}</p>
    </div>
  );
}

// Leading number of a size ("4", "4x6", "1.5") for ordering lines small to large.
function sizeSortKey(sizeMm: string): number {
  const n = parseFloat(sizeMm);
  return Number.isNaN(n) ? Number.POSITIVE_INFINITY : n;
}

/**
 * The whole requirement, on its own page.
 *
 * It used to sit inline under the builder on every category page, which meant
 * it was below the fold while lines were being added, it couldn't be reached
 * from anywhere else on the site, and it took the space where reference photos
 * are far more useful. Here it gets the screen to itself, and the header bag
 * reaches it from any page.
 *
 * Lines can span any number of categories, so prices and the shape/colour/size
 * options needed to edit a line are fetched per category present in the cart.
 */
export default function CartView({ loggedIn = false, whatsappNumber }: {
  loggedIn?: boolean;
  whatsappNumber?: string;
}) {
  const [cart, setCartState] = useState<CartItem[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const [pricingByCategory, setPricingByCategory] = useState<Record<number, CategoryPricing>>({});
  const [optionsByCategory, setOptionsByCategory] = useState<Record<number, CategoryOptions>>({});
  const [comment, setCommentState] = useState('');
  const [pasteOpen, setPasteOpen] = useState(false);
  // The line whose note is being typed, and what has been typed so far.
  const [noteEdit, setNoteEdit] = useState<{ id: string; text: string } | null>(null);
  function saveNote() {
    if (!noteEdit) return;
    const note = cleanLineNote(noteEdit.text);
    setCart(cart.map((i) => (i.id === noteEdit.id ? { ...i, note: note || undefined } : i)));
    setNoteEdit(null);
  }
  // The message is kept with the draft, so remarks added with a pasted list
  // (or typed here) survive a reload.
  function setComment(next: string) {
    setCommentState(next);
    saveCartNote(next);
  }
  const [sending, setSending] = useState(false);
  // Photos attached to this requirement (uploaded already; sent as paths).
  const [photos, setPhotos] = useState<string[]>([]);
  const [photosUploading, setPhotosUploading] = useState(false);
  const [receipt, setReceipt] = useState<{ id: number; whatsappUrl: string; quotation: boolean } | null>(null);
  const [toast, setToast] = useState('');
  // The line just removed and where it sat, so the removal can be undone.
  const [removed, setRemoved] = useState<{ item: CartItem; index: number; message: string } | null>(null);
  const canUndoRemove = !!removed && removed.message === toast;
  const [editingOption, setEditingOption] = useState<OptionEdit | null>(null);
  // Collapsed category groups, keyed by request type + category so Purchase and
  // Quotation fold independently. A fifty-line requirement spanning several
  // categories is unreadable as one long list; folding a category you've
  // already checked keeps the rest on screen.
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const submissionPending = useRef(false);

  function setCart(next: CartItem[]) {
    setCartState(next);
    saveCart(next);
  }

  useEffect(() => { setCartState(loadCart()); setCommentState(loadCartNote()); setHydrated(true); }, []);

  function addPasted(lines: PastedLine[]) {
    let next = cart;
    for (const l of lines) {
      next = mergeIntoCart(next, {
        id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
        categoryId: l.categoryId,
        categoryName: l.categoryName,
        shapeId: l.shapeId,
        shapeName: l.shapeName,
        shapeRefPhotoUrl: l.shapeRefPhotoUrl ?? null,
        shapeIconKey: l.shapeIconKey ?? null,
        sizeId: l.sizeId,
        sizeMm: l.sizeMm,
        colorId: l.colorId,
        colorName: l.colorName,
        colorHex: l.colorHex || '#ccc',
        colorRefPhotoUrl: l.colorRefPhotoUrl,
        qty: l.qty,
        qtyUnit: l.qtyUnit ?? null,
        requestType: 'Place Order',
        ...(cleanLineNote(l.note) ? { note: cleanLineNote(l.note)! } : {}),
        ...(l.grade ? { orderSpecs: gradeSpec(l.grade) } : {})
      });
    }
    setCart(next);
    setToast(`Added ${lines.length} ${lines.length === 1 ? 'line' : 'lines'} from your list`);
  }
  const pasteDialog = <PasteListDialog open={pasteOpen} onClose={() => setPasteOpen(false)} onAdd={addPasted} ownPageHref={(slug) => `/po/category/${slug}`} />;
  useEffect(() => {
    // Another tab editing the same draft.
    const read = () => setCartState(loadCart());
    window.addEventListener('storage', read);
    window.addEventListener(CART_EVENT, read);
    return () => { window.removeEventListener('storage', read); window.removeEventListener(CART_EVENT, read); };
  }, []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => { setToast(''); setRemoved(null); }, canUndoRemove ? 6000 : 2600);
    return () => clearTimeout(t);
  }, [toast, canUndoRemove]);

  const categoryIds = useMemo(
    // A "Stone to confirm" line has no category options to fetch.
    () => Array.from(new Set(cart.map((i) => i.categoryId))).filter((id) => id !== ANY_CATEGORY_ID).sort((a, b) => a - b),
    [cart]
  );
  const categoryKey = categoryIds.join(',');

  // Each category's options (and prices, while catalogue prices are on) are
  // asked for once: adding or removing a line only fetches a category not
  // already loaded, rather than every category in the cart again.
  const requested = useRef(new Set<number>());
  useEffect(() => {
    const missing = categoryIds.filter((id) => !requested.current.has(id));
    if (!missing.length) return;
    missing.forEach((id) => requested.current.add(id));
    const key = missing.join(',');
    Promise.all([
      CATALOGUE_PRICES_ENABLED ? fetch(`/api/category-pricing?ids=${key}`).then((r) => (r.ok ? r.json() : null)).catch(() => null) : null,
      fetch(`/api/category-options?ids=${key}`).then((r) => (r.ok ? r.json() : null)).catch(() => null)
    ]).then(([priceData, optionData]) => {
      if (priceData?.pricing) setPricingByCategory((prev) => ({ ...prev, ...priceData.pricing }));
      if (optionData?.options) setOptionsByCategory((prev) => ({ ...prev, ...optionData.options }));
      // A failed request can be tried again the next time the cart changes.
      if (!optionData?.options) missing.forEach((id) => requested.current.delete(id));
    });
  }, [categoryKey]); // eslint-disable-line react-hooks/exhaustive-deps


  function unitPriceInr(item: CartItem): number | null {
    // A quotation is a request for a price, so it never displays one.
    if (item.requestType === 'Request Quotation') return null;
    return cartLinePrice(pricingByCategory, item);
  }
  const cartTotalInr = cart.reduce((sum, item) => {
    const unit = unitPriceInr(item);
    return unit === null ? sum : sum + unit * item.qty;
  }, 0);
  const hasAnyPricedLine = cart.some((item) => unitPriceInr(item) !== null);
  const unpricedLines = cart.filter((item) => unitPriceInr(item) === null).length;

  function updateQty(id: string, qty: number) {
    setCart(cart.map((i) => {
      if (i.id !== id) return i;
      const floor = i.requestType === 'Request Quotation' ? 0 : 1;
      return { ...i, qty: Math.max(floor, qty) };
    }));
  }
  function updateItemRequestType(id: string, requestType: RequestType) {
    setCart(cart.map((i) => (i.id === id ? { ...i, requestType } : i)));
  }
  function removeItem(id: string) {
    const index = cart.findIndex((i) => i.id === id);
    if (index < 0) return;
    const message = `Removed ${cart[index].shapeName} ${cart[index].sizeMm} mm`;
    setRemoved({ item: cart[index], index, message });
    setCart(cart.filter((i) => i.id !== id));
    setToast(message);
  }
  function undoRemove() {
    if (!removed) return;
    const next = [...cart];
    next.splice(Math.min(removed.index, next.length), 0, removed.item);
    setCart(next);
    setRemoved(null);
    setToast('Line restored');
  }
  // A line keeps the category name it was added under; show today's name once
  // the category's details have loaded, so a renamed category doesn't linger.
  const categoryLabel = (item: CartItem) => optionsByCategory[item.categoryId]?.name || item.categoryName;
  // Lines added before a category had its own unit carry none; today's wins.
  const unitOf = (item: CartItem) => optionsByCategory[item.categoryId]?.qtyUnit ?? item.qtyUnit ?? null;

  function replaceItemOptions(item: CartItem, nextSizeIds: number[], nextColorIds: number[]) {
    const opts = optionsByCategory[item.categoryId];
    if (!opts) return;
    let next = cart.filter((line) => line.id !== item.id);
    for (const sizeId of nextSizeIds) {
      const size = opts.sizes.find((o) => o.id === sizeId && o.shape_id === item.shapeId);
      if (!size) continue;
      for (const colorId of nextColorIds) {
        const color = opts.colors.find((o) => o.id === colorId);
        if (!color) continue;
        // A weight of 1000 pcs is that size's own (Swiss HHW): another size drops it.
        const orderSpecs = size.id === item.sizeId ? item.orderSpecs : withoutWeight(item.orderSpecs);
        next = mergeIntoCart(next, {
          ...item,
          ...(orderSpecs ? { orderSpecs } : { orderSpecs: undefined }),
          id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
          sizeId: size.id,
          sizeMm: size.size_mm,
          colorId: color.id,
          colorName: color.name,
          colorHex: color.hex || '#ccc',
          colorRefPhotoUrl: color.refPhotoUrl || null
        });
      }
    }
    setCart(next);
    setEditingOption(null);
  }

  const whatsappDigits = (whatsappNumber || '').replace(/\D/g, '');

  // One tap saves the requirement and hands it to WhatsApp. It used to take
  // three: Send requirement, the same button again in a confirm popup, then
  // Share on WhatsApp on the receipt. The cart page already is the review.
  async function sendRequirement() {
    if (submissionPending.current) return;
    if (cart.length === 0) { setToast('Add at least one line to your requirement first.'); return; }
    submissionPending.current = true;
    setSending(true);
    // Browsers only allow a new tab from the tap itself, not after the save
    // returns, so open it now and point it at WhatsApp once the order exists.
    const waTab = whatsappDigits ? window.open('', '_blank') : null;
    if (waTab) waTab.document.title = 'Opening WhatsApp…';
    try {
      const res = await fetch('/api/orders/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cart, comment, photos })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save order');

      const url = whatsappDigits
        ? `https://wa.me/${whatsappDigits}?text=${encodeURIComponent(data.message)}`
        : `https://wa.me/?text=${encodeURIComponent(data.message)}`;
      if (waTab) waTab.location.href = url;
      setReceipt({ id: data.orderId, whatsappUrl: url, quotation: cart.every((i) => i.requestType === 'Request Quotation') });

      setCart([]);
      setComment('');
      setPhotos([]);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err: any) {
      waTab?.close();
      setToast(err.message || 'Something went wrong. Please try again.');
    } finally {
      submissionPending.current = false;
      setSending(false);
    }
  }

  function StoneReference({ item }: { item: CartItem }) {
    const opts = optionsByCategory[item.categoryId];
    const shape = opts?.shapes.find((s) => s.id === item.shapeId);
    // The shape's line drawing, not a photo of a white stone (owner,
    // 2026-11-03) -- except where the photo says what the drawing can't: a
    // Glass Pearl's colour, or a Hole Punched stone's number of holes.
    const holes = drilledHoles(item.orderSpecs);
    const src = item.categoryId === GLASS_PEARLS_CATEGORY_ID
      ? (item.colorRefPhotoUrl || item.shapeRefPhotoUrl)
      : holes && shape ? photoForHoles(shape, holes) : null;
    return (
      <span className="requirement-stone">
        <ShapeReferenceImage name={item.shapeName} src={src} iconKey={item.shapeIconKey || shape?.iconKey} fallbackSize={36} />
      </span>
    );
  }

  if (!hydrated) return <div className="po-empty po-cart-loading">Loading your requirement…</div>;

  if (cart.length === 0 && !receipt) {
    return (
      <div className="cart-empty-state">
        <h2 className="po-heading">Your requirement is empty</h2>
        <p>Browse the collection and add shapes, sizes and colours — they&rsquo;ll gather here, across as many categories as you like.</p>
        {/* Removing the last line lands here, so the Undo has to as well. */}
        {canUndoRemove && (
          <p className="po-type-hint">{toast}. <button type="button" className="po-inline-link" onClick={undoRemove}>Undo</button></p>
        )}
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <Link className="btn" href="/po">Browse the collection</Link>
          <QuickOrderButton />
          <VoiceOrderButton listenForOpen />
          <button type="button" className="po-paste-btn" onClick={() => setPasteOpen(true)}>Paste a list</button>
        </div>
        {pasteDialog}
      </div>
    );
  }

  return (
    <div className="cart-page-wrap">
      {pasteDialog}
      <section className="po-card po-cart-card">
        <div className="po-cart-head">
          <h2 className="po-heading">Your Requirement</h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <QuickOrderButton label="Add to Order" />
            <VoiceOrderButton listenForOpen />
            <button type="button" className="po-paste-btn" onClick={() => setPasteOpen(true)}>Paste a list</button>
            {cart.length > 0 && (
              <button
                type="button"
                className="btn-ghost po-clear-cart-btn"
                onClick={() => { if (confirm('Clear every line from your requirement?')) setCart([]); }}
              >
                Clear all
              </button>
            )}
          </div>
        </div>

        {cart.length > 0 && (
          <div className="po-requirement-groups">
            {([
              { type: 'Place Order' as RequestType, title: 'Purchase', moveLabel: null },
              { type: 'Request Quotation' as RequestType, title: 'Request quotation', moveLabel: 'Move to purchase' }
            ]).map((group) => {
              const groupItems = cart.filter((item) => item.requestType === group.type);
              if (groupItems.length === 0) return null;
              const isQuote = group.type === 'Request Quotation';
              // Newest category first; inside a category, lines run by shape and
              // then size small to large, so a long list reads like a checklist.
              const categoryGroups: { categoryId: number; categoryName: string; items: CartItem[] }[] = [];
              const categoryIndex = new Map<number, number>();
              for (const item of [...groupItems].reverse()) {
                if (!categoryIndex.has(item.categoryId)) {
                  categoryIndex.set(item.categoryId, categoryGroups.length);
                  categoryGroups.push({ categoryId: item.categoryId, categoryName: categoryLabel(item), items: [] });
                }
                categoryGroups[categoryIndex.get(item.categoryId)!].items.push(item);
              }
              for (const g of categoryGroups) {
                g.items.sort((a, b) =>
                  a.shapeName.localeCompare(b.shapeName) ||
                  sizeSortKey(a.sizeMm) - sizeSortKey(b.sizeMm) ||
                  a.sizeMm.localeCompare(b.sizeMm) ||
                  a.colorName.localeCompare(b.colorName));
              }
              return (
                <section className="po-requirement-group" key={group.type} aria-label={group.title}>
                  {/* Every line is a purchase, so "Purchase" is only worth a
                      heading beside an older quotation line kept in the cart. */}
                  {(isQuote || cart.some((i) => i.requestType === 'Request Quotation')) && (
                    <header className="po-requirement-group-head">
                      <h3>{group.title}</h3>
                    </header>
                  )}
                  {isQuote && <p className="po-type-hint">Quantity is optional here — we&rsquo;ll send prices, then you decide.</p>}
                  {categoryGroups.map((catGroup) => (
                    <div className="po-requirement-category" key={catGroup.categoryId}>
                      {(() => {
                        const key = `${group.type}:${catGroup.categoryId}`;
                        const isCollapsed = !!collapsed[key];
                        const slug = optionsByCategory[catGroup.categoryId]?.slug;
                        // The name opens the stone's own page, where its lines are
                        // listed to change and more can be added (owner, 2026-10-30);
                        // the caret still folds the group.
                        return (
                          <div className="po-requirement-category-bar">
                            <button
                              type="button"
                              className="po-requirement-category-head"
                              aria-expanded={!isCollapsed}
                              aria-label={`${isCollapsed ? 'Show' : 'Hide'} ${catGroup.categoryName} lines`}
                              onClick={() => setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }))}
                            >
                              <span className="po-cat-caret" aria-hidden="true">{isCollapsed ? '\u25B8' : '\u25BE'}</span>
                              {!slug && <strong>{catGroup.categoryName}</strong>}
                            </button>
                            {slug && (
                              <Link className="po-requirement-category-link" href={`/po/category/${slug}#in-order`}>
                                <strong>{catGroup.categoryName}</strong>
                                <span>Edit or add &rsaquo;</span>
                              </Link>
                            )}
                          </div>
                        );
                      })()}
                      <div className="po-item-list" hidden={!!collapsed[`${group.type}:${catGroup.categoryId}`]}>
                        {(catGroup.categoryId === GLASS_PEARLS_CATEGORY_ID
                          ? [{ by: null, id: 0, name: '', items: catGroup.items }]
                          : groupLines(catGroup.items)
                        ).map((lineGroup) => (
                        <div className="po-line-group" key={`${lineGroup.by}:${lineGroup.id}`}>
                          {lineGroup.by && (
                            <div className="po-line-group-head">
                              {lineGroup.by === 'shape'
                                ? <StoneReference item={lineGroup.items[0]} />
                                : <ColorSwatch hex={lineGroup.items[0].colorHex} refPhotoUrl={lineGroup.items[0].colorRefPhotoUrl} name={lineGroup.name} size={18} />}
                              <strong>{lineGroup.name}</strong>
                              <span>{lineGroup.items.length} {lineGroup.items.length === 1 ? 'line' : 'lines'}</span>
                            </div>
                          )}
                        {lineGroup.items.map((item) => {
                          const groupedBy: LineGroupBy | null = lineGroup.by;
                          const unit = unitPriceInr(item);
                          // A quality (grade) holds for any size or colour; carats, drills and
                          // strips are worked out for the size, so those lines stay as added.
                          const canEdit = !!optionsByCategory[item.categoryId] && (!item.orderSpecs || item.orderSpecs.kind === 'grade');
                          return (
                            <div key={item.id} className="po-item-row">
                              <StoneReference item={item} />
                              <div className="po-item-details">
                                <strong>
                                  {item.categoryId !== GLASS_PEARLS_CATEGORY_ID && groupedBy !== 'shape' && `${item.shapeName} · `}
                                  {canEdit && item.sizeId
                                    ? <button type="button" className="po-item-option-link" onClick={() => setEditingOption({ itemId: item.id, kind: 'size', values: [item.sizeId!] })}>{item.sizeMm}mm</button>
                                    : `${item.sizeMm}mm`}
                                </strong>
                                <span>
                                  {item.categoryId !== GLASS_PEARLS_CATEGORY_ID && <ColorSwatch hex={item.colorHex} refPhotoUrl={item.colorRefPhotoUrl} name={item.colorName} size={13} />}
                                  {canEdit
                                    ? <button type="button" className="po-item-option-link" onClick={() => setEditingOption({ itemId: item.id, kind: 'color', values: [item.colorId] })}>{item.colorName}</button>
                                    : item.colorName}
                                  {item.orderSpecs && <small style={{ display: 'block' }}>{specText(item.orderSpecs, item.qty)}</small>}
                                </span>
                                {unit !== null && (
                                  <span className="po-item-price">&#8377;{formatRupees(unit)} &times; {item.qty.toLocaleString('en-IN')} = &#8377;{formatRupees(unit * item.qty)}</span>
                                )}
                                {isQuote && <span className="po-item-price po-item-on-request">Price on request</span>}
                                {group.moveLabel && (
                                  <button type="button" className="po-item-move-btn" onClick={() => updateItemRequestType(item.id, 'Place Order')}>
                                    {group.moveLabel}
                                  </button>
                                )}
                                {noteEdit?.id === item.id ? (
                                  <input
                                    className="po-line-note-input"
                                    autoFocus
                                    maxLength={LINE_NOTE_MAX}
                                    value={noteEdit.text}
                                    placeholder="e.g. Radiant cut, for hand setting"
                                    aria-label={`Note for ${item.shapeName} ${item.sizeMm} mm ${item.colorName}`}
                                    enterKeyHint="done"
                                    onChange={(e) => setNoteEdit({ id: item.id, text: e.target.value })}
                                    onBlur={saveNote}
                                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); saveNote(); } if (e.key === 'Escape') setNoteEdit(null); }}
                                  />
                                ) : (
                                  <button type="button" className={item.note ? 'po-line-note' : 'po-line-note-add'} onClick={() => setNoteEdit({ id: item.id, text: item.note || '' })}>
                                    {item.note ? <>Note: {item.note}</> : '+ Note'}
                                  </button>
                                )}
                              </div>
                              {item.requestType === 'Request Quotation' && item.qty === 0 ? (
                                <label className="po-item-qty"><span>Qty (optional)</span>
                                  <QuantityInput
                                    value={0}
                                    allowEmpty
                                    placeholder="Any"
                                    label={`Optional quantity for ${item.shapeName} ${item.sizeMm} mm ${item.colorName}`}
                                    onChange={(quantity) => updateQty(item.id, quantity * quantityFactor(item.orderSpecs))}
                                    onInvalid={() => setToast('Enter a positive whole quantity, or leave it blank for a quotation.')}
                                  />
                                </label>
                              ) : (
                                <label className="po-item-qty"><span>Qty ({isRainbowStrip(item.orderSpecs) ? 'strips' : item.orderSpecs?.kind === 'carat' ? 'ct' : unitOf(item) || 'pcs'})</span>
                                  <QuantityInput
                                    value={item.qty / quantityFactor(item.orderSpecs)}
                                    label={`Quantity for ${item.shapeName} ${item.sizeMm} mm ${item.colorName}`}
                                    onChange={(quantity) => updateQty(item.id, quantity * quantityFactor(item.orderSpecs))}
                                    onInvalid={() => setToast('Enter a positive whole quantity. The previous quantity has been kept.')}
                                  />
                                </label>
                              )}
                              <button type="button" className="po-remove-btn" aria-label={`Remove ${item.shapeName} ${item.sizeMm} mm ${item.colorName}`} onClick={() => removeItem(item.id)}>&times;</button>
                              {editingOption?.itemId === item.id && optionsByCategory[item.categoryId] && (
                                <ItemOptionEditor
                                  item={item}
                                  opts={optionsByCategory[item.categoryId]}
                                  editing={editingOption}
                                  onChange={(values) => setEditingOption({ ...editingOption, values })}
                                  onDiscard={() => setEditingOption(null)}
                                  onApply={() => replaceItemOptions(
                                    item,
                                    editingOption.kind === 'size' ? editingOption.values : (item.sizeId ? [item.sizeId] : []),
                                    editingOption.kind === 'color' ? editingOption.values : [item.colorId]
                                  )}
                                />
                              )}
                            </div>
                          );
                        })}
                        </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </section>
              );
            })}
          </div>
        )}

        {hasAnyPricedLine && (
          <div className="po-cart-total">
            {unpricedLines ? 'Priced lines subtotal' : 'Estimated total'}: &#8377;{formatRupees(cartTotalInr)}
            {/* No "N lines need price confirmation" note: buyers already know
                unlisted items are priced by the team (owner, 2026-09-25). */}
          </div>
        )}

        {receipt && <div className="po-card po-receipt" role="status" aria-live="polite">
          <h3>{receipt.quotation ? 'Quotation requested' : 'Order placed'} — #{receipt.id}</h3>
          <p>Requirement saved. You can view its status under My Orders.</p>
          {!loggedIn && <p>Guest orders appear in My Orders when you sign in with the WhatsApp number provided. Without a number, keep this reference and contact our team.</p>}
          <div className="po-receipt-actions">
            {whatsappDigits && (
              <a className="po-send-btn po-send-btn-wa" href={receipt.whatsappUrl} target="_blank" rel="noopener noreferrer">
                <WhatsAppIcon size={18} /> WhatsApp didn&rsquo;t open? Tap here
              </a>
            )}
            <Link className="btn-ghost" href={`/po/account/orders/${receipt.id}`}>View in My Orders</Link>
            <Link className="btn-ghost" href="/po">Continue browsing</Link>
          </div>
        </div>}

        {cart.length > 0 && <div className="po-send-box">
          <label className="po-block-label">
            Additional comment
            <textarea rows={3} placeholder="Message" value={comment} onChange={(e) => setComment(e.target.value)} />
          </label>

          {loggedIn ? (
            <>
              <OrderPhotoPicker photos={photos} onChange={setPhotos} uploadUrl="/api/orders/photos" disabled={sending}
                onError={setToast} onBusy={setPhotosUploading} hint="Optional: a sample, design or reference picture." />
              <button type="button" className={`po-send-btn${whatsappDigits ? ' po-send-btn-wa' : ''}`} onClick={() => { setToast(''); sendRequirement(); }} disabled={sending || photosUploading || cart.length === 0}>
                {whatsappDigits
                  ? <WhatsAppIcon size={18} />
                  : <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="m3 3 18 9-18 9 4-9-4-9Zm4 9h14" /></svg>}
                {sending ? 'Sending…' : photosUploading ? 'Uploading photos…' : 'Send requirement'}
              </button>
            </>
          ) : (
            // A requirement used to be sendable with no name and no number at
            // all, which left the team with an order they could not reply to.
            // Signing in captures the number once, verifies it, and keeps the
            // order in the buyer's own history instead of stranding it.
            <div className="cart-signin">
              <h3 className="po-heading">Log in to send this requirement</h3>
              <LoginForm autoFocus={false} onSuccess={() => window.location.reload()} />
            </div>
          )}
        </div>}
      </section>

      {toast && (
        <div className="po-toast" role="status" aria-live="polite">
          {toast}
          {canUndoRemove && <button type="button" className="po-toast-undo" onClick={undoRemove}>Undo</button>}
        </div>
      )}
    </div>
  );
}

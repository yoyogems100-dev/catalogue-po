'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import IconSelect from '@/components/IconSelect';
import { loadCart, saveCart, mergeIntoCart, QUOTATIONS_ENABLED, type CartItem, type RequestType } from '@/lib/cart-storage';
import { lineInrPrice, type CategoryPricing } from '@/lib/pricing-calc';
import { specialCategory } from '@/lib/order-specs';
import { priceUnitLabel } from '@/lib/price-unit';
import type { PhotoGroup } from '@/lib/photo-groups';
import { colorFitsShape } from '@/lib/shape-colors';
import { allowedColorsOf, STONE_FIRST_CATEGORY_ID } from '@/lib/faceted-picker';

export type SheetPhoto = {
  id: number;
  url: string | null;
  /** A clip of this stone; shown as one more view after the photos. */
  videoUrl?: string | null;
  parentId?: number | null;
  shapeIds: number[];
  sizeIds: number[];
  colorIds: number[];
  tag_ids: number[];
  productCode?: string | null;
  notes?: string | null;
  /** photos.created_at -- for sorting Explore Photos by upload date. */
  uploadedAt?: string | null;
};

type Ref = { id: number; name: string; iconKey?: string | null; hex?: string | null; refPhotoUrl?: string | null };
type Size = { id: number; shape_id: number; size_mm: string };

const DEFAULT_QTY = 100;

/** What the photo itself says about an attribute decides how it's offered:
 *  one tagged value is simply shown as a fact, several narrow the dropdown to
 *  those, and none at all offers everything the category carries -- which is
 *  the case the owner asked for, where a size was never recorded against the
 *  photo and the buyer picks it from a searchable list at order time. */
function offer<T extends { id: number }>(all: T[], taggedIds: number[]): { options: T[]; fixed: T | null } {
  const tagged = taggedIds.length > 0 ? all.filter((item) => taggedIds.includes(item.id)) : [];
  const options = tagged.length > 0 ? tagged : all;
  return { options, fixed: options.length === 1 ? options[0] : null };
}

/** photos.notes on a lab certificate, filed as one of the stone's views. */
const CERTIFICATE_NOTE = 'Certificate';
const isCertificate = (photo: SheetPhoto) => photo.notes?.trim() === CERTIFICATE_NOTE;

export default function ProductSheet({
  categoryId,
  categoryName,
  group,
  shapes,
  colors,
  tags,
  sizes,
  pricing,
  priceUnit,
  optionLabel,
  sizeColors,
  position,
  onClose,
  onStep,
  onRaiseOrder
}: {
  categoryId: number;
  categoryName: string;
  group: PhotoGroup<SheetPhoto>;
  shapes: Ref[];
  colors: Ref[];
  tags: Ref[];
  sizes: Size[];
  pricing?: CategoryPricing;
  /** "piece" unless this category prices by something else (a strip, a pair). */
  priceUnit?: string | null;
  /** What "Color" is called in this category ("Material" for Semi Precious Beads). */
  optionLabel?: string | null;
  /** [shape_size_id, color_id] pairs this category offers; empty means any with any. */
  sizeColors?: [number, number][];
  /** 1-based position in the filtered grid, for "3 of 18" and the arrows. */
  position?: { index: number; total: number };
  onClose: () => void;
  onStep?: (delta: number) => void;
  /** Rainbow Corundum and Hole Punched Stones need options this sheet doesn't
      collect (strip counts, drill type), so those categories send the buyer to
      the purchase composer instead of adding a line that omits them. */
  onRaiseOrder?: () => void;
}) {
  const { lead } = group;
  // The photos first, then any clips, each clip standing in as its own view.
  const media = useMemo(() => [
    ...group.media.map((photo) => ({ key: `p${photo.id}`, photo, videoUrl: null as string | null })),
    ...group.media.filter((photo) => photo.videoUrl).map((photo) => ({ key: `v${photo.id}`, photo, videoUrl: photo.videoUrl as string | null }))
  ], [group.media]);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [active, setActive] = useState(0);
  const [zoomed, setZoomed] = useState(false);
  const [failed, setFailed] = useState<number[]>([]);
  const [qty, setQty] = useState(String(DEFAULT_QTY));
  const [requestType, setRequestType] = useState<RequestType>('Place Order');
  const [added, setAdded] = useState('');

  const colorOffer = useMemo(() => offer(colors, lead.colorIds), [colors, lead.colorIds]);
  const [colorId, setColorId] = useState<number | 'all'>(colorOffer.fixed?.id ?? 'all');

  // Lab Grown Stones: the stone is chosen first and brings its own shape and
  // size. null: not that kind of category; []: no stone chosen yet.
  const allowed = useMemo(() => allowedColorsOf(sizeColors), [sizeColors]);
  const stoneFirst = categoryId === STONE_FIRST_CATEGORY_ID && !!allowed;
  const stoneSizes = useMemo(
    () => (stoneFirst ? sizes.filter((s) => colorId !== 'all' && allowed?.get(s.id)?.has(colorId)) : null),
    [stoneFirst, sizes, allowed, colorId]
  );
  const shapeOffer = useMemo(
    () => offer(stoneSizes?.length ? shapes.filter((s) => stoneSizes.some((z) => z.shape_id === s.id)) : shapes, lead.shapeIds),
    [shapes, lead.shapeIds, stoneSizes]
  );
  const [shapeId, setShapeId] = useState<number | 'all'>(shapeOffer.fixed?.id ?? 'all');

  // Sizes belong to a shape, so the size list only means anything once a shape
  // is settled; within that, the photo's own tagged sizes win if it has any.
  const sizeOffer = useMemo(() => {
    const forShape = shapeId === 'all' ? [] : (stoneSizes ?? sizes).filter((s) => s.shape_id === shapeId);
    const tagged = forShape.filter((s) => lead.sizeIds.includes(s.id));
    const options = tagged.length > 0 ? tagged : forShape;
    return { options, fixed: options.length === 1 ? options[0] : null };
  }, [sizes, stoneSizes, shapeId, lead.sizeIds]);

  // Settled up front, not in an effect: an effect doesn't run for the first
  // paint (or a server render), so a sheet whose shape, size and colour were
  // all already decided still opened with a disabled button reading "choose a
  // size" until React came back round.
  // Several sizes can be picked at once; each becomes its own line.
  const [sizeIds, setSizeIds] = useState<number[]>(() => (sizeOffer.fixed ? [sizeOffer.fixed.id] : []));
  useEffect(() => {
    // Re-settle the sizes whenever the shape changes: keep those that still
    // belong to the new shape, take the only option if there is only one, and
    // otherwise clear them rather than carrying another shape's sizes forward.
    setSizeIds((current) => {
      const kept = current.filter((id) => sizeOffer.options.some((s) => s.id === id));
      if (kept.length) return kept;
      return sizeOffer.fixed ? [sizeOffer.fixed.id] : [];
    });
  }, [sizeOffer.options, sizeOffer.fixed]);

  function chooseColor(next: number | 'all') {
    setColorId(next);
    if (!stoneFirst) return;
    const usual = sizes.find((s) => next !== 'all' && allowed?.get(s.id)?.has(next));
    setShapeId(usual?.shape_id ?? 'all');
    setSizeIds(usual ? [usual.id] : []);
  }

  const special = specialCategory(categoryId);
  const shape = shapeId === 'all' ? null : shapes.find((s) => s.id === shapeId) || null;
  // Rose Cut in CZ has its own colours; a colour the chosen shape doesn't come in counts as not chosen.
  const fitsShape = (c: Ref) => !shape || colorFitsShape(categoryId, shape.id, c.name);
  const color = colorId === 'all' ? null : colors.find((c) => c.id === colorId && fitsShape(c)) || null;
  const pickedSizes = sizeOffer.options.filter((s) => sizeIds.includes(s.id));
  // One size picked: its price can be shown.
  const size = pickedSizes.length === 1 ? pickedSizes[0] : null;
  const qtyNum = Number(qty);
  const qtyValid = requestType === 'Request Quotation'
    ? qty === '' || (Number.isSafeInteger(qtyNum) && qtyNum >= 0)
    : Number.isSafeInteger(qtyNum) && qtyNum > 0;
  const canAdd = !special && !!shape && !!color && pickedSizes.length > 0 && qtyValid;
  const unitPrice = pricing && shape && size && color ? lineInrPrice(pricing, shape.id, size.id, color.id) : null;

  const specChips = useMemo(() => {
    const names = [
      ...shapes.filter((s) => lead.shapeIds.includes(s.id)).map((s) => s.name),
      ...sizes.filter((s) => lead.sizeIds.includes(s.id)).map((s) => `${s.size_mm} mm`),
      ...colors.filter((c) => lead.colorIds.includes(c.id)).map((c) => c.name),
      ...tags.filter((t) => lead.tag_ids.includes(t.id)).map((t) => t.name)
    ];
    return names;
  }, [shapes, sizes, colors, tags, lead]);

  const title = lead.productCode?.trim()
    || [categoryName, shapeOffer.fixed?.name].filter(Boolean).join(' · ');

  useEffect(() => {
    dialogRef.current?.showModal();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    return () => { document.body.style.overflow = previousOverflow; };
  }, []);

  // A new group reuses this component, so reset what belongs to the old one.
  useEffect(() => {
    setActive(0);
    setZoomed(false);
    setAdded('');
  }, [lead.id]);

  useEffect(() => {
    if (!added) return;
    const timer = setTimeout(() => setAdded(''), 2600);
    return () => clearTimeout(timer);
  }, [added]);

  function step(delta: number) {
    setActive((current) => (media.length < 2 ? current : (current + delta + media.length) % media.length));
  }

  function addToRequirement() {
    if (!shape || !color || pickedSizes.length === 0) return;
    const quantity = requestType === 'Request Quotation' && qty === '' ? 0 : qtyNum;
    let cart = loadCart();
    for (const size of pickedSizes) {
      const item: CartItem = {
        id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
        categoryId,
        categoryName,
        shapeId: shape.id,
        shapeName: shape.name,
        shapeIconKey: shape.iconKey || null,
        shapeRefPhotoUrl: shape.refPhotoUrl || null,
        sizeId: size.id,
        sizeMm: size.size_mm,
        colorId: color.id,
        colorName: color.name,
        colorHex: color.hex || '#ccc',
        colorRefPhotoUrl: color.refPhotoUrl || null,
        qty: quantity,
        requestType
      };
      // Written through the shared cart helpers, so this lands as one line in the
      // same requirement the Raise Purchase Order tab and /po/cart read -- merged
      // with an identical line rather than added as a duplicate row.
      cart = mergeIntoCart(cart, item);
    }
    saveCart(cart);
    const sizeText = pickedSizes.map((s) => `${s.size_mm} mm`).join(', ');
    setAdded(`Added ${shape.name} · ${sizeText} · ${color.name}${quantity ? ` × ${quantity}` : ''} to your requirement.`);
    // The quantity stays for the next line; only the sizes clear.
    if (!sizeOffer.fixed) setSizeIds([]);
  }

  const activeView = media[active] || media[0];
  const activePhoto = activeView.photo;

  const colorField = (
    <div className="ps-field">
      <label>{optionLabel || 'Color'}</label>
      {colorOffer.fixed ? (
        <span className="ps-fixed">{colorOffer.fixed.name}</span>
      ) : (
        <IconSelect
          categoryId={categoryId}
          optionKind="color"
          options={colorOffer.options.filter(fitsShape)}
          value={colorId}
          onChange={chooseColor}
          allLabel={`Select ${(optionLabel || 'Color').toLowerCase()}`}
          leading="swatch"
          searchable
        />
      )}
    </div>
  );

  return (
    <dialog
      ref={dialogRef}
      className="product-sheet"
      aria-label={`${title} details`}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft') { e.preventDefault(); if (zoomed || media.length > 1) step(-1); else onStep?.(-1); }
        if (e.key === 'ArrowRight') { e.preventDefault(); if (zoomed || media.length > 1) step(1); else onStep?.(1); }
      }}
    >
      <header className="ps-head">
        <div className="ps-head-title">
          <strong>{title}</strong>
          {position && position.total > 1 && (
            <span className="ps-position" aria-live="polite">{position.index + 1} of {position.total}</span>
          )}
        </div>
        <div className="ps-head-nav">
          {onStep && position && position.total > 1 && (
            <>
              <button type="button" aria-label="Previous product" onClick={() => onStep(-1)}>‹</button>
              <button type="button" aria-label="Next product" onClick={() => onStep(1)}>›</button>
            </>
          )}
          <button ref={closeRef} type="button" aria-label="Close product details" onClick={onClose}>✕</button>
        </div>
      </header>

      <div className="ps-body">
        <div className="ps-gallery">
          <div className={`ps-stage${zoomed ? ' zoomed' : ''}`}>
            {activeView.videoUrl ? (
              // Muted and inline so phones start it by themselves; the clips have no sound.
              <video
                key={activeView.key}
                src={activeView.videoUrl}
                poster={activePhoto.url || undefined}
                aria-label={`${title} video`}
                autoPlay muted loop playsInline controls
              />
            ) : activePhoto.url && !failed.includes(activePhoto.id) ? (
              <img
                src={activePhoto.url}
                alt={`${title}${isCertificate(activePhoto) ? ' certificate' : ''}${media.length > 1 ? `, view ${active + 1} of ${media.length}` : ''}`}
                onClick={() => setZoomed((v) => !v)}
                onError={() => setFailed((ids) => [...ids, activePhoto.id])}
                style={{ cursor: zoomed ? 'zoom-out' : 'zoom-in' }}
              />
            ) : (
              <span className="po-reference-unavailable">Image unavailable</span>
            )}
            {media.length > 1 && (
              <>
                <button type="button" className="ps-stage-nav ps-stage-prev" aria-label="Previous view" onClick={() => step(-1)}>‹</button>
                <button type="button" className="ps-stage-nav ps-stage-next" aria-label="Next view" onClick={() => step(1)}>›</button>
                {!activeView.videoUrl && <span className="ps-stage-count">{active + 1} / {media.length}</span>}
              </>
            )}
          </div>
          {media.length > 1 && (
            <div className="ps-thumbs" role="tablist" aria-label="Other views">
              {media.map(({ key, photo, videoUrl }, i) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={i === active}
                  aria-label={videoUrl ? 'Play video' : isCertificate(photo) ? 'Certificate' : `View ${i + 1}`}
                  className={i === active ? 'active' : ''}
                  onClick={() => setActive(i)}
                >
                  {photo.url && <img src={photo.url} alt="" loading="lazy" />}
                  {videoUrl && <span className="ps-thumb-play" aria-hidden="true">▶</span>}
                  {!videoUrl && isCertificate(photo) && <span className="ps-thumb-cert" aria-hidden="true">Certificate</span>}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="ps-info">
          {specChips.length > 0 && (
            <div className="ps-chips">
              {specChips.map((name) => <span key={name} className="ps-chip">{name}</span>)}
            </div>
          )}
          {lead.notes?.trim() && <p className="ps-notes">{lead.notes}</p>}

          {special ? (
            <div className="ps-order">
              <p className="ps-hint">
                {special === 'rainbow'
                  ? 'This category is ordered by complete strips, so the stones per strip and colour choice are set in the purchase composer.'
                  : 'This category needs a drill type (half or full), set in the purchase composer.'}
              </p>
              {onRaiseOrder && (
                <button type="button" className="btn ps-add" onClick={() => { onClose(); onRaiseOrder(); }}>
                  Raise Purchase Order
                </button>
              )}
            </div>
          ) : (
            <div className="ps-order">
              {stoneFirst && colorField}

              <div className="ps-field">
                <label>Shape/Cut</label>
                {stoneFirst && !color ? (
                  <span className="ps-hint">Set by the stone</span>
                ) : shapeOffer.fixed ? (
                  <span className="ps-fixed">{shapeOffer.fixed.name}</span>
                ) : (
                  <IconSelect
                    categoryId={categoryId}
                    optionKind="shape"
                    options={shapeOffer.options}
                    value={shapeId}
                    onChange={setShapeId}
                    allLabel="Select shape"
                    leading="icon"
                    searchable
                  />
                )}
              </div>

              <div className="ps-field">
                <label>Size</label>
                {shapeId === 'all' || (stoneFirst && !color) ? (
                  <span className="ps-hint">{stoneFirst ? 'Set by the stone' : 'Pick a shape first'}</span>
                ) : sizeOffer.options.length === 0 ? (
                  <span className="ps-hint">No sizes listed for this shape yet</span>
                ) : sizeOffer.fixed ? (
                  <span className="ps-fixed">{sizeOffer.fixed.size_mm} mm</span>
                ) : (
                  <IconSelect
                    categoryId={categoryId}
                    optionKind="size"
                    options={sizeOffer.options.map((s) => ({ id: s.id, name: `${s.size_mm} mm` }))}
                    multiple
                    values={sizeIds}
                    onChange={setSizeIds}
                    placeholder="Select size(s)"
                    leading="none"
                    searchable
                  />
                )}
              </div>

              {!stoneFirst && colorField}

              <div className="ps-field ps-field-qty">
                <label htmlFor={`ps-qty-${lead.id}`}>Quantity</label>
                <input
                  id={`ps-qty-${lead.id}`}
                  type="number"
                  inputMode="numeric"
                  min={requestType === 'Request Quotation' ? 0 : 1}
                  value={qty}
                  onChange={(e) => setQty(e.target.value)}
                />
              </div>

              <div className="ps-field" hidden={!QUOTATIONS_ENABLED}>
                <label>Type</label>
                <div className="ps-type-toggle">
                  {(['Place Order', 'Request Quotation'] as RequestType[]).map((type) => (
                    <button
                      key={type}
                      type="button"
                      aria-pressed={requestType === type}
                      className={requestType === type ? 'active' : ''}
                      onClick={() => setRequestType(type)}
                    >
                      {type === 'Place Order' ? 'Order' : 'Quotation'}
                    </button>
                  ))}
                </div>
              </div>

              {/* Sticks to the bottom of the sheet on a phone: the pickers push
                  the button well below the fold, and an add button you have to
                  go looking for is an add button that doesn't get used. */}
              <div className="ps-actions">
                {unitPrice !== null && (
                  <p className="ps-price">
                    ₹{unitPrice.toLocaleString('en-IN')} <span>per {priceUnitLabel(priceUnit)} — confirmed by our team</span>
                  </p>
                )}
                <button type="button" className="btn ps-add" onClick={addToRequirement} disabled={!canAdd}>
                  Add to requirement
                </button>
                {!canAdd && (
                  <p className="ps-hint">
                    {stoneFirst && !color ? `Choose a ${(optionLabel || 'colour').toLowerCase()}` : !shape ? 'Choose a shape/cut' : pickedSizes.length === 0 ? 'Choose a size' : !color ? 'Choose a colour' : 'Enter a quantity'} to add this.
                  </p>
                )}
                {added && <p className="ps-added" role="status" aria-live="polite">{added}</p>}
              </div>
            </div>
          )}
        </div>
      </div>
    </dialog>
  );
}

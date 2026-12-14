'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useHotSelling } from '@/components/HotSelling';
import { isHot } from '@/lib/hot-selling';
import IconSelect from '@/components/IconSelect';
import { groupSizes } from '@/lib/size-options';
import { buildPhotoGroups } from '@/lib/photo-groups';
import ProductSheet, { type SheetPhoto } from '@/components/ProductSheet';
import type { CategoryPricing } from '@/lib/pricing-calc';
import { NO_FILTER, matchesFilter, reconcileFilter, type ExploreFilter } from '@/lib/explore-filter';
import { PHOTO_SORTS, sortPhotoGroups, type PhotoSort } from '@/lib/photo-sort';

// A buyer's sort choice carries across categories on this device.
const SORT_STORAGE_KEY = 'yoyo_explore_sort';

type Ref = { id: number; name: string; iconKey?: string | null; hex?: string | null; refPhotoUrl?: string | null };
type Size = { id: number; shape_id: number; size_mm: string };
type Photo = SheetPhoto;

export default function CategoryClient({
  categoryId,
  categoryName,
  shapes,
  colors,
  tags,
  sizes,
  photos,
  pricing,
  priceUnit,
  optionLabel,
  sizeColors,
  exploreDefault = NO_FILTER,
  onRaiseOrder
}: {
  categoryId: number;
  categoryName: string;
  shapes: Ref[];
  colors: Ref[];
  tags: Ref[];
  sizes: Size[];
  photos: Photo[];
  pricing?: CategoryPricing;
  priceUnit?: string | null;
  optionLabel?: string | null;
  sizeColors?: [number, number][];
  exploreDefault?: ExploreFilter;
  onRaiseOrder?: () => void;
}) {
  const { flags } = useHotSelling();

  // The page opens on the admin's chosen default -- minus anything this
  // category no longer offers, and ignored outright if nothing would match it,
  // so a stale default can never greet a customer with an empty page.
  const [start] = useState(() => {
    const f = reconcileFilter(exploreDefault, { shapeIds: shapes.map((s) => s.id), colorIds: colors.map((c) => c.id), tagIds: tags.map((t) => t.id), sizes });
    const anyMatch = buildPhotoGroups(photos).some(({ lead }) => matchesFilter({ ...lead, tagIds: lead.tag_ids }, f, sizes));
    return anyMatch ? f : NO_FILTER;
  });
  const [shapeFilter, setShapeFilter] = useState<number | 'all'>(start.shapeId ?? 'all');
  const [colorFilter, setColorFilter] = useState<number | 'all'>(start.colorId ?? 'all');
  const [sizeFilter, setSizeFilter] = useState<string>(start.sizeKey ?? 'all');
  const [tagFilter, setTagFilter] = useState<number | 'all'>(start.tagId ?? 'all');
  const filtering = shapeFilter !== 'all' || colorFilter !== 'all' || sizeFilter !== 'all' || tagFilter !== 'all';
  function clearFilters() {
    setShapeFilter('all'); setColorFilter('all'); setSizeFilter('all'); setTagFilter('all');
  }
  // Starts on the team's own order; a saved choice is applied after hydration
  // so the server and first client render agree.
  const [sort, setSort] = useState<PhotoSort>('featured');
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(SORT_STORAGE_KEY);
      if (saved && PHOTO_SORTS.some((s) => s.value === saved)) setSort(saved as PhotoSort);
    } catch { /* storage blocked: keep the default */ }
  }, []);
  function chooseSort(value: PhotoSort) {
    setSort(value);
    setOpenIndex(null);
    try { window.localStorage.setItem(SORT_STORAGE_KEY, value); } catch { /* not remembered, still applied */ }
  }
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const lastTriggerRef = useRef<HTMLElement | null>(null);

  const availableSizes = useMemo(
    () => groupSizes(shapeFilter === 'all' ? sizes : sizes.filter((s) => s.shape_id === shapeFilter)),
    [sizes, shapeFilter]
  );

  // A group's angles are shown inside its own card, never as cards of their
  // own, so the grid is one card per stone. The lead carries the tags, so the
  // filters run on the lead -- an angle is never filtered away from its group.
  const groups = useMemo(() => buildPhotoGroups(photos), [photos]);

  const filtered = useMemo(() => {
    return sortPhotoGroups(groups, sort).filter(({ lead }) => {
      if (shapeFilter !== 'all' && !lead.shapeIds.includes(shapeFilter)) return false;
      if (colorFilter !== 'all' && !lead.colorIds.includes(colorFilter)) return false;
      if (sizeFilter !== 'all' && !availableSizes.find((size) => size.key === sizeFilter)?.ids.some((id) => lead.sizeIds.includes(id))) return false;
      if (tagFilter !== 'all' && !lead.tag_ids.includes(tagFilter)) return false;
      return true;
    });
  }, [groups, sort, shapeFilter, colorFilter, sizeFilter, tagFilter, availableSizes]);

  // Precompute id -> name lookups once instead of a linear .find() per id per
  // photo, and cache each lead's details string once instead of rebuilding it
  // on every render of the grid.
  const shapeNameById = useMemo(() => new Map(shapes.map((s) => [s.id, s.name])), [shapes]);
  const sizeMmById = useMemo(() => new Map(sizes.map((s) => [s.id, s.size_mm])), [sizes]);
  const colorNameById = useMemo(() => new Map(colors.map((c) => [c.id, c.name])), [colors]);
  const tagNameById = useMemo(() => new Map(tags.map((t) => [t.id, t.name])), [tags]);
  const detailsByPhotoId = useMemo(() => {
    const map = new Map<number, string>();
    for (const photo of photos) {
      const shapeNames = photo.shapeIds.map((id) => shapeNameById.get(id)).filter(Boolean);
      const sizeNames = photo.sizeIds.map((id) => sizeMmById.get(id)).filter(Boolean).map((mm) => `${mm}mm`);
      const colorNames = photo.colorIds.map((id) => colorNameById.get(id)).filter(Boolean);
      const specNames = photo.tag_ids.map((id) => tagNameById.get(id)).filter(Boolean);
      map.set(photo.id, [...shapeNames, ...sizeNames, ...colorNames, ...specNames].join(', '));
    }
    return map;
  }, [photos, shapeNameById, sizeMmById, colorNameById, tagNameById]);

  function openSheet(index: number, trigger: HTMLElement | null) {
    lastTriggerRef.current = trigger;
    setOpenIndex(index);
  }
  function closeSheet() {
    setOpenIndex(null);
    lastTriggerRef.current?.focus();
  }
  function stepSheet(delta: number) {
    setOpenIndex((current) => {
      if (current === null) return current;
      return (current + delta + filtered.length) % filtered.length;
    });
  }

  const photoCount = photos.length;

  return (
    <>
      {(shapes.length > 0 || colors.length > 0 || tags.length > 0 || groups.length > 1) && (
        <div className="filter-bar">
          {shapes.length > 0 && (
            <IconSelect
              categoryId={categoryId}
              options={shapes}
              value={shapeFilter}
              onChange={(v) => { setShapeFilter(v); setSizeFilter('all'); }}
              allLabel="All shapes/cuts"
              leading="icon"
            />
          )}
          {availableSizes.length > 0 && (
            <select aria-label="Filter by size" value={sizeFilter} onChange={(e) => setSizeFilter(e.target.value)}>
              <option value="all">All sizes</option>
              {[...availableSizes].sort((a,b) => Number(isHot(flags,categoryId,'size',b.ids))-Number(isHot(flags,categoryId,'size',a.ids))).map((s) => <option key={s.key} value={s.key}>{isHot(flags,categoryId,'size',s.ids) ? '🔥 ' : ''}{s.label} mm</option>)}
            </select>
          )}
          {colors.length > 0 && (
            <IconSelect categoryId={categoryId} options={colors} value={colorFilter} onChange={setColorFilter} allLabel={`All ${(optionLabel || 'Color').toLowerCase()}s`} leading="swatch" />
          )}
          {tags.length > 0 && (
            <select aria-label="Filter by specification" value={tagFilter} onChange={(e) => setTagFilter(e.target.value === 'all' ? 'all' : Number(e.target.value))}>
              <option value="all">All specifications</option>
              {[...tags].sort((a,b) => Number(isHot(flags,categoryId,'tag',[b.id]))-Number(isHot(flags,categoryId,'tag',[a.id]))).map((t) => <option key={t.id} value={t.id}>{isHot(flags,categoryId,'tag',[t.id]) ? '🔥 ' : ''}{t.name}</option>)}
            </select>
          )}
          {groups.length > 1 && (
            <label className="explore-sort">
              <span>Sort</span>
              <select aria-label="Sort photos" value={sort} onChange={(e) => chooseSort(e.target.value as PhotoSort)}>
                {PHOTO_SORTS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
            </label>
          )}
          <span style={{ fontSize: 12, color: '#756e5c' }}>
            {filtered.length} of {groups.length} {groups.length === 1 ? 'product' : 'products'}
            {photoCount !== groups.length ? ` · ${photoCount} photos` : ''}
            {filtering && filtered.length < groups.length && <> · <button type="button" className="btn-link" onClick={clearFilters}>Show all</button></>}
          </span>
        </div>
      )}

      {filtered.length === 0 ? (
        <div style={{ padding: 60, textAlign: 'center', color: '#756e5c', border: '1px dashed var(--line)' }}>
          No photos match these filters yet.
        </div>
      ) : (
        <div className="grid-products">
          {filtered.map((group, i) => (
            <ProductCard
              key={group.lead.id}
              group={group}
              details={detailsByPhotoId.get(group.lead.id) || ''}
              onOpen={(trigger) => openSheet(i, trigger)}
            />
          ))}
        </div>
      )}

      {openIndex !== null && filtered[openIndex] && (
        <ProductSheet
          key={filtered[openIndex].lead.id}
          categoryId={categoryId}
          categoryName={categoryName}
          group={filtered[openIndex]}
          shapes={shapes}
          colors={colors}
          tags={tags}
          sizes={sizes}
          pricing={pricing}
          priceUnit={priceUnit}
          optionLabel={optionLabel}
          sizeColors={sizeColors}
          position={{ index: openIndex, total: filtered.length }}
          onClose={closeSheet}
          onStep={stepSheet}
          onRaiseOrder={onRaiseOrder}
        />
      )}
    </>
  );
}

/** One stone in the grid: its cover, swipeable in place through the group's
 *  other angles, and a tap anywhere opens the full product sheet. */
function ProductCard({
  group,
  details,
  onOpen
}: {
  group: { lead: Photo; media: Photo[] };
  details: string;
  onOpen: (trigger: HTMLElement | null) => void;
}) {
  const { lead, media } = group;
  const [active, setActive] = useState(0);
  const trackRef = useRef<HTMLDivElement>(null);
  const pressRef = useRef<{ x: number; y: number } | null>(null);

  // Swiping the card's photo strip must not be read as a tap on the card. A
  // pointer that travelled more than a few pixels was a swipe or a scroll, and
  // only a real tap opens the sheet.
  function onPointerDown(e: React.PointerEvent) {
    pressRef.current = { x: e.clientX, y: e.clientY };
  }
  function onClick(e: React.MouseEvent<HTMLElement>) {
    const press = pressRef.current;
    pressRef.current = null;
    if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 10) return;
    onOpen(e.currentTarget);
  }

  function onScroll() {
    const el = trackRef.current;
    if (!el || media.length < 2) return;
    const width = el.clientWidth || 1;
    setActive(Math.max(0, Math.min(media.length - 1, Math.round(el.scrollLeft / width))));
  }

  return (
    <article
      className="product-card"
      role="button"
      tabIndex={0}
      aria-label={details ? `${details} — open product details` : 'Open product details'}
      onPointerDown={onPointerDown}
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(e.currentTarget); }
      }}
    >
      <div className="product-card-media" ref={trackRef} onScroll={onScroll}>
        {media.map((photo, i) => (
          <div className="product-card-slide" key={photo.id}>
            {photo.url && <img src={photo.url} alt={i === 0 ? (details || 'Product photo') : ''} loading={i === 0 ? 'lazy' : 'lazy'} />}
          </div>
        ))}
      </div>
      {media.some((photo) => photo.videoUrl) && <span className="product-card-video">▶ Video</span>}
      {media.length > 1 && (
        <>
          <span className="product-card-count" aria-hidden="true">{active + 1}/{media.length}</span>
          <span className="product-card-dots" aria-hidden="true">
            {media.map((photo, i) => <i key={photo.id} className={i === active ? 'on' : ''} />)}
          </span>
        </>
      )}
      {/* Always rendered, even with nothing to say: cards in a row stretch to
          a common height, so dropping the caption area on an untagged photo
          only moves the blank space above it and makes the row look ragged. */}
      <div className="product-card-foot">
        {lead.productCode?.trim() && <strong>{lead.productCode}</strong>}
        {details && <span>{details}</span>}
      </div>
    </article>
  );
}

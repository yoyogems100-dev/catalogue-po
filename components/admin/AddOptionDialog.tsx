'use client';

import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import ShapeIcon from '@/components/ShapeIcon';
import ColorSwatch from '@/components/ColorSwatch';
import { searchOptions } from '@/lib/option-search';
import { sizeSearchScore } from '@/lib/size-options';
import { sameSizeKey, shapeSizeLabel, sizeDims } from '@/lib/size-label';
import { sizeFitsShape, ROUND_SIZE_MESSAGE } from '@/lib/shape-size-fit';

export type AddKind = 'shape' | 'color' | 'size';
type Shape = { id: number; name: string; iconKey?: string | null; refPhotoUrl?: string | null };
type Color = { id: number; name: string; hex: string | null; refPhotoUrl?: string | null };
type SizeRow = { id: number; shapeId: number; sizeMm: string; linked: boolean };

/**
 * "+ Add" from the admin order builder's Shape, Color or Size list: shows
 * what this category already has and what can be added, and adds the one the
 * buyer asked for. Sizes are added per shape -- 2.5 for Round is a different
 * stone from 2.5 for Heart.
 */
export default function AddOptionDialog({
  kind: startKind, categoryId: fixedCategoryId, categoryName: fixedCategoryName, typed, categoryShapes: fixedShapes, pickedShapeIds,
  categoryChoices, suggestedCategoryIds, pickedShapes = [], onClose, onAdded
}: {
  kind: AddKind;
  /** The category to add to; null when the order line has no category yet. */
  categoryId: number | null;
  categoryName: string;
  typed: string;
  /** Shapes already on the category -- the size tab adds to one of these. */
  categoryShapes: Shape[];
  pickedShapeIds: number[];
  /** No category on the line: the stones to choose from, so a size or colour
   *  the catalogue lacks can still be added while placing the order. */
  categoryChoices?: { id: number; name: string }[];
  /** Stones that carry everything already picked -- listed first. */
  suggestedCategoryIds?: number[];
  /** Shapes picked on the line, offered for a size even if the stone lacks them. */
  pickedShapes?: Shape[];
  onClose: () => void;
  /** After each add, so the builder can reload the lists and pick what was added. */
  onAdded: (kind: AddKind, id: number, extra?: { shape?: Shape; categoryId?: number }) => Promise<void> | void;
}) {
  // With no category given, the dialog asks which stone to add to first.
  const [chosenCategoryId, setChosenCategoryId] = useState<number | null>(
    fixedCategoryId ?? (suggestedCategoryIds?.length === 1 ? suggestedCategoryIds[0] : null)
  );
  const categoryId = fixedCategoryId ?? chosenCategoryId;
  const categoryName = fixedCategoryId ? fixedCategoryName : (categoryChoices || []).find((c) => c.id === chosenCategoryId)?.name || 'this stone';
  const [loadedShapes, setLoadedShapes] = useState<Shape[] | null>(null);
  useEffect(() => {
    if (fixedCategoryId || !chosenCategoryId) { setLoadedShapes(null); return; }
    let live = true;
    setLoadedShapes(null);
    fetch(`/api/admin/categories/${chosenCategoryId}/options`).then((r) => r.json()).then((data) => {
      if (live) setLoadedShapes(Array.isArray(data?.shapes) ? data.shapes : []);
    }).catch(() => live && setLoadedShapes([]));
    return () => { live = false; };
  }, [fixedCategoryId, chosenCategoryId]);
  const categoryShapes = useMemo(() => {
    const base = fixedCategoryId ? fixedShapes : (loadedShapes || []);
    return [...pickedShapes.filter((p) => !base.some((b) => b.id === p.id)), ...base];
  }, [fixedCategoryId, fixedShapes, loadedShapes, pickedShapes]);
  const orderedChoices = useMemo(() => {
    const first = new Set(suggestedCategoryIds || []);
    const list = categoryChoices || [];
    return [...list.filter((c) => first.has(c.id)), ...list.filter((c) => !first.has(c.id))];
  }, [categoryChoices, suggestedCategoryIds]);
  const [kind, setKind] = useState<AddKind>(startKind);
  const [query, setQuery] = useState(typed);
  const [shapes, setShapes] = useState<Shape[] | null>(null);
  const [colors, setColors] = useState<Color[] | null>(null);
  const [sizes, setSizes] = useState<SizeRow[] | null>(null);
  const [extraShapes, setExtraShapes] = useState<Shape[]>([]);
  const allShapes = useMemo(() => [...categoryShapes, ...extraShapes.filter((s) => !categoryShapes.some((c) => c.id === s.id))], [categoryShapes, extraShapes]);
  const [sizeShapeId, setSizeShapeId] = useState<number | null>(pickedShapeIds[0] ?? categoryShapes[0]?.id ?? null);
  useEffect(() => {
    if (sizeShapeId == null && categoryShapes[0]) setSizeShapeId(categoryShapes[0].id);
  }, [sizeShapeId, categoryShapes]);
  // Another stone chosen: its lists load afresh.
  useEffect(() => { if (!fixedCategoryId) { setShapes(null); setColors(null); setSizes(null); setExtraShapes([]); } }, [fixedCategoryId, chosenCategoryId]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [done, setDone] = useState<string[]>([]);
  // A colour the catalogue has never had: made right here, so the order being
  // built is never left for Admin › Colors.
  const [newColorName, setNewColorName] = useState(startKind === 'color' ? typed : '');
  const [newColorHex, setNewColorHex] = useState('#B0AFAC');
  const [newColorOpen, setNewColorOpen] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  // What can be added: loaded once per tab (and per shape for sizes).
  useEffect(() => {
    setError('');
    if (!categoryId) return;
    const url = kind === 'size'
      ? (sizeShapeId ? `/api/admin/categories/${categoryId}/add-option?kind=size&shapeIds=${sizeShapeId}` : null)
      : `/api/admin/categories/${categoryId}/add-option?kind=${kind}`;
    if (!url) { setSizes([]); return; }
    if (kind === 'shape' && shapes) return;
    if (kind === 'color' && colors) return;
    if (kind === 'size') setSizes(null);
    let live = true;
    fetch(url).then((r) => r.json()).then((data) => {
      if (!live) return;
      if (data.error) { setError(data.error); return; }
      if (kind === 'shape') setShapes(data.shapes || []);
      else if (kind === 'color') setColors(data.colors || []);
      else setSizes(data.sizes || []);
    }).catch(() => live && setError('Could not load the list. Check your connection and try again.'));
    return () => { live = false; };
  }, [kind, categoryId, sizeShapeId, shapes === null, colors === null]); // eslint-disable-line react-hooks/exhaustive-deps

  async function add(body: Record<string, unknown>, label: string) {
    if (!categoryId) { setError('Choose which stone to add it to.'); return null; }
    setBusy(label);
    setError('');
    const res = await fetch(`/api/admin/categories/${categoryId}/add-option`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { setBusy(null); setError(data.error || 'Could not add it.'); return null; }
    setDone((d) => [...d, label]);
    return data as { id: number; created?: boolean };
  }

  async function addShape(shape: Shape) {
    const data = await add({ kind: 'shape', id: shape.id }, shape.name);
    if (!data) return;
    setShapes((list) => (list || []).filter((s) => s.id !== shape.id));
    setExtraShapes((list) => [...list, shape]);
    await onAdded('shape', shape.id, { shape, categoryId: categoryId! });
    setBusy(null);
    // A shape is only orderable with sizes, so go straight on to its sizes.
    setSizeShapeId(shape.id);
    setQuery('');
    setKind('size');
  }

  async function addColor(color: Color) {
    const data = await add({ kind: 'color', id: color.id }, color.name);
    if (!data) return;
    setColors((list) => (list || []).filter((c) => c.id !== color.id));
    await onAdded('color', color.id, { categoryId: categoryId! });
    setBusy(null);
  }

  async function createColor() {
    const name = newColorName.trim();
    if (!name) { setError('Type a name for the new colour.'); return; }
    const data = await add({ kind: 'new-color', name, hex: newColorHex }, name) as { id: number; created?: boolean; name?: string } | null;
    if (!data) return;
    // A shared colour of the same name was linked rather than made twice.
    if (data.created === false) setDone((d) => [...d.slice(0, -1), `${data.name || name} (already in the catalogue, now in ${categoryName})`]);
    setColors((list) => (list || []).filter((c) => c.id !== data.id));
    await onAdded('color', data.id, { categoryId: categoryId! });
    setBusy(null);
    setNewColorName('');
    setNewColorOpen(false);
    setQuery('');
  }

  async function addSize(sizeMm: string) {
    if (!sizeShapeId) return;
    const shape = allShapes.find((s) => s.id === sizeShapeId);
    const data = await add({ kind: 'size', shapeId: sizeShapeId, sizeMm }, `${shape?.name || 'Shape'} ${shapeSizeLabel(shape?.name, sizeMm)}`);
    if (!data) return;
    setSizes((list) => {
      const rest = (list || []).filter((s) => s.id !== data.id);
      return [...rest, { id: data.id, shapeId: sizeShapeId, sizeMm, linked: true }];
    });
    await onAdded('size', data.id, { shape, categoryId: categoryId! });
    setBusy(null);
    setQuery('');
  }

  const q = query.trim();
  const sizeShape = allShapes.find((s) => s.id === sizeShapeId) || null;
  const shapeList = useMemo(() => (shapes ? (q ? searchOptions(shapes, q, false) : shapes) : null), [shapes, q]);
  const colorList = useMemo(() => (colors ? (q ? searchOptions(colors, q, true) : colors) : null), [colors, q]);
  // Offer "make a new colour" up front when nothing in the catalogue has the typed name.
  const exactColor = !!q && (colors || []).some((c) => c.name.trim().toLowerCase() === q.toLowerCase());
  const showNewColor = kind === 'color' && colors !== null && (newColorOpen || (!!q && !exactColor));
  const sortedSizes = useMemo(() => {
    const byDims = (a: SizeRow, b: SizeRow) => {
      const da = sizeDims(a.sizeMm) || [Infinity], db = sizeDims(b.sizeMm) || [Infinity];
      for (let i = 0; i < Math.max(da.length, db.length); i++) if ((da[i] ?? 0) !== (db[i] ?? 0)) return (da[i] ?? 0) - (db[i] ?? 0);
      return 0;
    };
    // Everything the shape already has stays listed; only the ones to add narrow as you type.
    const all = [...(sizes || [])].sort(byDims);
    return { linked: all.filter((s) => s.linked), addable: all.filter((s) => !s.linked && (!q || sizeSearchScore(q, s.sizeMm) > 0)) };
  }, [sizes, q]);
  // The typed size, offered as its own button when it is a real size that the
  // shape doesn't carry in this category yet.
  const typedSize = q.replace(/\s*mm\s*$/i, '').replace(/\s*[×*X/]\s*/g, 'x');
  const typedValid = !!sizeDims(typedSize);
  const typedFits = typedValid && sizeFitsShape(sizeShape?.name, typedSize);
  const typedLinked = typedValid && (sizes || []).some((s) => s.linked && sameSizeKey(s.sizeMm) === sameSizeKey(typedSize));

  const tabs: { kind: AddKind; label: string }[] = [{ kind: 'shape', label: 'Shape' }, { kind: 'size', label: 'Size' }, { kind: 'color', label: 'Color' }];

  return createPortal(
    <div className="pl-backdrop" onClick={onClose}>
      <div className="pl-dialog ao-dialog" role="dialog" aria-modal="true" aria-labelledby="ao-title" onClick={(e) => e.stopPropagation()}>
        <header className="pl-head">
          <h2 id="ao-title">{categoryId ? `Add to ${categoryName}` : 'Add a size, shape or colour'}</h2>
          <button type="button" className="pl-close" aria-label="Close" onClick={onClose}>×</button>
        </header>
        <div className="pl-body">
          {!fixedCategoryId && (
            <div className="ao-shape-pick">
              <label className="po-label" htmlFor="ao-stone">Add to which stone?</label>
              <select id="ao-stone" className="ao-stone-select" value={chosenCategoryId ?? ''} onChange={(e) => setChosenCategoryId(Number(e.target.value) || null)}>
                <option value="">Choose a stone…</option>
                {orderedChoices.map((c, i) => (
                  <option key={c.id} value={c.id}>{c.name}{suggestedCategoryIds?.length && i < suggestedCategoryIds.length && suggestedCategoryIds.includes(c.id) ? ' · matches your picks' : ''}</option>
                ))}
              </select>
              {!chosenCategoryId && <p className="pl-hint">The new size is kept on that stone, so it shows next time too. The order line itself can stay &ldquo;stone to confirm&rdquo;.</p>}
            </div>
          )}
          {categoryId && <>
          <div className="po-type-toggle ao-tabs" role="tablist" aria-label="What to add">
            {tabs.map((t) => (
              <button key={t.kind} type="button" role="tab" aria-selected={kind === t.kind} className={kind === t.kind ? 'active' : ''} onClick={() => { if (t.kind !== kind) setQuery(''); setKind(t.kind); setError(''); }}>{t.label}</button>
            ))}
          </div>

          {kind === 'size' && (
            <div className="ao-shape-pick">
              <span className="po-label">Size for which shape?</span>
              {allShapes.length === 0 ? (
                <p className="pl-hint">{!fixedCategoryId && loadedShapes === null ? 'Loading shapes…' : `${categoryName} has no shapes yet. Add a shape first.`}</p>
              ) : (
                <div className="ao-chips" role="radiogroup" aria-label="Shape">
                  {allShapes.map((s) => (
                    <button key={s.id} type="button" role="radio" aria-checked={s.id === sizeShapeId} className={`ao-chip${s.id === sizeShapeId ? ' active' : ''}`} onClick={() => setSizeShapeId(s.id)}>
                      <ShapeIcon iconKey={s.iconKey} size={18} /> {s.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <input
            type="text"
            className="ao-search"
            inputMode={kind === 'size' ? 'decimal' : undefined}
            placeholder={kind === 'size' ? 'Type a size, e.g. 2.5 or 6x8' : kind === 'shape' ? 'Search shapes…' : 'Search colors…'}
            aria-label={kind === 'size' ? 'Size' : `Search ${kind}s`}
            value={query}
            onChange={(e) => { setQuery(e.target.value); if (kind === 'color' && !newColorOpen) setNewColorName(e.target.value); }}
            autoFocus
          />

          {error && <p className="po-field-error" role="alert">{error}</p>}
          {done.length > 0 && <p className="pl-added" role="status">Added: {done.join(', ')}</p>}

          {kind === 'shape' && (
            shapeList === null ? <p className="pl-hint">Loading shapes…</p> : (
              <>
                <p className="ao-section">Not in {categoryName} yet{q ? ` · matching “${q}”` : ''}</p>
                {shapeList.length === 0 ? <p className="pl-hint">{q ? `No shape called “${q}”. New shapes are made in Admin › Shapes.` : 'Every shape is already in this category.'}</p> : (
                  <ul className="ao-list">
                    {shapeList.map((s) => (
                      <li key={s.id}>
                        <ShapeIcon iconKey={s.iconKey} size={22} />
                        <span className="ao-name">{s.name}</span>
                        <button type="button" className="ao-add" disabled={!!busy} onClick={() => addShape(s)}>{busy === s.name ? 'Adding…' : '+ Add'}</button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )
          )}

          {kind === 'color' && (
            colorList === null ? <p className="pl-hint">Loading colors…</p> : (
              <>
                {showNewColor ? (
                  <form className="ao-new" onSubmit={(e) => { e.preventDefault(); if (!busy) createColor(); }}>
                    <p className="ao-section">New colour</p>
                    <div className="ao-new-row">
                      <input type="color" className="ao-new-swatch" aria-label="Swatch colour" value={newColorHex} onChange={(e) => setNewColorHex(e.target.value)} />
                      <input type="text" className="ao-new-name" aria-label="New colour name" placeholder="Colour name, e.g. Peach Pink" value={newColorName} maxLength={80} onChange={(e) => setNewColorName(e.target.value)} />
                      <button type="submit" className="ao-add" disabled={!!busy || !newColorName.trim()}>{busy && busy === newColorName.trim() ? 'Adding…' : '+ Make & add'}</button>
                    </div>
                    <p className="ao-new-note">Made once for the catalogue and added to {categoryName} only. Add a photo later in Admin › Colors.</p>
                  </form>
                ) : (
                  <button type="button" className="ao-new-open" onClick={() => { setNewColorOpen(true); setNewColorName(q); }}>+ Make a new colour that isn&rsquo;t listed</button>
                )}
                <p className="ao-section">Not in {categoryName} yet{q ? ` · matching “${q}”` : ''}</p>
                {colorList.length === 0 ? <p className="pl-hint">{q ? `No color called “${q}” in the catalogue — make it as a new colour above.` : 'Every color is already in this category.'}</p> : (
                  <ul className="ao-list">
                    {colorList.slice(0, 80).map((c) => (
                      <li key={c.id}>
                        <ColorSwatch hex={c.hex || '#ccc'} refPhotoUrl={c.refPhotoUrl} size={22} />
                        <span className="ao-name">{c.name}</span>
                        <button type="button" className="ao-add" disabled={!!busy} onClick={() => addColor(c)}>{busy === c.name ? 'Adding…' : '+ Add'}</button>
                      </li>
                    ))}
                  </ul>
                )}
                {colorList.length > 80 && <p className="pl-hint">Showing 80 of {colorList.length} — type to narrow down.</p>}
              </>
            )
          )}

          {kind === 'size' && sizeShape && (
            sizes === null ? <p className="pl-hint">Loading {sizeShape.name} sizes…</p> : (
              <>
                {typedValid && !typedLinked && (
                  typedFits ? (
                    <button type="button" className="po-add-line-btn ao-typed" disabled={!!busy} onClick={() => addSize(typedSize)}>
                      {busy ? 'Adding…' : `+ Add ${shapeSizeLabel(sizeShape.name, typedSize)} to ${sizeShape.name}`}
                    </button>
                  ) : <p className="po-field-error" role="alert">{ROUND_SIZE_MESSAGE}</p>
                )}
                {typedLinked && <p className="pl-hint">{sizeShape.name} {shapeSizeLabel(sizeShape.name, typedSize)} is already in this category — pick it from the Size list.</p>}

                <p className="ao-section">{sizeShape.name} sizes you can add{q ? ` · matching “${q}”` : ''}</p>
                {sortedSizes.addable.length === 0 ? <p className="pl-hint">{q ? (typedValid && typedFits && !typedLinked ? 'None match — use the button above to add it as a new size.' : 'None match what you typed.') : `Every known ${sizeShape.name} size is already here. Type a new one above.`}</p> : (
                  <div className="ao-sizes">
                    {sortedSizes.addable.map((s) => (
                      <button key={s.id} type="button" className="ao-size" disabled={!!busy} onClick={() => addSize(s.sizeMm)}>+ {shapeSizeLabel(sizeShape.name, s.sizeMm)}</button>
                    ))}
                  </div>
                )}

                <p className="ao-section">Already in {categoryName} ({sortedSizes.linked.length})</p>
                {sortedSizes.linked.length === 0 ? <p className="pl-hint">No {sizeShape.name} sizes yet.</p> : (
                  <div className="ao-sizes">
                    {sortedSizes.linked.map((s) => <span key={s.id} className="ao-size ao-size--in">{shapeSizeLabel(sizeShape.name, s.sizeMm)}</span>)}
                  </div>
                )}
              </>
            )
          )}
          </>}
        </div>
        <footer className="pl-foot">
          <span className="ao-foot-note">{categoryId ? `Adds to ${categoryName} for every buyer. Nothing is removed.` : 'Nothing is removed.'}</span>
          <button type="button" className="btn-ghost" onClick={onClose}>Done</button>
        </footer>
      </div>
    </div>,
    document.body
  );
}

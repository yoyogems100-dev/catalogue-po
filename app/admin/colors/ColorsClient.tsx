'use client';
import { HotMark } from '@/components/HotSelling';
import IconSelect from '@/components/IconSelect';
import { categoryIconUrl } from '@/lib/category-icons';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import MultiSelect from '@/components/MultiSelect';
import CategoryLinkList from '@/components/admin/CategoryLinkList';
import BulkActionBar from '@/components/admin/BulkActionBar';
import ColorSwatch from '@/components/ColorSwatch';
import ReusePicker from '@/components/admin/ReusePicker';
import { useDragReorder, moveItem } from '@/hooks/useDragReorder';
import { confirmAction, notify } from '@/components/admin/AdminDialogs';
import { imageDownload } from '@/lib/image-download';
import { looseIncludes } from '@/lib/loose-name';

type ColorRow = { id: number; name: string; hex_value: string | null; ref_photo_url?: string | null; owner_category_id?: number | null; admin_code?: string | null };
type Category = { id: number; num: number; name: string; slug: string | null };
type CatColor = { category_id: number; color_id: number };
type Palette = { id: number; name: string; colorIds: number[] };

export default function ColorsClient({
  colors,
  categories,
  catColors,
  palettes,
  initialCategoryId,
  initialSearch = '',
  lockedCategory = false
}: {
  colors: ColorRow[];
  categories: Category[];
  catColors: CatColor[];
  palettes: Palette[];
  initialCategoryId?: number;
  /** Pre-filled search, e.g. from the admin search (?q=). */
  initialSearch?: string;
  lockedCategory?: boolean;
}) {
  const router = useRouter();
  const [newColor, setNewColor] = useState('');
  const [newHex, setNewHex] = useState('#B0AFAC');
  const [expandedCats, setExpandedCats] = useState<number | null>(null);
  const [newPaletteName, setNewPaletteName] = useState('');
  const [categoryFilter, setCategoryFilter] = useState(initialCategoryId || 0);
  const scoped = categories.some(category => category.id === categoryFilter);
  const [search, setSearch] = useState(initialSearch);
  const canReorder = !scoped && !search.trim();
  const [toast, setToast] = useState('');

  // UI/UX audit ("visible saved-state feedback"): these mutations previously
  // refreshed with no acknowledgement -- a failed save and a successful one
  // looked identical.
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 2500);
    return () => clearTimeout(t);
  }, [toast]);

  const [localColors, setLocalColors] = useState(colors);
  useEffect(() => setLocalColors(colors), [colors]);

  const visibleColors = localColors.filter(color => (!scoped || catColors.some(link => link.category_id === categoryFilter && link.color_id === color.id)) && looseIncludes(color.name, search));

  // Bulk select/delete: only ever holds ids currently in view (search/category
  // filtered), so switching the filter can't leave a stale, invisible color
  // silently selected -- see the effect below.
  const [selected, setSelected] = useState<Set<number>>(new Set());
  useEffect(() => {
    const visibleIds = new Set(visibleColors.map((c) => c.id));
    setSelected((cur) => {
      const next = new Set([...cur].filter((id) => visibleIds.has(id)));
      return next.size === cur.size ? cur : next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, categoryFilter]);
  const allVisibleSelected = visibleColors.length > 0 && visibleColors.every((c) => selected.has(c.id));

  function toggleSelected(id: number) {
    setSelected((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  function toggleSelectAllVisible() {
    setSelected((cur) => {
      if (allVisibleSelected) return new Set();
      return new Set(visibleColors.map((c) => c.id));
    });
  }

  async function bulkDelete() {
    const ids = [...selected];
    if (ids.length === 0) return;
    if (!(await confirmAction(`Delete ${ids.length} color${ids.length > 1 ? 's' : ''} from the whole catalogue? This removes them from every category and can't be undone. To take them out of one category only, use "Remove from category".`))) return;
    const results = await Promise.all(ids.map((id) => fetch('/api/colors', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) }).then((r) => ({ ok: r.ok }))));
    const failed = results.filter((r) => !r.ok).length;
    setSelected(new Set());
    setToast(failed === 0 ? `${ids.length} color${ids.length > 1 ? 's' : ''} deleted.` : `${ids.length - failed} of ${ids.length} deleted -- ${failed} failed.`);
    router.refresh();
  }

  async function addPalette() {
    if (!newPaletteName.trim()) return;
    const res = await fetch('/api/color-palettes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: newPaletteName })
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      notify(data.error || 'Failed to add palette.');
      return;
    }
    setNewPaletteName('');
    setToast('Palette added.');
    router.refresh();
  }

  async function removePalette(id: number, name: string) {
    if (!(await confirmAction(`Delete "${name}"? It stops appearing as a quick-select everywhere -- the colors themselves are unaffected.`))) return;
    const res = await fetch('/api/color-palettes', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) });
    if (!res.ok) { notify('Failed to delete palette -- try again.'); return; }
    setToast('Palette deleted.');
    router.refresh();
  }

  async function togglePaletteColor(paletteId: number, colorId: number, currentlyIn: boolean) {
    const res = await fetch('/api/color-palettes/items', {
      method: currentlyIn ? 'DELETE' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ palette_id: paletteId, color_id: colorId })
    });
    if (!res.ok) throw new Error('Failed to update palette');
    router.refresh();
  }

  const { dragHandleProps, dropTargetProps, dragIndex, overIndex } = useDragReorder(async (from, to) => {
    const prev = localColors;
    const next = moveItem(localColors, from, to);
    setLocalColors(next);
    const res = await fetch('/api/colors/reorder-all', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderedIds: next.map((c) => c.id) })
    });
    if (!res.ok) {
      setLocalColors(prev);
      notify('Failed to save the new order.');
      return;
    }
    router.refresh();
  });

  async function add() {
    if (!newColor.trim()) return;
    const res = await fetch('/api/colors', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: newColor, hex_value: newHex })
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      notify(data.error || 'Failed to add color -- a color with this name may already exist.');
      return;
    }
    const created = await res.json();
    if (scoped) {
      try { await toggleCategory(created.id, categoryFilter, false); }
      catch { setToast('Color created, but could not link it. Select it from Available colors to retry.'); router.refresh(); return; }
    }
    setNewColor('');
    setNewHex('#B0AFAC');
    setToast('Color added.');
    router.refresh();
  }

  async function remove(id: number, name: string) {
    if (!(await confirmAction(`Delete "${name}"?`))) return;
    const res = await fetch('/api/colors', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) });
    if (!res.ok) { notify('Failed to delete color -- try again.'); return; }
    setToast('Color deleted.');
    router.refresh();
  }

  async function updateHex(id: number, hex: string) {
    const res = await fetch('/api/colors', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, hex_value: hex })
    });
    if (!res.ok) { notify('Failed to save color -- try again.'); return; }
    router.refresh();
  }

  async function uploadPhoto(id: number, file: File | null | undefined) {
    if (!file) return;
    const fd = new FormData();
    fd.append('file', file);
    const res = await fetch(`/api/colors/${id}/photo`, { method: 'POST', body: fd });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      notify(data.error || 'Failed to upload photo.');
      return;
    }
    setToast('Photo uploaded.');
    router.refresh();
  }

  /** A photo another colour already has, with its swatch colour. */
  async function reusePhoto(id: number, url: string, hex: string | null | undefined, from: string) {
    const res = await fetch('/api/colors', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, ref_photo_url: url, ...(hex ? { hex_value: hex } : {}) })
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      alert(data.error || 'Could not save -- try again.');
      return;
    }
    setToast(`Now uses the ${from} photo.`);
    router.refresh();
  }

  async function removePhoto(id: number) {
    if (!(await confirmAction('Remove this reference photo? The swatch will fall back to the plain hex color.'))) return;
    const res = await fetch(`/api/colors/${id}/photo`, { method: 'DELETE' });
    if (!res.ok) { notify('Failed to remove photo -- try again.'); return; }
    setToast('Photo removed.');
    router.refresh();
  }

  async function renameColor(id: number, name: string) {
    const res = await fetch('/api/colors', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, name })
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      notify(data.error || 'Failed to rename color');
      return;
    }
    setToast('Renamed.');
    router.refresh();
  }

  async function toggleCategory(colorId: number, categoryId: number, currentlyLinked: boolean) {
    const res = await fetch('/api/category-links/color', {
      method: currentlyLinked ? 'DELETE' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category_id: categoryId, color_id: colorId })
    });
    if (!res.ok) throw new Error('Failed to update link');
    router.refresh();
  }

  async function moveColor(id: number, direction: 'up' | 'down') {
    // Move it on screen straight away; the server swaps it with the same
    // neighbour. Put it back if the save fails.
    const prev = localColors;
    const from = prev.findIndex((x) => x.id === id);
    const to = direction === 'up' ? from - 1 : from + 1;
    if (from < 0 || to < 0 || to >= prev.length) return;
    setLocalColors(moveItem(prev, from, to));
    const res = await fetch('/api/colors/reorder', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ color_id: id, direction })
    });
    if (!res.ok) {
      setLocalColors(prev);
      const data = await res.json().catch(() => ({}));
      notify(data.error || 'Failed to reorder color');
      return;
    }
    router.refresh();
  }

  return (
    <>
      {!lockedCategory && <label>Filter by category<span style={{ display: 'block', maxWidth: 260 }}><IconSelect
        options={categories.map(category => ({ id: category.id, name: category.name, refPhotoUrl: categoryIconUrl(category.slug) }))}
        value={categoryFilter || 'all'}
        onChange={v => { setCategoryFilter(v === 'all' ? 0 : Number(v)); setExpandedCats(null); }}
        allLabel="All categories"
        leading="photo"
        searchable
      /></span></label>}
      {scoped && <section className="card" style={{padding:16,marginBottom:16}}>
        <h3>Available colors for {categories.find(category => category.id === categoryFilter)?.name}</h3>
        <MultiSelect options={colors.map(color => ({id:color.id,name:color.name,hex:color.hex_value,refPhotoUrl:color.ref_photo_url}))}
          selectedIds={catColors.filter(link => link.category_id === categoryFilter).map(link => link.color_id)}
          onToggle={(id,selected) => toggleCategory(id,categoryFilter,selected)} leading="swatch" placeholder="Choose available colors"
          palettes={palettes.map(p => ({ id: p.id, name: p.name, memberIds: p.colorIds }))} />
        <a href={`/admin/categories/${categoryFilter}?tab=colors`}>Open category workspace</a>
      </section>}
      <p>{visibleColors.length} colors shown{scoped ? ' for this category' : ''}.</p>
      <div style={{ display: 'flex', gap: 12, marginBottom: 16, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
        <div style={{ maxWidth: 280, flex: '1 1 200px' }}>
          <input type="text" placeholder="Search colors..." value={search} onChange={(e) => setSearch(e.target.value)} style={{ width: '100%' }} />
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexShrink: 0 }}>
          <input type="text" placeholder="New color name" value={newColor} onChange={(e) => setNewColor(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
          <input
            type="color"
            value={newHex}
            onChange={(e) => setNewHex(e.target.value)}
            style={{ width: 40, height: 36, padding: 2, border: '1px solid var(--line)', cursor: 'pointer', flexShrink: 0 }}
          />
          <button className="btn" onClick={add} style={{ whiteSpace: 'nowrap' }}>Add color</button>
        </div>
      </div>

      <label className="bulk-select-all">
        <input type="checkbox" checked={allVisibleSelected} disabled={visibleColors.length === 0} onChange={toggleSelectAllVisible} />
        Select all {visibleColors.length} shown
      </label>
      <BulkActionBar kind="color" selectedIds={[...selected]} categories={categories} scopedCategoryId={scoped ? categoryFilter : undefined}
        onClear={() => setSelected(new Set())} onDelete={scoped ? undefined : bulkDelete}
        onDone={(message) => { setSelected(new Set()); setToast(message); router.refresh(); }} />

      {/* Same responsive card grid as the shape reference manager, so the two
          halves of a category read as one screen instead of a card grid beside
          a stack of full-width rows. */}
      <div className="option-admin-grid">
        {visibleColors.map((c) => {
          const index = localColors.findIndex((lc) => lc.id === c.id);
          const linkedCatIds = catColors.filter((cc) => cc.color_id === c.id).map((cc) => cc.category_id);
          const catsOpen = expandedCats === c.id;
          const dragProps = canReorder ? dropTargetProps(index) : {};
          return (
            <div
              key={c.id}
              className={`card ${canReorder && overIndex === index ? 'drag-over-card' : ''}`}
              style={{ padding: '8px 12px', opacity: canReorder && dragIndex === index ? 0.4 : 1 }}
              {...dragProps}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <input type="checkbox" aria-label={`Select ${c.name}`} checked={selected.has(c.id)} onChange={() => toggleSelected(c.id)} style={{ flexShrink: 0 }} />
                {canReorder && (
                  <span style={{ whiteSpace: 'nowrap', flexShrink: 0 }}>
                    <span {...dragHandleProps(index)} className="drag-handle" title="Drag to reorder">&#9776;</span>{' '}
                    <button className="btn-ghost" style={{ padding: '4px 8px' }} onClick={() => moveColor(c.id, 'up')} disabled={index === 0}>&uarr;</button>{' '}
                    <button className="btn-ghost" style={{ padding: '4px 8px' }} onClick={() => moveColor(c.id, 'down')} disabled={index === localColors.length - 1}>&darr;</button>
                  </span>
                )}
                <ColorSwatch hex={c.hex_value} refPhotoUrl={c.ref_photo_url} name={c.name} size={28} />
                <input
                  type="color"
                  value={c.hex_value || '#B0AFAC'}
                  onChange={(e) => updateHex(c.id, e.target.value)}
                  title="Click to change hex"
                  style={{ width: 20, height: 20, padding: 0, border: '1px solid var(--line)', cursor: 'pointer', flexShrink: 0 }}
                />
                <span style={{ minWidth: 140, flex: '1 1 140px' }}>
                  <HotMark categoryId={scoped ? categoryFilter : undefined} kind="color" ids={[c.id]} name={c.name} /><NameCell value={c.name} onSave={(name) => renameColor(c.id, name)} />
                  {c.owner_category_id && <span className="admin-owned-pill" title="This category's own colour -- kept apart from the shared one of the same name, and shown to buyers without this tag">{categories.find((cat) => cat.id === c.owner_category_id)?.name || 'This category'} only</span>}
                </span>
                <span style={{ fontSize: 11, color: '#756e5c', fontFamily: 'monospace' }}>{c.hex_value}</span>
                <AdminCodeCell colorId={c.id} name={c.name} initial={c.admin_code || ''} onSaved={(msg) => setToast(msg)} />
                <label className="btn-ghost" style={{ fontSize: 11, cursor: 'pointer' }}>
                  {c.ref_photo_url ? 'Change photo' : 'Add photo'}
                  <input
                    type="file"
                    accept="image/*"
                    style={{ display: 'none' }}
                    onChange={(e) => { uploadPhoto(c.id, e.target.files?.[0]); e.target.value = ''; }}
                  />
                </label>
                <ReusePicker kind="colour-photo" label="Use existing" current={c.ref_photo_url} className="btn-ghost shape-reuse-btn"
                  onPick={(url, photo) => reusePhoto(c.id, url, photo?.hex, photo?.label || 'chosen')} />
                {c.ref_photo_url && (
                  <a className="btn-ghost" style={{ fontSize: 11, textDecoration: 'none' }} {...imageDownload(c.ref_photo_url, `${c.name} colour`)}>Download</a>
                )}
                {c.ref_photo_url && (
                  <button className="btn-ghost" style={{ fontSize: 11, color: '#a3341f' }} onClick={() => removePhoto(c.id)}>Remove photo</button>
                )}
                {!c.owner_category_id && <button className="btn-ghost" style={{ fontSize: 11 }} onClick={() => { setExpandedCats(catsOpen ? null : c.id); }}>
                  {linkedCatIds.length} categories {catsOpen ? '▲' : '▼'}
                </button>}
                <button
                  type="button"
                  aria-label={`${scoped ? 'Unlink' : 'Delete'} color ${c.name}`}
                  style={{ cursor: 'pointer', color: '#a3341f', fontSize: 18, marginLeft: 'auto', background: 'none', border: 'none', padding: 0, fontFamily: 'inherit', lineHeight: 1 }}
                  onClick={async () => { try { if (scoped) await toggleCategory(c.id, categoryFilter, true); else await remove(c.id, c.name); } catch { setToast('Could not unlink the color. Please retry.'); } }}
                >
                  {scoped ? 'Unlink' : '×'}
                </button>
              </div>
              {catsOpen && (
                <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--line)', maxWidth: 420 }}>
                  <p style={{ fontSize: 12, color: '#756e5c', marginBottom: 8 }}>
                    Which categories should offer "{c.name}" as a color option.
                  </p>
                  <CategoryLinkList
                    categories={categories}
                    linkedIds={linkedCatIds}
                    onToggle={(catId, active) => toggleCategory(c.id, catId, active)}
                    tab="colors"
                  />
                </div>
              )}
            </div>
          );
        })}
        {visibleColors.length === 0 && <p style={{ fontSize: 13, color: '#756e5c' }}>No colors match "{search}".</p>}
      </div>

      {!scoped && <section style={{ marginTop: 36 }}>
        <h2 style={{ fontSize: 16, color: 'var(--ink)', marginBottom: 6 }}>Color Palettes</h2>
        <p style={{ fontSize: 12.5, color: '#756e5c', marginBottom: 14, maxWidth: 640 }}>
          Group colors into named sets (e.g. "Excellent Star CP") -- palettes show up as one-click quick-selects at
          the top of color dropdowns everywhere, checking every color in the set at once (individual colors can
          still be unchecked afterward).
        </p>
        <div style={{ display: 'flex', gap: 8, marginBottom: 18, maxWidth: 480 }}>
          <input type="text" placeholder="New palette name, e.g. Excellent Star CP" value={newPaletteName} onChange={(e) => setNewPaletteName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addPalette()} />
          <button className="btn" onClick={addPalette} style={{ whiteSpace: 'nowrap' }}>Add palette</button>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, maxWidth: 560 }}>
          {palettes.map((p) => (
            <div key={p.id} className="card" style={{ padding: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <strong style={{ fontSize: 14 }}>{p.name}</strong>
                <button className="btn-ghost" style={{ fontSize: 11, color: '#a3341f' }} onClick={() => removePalette(p.id, p.name)}>Delete</button>
              </div>
              <MultiSelect
                options={colors.map((c) => ({ id: c.id, name: c.name, hex: c.hex_value, refPhotoUrl: c.ref_photo_url }))}
                selectedIds={p.colorIds}
                onToggle={(colorId, active) => togglePaletteColor(p.id, colorId, active)}
                leading="swatch"
                placeholder="No colors in this palette yet"
              />
            </div>
          ))}
          {palettes.length === 0 && <p style={{ fontSize: 13, color: '#756e5c' }}>No palettes yet -- add one above.</p>}
        </div>
      </section>}
      {toast && <p className="po-toast" role="status" aria-live="polite">{toast}</p>}
    </>
  );
}

// The owner's own code for this colour ("#39"), shown after its name in
// admin order screens only. Saved when the box loses focus or on Enter.
function AdminCodeCell({ colorId, name, initial, onSaved }: { colorId: number; name: string; initial: string; onSaved: (msg: string) => void }) {
  const [value, setValue] = useState(initial);
  const [saved, setSaved] = useState(initial);
  async function save() {
    const code = value.trim().replace(/^#\s*/, '');
    if (code === saved) return;
    const res = await fetch('/api/admin/color-codes', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ colorId, code }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { notify(data.error || 'Could not save the code.'); setValue(saved); return; }
    setValue(data.code || ''); setSaved(data.code || '');
    onSaved(data.code ? `${name} is #${data.code} in admin orders.` : `Code removed from ${name}.`);
  }
  return (
    <label className="admin-color-code" title="Your own code -- shown only in admin orders, never to buyers or on invoices">
      <span>#</span>
      <input value={value} maxLength={30} placeholder="code" aria-label={`Admin code for ${name}`}
        onChange={(e) => setValue(e.target.value)} onBlur={save}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); (e.target as HTMLInputElement).blur(); } }} />
    </label>
  );
}

function NameCell({ value, onSave }: { value: string; onSave: (name: string) => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(value);

  async function save() {
    const trimmed = text.trim();
    if (!trimmed || trimmed === value) {
      setText(value);
      setEditing(false);
      return;
    }
    setEditing(false);
    await onSave(trimmed);
  }

  if (!editing) {
    return (
      <button
        type="button"
        onDoubleClick={() => { setText(value); setEditing(true); }}
        style={{ cursor: 'text', background: 'none', borderTop: 'none', borderLeft: 'none', borderRight: 'none', borderBottom: '1px dashed var(--line)', fontSize: 13.5, padding: 0, fontFamily: 'inherit', textAlign: 'left' }}
        title="Double-click to rename"
        aria-label={`Rename color ${value}`}
      >
        {value}
      </button>
    );
  }

  return (
    <input
      autoFocus
      type="text"
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') { setText(value); setEditing(false); }
      }}
      style={{ fontSize: 13, padding: '3px 6px', maxWidth: 180 }}
    />
  );
}

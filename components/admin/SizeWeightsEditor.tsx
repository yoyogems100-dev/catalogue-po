'use client';

// Weights of 1000 pcs for each size of a category (Swiss HHW). The buyer
// picks one of a size's weights on the order form. "+" on a size adds a
// weight; "+ Add size" adds a size (making the master size if the shape
// doesn't have it yet) with its first weight.

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { confirmAction, notify } from '@/components/admin/AdminDialogs';
import { normalWeight } from '@/lib/size-weights';
import { sameSizeKey } from '@/lib/size-label';

type Row = { id: number; sizeMm: string; weights: string[] };
type MasterSize = { id: number; shape_id: number; size_mm: string };

export default function SizeWeightsEditor({ categoryId, shape, rows: initialRows, masterSizes }: {
  categoryId: number;
  /** The one shape sizes are added under (Round for Swiss HHW). */
  shape: { id: number; name: string } | null;
  rows: Row[];
  /** That shape's sizes in the master list, so an existing size is reused, never twinned. */
  masterSizes: MasterSize[];
}) {
  const router = useRouter();
  const [rows, setRows] = useState(initialRows);
  const [adding, setAdding] = useState<number | null>(null);
  const [draft, setDraft] = useState('');
  const [newSize, setNewSize] = useState('');
  const [newWeight, setNewWeight] = useState('');
  const [busy, setBusy] = useState(false);

  async function saveWeights(sizeId: number, weights: string[]) {
    const res = await fetch('/api/category-links/size', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category_id: categoryId, shape_size_id: sizeId, weight_options: weights })
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || 'Could not save the weights.');
    setRows((cur) => cur.map((r) => (r.id === sizeId ? { ...r, weights: body.weight_options } : r)));
  }

  async function addWeight(row: Row) {
    const w = normalWeight(draft);
    if (!w) { notify('Type the weight of 1000 pcs in grams, e.g. 8.45.'); return; }
    if (row.weights.includes(w)) { notify(`${w} gm is already listed for ${row.sizeMm} mm.`); return; }
    setBusy(true);
    try { await saveWeights(row.id, [...row.weights, w]); setDraft(''); setAdding(null); router.refresh(); }
    catch (e) { notify((e as Error).message); }
    finally { setBusy(false); }
  }

  async function removeWeight(row: Row, w: string) {
    if (!(await confirmAction(`Remove ${w} gm from ${row.sizeMm} mm? Buyers will no longer be able to pick it.`, { label: 'Remove', danger: true }))) return;
    setBusy(true);
    try { await saveWeights(row.id, row.weights.filter((x) => x !== w)); router.refresh(); }
    catch (e) { notify((e as Error).message); }
    finally { setBusy(false); }
  }

  async function addSize() {
    if (!shape) { notify('Link a shape to this category first.'); return; }
    const sizeMm = newSize.trim().replace(/\s*mm$/i, '');
    if (!/^\d+(\.\d+)?$/.test(sizeMm)) { notify('Type the size in mm, e.g. 1.45.'); return; }
    const w = newWeight.trim() ? normalWeight(newWeight) : null;
    if (newWeight.trim() && !w) { notify('Type the weight of 1000 pcs in grams, e.g. 13.8.'); return; }
    const key = sameSizeKey(sizeMm);
    if (rows.some((r) => sameSizeKey(r.sizeMm) === key)) { notify(`${sizeMm} mm is already in this category — use its + to add a weight.`); return; }
    setBusy(true);
    try {
      let sizeId = masterSizes.find((s) => s.shape_id === shape.id && sameSizeKey(s.size_mm) === key)?.id;
      if (!sizeId) {
        const res = await fetch('/api/shape-sizes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ shape_id: shape.id, size_mm: sizeMm }) });
        const body = await res.json().catch(() => ({}));
        if (!res.ok || !body.sizes?.[0]?.id) throw new Error(body.error || 'Could not add the size.');
        sizeId = body.sizes[0].id as number;
      }
      const link = await fetch('/api/category-links/size', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ category_id: categoryId, shape_size_id: sizeId }) });
      if (!link.ok) throw new Error((await link.json().catch(() => ({}))).error || 'Could not link the size.');
      const id = sizeId;
      setRows((cur) => [...cur, { id, sizeMm, weights: [] }].sort((a, b) => Number(a.sizeMm) - Number(b.sizeMm)));
      if (w) await saveWeights(id, [w]);
      setNewSize(''); setNewWeight('');
      router.refresh();
    } catch (e) { notify((e as Error).message); }
    finally { setBusy(false); }
  }

  return (
    <section className="card size-weights" style={{ padding: 16, marginBottom: 16 }} aria-busy={busy || undefined}>
      <h3 style={{ marginBottom: 4 }}>Weights per size</h3>
      <p className="size-weights-hint">Weight of 1000 pcs in grams. The buyer picks one for each size they order. {shape ? `Sizes are ${shape.name}.` : ''}</p>
      <ul className="size-weights-list">
        {rows.map((row) => (
          <li key={row.id}>
            <strong className="size-weights-size">{row.sizeMm} mm</strong>
            <span className="size-weights-chips">
              {row.weights.map((w) => (
                <span key={w} className="size-weights-chip">
                  {w} gm
                  <button type="button" aria-label={`Remove ${w} gm from ${row.sizeMm} mm`} disabled={busy} onClick={() => removeWeight(row, w)}>×</button>
                </span>
              ))}
              {!row.weights.length && <em className="size-weights-none">No weight yet</em>}
              {adding === row.id ? (
                <form className="size-weights-add" onSubmit={(e) => { e.preventDefault(); addWeight(row); }}>
                  <input autoFocus inputMode="decimal" placeholder="gm" aria-label={`New weight for ${row.sizeMm} mm, gm per 1000 pcs`} value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { setAdding(null); setDraft(''); } }} />
                  <button type="submit" className="btn btn-primary" disabled={busy}>Add</button>
                  <button type="button" className="btn" onClick={() => { setAdding(null); setDraft(''); }}>Cancel</button>
                </form>
              ) : (
                <button type="button" className="size-weights-plus" aria-label={`Add a weight to ${row.sizeMm} mm`} title="Add a weight" disabled={busy} onClick={() => { setAdding(row.id); setDraft(''); }}>+</button>
              )}
            </span>
          </li>
        ))}
      </ul>
      <form className="size-weights-new" onSubmit={(e) => { e.preventDefault(); addSize(); }}>
        <input inputMode="decimal" placeholder="Size, mm" aria-label="New size in mm" value={newSize} onChange={(e) => setNewSize(e.target.value)} />
        <input inputMode="decimal" placeholder="Weight, gm (optional)" aria-label="Its weight of 1000 pcs in gm" value={newWeight} onChange={(e) => setNewWeight(e.target.value)} />
        <button type="submit" className="btn" disabled={busy || !newSize.trim()}>+ Add size</button>
      </form>
    </section>
  );
}

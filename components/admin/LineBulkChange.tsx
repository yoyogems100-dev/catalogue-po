'use client';

import { useState } from 'react';
import { bulkChoices, type BulkChange, type BulkOptions, type BulkTarget } from '@/lib/bulk-line-change';

/**
 * "Change lines": one quantity, shape, size, colour, CP or SP put on every
 * chosen line. It fills the lines' edit boxes; nothing is saved until the
 * order's "Save changes", so the result can be checked (and undone with
 * Cancel) first. Only the boxes filled in change.
 */
export default function LineBulkChange({
  targets,
  optionsFor,
  scopeText,
  onApply,
}: {
  targets: BulkTarget[];
  optionsFor: (categoryId: number) => BulkOptions | undefined;
  scopeText: string;
  onApply: (change: BulkChange, prices: { cp?: string; sp?: string }) => void;
}) {
  const [qty, setQty] = useState('');
  const [shape, setShape] = useState('');
  const [size, setSize] = useState('');
  const [color, setColor] = useState('');
  const [cp, setCp] = useState('');
  const [sp, setSp] = useState('');
  const choices = bulkChoices(targets, optionsFor, shape ? Number(shape) : undefined);
  const n = targets.length;
  const anything = !!(qty || shape || size || color || cp.trim() || sp.trim());
  const noPicks = choices.pickableCount === 0;

  function apply() {
    if (!anything) return;
    onApply(
      { ...(qty ? { qty: Number(qty) } : {}), ...(shape ? { shapeId: Number(shape) } : {}), ...(size ? { sizeMm: size } : {}), ...(color ? { colorId: Number(color) } : {}) },
      { ...(cp.trim() ? { cp: cp.trim() } : {}), ...(sp.trim() ? { sp: sp.trim() } : {}) }
    );
    setQty(''); setShape(''); setSize(''); setColor(''); setCp(''); setSp('');
  }

  const pickHint = noPicks ? 'Special lines keep their own shape, size and colour'
    : choices.loading ? 'Loading shapes and colours…'
    : choices.mixedCategories ? 'Lines from more than one category: only shapes and colours they all have are listed'
    : '';
  return (
    <div className="line-bulk line-bulk--change" role="group" aria-label="Change lines">
      <span className="line-bulk-title">✏️ Change {scopeText} at once</span>
      <label><span>Qty</span>
        <input type="text" inputMode="numeric" value={qty} placeholder="Keep" onChange={(e) => setQty(e.target.value.replace(/\D/g, ''))} aria-label="New quantity for these lines" />
      </label>
      <label><span>Shape</span>
        <select value={shape} disabled={noPicks || !choices.shapes.length} onChange={(e) => { setShape(e.target.value); setSize(''); }} aria-label="New shape for these lines">
          <option value="">Keep</option>
          {choices.shapes.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </label>
      <label><span>Size</span>
        <select value={size} disabled={noPicks || !choices.sizes.length} onChange={(e) => setSize(e.target.value)} aria-label="New size for these lines">
          <option value="">{shape ? 'Same if it has it' : 'Keep'}</option>
          {choices.sizes.map((s) => <option key={s} value={s}>{s} mm</option>)}
        </select>
      </label>
      <label><span>Colour</span>
        <select value={color} disabled={noPicks || !choices.colors.length} onChange={(e) => setColor(e.target.value)} aria-label="New colour for these lines">
          <option value="">Keep</option>
          {choices.colors.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </label>
      <label><span>CP (₹)</span>
        <input type="text" inputMode="decimal" value={cp} placeholder="Keep" onChange={(e) => setCp(e.target.value.replace(/[^\d.]/g, ''))} aria-label="New cost price for these lines" />
      </label>
      <label><span>SP</span>
        <input type="text" inputMode="decimal" value={sp} placeholder="Keep" onChange={(e) => setSp(e.target.value.replace(/[^\d.]/g, ''))} aria-label="New selling price for these lines" />
      </label>
      <button type="button" className="btn" disabled={!n || !anything} onClick={apply}>Change {n} line{n === 1 ? '' : 's'}</button>
      <small>{pickHint ? `${pickHint}. ` : ''}Tick lines to change only those. You check the result, then press Save changes.</small>
    </div>
  );
}

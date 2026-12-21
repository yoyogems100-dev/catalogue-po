'use client';

import { useState } from 'react';
import { formatPrice } from '@/lib/price-currency';
import { carryingCost, parseFormula, rupeePrice, type PriceFormula } from '@/lib/price-formula';

const clean = (v: string) => v.replace(/[^\d.]/g, '');
type Draft = { rate: string; profit: string; rows: [string, string][]; whole: boolean };
const toDraft = (f: PriceFormula): Draft => ({ rate: String(f.rate), profit: String(f.profit), rows: f.carrying.map(([mm, cost]) => [String(mm), String(cost)]), whole: Boolean(f.whole) });
const toFormula = (d: Draft) => parseFormula({ rate: d.rate, profit: d.profit, whole: d.whole, carrying: d.rows.filter(([mm, cost]) => mm.trim() || cost.trim()) });

/**
 * Admin > Pricing, RMB categories: ((cost x rate) + carrying cost) + profit %.
 * Editing changes nothing until Save, which re-works every rupee price in the
 * category. Without a formula it is one link to start one.
 */
export default function PriceFormulaPanel({ formula, multiplier, onSave }: {
  formula: PriceFormula | null;
  multiplier: number;
  /** Returns what went wrong, or null once saved. */
  onSave: (next: PriceFormula | null) => Promise<string | null>;
}) {
  const [draft, setDraft] = useState<Draft | null>(formula ? toDraft(formula) : null);
  const [tryCost, setTryCost] = useState('17');
  const [trySize, setTrySize] = useState('15x20');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (!draft) {
    return (
      <p className="price-formula-start">
        <button type="button" className="btn-link" onClick={() => setDraft({ rate: String(multiplier), profit: '0', rows: [['', '']], whole: false })}>Add carrying cost and profit to these prices</button>
      </p>
    );
  }

  const parsed = toFormula(draft);
  const valid = 'error' in parsed ? null : parsed;
  const changed = !formula || JSON.stringify(valid) !== JSON.stringify(formula);
  const edit = (next: Partial<Draft>) => { setDraft({ ...draft, ...next }); setError(''); };
  const editRow = (i: number, j: 0 | 1, v: string) => edit({ rows: draft.rows.map((r, n) => (n === i ? (j === 0 ? [clean(v), r[1]] : [r[0], clean(v)]) : r)) });

  async function save(next: PriceFormula | null) {
    setBusy(true);
    const problem = await onSave(next);
    setBusy(false);
    if (problem) { setError(problem); return; }
    setDraft(next ? toDraft(next) : null);
  }

  const cost = Number(tryCost);
  const carry = valid ? carryingCost(trySize, valid.carrying) : 0;

  return (
    <section className="price-formula" aria-label="Price calculation">
      <div className="price-formula-line">
        <strong>Selling price</strong>
        <span>= ((cost ×</span>
        <label><span>¥1 = ₹</span><input inputMode="decimal" value={draft.rate} onChange={(e) => edit({ rate: clean(e.target.value) })} disabled={busy} /></label>
        <span>) + carrying cost) +</span>
        <label><input aria-label="Profit percent" inputMode="decimal" value={draft.profit} onChange={(e) => edit({ profit: clean(e.target.value) })} disabled={busy} /><span>% profit</span></label>
        <label className="price-formula-whole"><input type="checkbox" checked={draft.whole} onChange={(e) => edit({ whole: e.target.checked })} disabled={busy} /><span>Round up to whole rupees</span></label>
      </div>

      <details>
        <summary>Carrying cost by size ({draft.rows.filter(([mm]) => mm.trim()).length})</summary>
        <p className="price-unit-hint">Uses the stone’s longest side: 15x20 pays the 20 mm cost. Always takes the upper size: 3.5x4.5 pays the 5 mm cost. Stones smaller than the first size pay the first cost; above the last size, the last cost is used. Prices round up to {draft.whole ? 'whole rupees' : '2 decimals'}.</p>
        <div className="price-formula-rows">
          {draft.rows.map((r, i) => (
            <div key={i}>
              <input aria-label={`Size ${i + 1} in mm`} inputMode="decimal" value={r[0]} onChange={(e) => editRow(i, 0, e.target.value)} disabled={busy} /><span>mm ₹</span>
              <input aria-label={`Carrying cost for ${r[0] || 'this size'}${r[0] ? ' mm' : ''}`} inputMode="decimal" value={r[1]} onChange={(e) => editRow(i, 1, e.target.value)} disabled={busy} />
              <button type="button" aria-label={`Remove ${r[0] || 'empty'} row`} onClick={() => edit({ rows: draft.rows.filter((_, n) => n !== i) })} disabled={busy}>×</button>
            </div>
          ))}
        </div>
        <button type="button" className="btn-link" onClick={() => edit({ rows: [...draft.rows, ['', '']] })} disabled={busy}>+ Add size</button>
      </details>

      <div className="price-formula-line price-formula-try">
        <span>Try it:</span>
        <label><span>cost ¥</span><input inputMode="decimal" value={tryCost} onChange={(e) => setTryCost(clean(e.target.value))} /></label>
        <label><span>size</span><input value={trySize} onChange={(e) => setTrySize(e.target.value)} /></label>
        {valid && cost > 0 && <output>(({tryCost} × {valid.rate}) + {carry}) + {valid.profit}% = <strong>₹{formatPrice(rupeePrice(cost, trySize, valid, multiplier))}</strong></output>}
      </div>

      <div className="price-formula-line">
        <button type="button" className="btn" disabled={busy || !valid || !changed} onClick={() => valid && save(valid)}>{busy ? 'Saving…' : 'Save and update prices'}</button>
        {changed && <button type="button" className="btn-link" disabled={busy} onClick={() => { setDraft(formula ? toDraft(formula) : null); setError(''); }}>Cancel</button>}
        {formula && !changed && <button type="button" className="btn-link" disabled={busy} onClick={() => { if (window.confirm(`Use plain cost × ${multiplier} for this category instead? All its rupee prices change.`)) save(null); }}>Use cost × {multiplier} instead</button>}
      </div>
      {(error || ('error' in parsed && changed)) && <p className="price-list-error" role="alert">{error || ('error' in parsed ? parsed.error : '')}</p>}
    </section>
  );
}

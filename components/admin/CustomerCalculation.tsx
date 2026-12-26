'use client';

import { useState } from 'react';
import { parseFormula, type ListProfit, type PriceFormula } from '@/lib/price-formula';
import { ROUNDING_OPTIONS, type PriceRounding } from '@/lib/price-adjust';

const clean = (v: string) => v.replace(/[^\d.]/g, '');

/**
 * Admin > Pricing, a customer's prices in an RMB category: work out the whole
 * list from the supplier costs with this customer's own rate, profit and
 * rounding. Only fills the prices on screen; nothing is stored until the
 * customer's prices are saved, and the default prices never change. Carrying
 * cost, where the category has one, is the category's own. The boxes start on
 * the profit this customer's prices really make, not the category's.
 */
export default function CustomerCalculation({ formula, multiplier, current, name, disabled, onApply }: {
  formula: PriceFormula | null;
  multiplier: number;
  /** Worked out from the prices on screen. */
  current: ListProfit | null;
  name: string;
  disabled?: boolean;
  onApply: (formula: PriceFormula, rounding: PriceRounding) => void;
}) {
  const [rate, setRate] = useState(String(formula?.rate ?? multiplier));
  const [profit, setProfit] = useState(String(Math.max(0, current?.percent ?? formula?.profit ?? 0)));
  const [rounding, setRounding] = useState<PriceRounding>(current?.rounding ?? (formula?.whole ? 'whole' : 'exact'));
  const parsed = parseFormula({ rate, profit, carrying: formula?.carrying || [] });
  const error = 'error' in parsed ? parsed.error : '';

  return (
    <section className="price-formula" aria-label="Price calculation for this customer">
      {current && (
        <p className="price-profit-now" role="status">
          <strong>{name}: {current.exact ? '' : 'about '}{current.percent}% {formula ? 'profit' : `above cost × ${multiplier}`}</strong>
          {formula && <span>Default prices: {formula.profit}%</span>}
        </p>
      )}
      <div className="price-formula-line">
        <strong>New prices</strong>
        <span>= cost ×</span>
        <label><span>¥1 = ₹</span><input inputMode="decimal" value={rate} onChange={(e) => setRate(clean(e.target.value))} disabled={disabled} /></label>
        <span>{formula?.carrying.length ? '+ carrying cost +' : '+'}</span>
        <label><input aria-label="Profit percent for this customer" inputMode="decimal" value={profit} onChange={(e) => setProfit(clean(e.target.value))} disabled={disabled} /><span>% profit</span></label>
        <label><span>Round</span>
          <select value={rounding} onChange={(e) => setRounding(e.target.value as PriceRounding)} disabled={disabled}>
            {ROUNDING_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </label>
        <button type="button" className="btn" disabled={disabled || Boolean(error)} onClick={() => { if (!('error' in parsed)) onApply(parsed, rounding); }}>Work out prices</button>
      </div>
      {error ? <p className="price-list-error" role="alert">{error}</p>
        : <p className="price-unit-hint">Works out this customer’s whole list again, including prices typed by hand. Nothing is kept until you Save. The calculation itself isn’t stored, only the prices.</p>}
    </section>
  );
}

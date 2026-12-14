import 'server-only';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { PRICE_FORMULAS_KEY, parseFormulas, type PriceFormula } from '@/lib/price-formula';
import { DEFAULT_RMB_MULTIPLIER, RMB_MULTIPLIER_KEY, parseCurrency, parseMultiplier, type PriceCurrency } from '@/lib/price-currency';

/** The saved RMB -> rupee multiplier (admin-only setting). */
export async function getRmbMultiplier(): Promise<number> {
  const { data } = await supabaseAdmin.from('settings').select('value').eq('key', RMB_MULTIPLIER_KEY).maybeSingle();
  return parseMultiplier(data?.value) ?? DEFAULT_RMB_MULTIPLIER;
}

/** Every category's own price calculation (admin-only setting). */
export async function getPriceFormulas(): Promise<Record<number, PriceFormula>> {
  const { data, error } = await supabaseAdmin.from('settings').select('value').eq('key', PRICE_FORMULAS_KEY).maybeSingle();
  if (error) throw error;
  return parseFormulas(data?.value);
}

/** Saves (or with null removes) one category's calculation. */
export async function savePriceFormula(categoryId: number, formula: PriceFormula | null): Promise<void> {
  const all = await getPriceFormulas();
  if (formula) all[categoryId] = formula; else delete all[categoryId];
  const { error } = await supabaseAdmin.from('settings').upsert({ key: PRICE_FORMULAS_KEY, value: JSON.stringify(all) }, { onConflict: 'key' });
  if (error) throw error;
}

/**
 * The currency a category is priced in. Reads the whole row so it still
 * answers "INR" before the price_currency column exists.
 */
export async function categoryCurrency(categoryId: number): Promise<PriceCurrency> {
  const { data } = await supabaseAdmin.from('categories').select('*').eq('id', categoryId).maybeSingle();
  return parseCurrency((data as any)?.price_currency);
}

/** Ids of the categories priced in RMB. */
export async function rmbCategoryIds(): Promise<Set<number>> {
  const { data, error } = await supabaseAdmin.from('categories').select('*').eq('price_currency', 'RMB');
  if (error) return new Set();
  return new Set((data || []).map((c: any) => c.id));
}

import 'server-only';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { DEFAULT_RMB_MULTIPLIER, RMB_MULTIPLIER_KEY, parseCurrency, parseMultiplier, type PriceCurrency } from '@/lib/price-currency';

/** The saved RMB -> rupee multiplier (admin-only setting). */
export async function getRmbMultiplier(): Promise<number> {
  const { data } = await supabaseAdmin.from('settings').select('value').eq('key', RMB_MULTIPLIER_KEY).maybeSingle();
  return parseMultiplier(data?.value) ?? DEFAULT_RMB_MULTIPLIER;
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

import 'server-only';
import { gunzipSync } from 'zlib';
import { DATA_FILE, readTallyFile } from '@/lib/tally/store';
import { suppliersFromTally, type TallySupplier } from '@/lib/china-tracking';
import type { TallyData } from '@/lib/tally/types';

/**
 * The creditor ledgers (China / India / Sundry Creditors) in the last Tally
 * upload, or [] when nothing is uploaded or the file can't be read. Only
 * names, group and address -- never balances.
 */
export async function tallySuppliers(): Promise<TallySupplier[]> {
  try {
    const bytes = await readTallyFile(DATA_FILE);
    if (!bytes) return [];
    const data: TallyData = JSON.parse(gunzipSync(bytes).toString('utf8'));
    return suppliersFromTally(data.parties || []);
  } catch {
    return [];
  }
}

import 'server-only';
import { notifyAdmin } from '@/lib/notify-admin';
import { buildIndex } from './query';
import { cleanSettings, inventory, lowStockMessage, needsOrder, type InventorySettings } from './inventory';
import { readTallyFile, writeTallyFile } from './store';
import type { TallyData } from './types';

// Two small files in the private Tally bucket, each written by one side only:
//   inventory.json         the owner's minimums and lead times (from the portal)
//   inventory-alerts.json  items already reported as low (by each sync)
const SETTINGS_FILE = 'inventory.json';
const ALERTS_FILE = 'inventory-alerts.json';

async function readJson(name: string): Promise<unknown> {
  const b = await readTallyFile(name);
  if (!b) return null;
  try { return JSON.parse(b.toString('utf8')); } catch { return null; }
}
const writeJson = (name: string, v: unknown) => writeTallyFile(name, Buffer.from(JSON.stringify(v)), 'application/json');

export async function readInventorySettings(): Promise<InventorySettings> {
  return cleanSettings(await readJson(SETTINGS_FILE));
}

export async function writeInventorySettings(s: InventorySettings) {
  await writeJson(SETTINGS_FILE, { ...cleanSettings(s), savedAt: new Date().toISOString() });
}

/**
 * After new Tally data lands: tell the admin about items that have just gone
 * below their minimum. Each item is reported once; it is reported again only
 * after it has been back above its minimum. Never throws.
 */
export async function alertLowStock(data: TallyData): Promise<number> {
  try {
    const settings = await readInventorySettings();
    const rows = inventory(buildIndex(data), settings).filter(needsOrder);
    const prev = (await readJson(ALERTS_FILE)) as { names?: unknown } | null;
    const known = new Set(Array.isArray(prev?.names) ? prev!.names.filter((n): n is string => typeof n === 'string') : []);
    const fresh = rows.filter((r) => !known.has(r.key));
    if (fresh.length) notifyAdmin({ type: 'low_stock', message: lowStockMessage(fresh), link: '/admin/tally#inventory' });
    await writeJson(ALERTS_FILE, { names: rows.map((r) => r.key), checkedAt: new Date().toISOString() });
    return fresh.length;
  } catch (e) {
    console.error('Low-stock check failed:', e);
    return 0;
  }
}

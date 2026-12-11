import { NextRequest, NextResponse } from 'next/server';
import { tallyGate } from '@/lib/tally/auth';
import { cleanSettings } from '@/lib/tally/inventory';
import { readInventorySettings, writeInventorySettings } from '@/lib/tally/inventory-store';

export const dynamic = 'force-dynamic';

const locked = () => NextResponse.json({ error: 'Unlock the Tally portal first.' }, { status: 401 });

/** The owner's minimum quantities and lead times. */
export async function GET() {
  if ((await tallyGate()) !== 'open') return locked();
  return NextResponse.json(await readInventorySettings(), { headers: { 'Cache-Control': 'private, no-store' } });
}

/**
 * Change settings. Body (all optional):
 *   { min: { name, value } }       value: a number, or null to go back to the suggestion
 *   { mins: { [name]: number|null } }  several at once
 *   { chinaLeadDays, leadDays, safetyDays, coverDays }
 */
export async function POST(req: NextRequest) {
  if ((await tallyGate()) !== 'open') return locked();
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Nothing to save.' }, { status: 400 });

  const cur = await readInventorySettings();
  const mins = { ...cur.mins };
  const changes: Record<string, unknown> = { ...(body.mins && typeof body.mins === 'object' ? body.mins : {}) };
  if (body.min && typeof body.min.name === 'string') changes[body.min.name] = body.min.value;
  for (const [name, value] of Object.entries(changes)) {
    const key = name.trim().toLowerCase();
    if (!key) continue;
    if (value === null) delete mins[key];
    else if (typeof value === 'number' && Number.isFinite(value) && value >= 0 && value < 1e9) mins[key] = value;
    else return NextResponse.json({ error: `“${name}”: enter a number of 0 or more.` }, { status: 400 });
  }
  const next = cleanSettings({
    chinaLeadDays: body.chinaLeadDays ?? cur.chinaLeadDays,
    leadDays: body.leadDays ?? cur.leadDays,
    safetyDays: body.safetyDays ?? cur.safetyDays,
    coverDays: body.coverDays ?? cur.coverDays,
    mins
  });
  try {
    await writeInventorySettings(next);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Could not save.' }, { status: 500 });
  }
  return NextResponse.json(next);
}

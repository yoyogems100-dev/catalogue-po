// China order tracking: the orders YOYO GEMS places with its suppliers, the
// shipments that bring them to Jaipur, and the customer order lines each one
// is meant to fill. Pure functions only (no database), so they can be tested.
//
// Tables: supplier_orders, supplier_order_lines, supplier_order_links,
// shipments (migration 20261207120000_china_order_tracking.sql).

export const CHINA_STATUSES = ['placed', 'confirmed', 'ready', 'shipped', 'received', 'cancelled'] as const;
export type ChinaStatus = (typeof CHINA_STATUSES)[number];
export const CHINA_STATUS_LABEL: Record<ChinaStatus, string> = {
  placed: 'Placed', confirmed: 'Confirmed', ready: 'Ready in China', shipped: 'Shipped', received: 'Received in Jaipur', cancelled: 'Cancelled'
};

export const SHIPMENT_STATUSES = ['booked', 'in_transit', 'customs', 'arrived', 'received'] as const;
export type ShipmentStatus = (typeof SHIPMENT_STATUSES)[number];
export const SHIPMENT_STATUS_LABEL: Record<ShipmentStatus, string> = {
  booked: 'Booked', in_transit: 'In transit', customs: 'At customs', arrived: 'Arrived in Jaipur', received: 'Checked into stock'
};
export const SHIPMENT_MODES = ['air', 'sea', 'courier', 'hand'] as const;
export type ShipmentMode = (typeof SHIPMENT_MODES)[number];
export const SHIPMENT_MODE_LABEL: Record<ShipmentMode, string> = { air: 'Air cargo', sea: 'Sea', courier: 'Courier', hand: 'Hand carry' };
export const CURRENCIES = ['RMB', 'INR', 'USD'] as const;

/** Where a China order really is, counting its shipment: the board's columns. */
export type Stage = 'ordered' | 'ready' | 'in_transit' | 'received' | 'cancelled';
export const STAGE_LABEL: Record<Stage, string> = {
  ordered: 'Ordered', ready: 'Ready in China', in_transit: 'On the way', received: 'In Jaipur', cancelled: 'Cancelled'
};

export type ShipmentRow = {
  id: number; label: string; mode: ShipmentMode; forwarder: string | null; tracking_no: string | null; status: ShipmentStatus;
  shipped_on: string | null; eta: string | null; arrived_on: string | null; boxes: number | null; weight_kg: number | null;
  cost: number | null; notes: string | null; created_at?: string;
};
export type ChinaOrderRow = {
  id: number; supplier_id: number | null; ref: string | null; status: ChinaStatus; placed_on: string; expected_on: string | null;
  shipment_id: number | null; amount: number | null; currency: string; paid: boolean; notes: string | null; created_at?: string;
};
export type ChinaLineRow = {
  id: number; supplier_order_id: number; description: string; category_id: number | null; shape_id: number | null;
  shape_size_id: number | null; color_id: number | null; quantity: number; unit: string | null; received_qty: number;
  rate: number | null; notes: string | null; sort_order: number;
};
export type LinkRow = { id: number; supplier_order_line_id: number; order_item_id: number; qty: number | null };

export function stageOf(order: Pick<ChinaOrderRow, 'status'>, shipment?: Pick<ShipmentRow, 'status'> | null): Stage {
  if (order.status === 'cancelled') return 'cancelled';
  if (order.status === 'received' || shipment?.status === 'arrived' || shipment?.status === 'received') return 'received';
  if (order.status === 'shipped' || shipment?.status === 'in_transit' || shipment?.status === 'customs') return 'in_transit';
  if (order.status === 'ready' || shipment?.status === 'booked') return 'ready';
  return 'ordered';
}

/** The date goods are expected in Jaipur: the shipment's ETA, else the order's own expected date. */
export function expectedOf(order: Pick<ChinaOrderRow, 'expected_on'>, shipment?: Pick<ShipmentRow, 'eta'> | null): string | null {
  return shipment?.eta || order.expected_on || null;
}

/** Days from `today` to `date` (negative = past). Both YYYY-MM-DD. */
export function daysUntil(date: string, today: string): number {
  return Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000);
}

export function isLate(stage: Stage, expected: string | null, today: string): boolean {
  return !!expected && (stage === 'ordered' || stage === 'ready' || stage === 'in_transit') && daysUntil(expected, today) < 0;
}

/** Today in India as YYYY-MM-DD. */
export function indiaToday(now = Date.now()): string {
  return new Date(now + 330 * 60 * 1000).toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------
// Customer lines to dispatch, and where each one's goods are.

/**
 * Where a customer line's goods are:
 *   jaipur   the order is sent straight from Jaipur stock
 *   arrived  a linked China order is in Jaipur: pack and send
 *   transit  on the way from China
 *   ordered  ordered in China, not shipped yet
 *   none     nothing ordered for it yet
 */
export type Supply = 'jaipur' | 'arrived' | 'transit' | 'ordered' | 'none';
export const SUPPLY_LABEL: Record<Supply, string> = {
  jaipur: 'From Jaipur stock', arrived: 'Arrived – ready to send', transit: 'On the way', ordered: 'Ordered in China', none: 'Not ordered yet'
};
const SUPPLY_RANK: Record<Supply, number> = { none: 0, ordered: 1, transit: 2, arrived: 3, jaipur: 4 };
const STAGE_SUPPLY: Partial<Record<Stage, Supply>> = { ordered: 'ordered', ready: 'ordered', in_transit: 'transit', received: 'arrived' };

/** The furthest-along source among a line's linked China orders (cancelled ones don't count). */
export function supplyOf(stages: Stage[], fromJaipur: boolean): Supply {
  if (fromJaipur) return 'jaipur';
  let best: Supply = 'none';
  for (const s of stages) {
    const sup = STAGE_SUPPLY[s];
    if (sup && SUPPLY_RANK[sup] > SUPPLY_RANK[best]) best = sup;
  }
  return best;
}

/** Ready to pack now: goods in Jaipur. */
export const isReady = (s: Supply) => s === 'jaipur' || s === 'arrived';

// ---------------------------------------------------------------------------
// Making China order lines from customer lines.

export type CustomerLineForOrder = { id: number; description: string; left: number; category_id: number | null; shape_id: number | null; shape_size_id: number | null; color_id: number | null };
export type DraftLine = {
  description: string; quantity: number; category_id: number | null; shape_id: number | null; shape_size_id: number | null; color_id: number | null;
  links: { order_item_id: number; qty: number }[];
};

/**
 * One China line per distinct stone, adding up what several buyers are
 * waiting for: three buyers wanting Red Round 2 mm become one line of the
 * combined quantity, linked to all three customer lines.
 */
export function mergeIntoDraftLines(lines: CustomerLineForOrder[]): DraftLine[] {
  const out = new Map<string, DraftLine>();
  for (const l of lines) {
    const key = l.category_id || l.shape_id || l.shape_size_id || l.color_id
      ? [l.category_id, l.shape_id, l.shape_size_id, l.color_id, l.description.toLowerCase()].join('|')
      : `d|${l.description.toLowerCase()}`;
    const d = out.get(key) || { description: l.description, quantity: 0, category_id: l.category_id, shape_id: l.shape_id, shape_size_id: l.shape_size_id, color_id: l.color_id, links: [] };
    d.quantity += Math.max(0, l.left);
    d.links.push({ order_item_id: l.id, qty: Math.max(0, l.left) });
    out.set(key, d);
  }
  return [...out.values()];
}

// ---------------------------------------------------------------------------
// Validation for writes.

const text = (v: unknown, max = 500) => (typeof v === 'string' ? v.trim().slice(0, max) : '') || null;
const isoDate = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : null);
const id = (v: unknown) => (typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : typeof v === 'string' && /^\d+$/.test(v) && Number(v) > 0 ? Number(v) : null);
const count = (v: unknown) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
};
const money = (v: unknown) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v.replace(/,/g, '')) : NaN;
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
};

/** The editable fields of a China order present in `body`, cleaned. Unknown keys are ignored. */
export function cleanChinaOrder(body: Record<string, unknown>): Partial<ChinaOrderRow> {
  const out: Partial<ChinaOrderRow> = {};
  if ('supplier_id' in body) out.supplier_id = id(body.supplier_id);
  if ('ref' in body) out.ref = text(body.ref, 120);
  if ('status' in body && CHINA_STATUSES.includes(body.status as ChinaStatus)) out.status = body.status as ChinaStatus;
  if ('placed_on' in body) { const d = isoDate(body.placed_on); if (d) out.placed_on = d; }
  if ('expected_on' in body) out.expected_on = isoDate(body.expected_on);
  if ('shipment_id' in body) out.shipment_id = id(body.shipment_id);
  if ('amount' in body) out.amount = money(body.amount);
  if ('currency' in body && (CURRENCIES as readonly string[]).includes(String(body.currency))) out.currency = String(body.currency);
  if ('paid' in body) out.paid = body.paid === true;
  if ('notes' in body) out.notes = text(body.notes, 2000);
  return out;
}

export function cleanShipment(body: Record<string, unknown>): Partial<ShipmentRow> {
  const out: Partial<ShipmentRow> = {};
  if ('label' in body) { const l = text(body.label, 120); if (l) out.label = l; }
  if ('mode' in body && SHIPMENT_MODES.includes(body.mode as ShipmentMode)) out.mode = body.mode as ShipmentMode;
  if ('forwarder' in body) out.forwarder = text(body.forwarder, 120);
  if ('tracking_no' in body) out.tracking_no = text(body.tracking_no, 120);
  if ('status' in body && SHIPMENT_STATUSES.includes(body.status as ShipmentStatus)) out.status = body.status as ShipmentStatus;
  for (const k of ['shipped_on', 'eta', 'arrived_on'] as const) if (k in body) out[k] = isoDate(body[k]);
  if ('boxes' in body) out.boxes = count(body.boxes);
  if ('weight_kg' in body) out.weight_kg = money(body.weight_kg);
  if ('cost' in body) out.cost = money(body.cost);
  if ('notes' in body) out.notes = text(body.notes, 2000);
  return out;
}

export type CleanLine = Omit<ChinaLineRow, 'id' | 'supplier_order_id'> & { id: number | null; links?: { order_item_id: number; qty: number | null }[] };

/** Lines sent from the editor or the create form; blank lines are dropped. */
export function cleanLines(raw: unknown): CleanLine[] {
  if (!Array.isArray(raw)) return [];
  const out: CleanLine[] = [];
  raw.slice(0, 300).forEach((r, i) => {
    if (!r || typeof r !== 'object') return;
    const o = r as Record<string, unknown>;
    const description = text(o.description, 300);
    if (!description) return;
    const quantity = count(o.quantity) ?? 0;
    const links = Array.isArray(o.links)
      ? o.links.map((k) => (k && typeof k === 'object' ? { order_item_id: id((k as Record<string, unknown>).order_item_id), qty: count((k as Record<string, unknown>).qty) } : null))
        .filter((k): k is { order_item_id: number; qty: number | null } => !!k && !!k.order_item_id)
      : undefined;
    out.push({
      id: id(o.id), description, quantity, unit: text(o.unit, 20),
      received_qty: count(o.received_qty) ?? 0,
      rate: money(o.rate), notes: text(o.notes, 500), sort_order: i,
      category_id: id(o.category_id), shape_id: id(o.shape_id), shape_size_id: id(o.shape_size_id), color_id: id(o.color_id),
      ...(links ? { links } : {})
    });
  });
  return out;
}

// ---------------------------------------------------------------------------
// Suppliers from Tally.

export type TallySupplierParty = { name: string; group: string; state?: string; address?: string; lastTxn?: string };
export type TallySupplier = { tally_name: string; name: string; country: 'China' | 'India' | null; tally_group: string; active: boolean; address: string | null };

const SUPPLIER_GROUPS: Record<string, 'China' | 'India' | null> = {
  'china sundry creditors': 'China', 'india sundry creditors': 'India', 'sundry creditors': null
};

/**
 * Suppliers are the ledgers under Tally's creditor groups (China Sundry
 * Creditors, India Sundry Creditors, Sundry Creditors). A name starting with
 * "X" (XA-56, X Bhawar…) is the team's mark for a closed account: imported
 * inactive, shown without the X.
 */
export function suppliersFromTally(parties: TallySupplierParty[]): TallySupplier[] {
  const seen = new Set<string>();
  const out: TallySupplier[] = [];
  for (const p of parties) {
    const group = (p.group || '').trim();
    if (!(group.toLowerCase() in SUPPLIER_GROUPS)) continue;
    const tallyName = (p.name || '').trim();
    if (!tallyName || seen.has(tallyName)) continue;
    seen.add(tallyName);
    const closed = /^X\s?(?=[A-Z0-9])/.test(tallyName);
    out.push({
      tally_name: tallyName,
      name: closed ? tallyName.replace(/^X\s?/, '') : tallyName,
      country: SUPPLIER_GROUPS[group.toLowerCase()],
      tally_group: group,
      active: !closed,
      address: (p.address || '').trim() || null
    });
  }
  return out.sort((a, b) => Number(b.active) - Number(a.active) || (a.country === 'China' ? 0 : 1) - (b.country === 'China' ? 0 : 1) || a.name.localeCompare(b.name));
}

export type ExistingSupplier = { id: number; name: string; tally_name: string | null };
export type SupplierImportPlan = {
  insert: TallySupplier[];
  /** Existing rows to tag with their Tally ledger (and refresh country/group/active). Name and contact details are never overwritten. */
  update: { id: number; tally_name: string; country: 'China' | 'India' | null; tally_group: string; active: boolean }[];
};

/** Compare supplier names ignoring case, spaces and punctuation ("Qing-Xing " = "qing xing"). */
export const supplierKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const norm = supplierKey;

/** Union only: adds new ledgers, tags matches; never removes or renames anyone. */
export function planSupplierImport(existing: ExistingSupplier[], tally: TallySupplier[]): SupplierImportPlan {
  const byTally = new Map(existing.filter((e) => e.tally_name).map((e) => [e.tally_name!, e]));
  const byName = new Map(existing.filter((e) => !e.tally_name).map((e) => [norm(e.name), e]));
  const plan: SupplierImportPlan = { insert: [], update: [] };
  for (const t of tally) {
    const match = byTally.get(t.tally_name) || byName.get(norm(t.name)) || byName.get(norm(t.tally_name));
    if (match) {
      byName.delete(norm(match.name));
      plan.update.push({ id: match.id, tally_name: t.tally_name, country: t.country, tally_group: t.tally_group, active: t.active });
    } else plan.insert.push(t);
  }
  return plan;
}

// "Red round 2mm CZ – 5000 pcs" → description + quantity (+ unit). A line with no
// trailing number is kept as a description with quantity 0 to fill in.
export function parsePasted(text: string): { description: string; quantity: number; unit: string }[] {
  return text.split(/\r?\n/).map((raw) => raw.replace(/^\s*(?:\d+[.)]|[-*•])\s+/, '').trim()).filter(Boolean).map((row) => {
    const m = row.match(/^(.*?)[\s,;:–—\-]+(\d[\d,]*)\s*(pcs|pc|pieces|strips?|strands?|lines?|grams?|g|gm|ct|carats?|kg)?\.?\s*$/i);
    if (!m || !m[1].trim()) return { description: row, quantity: 0, unit: '' };
    return { description: m[1].trim(), quantity: Number(m[2].replace(/,/g, '')) || 0, unit: m[3] && !/^pcs?$|^pieces$/i.test(m[3]) ? m[3].toLowerCase() : '' };
  });
}

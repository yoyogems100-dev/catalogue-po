import 'server-only';
import Anthropic from '@anthropic-ai/sdk';
import { supabaseAdmin } from '../supabase-admin';
import { supabasePublic } from '../supabase-public';
import { fetchAllRows } from '../fetch-all-rows';
import { loadCatalogueMap, type CatalogueMap } from '../catalogue-map';
import { catalogueChanged } from '../catalogue-cache';
import { createAdminOrder } from '../admin-order';
import { setOrderStatuses } from '../order-status-server';
import { getCouriers, orderStageMessage } from '../order-stages-server';
import { getSettings } from '../settings';
import { getQuantityFields } from '../quantity-fields-server';
import { specGrade, specialCategory } from '../order-specs';
import { lineQualities, parseCategoryQualities, parseShapeQualities, QUALITIES_SETTING_KEY, SHAPE_QUALITIES_SETTING_KEY } from '../qualities';
import { sentOf, statusAfterSent, lineStatusOf } from '../line-fulfilment';
import type { AgentCustomer } from './list';
import type { ChatMessage, Deps, OrderFilter, OrderProposal, OrderRow, StoredProposal, UpdateProposal } from './run';
import { sendWhatsApp, type InboundMessage } from './whatsapp';

// The agent's real connections: Supabase, the shop's own order code, WhatsApp
// and Claude. lib/agent/run.ts decides what happens; this only does it.

const SWISS_CATEGORY_ID = 39;
const MOISSANITE_CATEGORY_ID = 34;
const HISTORY_HOURS = 48;
const HISTORY_MESSAGES = 40;

function ok<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data;
}

const toChat = (r: any): ChatMessage => ({ id: Number(r.id), direction: r.direction, body: r.body, buttonId: r.button_id, proposalId: r.proposal_id == null ? null : Number(r.proposal_id), at: r.created_at });
const toProposal = (r: any): StoredProposal => ({ id: Number(r.id), payload: r.payload, summary: r.summary, createdAt: r.created_at });
const MESSAGE = 'id, direction, body, button_id, proposal_id, created_at';

/** Stores new messages; one WhatsApp delivers twice is kept once. */
export async function storeInbound(messages: InboundMessage[]) {
  ok(await supabaseAdmin.from('agent_messages').upsert(
    messages.map((m) => ({ wa_id: m.waId, phone: m.phone, direction: 'in', body: m.body, button_id: m.buttonId, created_at: m.at })),
    { onConflict: 'wa_id', ignoreDuplicates: true }
  ));
}

/** One worker a chat. The claim runs out by itself if a worker dies. */
export async function claimChat(phone: string, seconds: number): Promise<boolean> {
  ok(await supabaseAdmin.from('agent_chats').upsert({ phone }, { onConflict: 'phone', ignoreDuplicates: true }));
  const now = Date.now();
  const rows = ok(await supabaseAdmin.from('agent_chats').update({ busy_until: new Date(now + seconds * 1000).toISOString() })
    .eq('phone', phone).lt('busy_until', new Date(now).toISOString()).select('phone'));
  return !!rows?.length;
}

export async function releaseChat(phone: string) {
  ok(await supabaseAdmin.from('agent_chats').update({ busy_until: new Date(0).toISOString() }).eq('phone', phone));
}

const day = (iso: string) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso));

async function readOrders(f: OrderFilter): Promise<OrderRow[]> {
  let q = supabaseAdmin.from('orders').select('*').is('deleted_at', null).order('id', { ascending: false }).limit(f.limit);
  if (f.orderId) q = q.eq('id', f.orderId);
  if (f.customerId) q = q.eq('customer_id', f.customerId);
  if (f.status) q = q.eq('status', f.status);
  if (f.courier) q = q.ilike('courier', `%${f.courier.replace(/[%_\\]/g, '')}%`);
  if (f.waiting) q = q.not('status', 'in', '(shipped,delivered,cancelled)');
  const rows = ok(await q) as any[];
  if (!rows.length) return [];
  const customerIds = [...new Set(rows.map((r) => r.customer_id).filter(Boolean))];
  const [customers, items] = await Promise.all([
    customerIds.length ? supabaseAdmin.from('customers').select('id, name, company').in('id', customerIds).then(ok) : [],
    fetchAllRows<any>((from, to) => supabaseAdmin.from('order_items').select('order_id, quantity', { count: 'exact' }).in('order_id', rows.map((r) => r.id)).order('id').range(from, to)).then(ok)
  ]);
  return rows.map((r) => {
    const c = (customers as any[]).find((x) => x.id === r.customer_id);
    const mine = (items || []).filter((i) => i.order_id === r.id);
    return {
      id: r.id, status: r.status, fromJaipur: r.dispatch_from_jaipur === true, courier: r.courier || null, customerId: r.customer_id,
      customer: c?.company || c?.name || r.contact_name || 'no customer', date: day(r.created_at),
      lines: mine.length, pieces: mine.reduce((sum, i) => sum + (Number(i.quantity) || 0), 0)
    };
  });
}

/** Marks lines sent. Returns how many could not be saved. */
async function saveSent(orderId: number, wanted: Map<number, number> | 'all'): Promise<number> {
  const lines = ok(await supabaseAdmin.from('order_items').select('*').eq('order_id', orderId)) as any[];
  let failed = wanted === 'all' ? 0 : [...wanted.keys()].filter((id) => !lines.some((l) => l.id === id)).length;
  for (const line of lines) {
    const quantity = Number(line.quantity) || 0;
    const sent = wanted === 'all' ? quantity : wanted.get(line.id);
    if (sent === undefined || !('sent_qty' in line)) continue;
    const current = lineStatusOf(line);
    const status = current && statusAfterSent(current, sent, quantity);
    if (sent === sentOf(line) && status === current) continue;
    const { error } = await supabaseAdmin.from('order_items').update({ sent_qty: sent, ...(status ? { line_status: status } : {}) }).eq('id', line.id).eq('order_id', orderId);
    if (error) failed++;
  }
  return failed;
}

async function setCourier(orderId: number, courier: string) {
  ok(await supabaseAdmin.from('orders').update({ courier, updated_at: new Date().toISOString() }).eq('id', orderId).select('id').single());
}

async function saveOrder(p: OrderProposal): Promise<{ orderId: number; problem?: string } | { error: string }> {
  const made = await createAdminOrder({
    customerId: p.customerId, requestType: 'Place Order', fromJaipur: p.dispatched === 'jaipur',
    cart: p.cart.map((l) => ({ ...l, orderSpecs: l.orderSpecs ? { ...l.orderSpecs } : undefined }))
  });
  if ('error' in made) return { error: made.error };
  // The order now exists: anything that fails from here is reported, never retried as a new order.
  const { orderId } = made;
  const problems: string[] = [];
  const step = async (what: string, run: () => Promise<unknown>) => {
    try { await run(); } catch (error) { console.error('agent:', what, error); problems.push(what); }
  };
  if (p.courier) await step('the courier', () => setCourier(orderId, p.courier!));
  if (p.dispatched) {
    await step('the dispatched status', () => changeStatus(orderId, p.dispatched === 'jaipur' ? 'shipped' : 'quality_check'));
    await step('the sent quantities', async () => {
      if (p.dispatched === 'jaipur') { if (await saveSent(orderId, 'all')) throw new Error('some lines'); }
      else ok(await supabaseAdmin.from('order_items').update({ line_status: 'dispatched' }).eq('order_id', orderId));
    });
  }
  return { orderId, ...(problems.length ? { problem: `The order is saved, but I could not save ${problems.join(' or ')}. Please set it on the order page.` } : {}) };
}

async function changeStatus(orderId: number, status: string) {
  const result = await setOrderStatuses([orderId], status);
  if ('error' in result) throw new Error(result.error);
  if (!result.updated.includes(orderId)) throw new Error('status not changed');
}

async function saveUpdate(p: UpdateProposal): Promise<{ problem?: string } | { error: string }> {
  const [now] = await readOrders({ orderId: p.orderId, limit: 1 });
  if (!now) return { error: `order #${p.orderId} is no longer there.` };
  if (now.status !== p.was) return { error: `order #${p.orderId} was changed by someone else in the meantime. Please ask me again.` };
  if (p.courier) await setCourier(p.orderId, p.courier);
  if (p.status) await changeStatus(p.orderId, p.status);
  const failed = p.allSent ? await saveSent(p.orderId, 'all') : p.sent.length ? await saveSent(p.orderId, new Map(p.sent.map((s) => [s.itemId, s.sent]))) : 0;
  return failed ? { problem: `${failed} line${failed === 1 ? '' : 's'} could not be marked sent. Please check the order page.` } : {};
}

export function agentDeps(): Deps {
  const client = new Anthropic({ maxRetries: 1 });
  // Read once per run of the worker, however many tools ask.
  let map: Promise<CatalogueMap> | null = null;
  let customers: Promise<AgentCustomer[]> | null = null;

  return {
    now: () => Date.now(),
    async ai(params, timeoutMs) {
      const started = Date.now();
      const message = await client.messages.create(params, { signal: AbortSignal.timeout(timeoutMs) });
      const u = message.usage;
      // Counts only, never the chat: this is what the monthly cost is made of.
      console.log(`agent: ${message.model} in=${u.input_tokens} cached=${u.cache_read_input_tokens ?? 0} wrote=${u.cache_creation_input_tokens ?? 0} out=${u.output_tokens} ms=${Date.now() - started} stop=${message.stop_reason}`);
      return message;
    },
    send: (phone, text, buttons) => sendWhatsApp(phone, text, buttons),

    async history(phone) {
      const since = new Date(Date.now() - HISTORY_HOURS * 3600_000).toISOString();
      const rows = ok(await supabaseAdmin.from('agent_messages').select(MESSAGE).eq('phone', phone).gte('created_at', since).order('id', { ascending: false }).limit(HISTORY_MESSAGES));
      return (rows || []).map(toChat).reverse();
    },
    async pending(phone) {
      const rows = ok(await supabaseAdmin.from('agent_messages').select(MESSAGE).eq('phone', phone).eq('direction', 'in').is('handled_at', null).order('id').limit(20));
      return (rows || []).map(toChat);
    },
    async markHandled(ids) { ok(await supabaseAdmin.from('agent_messages').update({ handled_at: new Date().toISOString() }).in('id', ids)); },
    async saveOut(phone, body, proposalId) { ok(await supabaseAdmin.from('agent_messages').insert({ phone, direction: 'out', body, proposal_id: proposalId ?? null })); },

    async openProposal(phone) {
      const row = ok(await supabaseAdmin.from('agent_proposals').select('*').eq('phone', phone).eq('state', 'open').maybeSingle());
      return row ? toProposal(row) : null;
    },
    async createProposal(phone, payload, summary) {
      ok(await supabaseAdmin.from('agent_proposals').update({ state: 'replaced', updated_at: new Date().toISOString() }).eq('phone', phone).eq('state', 'open'));
      return Number((ok(await supabaseAdmin.from('agent_proposals').insert({ phone, payload, summary }).select('id').single()) as any).id);
    },
    async moveProposal(id, phone, to) {
      const row = ok(await supabaseAdmin.from('agent_proposals').update({ state: to, updated_at: new Date().toISOString() }).eq('id', id).eq('phone', phone).eq('state', 'open').select('*').maybeSingle());
      return row ? toProposal(row) : null;
    },
    async finishProposal(id, state, orderId) {
      ok(await supabaseAdmin.from('agent_proposals').update({ state, order_id: orderId, updated_at: new Date().toISOString() }).eq('id', id).eq('state', 'saving'));
    },

    async memory() { return (ok(await supabaseAdmin.from('agent_memory').select('kind, phrase, meaning, customer_id').order('id').limit(500)) || []) as any; },
    async remember(m) { ok(await supabaseAdmin.from('agent_memory').upsert(m, { onConflict: 'kind,phrase' })); },
    async forget(phrase) { return ok(await supabaseAdmin.from('agent_memory').delete().eq('phrase', phrase).select('id'))?.length || 0; },

    // The public client, so archived stones are never offered.
    map: () => (map ||= loadCatalogueMap(supabasePublic)),
    async listContext() {
      const [settings, field, m] = await Promise.all([getSettings(), getQuantityFields(), (map ||= loadCatalogueMap(supabasePublic))]);
      const category = parseCategoryQualities(settings[QUALITIES_SETTING_KEY]);
      const shape = parseShapeQualities(settings[SHAPE_QUALITIES_SETTING_KEY]);
      const white = m.colors.find((c) => c.name.trim().toLowerCase() === 'white')?.id ?? null;
      return {
        ctx: {
          qualities: (categoryId, shapeId) => lineQualities(category, shape, categoryId, shapeId),
          fixedColor: (categoryId) => (categoryId === SWISS_CATEGORY_ID ? white : null),
          ownPage: (categoryId) => !!specialCategory(categoryId) || categoryId === MOISSANITE_CATEGORY_ID
        },
        unitOf: (categoryId) => field(categoryId).unit
      };
    },
    customers: () => (customers ||= fetchAllRows<AgentCustomer>((from, to) => supabaseAdmin.from('customers').select('id, name, company, place', { count: 'exact' }).is('deleted_at', null).order('id').range(from, to)).then((r) => ok(r) || [])),
    async pastLines(customerId) {
      const orders = ok(await supabaseAdmin.from('orders').select('id').eq('customer_id', customerId).is('deleted_at', null).order('id', { ascending: false }).limit(20)) as { id: number }[];
      if (!orders.length) return [];
      return (ok(await supabaseAdmin.from('order_items').select('category_id, color_id, order_id').in('order_id', orders.map((o) => o.id)).limit(1000)) || []) as any;
    },
    couriers: getCouriers,
    orders: readOrders,
    async orderLines(orderId) {
      const [rows, m] = await Promise.all([supabaseAdmin.from('order_items').select('*').eq('order_id', orderId).order('id').then(ok), (map ||= loadCatalogueMap(supabasePublic))]);
      const name = (list: { id: number; name: string }[], id: number) => list.find((x) => x.id === id)?.name;
      return (rows as any[]).map((r) => ({
        itemId: r.id, quantity: Number(r.quantity) || 0, sent: sentOf(r),
        label: [name(m.shapes, r.shape_id), m.sizes.find((s) => s.id === r.shape_size_id)?.sizeMm, name(m.colors, r.color_id), name(m.categories, r.category_id), specGrade(r.order_specs)].filter(Boolean).join(' ')
      }));
    },
    // Expired once the save is over, so admin and buyer pages show it at once.
    saveOrder: (p) => saveOrder(p).finally(catalogueChanged),
    saveUpdate: (p) => saveUpdate(p).finally(catalogueChanged),
    async customerMessage(orderId) {
      const message = await orderStageMessage(orderId);
      return message && { text: message.text, pinMissing: message.pinMissing };
    }
  };
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import type { CatalogueMap } from '../lib/catalogue-map';
import { applyWords, findCustomers, inventedLines, leftOut } from '../lib/agent/list';
import { allowedPhones, chunks, inboundMessages, messageBodies, signatureValid } from '../lib/agent/whatsapp';
import { answerPending, hidePhones, matchCourier, toMessages, type ChatMessage, type Deps, type Memory, type OrderProposal, type StoredProposal, type UpdateProposal } from '../lib/agent/run';

// Made-up customers, numbers and orders. No database, WhatsApp or AI is touched.
const PHONE = '9800000001';
const map: CatalogueMap = {
  materials: [],
  categories: [{ id: 1, name: '7A Quality', slug: '7a', colorIds: [1, 2], shapeIds: [1, 2], sizeIds: [1, 2, 3, 4] }, { id: 2, name: '5A Quality', slug: '5a', colorIds: [1], shapeIds: [1, 2], sizeIds: [1, 2, 3, 4] }],
  shapes: [{ id: 1, name: 'Pear', refPhotoUrl: null }, { id: 2, name: 'SQ-Princess', refPhotoUrl: null }],
  sizes: [{ id: 1, shapeId: 1, sizeMm: '2x3' }, { id: 2, shapeId: 1, sizeMm: '2.5x3.5' }, { id: 3, shapeId: 2, sizeMm: '2.0' }, { id: 4, shapeId: 2, sizeMm: '1.75' }],
  colors: [{ id: 1, name: 'White', hex: null, refPhotoUrl: null, familyId: 1 }, { id: 2, name: 'Pink', hex: null, refPhotoUrl: null, familyId: 5 }]
};
const LIST = 'pan 2x3 3000\npan 2.5x3.5 2000\nsq 2- 3000\nsq 1.75 2000';
const CUSTOMERS = [{ id: 7, name: 'Test Buyer', company: 'SM Example', place: 'Jaipur' }, { id: 8, name: 'Other', company: 'Example Two', place: null }];

type Step = { tool: string; input: any } | { text: string } | { stop: string };
function world(steps: Step[] = []) {
  const chat: (ChatMessage & { handled?: boolean })[] = [];
  const proposals: (StoredProposal & { state: string })[] = [];
  const w = {
    sent: [] as { text: string; buttons: string[] }[], asked: [] as any[], orders: [] as OrderProposal[], updates: [] as UpdateProposal[], memory: [] as Memory[],
    proposals, chat, clock: Date.parse('2026-12-24T06:00:00Z'), saveOrder: null as null | (() => Promise<any>),
    say(body: string, buttonId: string | null = null) { w.clock += 5000; chat.push({ id: chat.length + 1, direction: 'in', body, buttonId, proposalId: null, at: new Date(w.clock).toISOString() }); },
    async run() { await answerPending(PHONE, deps, w.clock + 50_000); }
  };
  const deps: Deps = {
    now: () => w.clock,
    async ai(params) {
      w.asked.push(JSON.parse(JSON.stringify(params)));
      const step = steps.shift();
      if (!step) throw new Error('the AI was asked more often than expected');
      const content = 'tool' in step ? [{ type: 'tool_use', id: `t${w.asked.length}`, name: step.tool, input: step.input }] : 'text' in step ? [{ type: 'text', text: step.text }] : [];
      return { content, stop_reason: 'tool' in step ? 'tool_use' : 'stop' in step ? step.stop : 'end_turn' } as any;
    },
    async send(_p, text, buttons = []) { w.sent.push({ text, buttons: buttons.map((b) => b.id) }); },
    history: async () => chat, pending: async () => chat.filter((m) => m.direction === 'in' && !m.handled),
    async markHandled(ids) { chat.forEach((m) => { if (ids.includes(m.id)) m.handled = true; }); },
    async saveOut(_p, body, proposalId) { chat.push({ id: chat.length + 1, direction: 'out', body, buttonId: null, proposalId: proposalId ?? null, at: new Date(w.clock).toISOString() }); },
    openProposal: async () => proposals.find((p) => p.state === 'open') || null,
    async createProposal(_p, payload, summary) {
      proposals.forEach((p) => { if (p.state === 'open') p.state = 'replaced'; });
      return proposals.push({ id: proposals.length + 1, payload, summary, createdAt: new Date(w.clock).toISOString(), state: 'open' });
    },
    async moveProposal(id, _p, to) { const p = proposals.find((x) => x.id === id && x.state === 'open'); if (!p) return null; p.state = to; return p; },
    async finishProposal(id, state) { proposals.find((x) => x.id === id)!.state = state; },
    memory: async () => w.memory,
    async remember(m) { w.memory = [...w.memory.filter((x) => x.kind !== m.kind || x.phrase !== m.phrase), m]; },
    async forget(phrase) { const n = w.memory.length; w.memory = w.memory.filter((m) => m.phrase !== phrase); return n - w.memory.length; },
    map: async () => map, listContext: async () => ({ ctx: {}, unitOf: () => null }), customers: async () => CUSTOMERS,
    pastLines: async () => [{ category_id: 1, color_id: 1, order_id: 4 }, { category_id: 1, color_id: 1, order_id: 5 }],
    couriers: async () => ['DTDC', 'Sainath Courier', 'SP Courier', 'Shyam Parcel'],
    orders: async (f) => (f.orderId === 404 ? [] : [{ id: f.orderId || 50, status: 'confirmed', fromJaipur: true, courier: null, customerId: 7, customer: 'SM Example', date: '20 Dec 2026', lines: 1, pieces: 500 }]),
    orderLines: async () => [{ itemId: 91, label: 'Pear 2x3 White', quantity: 500, sent: 0 }],
    async saveOrder(p) { w.orders.push(p); return w.saveOrder ? w.saveOrder() : { orderId: 101 }; },
    async saveUpdate(p) { w.updates.push(p); return {}; },
    customerMessage: async (id) => (id === 404 ? null : { text: `Hi Test, Order #${id}\nPIN: 4321`, pinMissing: false })
  };
  return w;
}
const propose = (extra = {}) => ({ tool: 'propose_order', input: { customer_id: 7, customer_phrase: 'sm', list_text: LIST, stone_id: 1, colour_id: 1, dispatched_from: 'jaipur', ...extra } });
const ask = `${LIST}\norder dispatched for sm`;

test('the owner\'s own example: list, stone question, summary, OK, saved and dispatched', async () => {
  const w = world([{ tool: 'find_customer', input: { name: 'sm' } }, { tool: 'read_list', input: { list_text: LIST } }, { text: 'SM usually takes **7A White**. Use that?' }, propose({ courier: 'dtdc' })]);
  w.say(ask); await w.run();
  assert.equal(w.sent[0].text, 'SM usually takes *7A White*. Use that?');
  const found = JSON.parse(w.asked[1].messages.at(-1).content[0].content);
  assert.deepEqual(found.usual_stones[0], { stone_id: 1, colour_id: 1, lines: 2, stone: '7A Quality', colour: 'White' });
  const read = JSON.parse(w.asked[2].messages.at(-1).content[0].content);
  assert.equal(read.complete, false);
  assert.deepEqual(read.lines.map((l: any) => [l.shape, l.size, l.quantity]), [['Pear', '2x3', 3000], ['Pear', '2.5x3.5', 2000], ['SQ-Princess', '2', 3000], ['SQ-Princess', '1.75', 2000]]);

  w.say('yes, dtdc'); await w.run();
  assert.match(w.sent[1].text, /New order for SM Example[\s\S]*1\. Pear 2x3 mm · White · 7A Quality — 3,000[\s\S]*4 lines, total 10,000[\s\S]*dispatched from Jaipur\nCourier: DTDC/);
  assert.deepEqual(w.sent[1].buttons, ['ok:1', 'no:1']);
  assert.equal(w.orders.length, 0, 'nothing is saved before the OK');

  w.say('ok'); await w.run();
  assert.equal(w.asked.length, 4, 'a plain ok does not use the AI');
  assert.equal(w.orders.length, 1);
  assert.deepEqual(w.orders[0].cart.map((l) => l.qty), [3000, 2000, 3000, 2000]);
  assert.match(w.sent[2].text, /^✅ Order \*#101\* created for SM Example and marked dispatched/);
  assert.deepEqual(w.memory, [{ kind: 'customer', phrase: 'sm', meaning: '', customer_id: 7 }], 'the short name is learned');

  w.say('Customer message', 'msg:101'); await w.run();
  assert.match(w.sent[3].text, /PIN: 4321/);
  assert.ok(!w.chat.some((m) => m.body.includes('4321')), 'the PIN is not kept in the chat log');
});

test('tapping Save twice, or an old Save, saves once', async () => {
  const w = world([propose(), propose({ courier: 'dtdc' })]);
  w.say(`${ask}\n7a white`); await w.run();
  w.say('Save', 'ok:1'); w.say('Save', 'ok:1'); await w.run();
  assert.equal(w.orders.length, 1);
  w.say('same again by dtdc'); await w.run();
  w.say('Save', 'ok:1'); await w.run();
  assert.equal(w.orders.length, 1);
  assert.match(w.sent.at(-1)!.text, /nothing new was saved/);
});

test('a yes only counts right after the summary; Cancel and day-old summaries save nothing', async () => {
  const w = world([propose(), { text: 'Which size?' }, { text: 'Which size do you mean?' }, propose(), propose()]);
  w.say(ask); await w.run();
  w.say('and pan'); await w.run();
  w.say('yes'); await w.run();
  assert.equal(w.orders.length, 0);
  assert.equal(w.asked.length, 3, 'that yes answered the question, so the AI reads it');
  w.say('again'); await w.run();
  w.say('Cancel', 'no:2'); await w.run();
  w.say('again'); await w.run();
  w.clock += 25 * 3600_000;
  w.say('Save', 'ok:3'); await w.run();
  assert.equal(w.orders.length, 0);
  assert.match(w.sent.at(-1)!.text, /more than a day old/);
});

test('invented lines, guessed quantities and unfinished lists never reach a summary', async () => {
  const w = world([propose({ list_text: LIST.replace('sq 2- 3000', 'sq 2- 300') }), propose({ fixes: [{ line: 1, quantity: 3500 }] }), propose({ stone_id: null }), { tool: 'nonsense', input: {} }, { text: 'Which stone?' }]);
  w.say(ask); await w.run();
  const results = w.asked.slice(1).map((a) => a.messages.at(-1).content[0]);
  assert.ok(results[0].is_error && /not in the owner's messages: sq 2- 300/.test(results[0].content));
  assert.ok(results[1].is_error && /never wrote the quantity 3500/.test(results[1].content));
  assert.match(results[2].content, /Not every line is complete/);
  assert.ok(results[3].is_error);
  assert.equal(w.proposals.length, 0);
});

test('a line the AI skips is shown in the summary', async () => {
  const w = world([propose({ list_text: LIST.split('\n').slice(0, 3).join('\n') })]);
  w.say(ask); await w.run();
  assert.match(w.sent[0].text, /Not included: sq 1\.75 2000/);
});

test('a dispatch on a saved order, and a part delivery', async () => {
  const w = world([{ tool: 'propose_update', input: { order_id: 50, status: 'shipped', courier: 'sainath' } }, { tool: 'propose_update', input: { order_id: 50, sent_lines: [{ line_id: 91, sent_quantity: 600 }] } }, { tool: 'propose_update', input: { order_id: 50, sent_lines: [{ line_id: 91, sent_quantity: 200 }] } }]);
  w.say('sm dispatched by sainath'); await w.run();
  assert.match(w.sent[0].text, /order #50 \(SM Example\)\*\nStatus: Order received → \*Parcel sent\*\nCourier: \*Sainath Courier\*\nAll lines marked as sent/);
  w.say('haan'); await w.run();
  assert.deepEqual({ status: w.updates[0].status, courier: w.updates[0].courier, allSent: w.updates[0].allSent }, { status: 'shipped', courier: 'Sainath Courier', allSent: true });
  w.say('200 sent of 50'); await w.run();
  assert.match(w.asked[2].messages.at(-1).content[0].content, /500 ordered/);
  assert.match(w.sent.at(-1)!.text, /Pear 2x3 White: 200 of 500 sent/);
});

test('a failed save is told plainly and never repeated', async () => {
  const w = world([propose()]);
  w.saveOrder = async () => { throw new Error('connection lost'); };
  const quiet = console.error; console.error = () => {};
  w.say(ask); await w.run(); w.say('ok'); await w.run(); w.say('Save', 'ok:1'); await w.run();
  console.error = quiet;
  assert.equal(w.orders.length, 1);
  assert.match(w.sent[1].text, /check Admin > Orders before sending it again/);
  const part = world([propose()]);
  part.saveOrder = async () => ({ orderId: 9, problem: 'The order is saved, but I could not save the courier.' });
  part.say(ask); await part.run(); part.say('ok'); await part.run();
  assert.match(part.sent[1].text, /^⚠️ Order \*#9\* created for SM Example\.\nThe order is saved, but/);
});

test('an AI refusal, cut-off or crash still gets an answer', async () => {
  const quiet = console.error; console.error = () => {};
  for (const [steps, expected] of [[[{ stop: 'refusal' }], /could not help/], [[{ stop: 'max_tokens' }], /smaller parts/], [[], /went wrong/]] as const) {
    const w = world([...steps]);
    w.say('hello'); await w.run();
    assert.match(w.sent[0].text, expected);
  }
  console.error = quiet;
});

test('phone numbers stay out of what the AI is sent; quantities stay in', () => {
  assert.equal(hidePhones('sm 9800000001, +91 98000 00001 sq 2 3000 20000 1.75'), 'sm [phone number], [phone number] sq 2 3000 20000 1.75');
  const m = (direction: 'in' | 'out', body: string): ChatMessage => ({ id: 1, direction, body, buttonId: null, proposalId: null, at: '' });
  const out = toMessages([m('out', 'x'), m('in', 'a 9800000001'), m('in', 'b'), m('out', 'c')], 0, null);
  assert.deepEqual(out.map((x) => x.role), ['user', 'assistant', 'user']);
  assert.ok(!JSON.stringify(out).includes('9800000001'));
});

test('only signed messages from allowed numbers are heard', () => {
  const allowed = allowedPhones('+91 98000 00001, ');
  assert.equal(allowedPhones(undefined).size, 0);
  const from = (n: string, id: string, extra: any = { type: 'text', text: { body: 'hi' } }) => ({ from: n, id, timestamp: '1700000000', ...extra });
  const payload = (messages: any[], phone_number_id = '55') => ({ entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id }, messages } }] }] });
  const got = inboundMessages(payload([from('919800000001', 'a'), from('919800000002', 'b'), from('919800000001', 'c', { type: 'interactive', interactive: { button_reply: { id: 'ok:1', title: 'Save' } } }), from('919800000001', 'd', { type: 'audio' })]), '55', allowed);
  assert.deepEqual(got.map((m) => [m.waId, m.body, m.buttonId]), [['a', 'hi', null], ['c', 'Save', 'ok:1'], ['d', '[audio]', null]]);
  assert.equal(inboundMessages(payload([from('919800000001', 'a')], '66'), '55', allowed).length, 0);
  const signature = `sha256=${createHmac('sha256', 'secret').update('{}').digest('hex')}`;
  assert.ok(signatureValid('{}', signature, 'secret'));
  assert.ok(!signatureValid('{ }', signature, 'secret') && !signatureValid('{}', null, 'secret') && !signatureValid('{}', signature, ''));
});

test('names, couriers, taught words and long messages', () => {
  assert.equal(findCustomers('sm', CUSTOMERS, [])[0].customer.id, 7);
  assert.equal(findCustomers('raju', CUSTOMERS, [{ phrase: 'raju', customer_id: 8 }])[0].customer.id, 8);
  assert.equal(findCustomers('zzz', CUSTOMERS, []).length, 0);
  assert.deepEqual(matchCourier('dtdc', ['DTDC']), { name: 'DTDC', known: true });
  assert.deepEqual(matchCourier('s', ['SP Courier', 'Shyam Parcel']), { choices: ['SP Courier', 'Shyam Parcel'] });
  assert.deepEqual(matchCourier('Blue Dart', ['DTDC']), { name: 'Blue Dart', known: false });
  assert.equal(applyWords('gol 2 pagol', [{ phrase: 'gol', meaning: 'round' }]), 'round 2 pagol');
  assert.deepEqual(inventedLines('sq 2 3000', ['SQ  2 3000 for sm']), []);
  assert.deepEqual(leftOut('sq 2 3000', ['sq 2 3000\nsq 3 100', 'sq 9 1']), ['sq 3 100']);
  assert.ok(chunks('line\n'.repeat(2000)).every((c) => c.length <= 3900));
  assert.equal(messageBodies('9800000001', 'x'.repeat(1500), [{ id: 'ok:1', title: 'Save' }]).length, 2);
});

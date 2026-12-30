// The agent's WhatsApp line: Meta's own Cloud API, on the agent's number.
// Separate from lib/wasarthi.ts, which only sends customers their templates.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { normalizePhone } from '../phone';

export type InboundMessage = { waId: string; phone: string; at: string; body: string; buttonId: string | null; unreadable: boolean };
export type Button = { id: string; title: string };

/** Meta signs the raw body with the app secret; anything unsigned is refused. */
export function signatureValid(rawBody: string, header: string | null, appSecret: string): boolean {
  if (!appSecret || !header?.startsWith('sha256=')) return false;
  const expected = createHmac('sha256', appSecret).update(rawBody, 'utf8').digest();
  const given = Buffer.from(header.slice(7), 'hex');
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Numbers allowed to talk to the agent ("9812345678, +91 98..."). Empty means nobody. */
export function allowedPhones(raw: string | undefined): Set<string> {
  return new Set((raw || '').split(',').map((p) => normalizePhone(p)).filter((p) => p.length >= 10));
}

/** The team's messages in a webhook call. Everyone else's are dropped here: never stored, never answered. */
export function inboundMessages(payload: any, phoneNumberId: string, allowed: Set<string>): InboundMessage[] {
  const out: InboundMessage[] = [];
  for (const entry of Array.isArray(payload?.entry) ? payload.entry : []) {
    for (const change of Array.isArray(entry?.changes) ? entry.changes : []) {
      const value = change?.value;
      if (change?.field !== 'messages' || String(value?.metadata?.phone_number_id) !== phoneNumberId) continue;
      for (const m of Array.isArray(value.messages) ? value.messages : []) {
        const phone = normalizePhone(typeof m?.from === 'string' ? m.from : '');
        if (typeof m?.id !== 'string' || !allowed.has(phone)) continue;
        const reply = m.type === 'interactive' ? m.interactive?.button_reply : null;
        const body = m.type === 'text' ? m.text?.body : reply?.title;
        const seconds = Number(m.timestamp);
        out.push({
          waId: m.id, phone, at: new Date(seconds > 0 ? seconds * 1000 : Date.now()).toISOString(),
          body: typeof body === 'string' ? body.slice(0, 8000) : `[${String(m.type || 'message').slice(0, 20)}]`,
          buttonId: typeof reply?.id === 'string' ? reply.id : null, unreadable: typeof body !== 'string'
        });
      }
    }
  }
  return out;
}

/** WhatsApp takes 4096 characters a message; split on line breaks. */
export function chunks(text: string, max = 3900): string[] {
  const out: string[] = [];
  let rest = text.trim();
  while (rest.length > max) {
    const cut = rest.lastIndexOf('\n', max);
    const at = cut > max / 2 ? cut : max;
    out.push(rest.slice(0, at).trimEnd());
    rest = rest.slice(at).trimStart();
  }
  if (rest) out.push(rest);
  return out;
}

export function messageBodies(to: string, text: string, buttons: Button[] = []): Record<string, unknown>[] {
  const base = { messaging_product: 'whatsapp', recipient_type: 'individual', to: to.length === 10 ? `91${to}` : to };
  const plain = (body: string) => ({ ...base, type: 'text', text: { body, preview_url: false } });
  if (!buttons.length) return chunks(text).map(plain);
  // A message with buttons holds 1024 characters: a longer one goes first as text.
  const long = text.length > 1000;
  return [
    ...(long ? chunks(text).map(plain) : []),
    {
      ...base, type: 'interactive',
      interactive: {
        type: 'button', body: { text: long ? 'Is the message above right?' : text },
        action: { buttons: buttons.slice(0, 3).map((b) => ({ type: 'reply', reply: { id: b.id, title: b.title.slice(0, 20) } })) }
      }
    }
  ];
}

async function post(body: Record<string, unknown>) {
  const version = process.env.WHATSAPP_AGENT_GRAPH_VERSION || 'v27.0';
  const res = await fetch(`https://graph.facebook.com/${version}/${process.env.WHATSAPP_AGENT_PHONE_NUMBER_ID}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.WHATSAPP_AGENT_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000)
  });
  if (!res.ok) {
    const error = await res.json().then((j) => j?.error, () => null);
    throw new Error(`WhatsApp refused the message (${res.status}, code ${error?.code ?? 'unknown'})`);
  }
}

export async function sendWhatsApp(to: string, text: string, buttons: Button[] = []) {
  for (const body of messageBodies(to, text, buttons)) await post(body);
}

/** Blue ticks and "typing…" while the agent works. Never worth failing over. */
export async function showTyping(waId: string) {
  await post({ messaging_product: 'whatsapp', status: 'read', message_id: waId, typing_indicator: { type: 'text' } }).catch(() => {});
}

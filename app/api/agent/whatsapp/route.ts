import { after, NextRequest, NextResponse } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { allowedPhones, inboundMessages, showTyping, signatureValid } from '@/lib/agent/whatsapp';
import { agentDeps, claimChat, releaseChat, storeInbound } from '@/lib/agent/server';
import { answerPending } from '@/lib/agent/run';

// The WhatsApp order agent's webhook. Off until every setting is present.
// Only the numbers in WHATSAPP_AGENT_ALLOWED are heard; a message from
// anyone else is dropped unread and unanswered.
export const maxDuration = 60;
const WORK_MS = 50_000;
const SETTLE_MS = 2500; // a list and "dispatched for sm" often come as two messages

const settings = () => {
  const env = {
    phoneNumberId: process.env.WHATSAPP_AGENT_PHONE_NUMBER_ID, token: process.env.WHATSAPP_AGENT_TOKEN,
    appSecret: process.env.WHATSAPP_AGENT_APP_SECRET, claude: process.env.ANTHROPIC_API_KEY
  };
  const allowed = allowedPhones(process.env.WHATSAPP_AGENT_ALLOWED);
  return allowed.size && Object.values(env).every(Boolean) ? { ...(env as Record<keyof typeof env, string>), allowed } : null;
};

// Meta calls this once when the webhook address is entered.
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const want = Buffer.from(process.env.WHATSAPP_AGENT_VERIFY_TOKEN || '');
  const given = Buffer.from(q.get('hub.verify_token') || '');
  if (!want.length || q.get('hub.mode') !== 'subscribe' || want.length !== given.length || !timingSafeEqual(want, given)) return new NextResponse('Forbidden', { status: 403 });
  return new NextResponse(q.get('hub.challenge') || '', { headers: { 'Content-Type': 'text/plain' } });
}

export async function POST(req: NextRequest) {
  const s = settings();
  if (!s) return NextResponse.json({ error: 'The agent is not set up.' }, { status: 503 });
  const raw = await req.text();
  if (!signatureValid(raw, req.headers.get('x-hub-signature-256'), s.appSecret)) return NextResponse.json({ error: 'Bad signature' }, { status: 401 });
  let payload: unknown;
  try { payload = JSON.parse(raw); } catch { return NextResponse.json({ error: 'Bad request' }, { status: 400 }); }
  const messages = inboundMessages(payload, s.phoneNumberId, s.allowed);
  if (!messages.length) return NextResponse.json({ ok: true });
  try {
    await storeInbound(messages);
  } catch (error) {
    console.error('agent: could not store the message', error);
    return NextResponse.json({ error: 'Try again' }, { status: 500 }); // WhatsApp delivers it again
  }
  const deadline = Date.now() + WORK_MS;
  after(async () => {
    await showTyping(messages[messages.length - 1].waId);
    for (const phone of new Set(messages.map((m) => m.phone))) {
      try { await work(phone, deadline); } catch (error) { console.error('agent: worker failed', error); }
    }
  });
  return NextResponse.json({ ok: true });
}

async function work(phone: string, deadline: number) {
  const deps = agentDeps();
  // Looks again after letting go: a message that arrived just as the last
  // worker finished would otherwise wait for the next one.
  while (deadline - Date.now() > 10_000 && (await deps.pending(phone)).length) {
    if (!(await claimChat(phone, 65))) {
      // Another worker has this chat and normally takes this message too.
      await new Promise((r) => setTimeout(r, 3000));
      continue;
    }
    try {
      await new Promise((r) => setTimeout(r, SETTLE_MS));
      await answerPending(phone, deps, deadline);
    } finally {
      await releaseChat(phone);
    }
  }
}

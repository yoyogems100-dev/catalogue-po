# WhatsApp order agent

The team chats with it on WhatsApp. It turns pasted lists into orders, records
dispatches and couriers, answers questions about orders and hands over the
ready customer message. It saves only after the team taps **Save** or answers
the summary with a plain "ok". Buyers never talk to it.

- Conversation: `lib/agent/run.ts` (no direct outside access, so tests run all of it)
- List reading: `lib/agent/list.ts`, on top of `lib/paste-order.ts`
- WhatsApp: `lib/agent/whatsapp.ts`, `app/api/agent/whatsapp/route.ts`
- Database, orders, Claude: `lib/agent/server.ts`
- Orders are saved by `lib/admin-order.ts`, the same code as the admin order builder

It is off until every setting below exists. Until then the webhook answers 503.

## Switching it on

1. **Database.** Apply `supabase/migrations/20261224100000_whatsapp_agent.sql`
   (check: `node scripts/check-whatsapp-agent-migration.mjs`).
2. **Meta.** At developers.facebook.com/apps, create an app with the use case
   "Connect with customers through WhatsApp", then "Start using the API". Meta
   makes a test number. Under API Setup add your own number as a recipient.
   Do not enter a number buyers are chatted with on: it would stop working in
   the WhatsApp Business app.
   Publish the app: until then Meta sends only dashboard test webhooks, no real
   messages.
3. **Claude.** Make a key at platform.claude.com, add credit, set a monthly limit.
4. **Vercel** > project > Settings > Environment Variables, Production only
   (preview shares the live database), marked Sensitive:

   | Name | Where it comes from |
   |---|---|
   | `WHATSAPP_AGENT_PHONE_NUMBER_ID` | Meta > API Setup > Phone number ID |
   | `WHATSAPP_AGENT_TOKEN` | Meta > a system user's token (the API Setup one is temporary) |
   | `WHATSAPP_AGENT_APP_SECRET` | Meta > App settings > Basic > App secret |
   | `WHATSAPP_AGENT_VERIFY_TOKEN` | any long random text you make up |
   | `WHATSAPP_AGENT_ALLOWED` | the team's own numbers, separated by commas |
   | `ANTHROPIC_API_KEY` | the Claude key |

   Redeploy so they take effect.
5. **Webhook.** In Meta's WhatsApp configuration set the callback URL to
   `https://www.yoyogems.co.in/api/agent/whatsapp`, enter the same verify token,
   and subscribe to `messages`.
6. Send "hi" to the agent's number from an allowed phone.

A system user token may be set to expire; when it does the agent goes quiet
until a new one is entered.

## Privacy

Order text and customer names go to Claude. Phone numbers are masked and buyer
PINs never go there; a PIN in a ready customer message goes only to the team's
own WhatsApp and is not kept in the chat log.

## Cost

Each AI call logs its token counts ("agent: claude-haiku-5-5 in=... out=..."),
so the real cost can be read from the Vercel logs.

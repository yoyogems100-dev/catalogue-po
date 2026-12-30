import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const db = new PGlite();
try {
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated;
  CREATE TABLE public.customers(id bigint primary key); INSERT INTO public.customers VALUES (1);`);
  const sql = readFileSync('supabase/migrations/20261224100000_whatsapp_agent.sql', 'utf8');
  await db.exec(sql);
  await db.exec(sql);
  await db.exec(`INSERT INTO agent_messages(wa_id, phone, direction, body) VALUES ('a', '1', 'in', 'x')`);
  await assert.rejects(db.exec(`INSERT INTO agent_messages(wa_id, phone, direction, body) VALUES ('a', '1', 'in', 'x')`));
  await db.exec(`INSERT INTO agent_messages(phone, direction, body) VALUES ('1', 'out', 'x'), ('1', 'out', 'y')`);
  await db.exec(`INSERT INTO agent_proposals(phone, payload, summary) VALUES ('1', '{}', 's')`);
  await assert.rejects(db.exec(`INSERT INTO agent_proposals(phone, payload, summary) VALUES ('1', '{}', 's')`), 'one open summary a chat');
  await db.exec(`UPDATE agent_proposals SET state = 'saved'; INSERT INTO agent_proposals(phone, payload, summary) VALUES ('1', '{}', 's')`);
  await assert.rejects(db.exec(`INSERT INTO agent_memory(kind, phrase) VALUES ('customer', 'sm')`));
  await db.exec(`INSERT INTO agent_memory(kind, phrase, customer_id) VALUES ('customer', 'sm', 1); INSERT INTO agent_memory(kind, phrase, meaning) VALUES ('word', 'pan', 'pear')`);
  for (const table of ['agent_messages', 'agent_chats', 'agent_proposals', 'agent_memory']) {
    await db.exec('SET ROLE anon');
    await assert.rejects(db.query(`SELECT * FROM public.${table}`), `${table} is closed to the public key`);
    await db.exec('RESET ROLE');
  }
  console.log('PASS: repeatable; duplicates, second open summaries and public reads are refused.');
} finally { await db.close(); }

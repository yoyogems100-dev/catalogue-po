#!/usr/bin/env node
// YOYO GEMS — Tally live sync.
//
// Runs on a computer that can reach TallyPrime (best: the Tally PC itself).
// It reads Tally ONLY when someone taps "Sync now" on the website (any time
// of day). Every 30 seconds it asks the website whether that happened — that
// question goes to the website, never to Tally — so otherwise Tally is left
// completely alone. It reads the last three financial years (this one and the
// two before), one year at a time, and sends them to the private Tally portal
// at /admin/tally.
//
// READ ONLY: every request sent to Tally is an Export request; the program
// refuses to send anything else. It never asks Tally for calculated closing
// stock (that calculation can freeze Tally for minutes); stock in hand is
// worked out on the website from opening stock plus every entry.
//
// Needs Node.js 18 or newer. No other installs.
//
//   node tally-sync.mjs setup     save the website address, sync key and Tally address
//   node tally-sync.mjs           keep running; syncs when Sync now is tapped (leave it running)
//   node tally-sync.mjs once      sync one time now and stop (reads Tally straight away)
//   node tally-sync.mjs check     only test the Tally connection
//   node tally-sync.mjs install   Windows: keep it running in the background (no admin needed)
//   node tally-sync.mjs uninstall Windows: stop it and remove it from startup

import { readFileSync, writeFileSync, existsSync, chmodSync, mkdirSync, copyFileSync, rmSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { gzipSync } from 'node:zlib';
import { homedir, hostname } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createInterface } from 'node:readline/promises';

const CONFIG = process.env.YOYO_TALLY_SYNC_CONFIG || join(homedir(), '.yoyo-tally-sync.json');
const YEARS = 3; // this financial year and the two before it
// Companies that hold your older years. Their entries fill years the main company has none for.
const OLDER_COMPANIES = ['Yo Yo Gems and Jewellers'];
const MAX_UPLOAD = 4_300_000; // bytes, gzipped (the website's limit)
const CHECK_IN_EVERY_MS = 30_000; // ask the website "did someone tap Sync now?" (website only, never Tally)
const TALLY_TIMEOUT_MS = 10 * 60_000; // three years can take a few minutes

const log = (...a) => console.log(new Date().toLocaleString('en-IN'), '·', ...a);

function loadConfig() {
  if (!existsSync(CONFIG)) return null;
  try { return JSON.parse(readFileSync(CONFIG, 'utf8')); } catch { return null; }
}

/* ---------------- Tally (read only) ---------------- */

async function tally(cfg, xml) {
  // Hard guard: only ever Export. Never Import, never anything that could write.
  if (!xml.includes('<TALLYREQUEST>Export</TALLYREQUEST>') || /import/i.test(xml)) throw new Error('Refusing to send a non-export request to Tally');
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TALLY_TIMEOUT_MS);
  try {
    const res = await fetch(cfg.tally, { method: 'POST', headers: { 'Content-Type': 'text/xml' }, body: xml, signal: ctrl.signal });
    if (!res.ok) throw new Error(`Tally answered ${res.status}`);
    return await res.text();
  } catch (e) {
    throw new Error(`Cannot reach Tally at ${cfg.tally} (${e.name === 'AbortError' ? 'timed out' : e.message}). Is TallyPrime open with the company loaded?`);
  } finally { clearTimeout(t); }
}

/** A read-only collection export. `filter` is an optional Tally formula rows must match. */
const collection = (id, type, fetchFields, filter = '', vars = '') => `<ENVELOPE><HEADER><VERSION>1</VERSION><TALLYREQUEST>Export</TALLYREQUEST><TYPE>Collection</TYPE><ID>${id}</ID></HEADER><BODY><DESC><STATICVARIABLES><SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>${currentCompany && id !== 'YyCo' ? `<SVCURRENTCOMPANY>${escXml(currentCompany)}</SVCURRENTCOMPANY>` : ''}${vars}</STATICVARIABLES><TDL><TDLMESSAGE><COLLECTION NAME="${id}" ISMODIFY="No"><TYPE>${type}</TYPE><FETCH>${fetchFields}</FETCH>${filter ? `<FILTER>${id}Filter</FILTER>` : ''}</COLLECTION>${filter ? `<SYSTEM TYPE="Formulae" NAME="${id}Filter">${filter}</SYSTEM>` : ''}</TDLMESSAGE></TDL></DESC></BODY></ENVELOPE>`;

/* ---------------- tiny XML helpers (Tally's XML is very regular) ---------------- */

const decode = (s) => s.replace(/&#4;/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/&amp;/g, '&').replace(/\u0004/g, '').trim();
const tag = (xml, name) => { const m = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([^<]*)</${name}>`)); return m ? decode(m[1]) : ''; };
const blocks = (xml, name) => { const out = []; const re = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'g'); let m; while ((m = re.exec(xml))) out.push(m[0]); return out; };
const attr = (block, name) => { const m = block.match(new RegExp(`${name}="([^"]*)"`)); return m ? decode(m[1]) : ''; };
const strip = (xml, ...names) => names.reduce((s, n) => s.replace(new RegExp(`<${n}>[\\s\\S]*?</${n}>`, 'g'), ''), xml);
const num = (s) => { const m = String(s).replace(/,/g, '').match(/-?\d+(?:\.\d+)?/); return m ? Number(m[0]) : 0; };
const qtyUnit = (s) => { const m = String(s).replace(/,/g, '').match(/(-?\d+(?:\.\d+)?)\s*([^\d\s][^\s]*)?/); return m ? [Math.abs(Number(m[1])), m[2] || ''] : [0, '']; };

/* ---------------- reading the books ---------------- */

// The company every request reads from (set once we know which is open).
let currentCompany = '';
const escXml = (v) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

async function changeMarker(cfg) {
  currentCompany = '';
  const xml = await tally(cfg, collection('YyCo', 'Company', 'Name,AltVchId,AltMstId'));
  const all = blocks(xml, 'COMPANY').filter((b) => /NAME="/.test(b)).map((co) => ({
    company: attr(co, 'NAME') || tag(co, 'NAME'), vch: num(tag(co, 'ALTVCHID')), mst: num(tag(co, 'ALTMSTID'))
  }));
  if (!all.length) throw new Error('Tally is open but no company is loaded. In TallyPrime, open the company (Alt+F3 → Select Company → Yoyo Gems).');
  const want = (cfg.company || '').toLowerCase();
  const pick = all.find((c) => want && c.company.toLowerCase() === want) || all.find((c) => /yoyo/i.test(c.company)) || all[0];
  currentCompany = pick.company;
  // Older years kept in another company (e.g. "Yo Yo Gems and Jewellers"), read only if it is open in Tally.
  const older = (Array.isArray(cfg.olderCompanies) ? cfg.olderCompanies : OLDER_COMPANIES).map((n) => String(n).toLowerCase());
  pick.older = all.filter((c) => c !== pick && older.includes(c.company.toLowerCase())).map((c) => c.company);
  return pick;
}

async function readMasters(cfg) {
  const groups = parseGroups(await tally(cfg, collection('YyGroups', 'Group', 'Name,Parent')));
  const ledgers = parseLedgers(await tally(cfg, collection('YyLedgers', 'Ledger', 'Name,Parent,OpeningBalance,ClosingBalance,LedStateName,Address')));
  // Opening stock only — stored values, quick to read. (No ClosingValue: see the note at the top.)
  const stock = parseStock(await tally(cfg, collection('YyStock', 'StockItem', 'Name,Parent,BaseUnits,OpeningBalance,OpeningValue')));
  return { groups, ledgers, stock };
}

function parseGroups(xml) { return blocks(xml, 'GROUP').map((b) => [attr(b, 'NAME'), tag(b, 'PARENT')]); }
function parseLedgers(xml) {
  return blocks(xml, 'LEDGER').map((b) => [
    attr(b, 'NAME'), tag(b, 'PARENT'), tag(b, 'LEDSTATENAME'),
    blocks(b, 'ADDRESS').map((a) => decode(a.replace(/<[^>]+>/g, ''))).filter(Boolean).join(', '),
    num(tag(b, 'OPENINGBALANCE')), num(tag(b, 'CLOSINGBALANCE'))
  ]);
}
function parseStock(xml) {
  return blocks(xml, 'STOCKITEM').map((b) => {
    const [oq] = qtyUnit(tag(b, 'OPENINGBALANCE'));
    return [attr(b, 'NAME'), tag(b, 'PARENT'), tag(b, 'BASEUNITS'), oq, Math.abs(num(tag(b, 'OPENINGVALUE')))];
  });
}

const VCH_FIELDS = 'Date,VoucherTypeName,VoucherNumber,PartyLedgerName,Narration,AlterId,Guid,' +
  'AllInventoryEntries.StockItemName,AllInventoryEntries.ActualQty,AllInventoryEntries.Rate,AllInventoryEntries.Amount,AllInventoryEntries.IsDeemedPositive,' +
  'AllLedgerEntries.LedgerName,AllLedgerEntries.Amount';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** 20260401 → 1-Apr-2026, the form a Tally formula reads. */
const tallyDate = (d) => `${Number(d.slice(6, 8))}-${MON[Number(d.slice(4, 6)) - 1]}-${d.slice(0, 4)}`;

async function readVouchers(cfg, fromDate, toDate, afterAlterId = 0) {
  // Tally ignores SVFROMDATE/SVTODATE on collections, so the period is filtered by
  // formula -- otherwise every year back to the first entry (2002) is read, which
  // makes Tally slow for everyone using it.
  const inPeriod = `$Date &gt;= $$Date:"${tallyDate(fromDate)}" AND $Date &lt;= $$Date:"${tallyDate(toDate)}"`;
  const filter = afterAlterId > 0 ? `${inPeriod} AND $AlterId &gt; ${afterAlterId}` : inPeriod;
  const xml = await tally(cfg, collection('YyVch', 'Voucher', VCH_FIELDS, filter, `<SVFROMDATE>${fromDate}</SVFROMDATE><SVTODATE>${toDate}</SVTODATE>`));
  return parseVouchers(xml);
}

function parseVouchers(xml) {
  // Real entries carry a date; the bare <VOUCHER>1</VOUCHER> in Tally's header is just a count.
  return blocks(xml, 'VOUCHER').filter((b) => b.includes('<DATE')).map((b) => {
    const inv = blocks(b, 'ALLINVENTORYENTRIES.LIST').map((ib) => {
      const e = strip(ib, 'BATCHALLOCATIONS.LIST', 'ACCOUNTINGALLOCATIONS.LIST');
      const [q, unit] = qtyUnit(tag(e, 'ACTUALQTY') || tag(e, 'BILLEDQTY'));
      const rate = num(tag(e, 'RATE'));
      return [tag(e, 'STOCKITEMNAME'), q, unit || (tag(e, 'RATE').split('/')[1] || ''), rate, Math.abs(num(tag(e, 'AMOUNT'))), tag(e, 'ISDEEMEDPOSITIVE') === 'Yes'];
    }).filter((x) => x[0]);
    const led = blocks(b, 'ALLLEDGERENTRIES.LIST').map((lb) => {
      const e = strip(lb, 'BILLALLOCATIONS.LIST', 'BANKALLOCATIONS.LIST', 'INVENTORYALLOCATIONS.LIST', 'CATEGORYALLOCATIONS.LIST');
      return [tag(e, 'LEDGERNAME'), num(tag(e, 'AMOUNT'))];
    }).filter((x) => x[0]);
    return { alter: num(tag(b, 'ALTERID')), v: [tag(b, 'GUID') || attr(b, 'REMOTEID'), tag(b, 'DATE'), tag(b, 'VOUCHERTYPENAME') || attr(b, 'VCHTYPE'), tag(b, 'VOUCHERNUMBER'), tag(b, 'PARTYLEDGERNAME'), tag(b, 'NARRATION'), inv, led] };
  });
}

/* ---------------- the website ---------------- */

async function site(cfg, method, body) {
  const res = await fetch(new URL('/api/tally-sync', cfg.site), {
    method,
    headers: { Authorization: `Bearer ${cfg.key}`, ...(body ? { 'Content-Type': 'application/octet-stream' } : {}) },
    body
  });
  const json = await res.json().catch(() => ({}));
  if (res.status === 401) throw new Error('The website did not accept the sync key. Make a new key in Tally accounts → Sync settings, then run: node tally-sync.mjs setup');
  if (!res.ok) throw new Error(json.error || `Website answered ${res.status}`);
  return json;
}

/* ---------------- the sync loop ---------------- */

/** First day of the oldest year to read, and last day of this financial year (YYYYMMDD). */
function syncRange(now = new Date(), years = YEARS) {
  const y = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  return [`${y - Math.max(1, years) + 1}0401`, `${y + 1}0331`];
}

/** The period split into financial years, so Tally is asked for one year at a time. */
function yearChunks(from, to) {
  const out = [];
  let y = Number(from.slice(0, 4)) - (Number(from.slice(4, 6)) < 4 ? 1 : 0);
  for (; `${y}0401` <= to; y++) {
    const a = `${y}0401` > from ? `${y}0401` : from;
    const b = `${y + 1}0331` < to ? `${y + 1}0331` : to;
    if (a <= b) out.push([a, b]);
  }
  return out;
}

async function sync(cfg, reason = '') {
  const t0 = Date.now();
  const range = syncRange(new Date(), Number(cfg.years) || YEARS);
  let [from, to] = /^\d{8}$/.test(cfg.from || '') ? [cfg.from, range[1]] : range;
  const marker = await changeMarker(cfg);
  const masters = await readMasters(cfg);
  const vouchers = new Map();
  // Balances and stock come from the main company; they are correct from its first
  // entry on. Older years only add history (sales, purchases, who bought what).
  let balancesFrom = '';
  const missing = [];
  for (const [a, b] of yearChunks(from, to)) {
    const got = await readVouchers(cfg, a, b);
    if (got.length && !balancesFrom) balancesFrom = a;
    if (!got.length) missing.push([a, b]);
    for (const x of got) vouchers.set(x.v[0], x.v);
  }
  const main = currentCompany;
  for (const name of marker.older || []) {
    const wanted = missing.filter(([a]) => !balancesFrom || a < balancesFrom);
    if (!wanted.length) break;
    currentCompany = name;
    try {
      let added = 0;
      for (const [a, b] of wanted) {
        const got = await readVouchers(cfg, a, b);
        if (got.length) { missing.splice(missing.findIndex(([x]) => x === a), 1); added += got.length; }
        for (const x of got) vouchers.set(`${name}|${x.v[0]}`, x.v);
      }
      if (added) {
        // Names only from the older company (people and items no longer in the main one).
        const old = await readMasters(cfg);
        const haveLedger = new Set(masters.ledgers.map((l) => l[0].toLowerCase()));
        const haveGroup = new Set(masters.groups.map((g) => g[0].toLowerCase()));
        const haveItem = new Set(masters.stock.map((x) => x[0].toLowerCase()));
        for (const g of old.groups) if (!haveGroup.has(g[0].toLowerCase())) masters.groups.push(g);
        for (const l of old.ledgers) if (!haveLedger.has(l[0].toLowerCase())) masters.ledgers.push([l[0], l[1], l[2], l[3], 0, 0]);
        masters.olderItems = old.stock.filter((x) => !haveItem.has(x[0].toLowerCase())).map((x) => [x[0], x[1]]);
        log(`Read ${added} older entries from "${name}".`);
      }
    } catch (e) {
      log(`Could not read "${name}": ${e.message}`);
    } finally { currentCompany = main; }
  }
  if (missing.length && !(marker.older || []).length) log(`No entries for ${missing.map(([a]) => a.slice(0, 4)).join(', ')} in "${main}". If older years are in another company, open it in Tally too (Alt+F3) before tapping Sync now.`);

  // Never replace the portal's data with an empty copy (e.g. Tally opened without the company).
  if (!masters.ledgers.length) throw new Error('Tally sent no ledgers, so nothing was uploaded. Is the right company open in Tally?');
  if (!vouchers.size) throw new Error('Tally sent no entries for these years, so nothing was uploaded. Is the right company open in Tally?');

  const build = () => ({
    format: 'yoyo-tally-raw-1', company: marker.company, computer: cfg.computer || hostname(), syncedAt: new Date().toISOString(),
    fromDate: from, toDate: to, balancesFrom: balancesFrom || from, ...masters, vouchers: [...vouchers.values()].filter((v) => v[1] >= from)
  });
  let raw = build();
  let gz = gzipSync(JSON.stringify(raw));
  // The website takes at most ~4 MB. If the years don't fit, leave out the oldest year (no extra Tally reads).
  while (gz.length > MAX_UPLOAD && yearChunks(from, to).length > 1) {
    from = yearChunks(from, to)[1][0];
    log(`Too much to send in one go — leaving out entries before ${from}.`);
    raw = build();
    gz = gzipSync(JSON.stringify(raw));
  }
  await site(cfg, 'POST', gz);
  log(`Synced ${raw.vouchers.length} entries (${from}–${to}), ${raw.ledgers.length} ledgers${reason ? ` (${reason})` : ''} in ${((Date.now() - t0) / 1000).toFixed(1)}s, ${(gz.length / 1024).toFixed(0)} KB.`);
}

async function run(cfg, once) {
  if (once) { log('One-off sync: reading Tally now.'); await sync(cfg, 'one-off'); return; }
  if (!takeLock()) { log('Already running on this computer — leaving it to the other copy.'); return; }
  log(`Tally sync started on ${cfg.computer || hostname()}. Reads Tally only when Sync now is tapped on the website. Tally: ${cfg.tally} → ${cfg.site}`);
  let busy = false;
  // "Sync now" on the website: read Tally straight away, whatever the time.
  // A tap made before this program started is not acted on.
  let lastRequest = null;
  const checkIn = async () => {
    try {
      const { requestedAt = '' } = await site(cfg, 'GET');
      if (lastRequest === null) { lastRequest = requestedAt; return; }
      if (!requestedAt || requestedAt === lastRequest || busy) return;
      lastRequest = requestedAt;
      busy = true;
      try { await sync(cfg, 'Sync now on the website'); } catch (e) { log('Problem:', e.message); } finally { busy = false; }
    } catch (e) { log('Website:', e.message); }
  };
  await checkIn();
  setInterval(checkIn, CHECK_IN_EVERY_MS);
}

async function setup() {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const old = loadConfig() || {};
  const ask = async (q, d) => (await rl.question(`${q}${d ? ` [${d}]` : ''}: `)).trim() || d || '';
  const cfg = {
    site: await ask('Website address', old.site || 'https://www.yoyogems.co.in'),
    key: await ask('Sync key (from Tally accounts → Sync settings)', old.key ? '(keep current)' : ''),
    tally: await ask('Tally address', old.tally || 'http://127.0.0.1:9000'),
    computer: await ask('Name for this computer', old.computer || hostname())
  };
  if (cfg.key === '(keep current)') cfg.key = old.key;
  rl.close();
  if (!/^ytk_[A-Za-z0-9_-]{30,}$/.test(cfg.key)) { console.error('That does not look like a sync key (it starts with ytk_).'); process.exit(1); }
  writeFileSync(CONFIG, JSON.stringify(cfg, null, 2));
  try { chmodSync(CONFIG, 0o600); } catch { /* Windows */ }
  console.log(`Saved to ${CONFIG}. Now run: node tally-sync.mjs`);
}

/* ---------------- running in the background ---------------- */

// One copy per computer: a small lock file with the running copy's process id.
const LOCK = join(homedir(), '.yoyo-tally-sync.lock');
function takeLock() {
  try {
    const pid = Number(readFileSync(LOCK, 'utf8'));
    if (pid && pid !== process.pid) { try { process.kill(pid, 0); return false; } catch { /* stale */ } }
  } catch { /* no lock yet */ }
  writeFileSync(LOCK, String(process.pid));
  return true;
}

// Windows: a hidden starter in the user's Startup folder — no Administrator rights needed.
// Mac: use install-mac.sh (launchd).
const HOME_DIR = join(homedir(), 'yoyo-tally-sync');
const startupFile = () => join(process.env.APPDATA || join(homedir(), 'AppData', 'Roaming'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'YOYO Tally Sync.vbs');

function install() {
  if (process.platform !== 'win32') { console.log('On a Mac, run: bash install-mac.sh'); return; }
  mkdirSync(HOME_DIR, { recursive: true });
  const self = fileURLToPath(import.meta.url);
  const target = join(HOME_DIR, 'tally-sync.mjs');
  if (self.toLowerCase() !== target.toLowerCase()) copyFileSync(self, target);
  const q = (v) => v.replace(/"/g, '""');
  const cmdLine = `cmd /c ""${q(process.execPath)}" "${q(target)}" >> "${q(join(HOME_DIR, 'sync.log'))}" 2>&1"`;
  const vbs = `' Starts the YOYO GEMS Tally live sync, hidden, when you log in.\r\nCreateObject("WScript.Shell").Run "${q(cmdLine)}", 0, False\r\n`;
  writeFileSync(startupFile(), vbs);
  spawn('wscript.exe', [startupFile()], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  console.log(`Installed. The sync now runs in the background and starts by itself when you log in.\nLog: ${join(HOME_DIR, 'sync.log')}`);
}

function uninstall() {
  if (process.platform !== 'win32') { console.log('On a Mac, run: bash install-mac.sh remove'); return; }
  try { rmSync(startupFile()); } catch { /* not installed */ }
  try { const pid = Number(readFileSync(LOCK, 'utf8')); if (pid) process.kill(pid); } catch { /* not running */ }
  try { rmSync(LOCK); } catch { /* none */ }
  console.log('Removed. The sync is stopped and will not start at login.');
}

// Exported for tests: turning Tally's XML into the upload format.
export { parseGroups, parseLedgers, parseStock, parseVouchers, syncRange, yearChunks };

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) main();

async function main() {
  const cmd = process.argv[2] || 'run';
  if (cmd === 'setup') return setup();
  const cfg = loadConfig();
  if (!cfg && cmd !== 'check') { console.error('Not set up yet. Run: node tally-sync.mjs setup'); process.exit(1); }
  const c = cfg || { tally: process.env.TALLY_URL || 'http://127.0.0.1:9000' };
  if (cmd === 'check') {
    try {
      const m = await changeMarker(c);
      console.log(`OK — Tally is reachable and "${m.company}" is open. Change markers: entries ${m.vch}, masters ${m.mst}.`);
    } catch (e) { console.error(`Not ready: ${e.message}`); process.exit(1); }
    return;
  }
  if (cmd === 'install') return install();
  if (cmd === 'uninstall') return uninstall();
  await run(c, cmd === 'once').catch((e) => { log('Stopped:', e.message); process.exit(1); });
}

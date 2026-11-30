/* Finance: his bank accounts, read through SimpleFIN Bridge (bridge.simplefin.org), shown on the Finance tab.
   SimpleFIN is read-only by design: the access link it hands out can list balances and transactions, never
   move money. How the data is kept away from anyone else:
   - Everything (the access link and the downloaded transactions) lives in one file, finance.vault, in the
     user-data folder. It is encrypted with AES-256-GCM under a key made from his passphrase (scrypt), and
     the whole file is encrypted again with Windows' own encryption (safeStorage → DPAPI). The passphrase is
     never saved; the key is only in memory while the tab is unlocked, and is wiped when it locks.
   - It locks after 30 minutes without use, when the screen locks, and when the computer sleeps.
   - Windows Hello (main/finance-hello.js) can open it instead of the passphrase: after a passphrase unlock
     the key is also kept in finance.hello, sealed with Windows' encryption, and only used after Windows'
     own PIN / fingerprint / face prompt says it's him. (That's weaker than the passphrase alone against
     something already running as him on this computer; he chose it for convenience. Off: finance:setHello.)
   - It never leaves this computer: not in config.json (so "Send my settings" to the hub mini PC can't carry
     it), not in tasks.json or Supabase, not one of the hub's remote calls, and the Agent can't read it.
     The one exception is the access link alone (no bank data), so his other synced computers can connect
     without a new token: finance:shareBox seals it under the same passphrase key (its own AAD), and the
     Finance tab keeps that sealed copy in the <personal key>:finance sync row (end-to-end encrypted again
     when the lists are). Someone holding the sync key (a paired device, the Claude connector) still needs
     the passphrase to open it; finance:setupShared opens it on the other computer.
     Since 2026-11-28 (he asked for Finance to be the same on every device) the accounts, their history, his
     fixed/variable marks, the EBT settings and the purchases read from email go in that row too
     (renderer/js/finance-sync.js, finance:sync), sealed under the same passphrase key before they leave here.
     Still nothing a cloud AI, the sync server or a device without the passphrase can read.
   - It only ever talks to simplefin.org over HTTPS, never follows redirects, and the log never gets amounts,
     names or the link.
   - Purchase emails (main/finance-mail.js) come the other way: his Gmail's receipts go to his AIs (in his order, no tools) to be read,
     and what they bought is kept in the vault too. Nothing from the bank goes with them.
   - Live stock prices (main/finance-stocks.js) come from Yahoo Finance's public chart data: only ticker
     symbols are sent, never shares, amounts or account names.
   - the local model, his own model on the mini PC, can read it (forAgent) for a money question while it's
     unlocked here: agent/local-lane.js gives that tool only to the local model, in runs with no web, browser or cloud
     helpers, and such a task is never handed to Claude or the other cloud AIs (agent/routing.js). */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const scrypt = require('util').promisify(crypto.scrypt);
const financeMail = require('./finance-mail');
const stocks = require('./finance-stocks');
const hello = require('./finance-hello');
const billsLib = require('../renderer/js/finance-bills');
const insights = require('../renderer/js/finance-insights');
const { ebtClean, ebtReceiptAnswer, EBT_RECEIPT_ASK } = require('../renderer/js/finance-ebt');
const finSync = require('../renderer/js/finance-sync');
// the SimpleFIN reading the phone shares (renderer/js/finance-core.js)
const { checkSimplefinUrl, cleanAccounts, mergeAccounts: mergeWith, downloadAccounts, txt } = require('../renderer/js/finance-core');

const VAULT = 'finance.vault';
const KDF = { N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 }; // ~128 MB per guess: slow to brute-force offline
const MIN_PASSPHRASE = 10;
const IDLE_LOCK_MS = 30 * 60 * 1000;
const MIN_REFRESH_MS = 15 * 60 * 1000; // SimpleFIN Bridge allows only a couple dozen refreshes a day
const STALE_MS = 6 * 60 * 60 * 1000; // older than this: refreshed by itself when he unlocks
const KEEP_DAYS = 400; // history builds up past SimpleFIN's window, a year and a bit
const AAD = Buffer.from('tasks-finance-v1');
const SHARE_AAD = Buffer.from('tasks-finance-share-v1'); // the link's copy for his other computers: not a vault

let ctx = null; // { userData, agentLog, sendToRenderer, powerMonitor, seal, unseal, fetch? }
let key = null; // the AES key while unlocked
let salt = null;
let vault = null; // { accessUrl, cache: { fetchedAt, accounts, errors } } while unlocked
let idleTimer = null;
let wrong = 0, waitUntil = 0;
let watching = false;

function init(c) { ctx = c; }
const log = (m) => ctx.agentLog && ctx.agentLog('finance: ' + m);
const file = () => path.join(ctx.userData(), VAULT);
const doFetch = (...a) => (ctx.fetch || fetch)(...a);

/* ── the vault file ── */
// async, so the window doesn't freeze while it works
function deriveKey(passphrase, s, p) {
  const o = p || KDF;
  return scrypt(String(passphrase).normalize('NFKC'), s, 32, { N: o.N, r: o.r, p: o.p, maxmem: KDF.maxmem });
}
function encrypt(obj, k, aad) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', k, iv);
  c.setAAD(aad || AAD);
  const data = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return { iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64') };
}
function decrypt(box, k, aad) {
  const d = crypto.createDecipheriv('aes-256-gcm', k, Buffer.from(box.iv, 'base64'));
  d.setAAD(aad || AAD);
  d.setAuthTag(Buffer.from(box.tag, 'base64'));
  return JSON.parse(Buffer.concat([d.update(Buffer.from(box.data, 'base64')), d.final()]).toString('utf8'));
}
// Windows' encryption is asynchronous (Electron's safeStorage), so these wait for it; await works on a plain value too
async function readVaultFile() {
  await vaultWrites; // the copy still being written (from before it locked) is the one to read
  let text;
  try { text = fs.readFileSync(file(), 'utf8'); } catch (e) { return null; }
  const opened = ctx.unseal ? await ctx.unseal(text) : text;
  try { return JSON.parse(opened); } catch (e) { throw new Error('The finance file can’t be read on this account (it only opens for the Windows user that made it).'); }
}
/* The vault as it is now is encrypted at once (so a later change can't slip into this write); sealing it with
   Windows' encryption and writing it wait their turn, one write after another, so an older copy never lands last. */
let vaultWrites = Promise.resolve();
function writeVault() {
  const out = Object.assign({ v: 1, kdf: 'scrypt', N: KDF.N, r: KDF.r, p: KDF.p, salt: salt.toString('base64') }, encrypt(vault, key));
  const text = JSON.stringify(out);
  const p = vaultWrites.then(async () => {
    const sealed = ctx.seal ? await ctx.seal(text) : text;
    fs.mkdirSync(path.dirname(file()), { recursive: true });
    const tmp = file() + '.tmp';
    fs.writeFileSync(tmp, sealed, { mode: 0o600 });
    fs.renameSync(tmp, file());
  });
  vaultWrites = p.catch(() => {});
  return p;
}
// for the writes nobody waits on: a failure is logged rather than lost
const writeVaultSoon = () => { writeVault().catch((e) => log('couldn’t save (' + txt(e.message, 80) + ')')); };
const isSetUp = () => fs.existsSync(file());

/* ── Windows Hello: the vault key, sealed by Windows, for when Hello says it's him ── */
const helloFile = () => path.join(ctx.userData(), 'finance.hello');
const helloReady = () => fs.existsSync(helloFile());
const helloApi = () => ctx.hello || hello;
function forgetHello() { try { fs.unlinkSync(helloFile()); } catch (e) {} }
// after a passphrase unlock (unless he turned it off): only if Windows really encrypts it, and Hello is set up
async function rememberForHello() {
  if (!key || (vault && vault.hello === false) || !ctx.seal) return false;
  const k = Buffer.from(key);
  if (!(await helloApi().available().catch(() => false))) return false;
  const sealed = await ctx.seal(k.toString('base64'));
  k.fill(0);
  if (typeof sealed !== 'string' || !sealed.startsWith('enc:')) return false; // never the key in the clear
  fs.writeFileSync(helloFile(), JSON.stringify({ v: 1, key: sealed }), { mode: 0o600 });
  return true;
}

/* ── locking ── */
function lock(why) {
  const was = !!key;
  if (key) key.fill(0);
  key = null; vault = null; salt = null; lastQuotes = null; lastDaily = null; sectorsKnown = {};
  clearTimeout(idleTimer); idleTimer = null;
  if (was) { log('locked (' + (why || 'asked') + ')'); if (ctx.sendToRenderer) ctx.sendToRenderer('finance:locked', why || 'asked'); }
}
function stillHere() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => lock('idle'), IDLE_LOCK_MS);
  if (idleTimer.unref) idleTimer.unref();
}
function watchPower() {
  if (watching || !ctx.powerMonitor) return;
  watching = true;
  for (const ev of ['lock-screen', 'suspend']) { try { ctx.powerMonitor.on(ev, () => lock(ev)); } catch (e) {} }
}
async function unlockWith(passphrase, v) {
  const s = Buffer.from(v.salt, 'base64');
  const k = await deriveKey(passphrase, s, v);
  const inside = decrypt(v, k); // throws on a wrong passphrase (the GCM tag doesn't match)
  key = k; salt = s; vault = inside;
  watchPower(); stillHere();
}

/* ── SimpleFIN ── */
function claimUrlFromToken(token) {
  const t = String(token || '').trim().replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/=_-]{20,2000}$/.test(t)) return null;
  const decoded = Buffer.from(t.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8').trim();
  return checkSimplefinUrl(decoded) ? decoded : null;
}
async function claim(token) {
  const claimUrl = claimUrlFromToken(token);
  if (!claimUrl) throw new Error('That isn’t a SimpleFIN setup token. Copy the whole token from bridge.simplefin.org.');
  let r;
  try { r = await doFetch(claimUrl, { method: 'POST', redirect: 'error', headers: { 'Content-Length': '0' }, signal: AbortSignal.timeout(30000) }); }
  catch (e) { throw new Error('Couldn’t reach SimpleFIN. Are you online?'); }
  if (r.status === 403) throw new Error('SimpleFIN says that token was already used. If you didn’t use it, someone else may have: disable it on bridge.simplefin.org and make a new one.');
  if (!r.ok) throw new Error('SimpleFIN refused the token (HTTP ' + r.status + ').');
  const accessUrl = String(await r.text()).trim();
  const x = checkSimplefinUrl(accessUrl);
  if (!x || !x.username || !x.password) throw new Error('SimpleFIN answered with something unexpected. Try a new token.');
  return accessUrl;
}
const mergeAccounts = (old, fresh, now) => mergeWith(old, fresh, now);
const download = (accessUrl) => downloadAccounts(accessUrl, doFetch);
async function refresh(force) {
  const last = (vault.cache && vault.cache.fetchedAt) || 0;
  if (Date.now() - last < MIN_REFRESH_MS) {
    if (force) return { ok: false, error: 'Updated ' + Math.round((Date.now() - last) / 60000) + ' min ago. SimpleFIN allows a refresh every 15 minutes.' };
    return { ok: true, skipped: true };
  }
  const got = await download(vault.accessUrl);
  if (!key) return { ok: false, error: 'locked' }; // it locked while downloading: drop what came
  vault.cache = { fetchedAt: Date.now(), accounts: mergeAccounts(vault.cache && vault.cache.accounts, got.accounts, Date.now()), errors: got.errors };
  await writeVault();
  log('refreshed ' + got.accounts.length + ' accounts' + (got.errors.length ? ', ' + got.errors.length + ' bank messages' : ''));
  return { ok: true };
}

/* ── purchase emails (main/finance-mail.js): in the background after a refresh or an unlock ── */
const MAIL_EVERY_MS = 60 * 60 * 1000;
let mailBusy = false;
function lookAtMail(force) {
  if (mailBusy || !key) return;
  const was = vault.mail || {};
  if (!force && Date.now() - (was.last || 0) < MAIL_EVERY_MS) return;
  const gd = ctx.mail || require('./gmail-dates'); // {gmail, aiJson, mailAllowed}
  // every Gmail account in Settings → Calendars with "Read receipts for Finance" on, each with its own seen ids
  let accts = [];
  try { accts = gd.receiptAccounts ? gd.receiptAccounts() : (gd.mailAllowed() ? [{ id: null }] : []); } catch (e) {}
  if (!accts.length) { vault.mail = Object.assign({}, was, { off: true }); return; }
  mailBusy = true;
  const k = key; // it locked meanwhile (key changed): what came is dropped
  const tell = () => { if (ctx.sendToRenderer) ctx.sendToRenderer('finance:updated', 'mail'); };
  // the first account's seen ids were kept in mail.seen before there could be more than one
  const seenBy = Object.assign({}, was.seenBy);
  if (!was.seenBy && was.seen && accts[0].id) seenBy[accts[0].id] = was.seen;
  (async () => {
    const got = [], errors = [];
    let checked = 0;
    for (const a of accts) {
      try {
        const r = await financeMail.lookForReceipts({ gmail: (sub) => gd.gmail(sub, a.id), ask: gd.aiJson, seen: seenBy[a.id] });
        seenBy[a.id] = r.seen; got.push(...r.receipts); checked += r.checked;
      } catch (e) { errors.push((accts.length > 1 && a.email ? a.email + ': ' : '') + e.message); }
    }
    if (errors.length && errors.length === accts.length) throw new Error(errors.join('; '));
    return { receipts: got, checked, error: errors.length ? errors.join('; ') : null };
  })()
    .then((r) => {
      if (key !== k) return;
      const ids = new Set(r.receipts.map((x) => x.id));
      const cutoff = Date.now() - KEEP_DAYS * 86400000;
      vault.receipts = (vault.receipts || []).filter((x) => !ids.has(x.id) && x.at >= cutoff).concat(r.receipts)
        .sort((a, b) => b.at - a.at).slice(0, 1500);
      vault.mail = { seenBy, last: Date.now(), error: r.error ? txt(r.error, 200) : null };
      writeVaultSoon();
      log('emails: ' + r.checked + ' looked at in ' + accts.length + ' inbox' + (accts.length > 1 ? 'es' : '') + ', ' + r.receipts.length + ' purchases');
    })
    .catch((e) => {
      if (key !== k) return;
      vault.mail = Object.assign({}, was, { last: Date.now(), error: txt(e.message, 200), off: false });
      writeVaultSoon();
      log('emails: couldn’t look (' + txt(e.message, 80) + ')');
    })
    .finally(() => { mailBusy = false; if (key === k) tell(); });
  tell();
}

/* ── live stocks (main/finance-stocks.js): the tab asks every minute while it's open ── */
const QUOTE_MS = 55 * 1000;
const DAILY_MS = 3 * 60 * 60 * 1000;
let lastQuotes = null; // {at, quotes, warning}: today's prices, while unlocked (prices aren't saved)
let lastDaily = null; // {at, quotes}: a year of daily closes (the chart shows 3 months, 6 months or the year)
let sectorsKnown = {}; // {SYMBOL: {type, sector, industry} | null}: the Portfolio mix charts, while unlocked
async function stocksNow(force) {
  const held = stocks.holdingsOf((vault.cache && vault.cache.accounts) || []);
  if (!held.length) return { held: 0, rows: [] };
  const symbols = held.map((h) => h.symbol).filter(Boolean);
  const k = key; // it locked meanwhile (key changed): what came is dropped
  let error = null;
  if (force || !lastQuotes || Date.now() - lastQuotes.at >= QUOTE_MS) {
    try {
      const got = await stocks.fetchQuotes(symbols, doFetch, '1d', lastQuotes && lastQuotes.quotes);
      if (key !== k) return { locked: true };
      lastQuotes = { at: Date.now(), quotes: got.quotes, warning: got.warning };
    } catch (e) { if (key !== k) return { locked: true }; error = e.message; }
  }
  if (!lastDaily || Date.now() - lastDaily.at >= DAILY_MS) {
    try {
      const got = await stocks.fetchQuotes(symbols, doFetch, '1y', lastDaily && lastDaily.quotes);
      if (key !== k) return { locked: true };
      lastDaily = { at: Date.now(), quotes: got.quotes };
    } catch (e) { if (key !== k) return { locked: true }; }
  }
  // sectors hardly change: asked once per ticker while unlocked
  const missing = symbols.filter((s) => !(s in sectorsKnown));
  if (missing.length) {
    const got = await stocks.fetchSectors(missing, doFetch).catch(() => ({}));
    if (key !== k) return { locked: true };
    missing.forEach((s) => { sectorsKnown[s] = got[s] || null; });
  }
  return stocks.stocksView(held, lastQuotes && lastQuotes.quotes, lastDaily && lastDaily.quotes, error, lastQuotes && lastQuotes.warning, sectorsKnown);
}

// "tasks-finance:1:" + the link and (when they fit in a scannable code) his corrections, as base64url JSON
function pairPayload(accessUrl, kinds) {
  const enc = (o) => 'tasks-finance:1:' + Buffer.from(JSON.stringify(o), 'utf8').toString('base64url');
  const withKinds = enc({ u: accessUrl, k: kinds || {} });
  return withKinds.length <= 1600 ? withKinds : enc({ u: accessUrl, k: {} });
}
// the other way: a pairing text from his phone or another computer (renderer/js/finance.js finTakeCode) → { accessUrl, kinds } or null
function readPairPayload(text) {
  const t = String(text || '').trim();
  if (!t.startsWith('tasks-finance:1:') || t.length > 4096) return null;
  let o;
  try { o = JSON.parse(Buffer.from(t.slice('tasks-finance:1:'.length), 'base64url').toString('utf8')); } catch (e) { return null; }
  const x = o && checkSimplefinUrl(o.u);
  if (!x || !x.username || !x.password) return null;
  const kinds = {};
  const k = o.k && typeof o.k === 'object' ? o.k : {};
  Object.keys(k).slice(0, 2000).forEach((p) => { if (['fixed', 'variable', 'skip', 'income'].includes(k[p])) kinds[txt(p, 80)] = k[p]; });
  return { accessUrl: o.u, kinds };
}

/* ── his other computers: the link sealed under the passphrase key, for the :finance sync row ──
   Made once and kept in the vault, so the same copy goes up each time and the tab can tell it's already there. */
async function shareBox() {
  if (!vault.shared || !vault.shared.data) {
    vault.shared = Object.assign({ v: 1, kdf: 'scrypt', N: KDF.N, r: KDF.r, p: KDF.p, salt: salt.toString('base64') }, encrypt({ u: vault.accessUrl }, key, SHARE_AAD));
    await writeVault();
  }
  return vault.shared;
}
/* what came down from the sync row, before any scrypt runs on it: a made-up box could ask for gigabytes, and the
   vault made from it is written with KDF's numbers (writeVault), so the key derived here must be KDF's too */
function okShareBox(b) {
  return !!(b && b.v === 1 && b.kdf === 'scrypt' && b.N === KDF.N && b.r === KDF.r && b.p === KDF.p &&
    [b.salt, b.iv, b.tag, b.data].every((x) => typeof x === 'string' && x.length && x.length <= 4096));
}
/* the key the shared box is sealed under, which also seals the synced copy of the data (finance:sync): this
   vault's own key when the box was made or opened here (the same salt), or the one kept in the vault when he
   typed another device's passphrase (finance:adoptShare). null: this computer can't read the shared copy yet. */
function shareKey() {
  if (!key || !vault.shared) return null;
  if (vault.shareKey) return Buffer.from(vault.shareKey, 'base64');
  return vault.shared.salt === salt.toString('base64') ? key : null;
}
function wrongTry() {
  wrong++;
  if (wrong >= 3) waitUntil = Date.now() + Math.min(300, 2 ** (wrong - 3) * 5) * 1000;
  log('wrong passphrase (' + wrong + ')');
}

// a new vault around the link: after a setup token, or the link from his other computer
async function startVault(accessUrl, s, k, shared, kinds) {
  salt = s; key = k;
  vault = { accessUrl, cache: { fetchedAt: 0, accounts: [], errors: [] } };
  if (shared) vault.shared = shared;
  if (kinds && Object.keys(kinds).length) vault.kinds = kinds;
  await writeVault();
  await takeLockedEbt(); await keepEbt(); // an EBT balance he saved before Finance was connected
  watchPower(); stillHere();
  rememberForHello().catch(() => false);
  lookAtMail(true);
  try { await refresh(false); } catch (e) { return { ok: true, warning: e.message }; }
  await keepBills();
  return { ok: true };
}

// after either unlock: an old download refreshed, purchase emails looked at → a warning or undefined
async function afterUnlock() {
  let warning;
  await takeLockedEbt(); // before anything reads the vault's EBT settings
  if (Date.now() - ((vault.cache && vault.cache.fetchedAt) || 0) > STALE_MS) {
    try { await refresh(false); } catch (e) { warning = e.message; }
  }
  lookAtMail(false);
  await keepBills();
  await keepEbt();
  return warning;
}

/* ── the EBT wallet's settings, outside the vault (renderer/js/finance-ebt.js) ──
   His EBT balance, deposit day and monthly amount, sealed by Windows, so the grocery list and the Agent's
   grocery runs can use them while Finance is locked. He chose this (2026-11-06): the balance isn't
   something to keep from them. Nothing else from Finance goes in it. */
const EBT_FILE = 'finance-ebt.json';
const ebtFile = () => path.join(ctx.userData(), EBT_FILE);
let ebtWrites = Promise.resolve();
// rec: the cleaned settings, plus pending: true when saved while Finance was locked (Settings → EBT)
function writeEbtFile(rec) {
  ebtWrites = ebtWrites.then(async () => {
    const sealed = ctx.seal ? await ctx.seal(JSON.stringify(rec)) : JSON.stringify(rec);
    const tmp = ebtFile() + '.tmp';
    fs.writeFileSync(tmp, sealed, { mode: 0o600 });
    fs.renameSync(tmp, ebtFile());
  }).catch((err) => log('ebt: couldn’t keep it (' + txt(err.message, 80) + ')'));
  return ebtWrites;
}
function keepEbt() {
  if (!key) return ebtWrites;
  return writeEbtFile(ebtClean(vault.ebt));
}
async function readEbtFile() {
  try {
    const text = fs.readFileSync(ebtFile(), 'utf8');
    const rec = JSON.parse(ctx.unseal ? await ctx.unseal(text) : text);
    return rec && typeof rec === 'object' ? rec : {};
  } catch (e) { return {}; }
}
// locked or not → {balance, at, day, monthly} (any missing), {} when there's none
async function ebtNow() { return ebtClean(await readEbtFile()); }
// unlocking (or connecting): what he saved while Finance was locked replaces the vault's, then the file is
// written again without the mark
async function takeLockedEbt() {
  await ebtWrites;
  const rec = await readEbtFile();
  if (!key || !rec.pending) return;
  vault.ebt = ebtClean(rec); vault.ebtAt = Date.now();
  await writeVault();
  log('ebt: took the settings saved while locked');
}

/* ── bill reminders (renderer/js/finance-bills.js) ──
   Each unlock and refresh works the bills out again and keeps a small list outside the vault, sealed by
   Windows: names, due days and dates, the interest flag, and the last due date the bank shows paid. No amounts,
   no link. That's what lets the Human list get its "Pay …" to-dos while Finance is locked; whether one's paid is
   only learned again when he unlocks. */
const BILLS = 'finance-bills.json';
const REMIND_DAYS = 3; // the to-do arrives 3 days ahead; the phone reminds again on the day (renderer/js/bill-reminders.js)
const DAY_MS = 86400000;
const billsFile = () => path.join(ctx.userData(), BILLS);
async function readBills() {
  try {
    const text = fs.readFileSync(billsFile(), 'utf8');
    const b = JSON.parse(ctx.unseal ? await ctx.unseal(text) : text);
    return { bills: Array.isArray(b.bills) ? b.bills : [], odd: Array.isArray(b.odd) ? b.odd : [], reminded: b.reminded || {} };
  } catch (e) { return { bills: [], odd: [], reminded: {} }; }
}
async function writeBills(b) {
  const sealed = ctx.seal ? await ctx.seal(JSON.stringify(b)) : JSON.stringify(b);
  const tmp = billsFile() + '.tmp';
  fs.writeFileSync(tmp, sealed, { mode: 0o600 });
  fs.renameSync(tmp, billsFile());
}
// each read-change-write of the bills file waits for the one before, so no reminder is handed out twice
let billsTurn = Promise.resolve();
function billsInTurn(fn) {
  const p = billsTurn.then(fn);
  billsTurn = p.catch(() => {});
  return p;
}
function keepBills() { return billsInTurn(keepBillsNow); }
async function keepBillsNow() {
  if (!key) return;
  try {
    // worked out from the vault before the wait below, in case it locks meanwhile
    const list = billsLib.billsOf((vault.cache && vault.cache.accounts) || [], vault.kinds);
    // and charges worth a second look (renderer/js/finance-insights.js): the to-do's words only, no amount
    const accts = (vault.cache && vault.cache.accounts) || [];
    const odd = insights.oddCharges(accts, vault.kinds, Date.now(), 7)
      .map((o) => ({ id: o.id, title: insights.oddTitle(o) }));
    // a trial that turned paid, or a subscription that just started, with where to cancel it (only the name is in the link)
    const subs = insights.subscriptionCheck([].concat(...accts.map((a) => a.transactions || [])), vault.kinds, Date.now());
    (subs.trials || []).concat(subs.fresh || []).forEach((o) => {
      odd.push({ id: 'sub|' + o.key, title: insights.newSubTitle(o), link: insights.cancelPage(o.name).url });
    });
    const old = await readBills(), cutoff = Date.now() - 90 * DAY_MS;
    const reminded = {};
    Object.keys(old.reminded).forEach((id) => { if (old.reminded[id] > cutoff) reminded[id] = old.reminded[id]; });
    await writeBills({ bills: list.map((b) => ({ key: b.key, name: b.name, day: b.day, due: b.due, paidThrough: b.paidThrough, interest: b.interest })), odd, reminded });
    if (ctx.sendToRenderer) ctx.sendToRenderer('finance:updated', 'bills');
  } catch (e) { log('bills: couldn’t work them out (' + txt(e.message, 80) + ')'); }
}
/* for the Human list, locked or not: the bills due within 3 days (or overdue) not handed out before, and the
   ones the bank shows paid, whose to-dos get checked off. Handing one out counts as reminding him. */
function billsNow() { return billsInTurn(billsNowInTurn); }
async function billsNowInTurn() {
  const b = await readBills();
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const due = [], paid = [];
  b.bills.forEach((x) => {
    if (x.paidThrough) paid.push({ prefix: 'Pay ' + x.name, through: x.paidThrough });
    let d = new Date(x.due + 'T00:00:00');
    // long past and he hasn't unlocked since to say it's paid: next month's is coming either way
    while (d.getTime() < today.getTime() - 10 * DAY_MS) d = billsLib.billMonthAfter(d, x.day);
    if (d.getTime() - today.getTime() > REMIND_DAYS * DAY_MS) return;
    const id = x.key + '|' + billsLib.billYmd(d);
    if (b.reminded[id]) return;
    b.reminded[id] = Date.now();
    due.push({ title: billsLib.billTitle(x), prefix: 'Pay ' + x.name, due: billsLib.billYmd(d) });
  });
  b.odd.forEach((o) => {
    if (b.reminded['odd|' + o.id]) return;
    b.reminded['odd|' + o.id] = Date.now();
    due.push({ title: o.title, prefix: o.title, due: billsLib.billYmd(today), kind: 'charge', link: o.link || null });
  });
  if (due.length) { await writeBills(b); log('bills: ' + due.length + ' reminder(s) or charge check(s) to the Human list'); }
  return { due, paid };
}

/* ── the local model (agent/local-lane.js my_finances): his own model reading it, as plain text ── */
const money = (n) => (n < 0 ? '-$' : '$') + Math.abs(Number(n) || 0).toFixed(2);
const day = (sec) => (sec ? new Date(sec * 1000).toISOString().slice(0, 10) : 'pending');
const isUnlocked = () => !!key;
/* args: {what: 'overview' | 'transactions' | 'statement', query?, from?, to? (YYYY-MM-DD)} → text for the model.
   Read-only; nothing in it is saved anywhere else. */
function forAgent(args) {
  if (!key) return 'Finance is locked on his computer. Tell him to unlock the Finance tab there (Windows Hello or his passphrase), then reply to this task.';
  stillHere();
  const a = args || {};
  const accounts = (vault.cache && vault.cache.accounts) || [];
  if (!accounts.length) return 'Finance has no accounts downloaded yet.';
  const costs = require('../renderer/js/finance-costs'), stmt = require('../renderer/js/finance-statements');
  const what = ['transactions', 'statement'].includes(a.what) ? a.what : 'overview';
  log('The local model read ' + what); // what, never amounts
  if (what === 'transactions') {
    const q = String(a.query || '').trim().toLowerCase();
    const from = /^\d{4}-\d{2}-\d{2}$/.test(a.from || '') ? new Date(a.from + 'T00:00:00').getTime() / 1000 : 0;
    const to = /^\d{4}-\d{2}-\d{2}$/.test(a.to || '') ? new Date(a.to + 'T23:59:59').getTime() / 1000 : Infinity;
    const rows = [];
    accounts.forEach((acct) => (acct.transactions || []).forEach((t) => {
      const when = t.posted || Date.now() / 1000;
      if (when < from || when > to) return;
      if (q && ![t.description, t.bank, t.memo].join(' ').toLowerCase().includes(q)) return;
      rows.push({ t, acct });
    }));
    rows.sort((x, y) => (y.t.posted || Infinity) - (x.t.posted || Infinity));
    const out = rows.filter((r) => r.t.amount < 0).reduce((s, r) => s - r.t.amount, 0), inn = rows.filter((r) => r.t.amount > 0).reduce((s, r) => s + r.t.amount, 0);
    return rows.length + ' transaction(s)' + (q ? ' matching "' + q + '"' : '') + ': ' + money(out) + ' out, ' + money(inn) + ' in.\n' +
      rows.slice(0, 80).map((r) => day(r.t.posted) + '  ' + money(r.t.amount) + '  ' + r.t.description + (r.t.bank ? ' [' + r.t.bank + ']' : '') + '  (' + r.acct.name + ')').join('\n') +
      (rows.length > 80 ? '\n…and ' + (rows.length - 80) + ' more (narrow it with query or dates).' : '');
  }
  if (what === 'statement') {
    const s = stmt.incomeStatement(accounts, vault.kinds);
    const line = (name, vals) => name + ': ' + vals.map(money).join(' | ');
    return 'Income statement, columns: ' + s.cols.map((c) => c.label + (c.partial ? ' (so far)' : '')).join(' | ') + '\n' +
      [line('Income', s.incomeTotal), line('Variable costs', s.variableTotal), line('Fixed costs', s.fixedTotal),
        line('Net income', s.net)].join('\n') +
      '\nBiggest variable costs: ' + s.variable.slice(0, 6).map((r) => r.name + ' ' + r.vals.map(money).join('/')).join('; ') +
      '\nFixed costs: ' + s.fixed.map((r) => r.name + ' ' + r.vals.map(money).join('/')).join('; ');
  }
  const c = costs.costsOf([].concat(...accounts.map((x) => x.transactions || [])), vault.kinds);
  const net = accounts.reduce((sum, x) => sum + x.balance, 0);
  const held = stocks.holdingsOf(accounts);
  const b = stmt.balanceSheet(accounts);
  return 'Accounts:\n' + accounts.map((x) => '- ' + (x.org ? x.org + ' ' : '') + x.name + ': ' + money(x.balance)).join('\n') +
    '\nNet (all accounts, cards and loans negative): ' + money(net) +
    '\nWorking capital (cash minus cards and other short-term debt; not long-term loans or investments): ' + money(b.workingCapital[0]) +
    '\nMonthly bills (fixed costs), about ' + money(c.fixedTotal) + ' a month: ' + c.fixed.map((f) => f.name + ' ' + money(f.monthly)).join('; ') +
    '\nEverything else bought (variable), by month: ' + c.months.map((m) => m.label + (m.partial ? ' so far' : '') + ' ' + money(m.total)).join('; ') +
    (held.length ? '\nStocks (brokerage values): ' + held.map((h) => (h.symbol || h.name) + ' ' + h.shares + ' sh ' + money(h.value)).join('; ') : '') +
    '\nLast downloaded from the bank: ' + new Date((vault.cache && vault.cache.fetchedAt) || 0).toLocaleString();
}

/* ── what the tab calls ── */
function status() {
  return { setUp: isSetUp(), unlocked: !!key, fetchedAt: vault && vault.cache ? vault.cache.fetchedAt || 0 : 0,
    waitSeconds: Math.max(0, Math.ceil((waitUntil - Date.now()) / 1000)), minPassphrase: MIN_PASSPHRASE, hello: helloReady() };
}
const handlers = {
  'finance:status': () => status(),
  'finance:setup': async (_e, token, passphrase) => {
    if (isSetUp()) return { ok: false, error: 'Finance is already connected. Forget it first to connect again.' };
    if (String(passphrase || '').length < MIN_PASSPHRASE) return { ok: false, error: 'Use a passphrase of at least ' + MIN_PASSPHRASE + ' characters.' };
    let accessUrl;
    try { accessUrl = await claim(token); } catch (e) { return { ok: false, error: e.message }; }
    const s = crypto.randomBytes(16);
    const k = await deriveKey(passphrase, s);
    log('connected');
    return startVault(accessUrl, s, k);
  },
  // the sealed link for the :finance sync row (renderer/js/finance.js finShareUp), while unlocked
  'finance:shareBox': async () => {
    if (!key) return { ok: false, error: 'locked' };
    return { ok: true, box: await shareBox() };
  },
  // connecting with the link his other computer shared: the same passphrase opens it, and stays this one's
  'finance:setupShared': async (_e, box, passphrase) => {
    if (isSetUp()) return { ok: false, error: 'Finance is already connected. Forget it first to connect again.' };
    if (Date.now() < waitUntil) return { ok: false, error: 'Too many wrong tries. Wait ' + status().waitSeconds + ' seconds.' };
    if (!okShareBox(box)) return { ok: false, error: 'The connection your other computer shared can’t be read. Connect with a setup token instead.' };
    const s = Buffer.from(box.salt, 'base64');
    const k = await deriveKey(passphrase, s, box);
    let inside;
    try { inside = decrypt(box, k, SHARE_AAD); }
    catch (e) { k.fill(0); wrongTry(); return { ok: false, error: 'Wrong passphrase. Use the Finance passphrase from your other computer.' }; }
    const x = inside && checkSimplefinUrl(inside.u);
    if (!x || !x.username || !x.password) { k.fill(0); return { ok: false, error: 'The shared connection isn’t a SimpleFIN link. Connect with a setup token instead.' }; }
    wrong = 0; waitUntil = 0;
    log('connected with the link from another computer');
    const clean = { v: 1, kdf: 'scrypt', N: box.N, r: box.r, p: box.p, salt: box.salt, iv: box.iv, tag: box.tag, data: box.data }; // nothing else the row carried
    return startVault(inside.u, s, k, clean);
  },
  /* Finance the same on every device (renderer/js/finance-sync.js). rowBox: the shared link's box in the :finance
     row; remote: the sealed copy of the data next to it, or null. What's there is merged into the vault, and a new
     sealed copy comes back when the row is missing something this computer has. needKey: the row is locked with a
     passphrase this computer was never given (finance:adoptShare). */
  'finance:sync': async (_e, rowBox, remote) => {
    if (!key) return { ok: false, error: 'locked' };
    const held = okShareBox(rowBox) && finSync.sameBox(rowBox, vault.shared) ? shareKey() : null;
    if (!held) return { ok: false, needKey: true };
    const k = key, sk = Buffer.from(held); // a copy: locking wipes the vault key, which this may be
    try {
      const theirs = remote ? await finSync.read(sk, remote) : null;
      if (key !== k) return { ok: false, error: 'locked' }; // it locked meanwhile: nothing is taken
      const r = finSync.step(vault, theirs, Date.now());
      if (r.changed) {
        await writeVault();
        await keepBills(); await keepEbt();
        if (ctx.sendToRenderer) ctx.sendToRenderer('finance:updated', 'ebt');
        log('took in changes from another device');
      }
      return { ok: true, changed: r.changed, box: r.push ? await finSync.seal(sk, r.state) : null };
    } catch (e) { return { ok: false, error: txt(e.message, 200) }; }
    finally { sk.fill(0); }
  },
  // the passphrase of the device that made the row's box, typed here once: its key is kept in this vault, and
  // this computer shares under that box from now on (its own SimpleFIN link stays as it is)
  'finance:adoptShare': async (_e, box, passphrase) => {
    if (!key) return { ok: false, error: 'locked' };
    if (Date.now() < waitUntil) return { ok: false, error: 'Too many wrong tries. Wait ' + status().waitSeconds + ' seconds.' };
    if (!okShareBox(box)) return { ok: false, error: 'The shared Finance copy can’t be read.' };
    stillHere();
    const k = key;
    const sk = await deriveKey(passphrase, Buffer.from(box.salt, 'base64'), box);
    let inside;
    try { inside = decrypt(box, sk, SHARE_AAD); }
    catch (e) { sk.fill(0); wrongTry(); return { ok: false, error: 'Wrong passphrase. Use the Finance passphrase from your other device.' }; }
    if (!inside || !checkSimplefinUrl(inside.u)) { sk.fill(0); return { ok: false, error: 'The shared Finance copy can’t be read.' }; }
    wrong = 0; waitUntil = 0;
    if (key !== k) { sk.fill(0); return { ok: false, error: 'locked' }; }
    vault.shared = box; vault.shareKey = sk.toString('base64');
    sk.fill(0);
    await writeVault();
    log('took the shared passphrase from another device');
    return { ok: true };
  },
  /* Finance the same on every device (renderer/js/finance-sync.js). rowBox: the shared link's box in the :finance
     row; remote: the sealed copy of the data next to it, or null. What's there is merged into the vault, and a new
     sealed copy comes back when the row is missing something this computer has. needKey: the row is locked with a
     passphrase this computer was never given (finance:adoptShare). */
  'finance:sync': async (_e, rowBox, remote) => {
    if (!key) return { ok: false, error: 'locked' };
    const held = okShareBox(rowBox) && finSync.sameBox(rowBox, vault.shared) ? shareKey() : null;
    if (!held) return { ok: false, needKey: true };
    const k = key, sk = Buffer.from(held); // a copy: locking wipes the vault key, which this may be
    try {
      const theirs = remote ? await finSync.read(sk, remote) : null;
      if (key !== k) return { ok: false, error: 'locked' }; // it locked meanwhile: nothing is taken
      const r = finSync.step(vault, theirs, Date.now());
      if (r.changed) {
        await writeVault();
        await keepBills(); await keepEbt();
        if (ctx.sendToRenderer) ctx.sendToRenderer('finance:updated', 'ebt');
        log('took in changes from another device');
      }
      return { ok: true, changed: r.changed, box: r.push ? await finSync.seal(sk, r.state) : null };
    } catch (e) { return { ok: false, error: txt(e.message, 200) }; }
    finally { sk.fill(0); }
  },
  // the passphrase of the device that made the row's box, typed here once: its key is kept in this vault, and
  // this computer shares under that box from now on (its own SimpleFIN link stays as it is)
  'finance:adoptShare': async (_e, box, passphrase) => {
    if (!key) return { ok: false, error: 'locked' };
    if (Date.now() < waitUntil) return { ok: false, error: 'Too many wrong tries. Wait ' + status().waitSeconds + ' seconds.' };
    if (!okShareBox(box)) return { ok: false, error: 'The shared Finance copy can’t be read.' };
    stillHere();
    const k = key;
    const sk = await deriveKey(passphrase, Buffer.from(box.salt, 'base64'), box);
    let inside;
    try { inside = decrypt(box, sk, SHARE_AAD); }
    catch (e) { sk.fill(0); wrongTry(); return { ok: false, error: 'Wrong passphrase. Use the Finance passphrase from your other device.' }; }
    if (!inside || !checkSimplefinUrl(inside.u)) { sk.fill(0); return { ok: false, error: 'The shared Finance copy can’t be read.' }; }
    wrong = 0; waitUntil = 0;
    if (key !== k) { sk.fill(0); return { ok: false, error: 'locked' }; }
    vault.shared = box; vault.shareKey = sk.toString('base64');
    sk.fill(0);
    await writeVault();
    log('took the shared passphrase from another device');
    return { ok: true };
  },
  'finance:unlock': async (_e, passphrase) => {
    if (key) { stillHere(); return { ok: true }; }
    if (Date.now() < waitUntil) return { ok: false, error: 'Too many wrong tries. Wait ' + status().waitSeconds + ' seconds.' };
    let v;
    try { v = await readVaultFile(); } catch (e) { return { ok: false, error: e.message }; }
    if (!v) return { ok: false, error: 'Finance isn’t connected.' };
    try { await unlockWith(passphrase, v); }
    catch (e) {
      wrongTry();
      return { ok: false, error: 'Wrong passphrase.' };
    }
    wrong = 0; waitUntil = 0;
    log('unlocked');
    await rememberForHello().catch(() => false);
    return { ok: true, warning: await afterUnlock() };
  },
  // Windows' own prompt (PIN, fingerprint or face), then the key kept for it
  'finance:helloUnlock': async () => {
    if (key) { stillHere(); return { ok: true }; }
    if (!helloReady()) return { ok: false, error: 'Unlock with your passphrase once, then Windows Hello can open Finance.' };
    const result = await helloApi().verify('Unlock Finance', ctx.windowHandle ? ctx.windowHandle() : null);
    if (result !== 'Verified') { log('Windows Hello: ' + (result || 'not asked')); return { ok: false, cancelled: result === 'Canceled', error: hello.why(result) }; }
    if (key) { stillHere(); return { ok: true }; }
    let v, k;
    try {
      v = await readVaultFile();
      const raw = await ctx.unseal(JSON.parse(fs.readFileSync(helloFile(), 'utf8')).key);
      if (!raw || raw.startsWith('enc:')) throw new Error('sealed');
      if (key) { stillHere(); return { ok: true }; } // unlocked another way while Windows opened it
      k = Buffer.from(raw, 'base64');
      vault = decrypt(v, k); key = k; salt = Buffer.from(v.salt, 'base64');
    } catch (e) {
      forgetHello(); // stale (the vault was made again) or unreadable: back to the passphrase, which sets it up again
      return { ok: false, error: 'Windows Hello can’t open Finance any more. Use your passphrase once and it will work again.' };
    }
    watchPower(); stillHere();
    log('unlocked with Windows Hello');
    return { ok: true, warning: await afterUnlock() };
  },
  // on: kept for Hello now (he's unlocked); off: the sealed copy is deleted
  'finance:setHello': async (_e, on) => {
    if (!key) return { ok: false, error: 'locked' };
    stillHere();
    vault.hello = !!on; await writeVault();
    if (on) { if (!(await rememberForHello())) return { ok: false, error: 'Windows Hello isn’t set up on this computer (Settings → Accounts → Sign-in options).', hello: false }; }
    else forgetHello();
    return { ok: true, hello: helloReady() };
  },
  'finance:lock': () => { lock('asked'); return true; },
  // the Human list asks hourly, locked or not (renderer/js/bill-reminders.js)
  'finance:bills': () => billsNow(),
  // the tab is (or stops being) on screen: no screenshots, screen sharing or screen-reading AI of it
  'finance:screen': (_e, on) => { if (ctx.protectWindow) ctx.protectWindow(!!on); return true; },
  'finance:data': () => {
    if (!key) return { locked: true };
    stillHere();
    const c = vault.cache || {};
    const m = vault.mail || {};
    return { locked: false, fetchedAt: c.fetchedAt || 0, accounts: c.accounts || [], errors: c.errors || [], kinds: vault.kinds || {}, ebt: vault.ebt || {}, hello: helloReady(),
      receipts: vault.receipts || [], mail: { last: m.last || 0, error: m.error || null, off: !!m.off, busy: mailBusy } };
  },
  // his correction for a payee on the cost charts: fixed, variable, not spending ('skip'), or back to the guess (null);
  // for money in, the key is 'in:' + payee and the kind 'income' or 'skip' (finance-statements.js)
  'finance:setKind': async (_e, payee, kind) => {
    if (!key) return { ok: false, error: 'locked' };
    stillHere();
    const k = txt(payee, 80).trim();
    if (!k || (kind != null && !['fixed', 'variable', 'skip', 'income'].includes(kind))) return { ok: false, error: 'bad kind' };
    const kinds = Object.assign({}, vault.kinds);
    if (kind == null) delete kinds[k]; else kinds[k] = kind;
    if (Object.keys(kinds).length > 2000) return { ok: false, error: 'too many' };
    vault.kinds = kinds;
    vault.kindsAt = Object.assign({}, vault.kindsAt, { [k]: Date.now() }); // when, so his other devices take the later change (finance-sync.js)
    await writeVault();
    await keepBills();
    return { ok: true, kinds };
  },
  // the EBT wallet (renderer/js/finance-ebt.js): his balance, deposit day and monthly amount, kept in the vault
  'finance:setEbt': async (_e, ebt) => {
    // locked (Settings → EBT): into the sealed copy only, marked so the next unlock moves it into the vault
    if (!key) {
      const e = ebtClean(ebt);
      await writeEbtFile(Object.assign({}, e, { pending: true }));
      if (ctx.sendToRenderer) ctx.sendToRenderer('finance:updated', 'ebt');
      return { ok: true, ebt: e, locked: true };
    }
    stillHere();
    vault.ebt = ebtClean(ebt); vault.ebtAt = Date.now();
    await writeVault();
    await keepEbt();
    if (ctx.sendToRenderer) ctx.sendToRenderer('finance:updated', 'ebt');
    return { ok: true, ebt: vault.ebt };
  },
  // the grocery list, locked or not: the sealed copy above
  'finance:ebtNow': () => ebtNow(),
  // a receipt photo he picked → the SNAP balance printed on it. Lupa reads it when it's set up, else his cloud AIs
  // (main/overlay.js readPicture). Only the picture and the question go; nothing from the vault
  'finance:ebtReceipt': async (_e, pic) => {
    const mime = pic && /^image\/(jpeg|png|webp)$/.test(pic.mime) ? pic.mime : null;
    const b64 = pic && typeof pic.b64 === 'string' && /^[A-Za-z0-9+/=]+$/.test(pic.b64) ? pic.b64 : null;
    if (!mime || !b64 || b64.length > 8 * 1024 * 1024) return { ok: false, error: 'That picture can’t be read.' };
    if (!ctx.readPicture) return { ok: false, error: 'Reading pictures isn’t available here.' };
    let r;
    try { r = await ctx.readPicture(EBT_RECEIPT_ASK, { mime, b64 }); } catch (err) { r = { why: err.message }; }
    if (!r || !r.text) return { ok: false, error: (r && r.why) || 'No AI could read it.' };
    const found = ebtReceiptAnswer(r.text);
    log('ebt receipt: ' + (found ? 'balance read' : 'no balance found') + ' by ' + r.via);
    return found ? { ok: true, balance: found.balance, at: found.at, via: r.via } : { ok: false, error: 'No EBT balance on that receipt that ' + r.via + ' could read.' };
  },
  // Settings → EBT switched off: grocery runs get no balance (agent/runner.js reads config.ebtOff)
  'finance:setEbtOn': async (_e, on) => {
    if (!ctx.readConfig || !ctx.writeConfig) return { ok: false };
    const cfg = ctx.readConfig();
    if (!on === !!cfg.ebtOff) return { ok: true };
    if (on) delete cfg.ebtOff; else cfg.ebtOff = true;
    await ctx.writeConfig(cfg);
    return { ok: true };
  },
  // the tab's minute-by-minute check doesn't count as using it (it still locks after 10 idle minutes)
  'finance:stocks': async (_e, force) => {
    if (!key) return { locked: true };
    if (force) stillHere();
    try { return await stocksNow(!!force); } catch (e) { return { error: e.message, rows: [] }; }
  },
  /* pairing the phone (mobile/finance-phone.js): a QR code with the SimpleFIN link and his fixed/variable
     corrections, shown on this screen only when he asks. It goes straight to the phone's camera, never
     over the internet. Anyone who scans it can read the accounts, so the tab hides it after 2 minutes. */
  'finance:pairCode': async () => {
    if (!key) return { ok: false, error: 'locked' };
    stillHere();
    const text = pairPayload(vault.accessUrl, vault.kinds);
    const svg = await require('qrcode').toString(text, { type: 'svg', errorCorrectionLevel: 'L', margin: 2 });
    log('showed the phone pairing code');
    return { ok: true, svg };
  },
  /* "add another device" (renderer/js/finance.js finShareFold): the same text, sealed in the page under a 12-character
     pairing code (renderer/js/pair.js) that lasts 10 minutes and works once, so a phone or computer can type or scan it */
  'finance:sharePayload': async () => {
    if (!key) return { ok: false, error: 'locked' };
    stillHere();
    log('made a code for another device');
    return { ok: true, text: pairPayload(vault.accessUrl, vault.kinds) };
  },
  // joining with a code from his phone or another computer: the link and his corrections, under a new passphrase here
  'finance:setupFromPair': async (_e, text, passphrase) => {
    if (isSetUp()) return { ok: false, error: 'Finance is already connected. Forget it first to connect again.' };
    if (String(passphrase || '').length < MIN_PASSPHRASE) return { ok: false, error: 'Use a passphrase of at least ' + MIN_PASSPHRASE + ' characters.' };
    const p = readPairPayload(text);
    if (!p) return { ok: false, error: 'That code didn’t carry a Finance connection. Make a new one on your other device.' };
    const s = crypto.randomBytes(16);
    const k = await deriveKey(passphrase, s);
    log('connected with a code from another device');
    return startVault(p.accessUrl, s, k, null, p.kinds);
  },
  'finance:refresh': async () => {
    if (!key) return { ok: false, error: 'locked' };
    stillHere();
    lookAtMail(true);
    try { const r = await refresh(true); if (r.ok) await keepBills(); return r; } catch (e) { return { ok: false, error: e.message }; }
  },
  // deletes the local file only; the connection itself is turned off on bridge.simplefin.org
  'finance:forget': async () => {
    lock('forgotten');
    // a write still on its way would bring the files back after they're deleted
    await vaultWrites; await billsTurn; await ebtWrites;
    try { fs.unlinkSync(file()); } catch (e) {}
    forgetHello();
    try { fs.unlinkSync(billsFile()); } catch (e) {}
    try { fs.unlinkSync(ebtFile()); } catch (e) {}
    log('forgotten');
    return { ok: true };
  },
};

module.exports = { init, handlers, lock, forAgent, ebtNow, isUnlocked, claimUrlFromToken, checkSimplefinUrl, cleanAccounts, mergeAccounts, pairPayload, readPairPayload, MIN_PASSPHRASE, _kdf: KDF };

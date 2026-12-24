/* Triggers (agent/triggers.js): the window asks every few minutes; this looks, on the computer that runs
   the Agent, for what the armed tasks wait for, and hands back the ones that fired. The window then
   queues each with t.triggered, and the run starts like a repeat's scheduled round.
   - mail: Gmail's historyId first (unchanged = nothing to do, no model); new mail sharing words with a
     trigger goes to his AIs (in his order) in ONE tool-less call (like the dates check), which says which really match.
   - calendar: no model; an event with the trigger's words, once its "hours before" window opens.
   - page: the page is fetched every 6 hours (public hosts only, 1 MB, 20 s) and the AI, tool-less, says
     whether the condition shows on it. It fires once, then not again until the page stops saying so.
   - date: no model; a check-back day that has come, or an email trigger's `by` day with no email yet.
   - price: the product page every 6 hours too; its price is read off what the page states (agent/price-watch.js),
     and only a page that states none goes to the AI as text. It fires on a drop (or at his price), kept in
     config.triggers.prices with the price's history.
   What fired is remembered in config.triggers so an email or an event starts a task once. */
const triggers = require('../agent/triggers');
const priceWatch = require('../agent/price-watch');
const calendars = require('../agent/calendars');
const mailEvents = require('../agent/mail-events');
const usage = require('../agent/usage-limit');
const gmailDates = require('./gmail-dates');
const fs = require('fs');

const MAIL_QUERY = 'newer_than:3d -category:promotions -category:social -category:forums -in:chats -in:sent -in:drafts';
const MAIL_MAX = 15;
const PAGE_BYTES = 1024 * 1024;

let ctx = null; // { readConfig, writeConfig, agentLog, dataFile }
// the tasks file's text: it is encrypted on disk (main/tasks-file.js), so main.js hands the reader in
const readTasks = () => (ctx.readTasks ? ctx.readTasks() : readTasks());
function init(c) { ctx = c; }
const readConfig = () => ctx.readConfig();
const agentLog = (m) => ctx.agentLog(m);
const handlers = {};
const handle = (ch, fn) => { handlers[ch] = fn; };
let running = false;

const state = () => Object.assign({ mail: { seen: [] }, fired: {}, pageAt: {}, pageYes: {}, prices: {} }, readConfig().triggers);
function saveState(s) {
  const cfg = readConfig();
  // only tasks that still exist keep their memory
  cfg.triggers = { mail: { historyId: s.mail.historyId, seen: (s.mail.seen || []).slice(-500) }, fired: s.fired, pageAt: s.pageAt, pageYes: s.pageYes, prices: s.prices || {}, last: Date.now() };
  ctx.writeConfig(cfg);
}
function allTasks() {
  let data; try { data = JSON.parse(readTasks()); } catch (e) { return null; }
  return Array.isArray(data.tasks) ? data.tasks : [];
}
const armedTasks = () => (allTasks() || []).filter(triggers.armed);
const header = (m, name) => ((m.payload && m.payload.headers) || []).find((h) => h.name.toLowerCase() === name)?.value || '';

async function checkMail(tasks, s) {
  if (!tasks.some((t) => t.trigger.kind === 'mail') || !gmailDates.mailAllowed()) return [];
  const profile = await gmailDates.gmail('profile');
  if (s.mail.historyId && String(profile.historyId) === String(s.mail.historyId)) return [];
  const list = await gmailDates.gmail('messages?maxResults=' + MAIL_MAX + '&q=' + encodeURIComponent(MAIL_QUERY));
  const seen = new Set(s.mail.seen || []);
  const fresh = ((list && list.messages) || []).filter((m) => !seen.has(m.id));
  const mails = [];
  for (const { id } of fresh) {
    const m = await gmailDates.gmail('messages/' + id + '?format=full');
    mails.push({ id, threadId: m.threadId, subject: header(m, 'subject'), from: header(m, 'from').replace(/\s*<[^>]+>/, '').replace(/"/g, ''),
      text: mailEvents.bodyText(m).slice(0, 900), date: Number(m.internalDate) || Date.now() });
  }
  const pairs = triggers.mailCandidates(tasks, mails);
  let fired = [];
  if (pairs.length) {
    if (Date.now() < usage.blockedUntil()) return []; // out of usage: nothing is marked seen, so it's asked next time
    const raw = await gmailDates.aiJson([{ role: 'system', content: triggers.mailPrompt() }, { role: 'user', content: triggers.mailInput(pairs) }], triggers.MAIL_SCHEMA);
    let out; try { out = JSON.parse(raw); } catch (e) { throw new Error('the answer wasn’t JSON'); }
    fired = triggers.cleanMail(out, pairs);
    agentLog('triggers: ' + pairs.length + ' email(s) looked like a trigger, ' + fired.length + ' matched');
  }
  s.mail.historyId = String(profile.historyId);
  s.mail.seen = [...(s.mail.seen || []), ...fresh.map((m) => m.id)];
  return fired;
}
async function checkCalendar(tasks, s) {
  const span = triggers.calendarSpanMs(tasks);
  if (!span || !(readConfig().calAccounts || []).length) return [];
  const from = new Date(Date.now() - 2 * 3600 * 1000), to = new Date(Date.now() + span);
  const events = (await calendars.upcoming(from, to)).filter((e) => !(e.invite && e.invite.answer === 'declined'));
  return triggers.calendarHits(tasks, events, { fired: s.fired });
}
// redirects are followed one at a time, each hop checked: a public address may answer with a redirect to this
// computer or the network (the agent browser's port, the hub, a router), and that hop must not be fetched
async function fetchHtml(url) {
  let at = triggers.safeUrl(url), res = null;
  if (!at) throw new Error('not a public web address');
  for (let hop = 0; hop < 5; hop++) {
    res = await fetch(at, { redirect: 'manual', signal: AbortSignal.timeout(20000),
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36', Accept: 'text/html,*/*' } });
    if (![301, 302, 303, 307, 308].includes(res.status)) break;
    const next = (() => { try { return triggers.safeUrl(new URL(res.headers.get('location') || '', at).href); } catch (e) { return null; } })();
    try { await res.body?.cancel(); } catch (e) {}
    if (!next) throw new Error('redirected somewhere private');
    at = next; res = null;
  }
  if (!res) throw new Error('too many redirects');
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const reader = res.body.getReader(); const chunks = []; let n = 0;
  for (;;) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); n += value.length; if (n > PAGE_BYTES) { reader.cancel().catch(() => {}); break; } }
  return Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8');
}
const fetchPage = async (url) => triggers.stripHtml(await fetchHtml(url));
async function checkPages(tasks, s) {
  const out = [];
  for (const t of tasks) {
    if (t.trigger.kind !== 'page' || !triggers.pageDue(t, s.pageAt)) continue;
    if (Date.now() < usage.blockedUntil()) break;
    s.pageAt[t.id] = Date.now();
    try {
      const text = await fetchPage(t.trigger.url);
      const raw = await gmailDates.aiJson([{ role: 'system', content: triggers.pagePrompt() }, { role: 'user', content: triggers.pageInput(triggers.clean(t.trigger), text) }], triggers.PAGE_SCHEMA, { notMail: true });
      let a; try { a = JSON.parse(raw); } catch (e) { throw new Error('the answer wasn’t JSON'); }
      const hit = triggers.cleanPage(a, t);
      agentLog('triggers: ' + t.trigger.url.slice(0, 60) + ' → ' + (hit ? 'yes' : 'no') + (a && a.evidence ? ' (' + String(a.evidence).slice(0, 80) + ')' : ''));
      // it stays true for days (a sale): the task runs once, and again only after the page stopped saying so
      if (hit && !s.pageYes[t.id]) { s.pageYes[t.id] = true; out.push(hit); }
      else if (!hit) delete s.pageYes[t.id];
    } catch (e) { agentLog('triggers: ' + t.trigger.url.slice(0, 60) + ' failed: ' + e.message); }
  }
  return out;
}

/* price watches: the price off the page (or, when the page states none, from the AI reading its text), then
   whether that is a drop worth starting the task for (agent/price-watch.js step) */
async function checkPrices(tasks, s) {
  const out = [];
  s.prices = s.prices || {};
  for (const t of tasks) {
    if (t.trigger.kind !== 'price' || !triggers.pageDue(t, s.pageAt)) continue;
    const tr = triggers.clean(t.trigger);
    s.pageAt[t.id] = Date.now();
    try {
      const html = await fetchHtml(tr.url);
      let got = priceWatch.readPrice(html, tr.url);
      if (got && got.blocked) { agentLog('price watch: ' + tr.url.slice(0, 60) + ' showed a bot check; trying again later'); continue; }
      if (!got) {
        if (Date.now() < usage.blockedUntil()) continue;
        const raw = await gmailDates.aiJson([{ role: 'system', content: priceWatch.pricePrompt() }, { role: 'user', content: priceWatch.priceInput(tr, triggers.stripHtml(html)) }], priceWatch.PRICE_SCHEMA, { notMail: true });
        let a; try { a = JSON.parse(raw); } catch (e) { throw new Error('the answer wasn’t JSON'); }
        got = priceWatch.cleanAnswer(a);
      }
      if (!got) { agentLog('price watch: no price on ' + tr.url.slice(0, 60)); continue; }
      const r = priceWatch.step(tr, s.prices[t.id], got.price);
      s.prices[t.id] = Object.assign(r.watch, { currency: got.currency || r.watch.currency || null });
      agentLog('price watch: ' + tr.url.slice(0, 60) + ' ' + priceWatch.money(got.price, got.currency) + (r.hit ? ' (a drop)' : ''));
      if (r.hit) out.push({ id: t.id, kind: 'price', key: 'price:' + Date.now(), what: priceWatch.hitText(tr, r.hit, got.currency), link: tr.url });
    } catch (e) { agentLog('price watch: ' + tr.url.slice(0, 60) + ' failed: ' + e.message); }
  }
  return out;
}
// what the task panel shows under a price watch: now, the lowest, and where it started
const priceSummary = (s, tasks) => Object.fromEntries(tasks.filter((t) => t.trigger.kind === 'price' && s.prices && s.prices[t.id])
  .map((t) => { const w = s.prices[t.id]; return [t.id, { now: w.last, low: w.low, first: w.first, at: w.at, currency: w.currency || null }]; }));

handle('triggers:tick', async () => {
  if ((readConfig().agentRunner || {}).enabled === false) return { skipped: 'runner off' };
  if (running) return { skipped: 'busy' };
  const tasks = armedTasks();
  if (!tasks.length) return { fired: [] };
  running = true;
  const s = state();
  const fired = [], errors = [];
  try {
    const checkDates = async (ts, st) => triggers.dateHits(ts, { fired: st.fired });
    for (const [name, fn] of [['mail', checkMail], ['calendar', checkCalendar], ['page', checkPages], ['price', checkPrices], ['date', checkDates]]) {
      try { fired.push(...await fn(tasks, s)); } catch (e) { errors.push(name + ': ' + e.message.slice(0, 120)); agentLog('triggers: ' + name + ' check failed: ' + e.message); }
    }
    for (const f of fired) (s.fired[f.id] = (s.fired[f.id] || []).concat([f.key]).slice(-50));
    const ids = new Set(tasks.map((t) => t.id));
    for (const k of Object.keys(s.fired)) if (!ids.has(k)) delete s.fired[k];
    for (const k of Object.keys(s.pageAt)) if (!ids.has(k)) { delete s.pageAt[k]; delete s.pageYes[k]; }
    // a watch's price history stays while its task watches a price, also while that task runs after a drop
    const all = allTasks();
    if (all) for (const k of Object.keys(s.prices || {})) { const t = all.find((x) => x.id === k); if (!t || t.done || (triggers.clean(t.trigger) || {}).kind !== 'price') delete s.prices[k]; }
    saveState(s);
    if (fired.length) agentLog('triggers: ' + fired.length + ' task(s) set off: ' + fired.map((f) => f.what.slice(0, 60)).join(' | '));
    return { fired, errors, checked: Date.now(), watching: tasks.length, prices: priceSummary(s, tasks) };
  } finally { running = false; }
});

module.exports = { init, handlers };

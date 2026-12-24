/* Dates from Gmail (agent/mail-events.js).
   The renderer asks every 15 minutes; an unchanged mailbox costs one tiny Gmail call and no model.
   New mail that mentions a date goes to his AIs, in his order (Settings → AI connections), in one short
   call with no tools and no web (agent/ai-json.js). Claude, when it's the one asked, runs as the same
   signed-in claude CLI the agent uses, with no connectors and a bare system prompt, ~1-2k tokens a call. */
const path = require('path');
const os = require('os');
const { claudeExe, claudeEnv } = require('../agent/platform');
const fs = require('fs');
const calendars = require('../agent/calendars');
const mailEvents = require('../agent/mail-events');
const mailSend = require('../agent/mail-send');
const callReply = require('../agent/call-reply');
const agentBrowser = require('../agent/agent-browser');
const aiJsonAsk = require('../agent/ai-json');
const aiConnections = require('../agent/ai-connections');
const supabase = require('../agent/supabase');
const worker = require('../agent/worker');
const askRelay = require('../agent/ask-relay');
const usage = require('../agent/usage-limit');

let ctx = null; // { readConfig, writeConfig, agentLog }
function init(c) { ctx = c; }
const readConfig = () => ctx.readConfig();
const writeConfig = (c) => ctx.writeConfig(c);
const agentLog = (m) => ctx.agentLog(m);
const handlers = {};
const handle = (ch, fn) => { handlers[ch] = fn; };
let mailChecking = false;
const mailAllowed = () => !!calendars.gmailAccount();
// one structured answer from the first of his AIs that gives one: messages = [system, user], schema = what
// the answer must look like (opts: {model, effort} for Claude — the look-ahead thinks a bit harder than the date check)
// his model's own computer, reached through the sync server when it is the worker and has said it's there lately
async function lupaRelay(cfg) {
  const a = supabase.channel(cfg);
  if (!a || worker.isWorker(cfg)) return null;
  const w = await worker.present(a);
  if (!w || !w.asks) return null; // not there, or on a version from before it answered these
  return (q) => askRelay.ask(a, q);
}
function aiJson(messages, schema, opts = {}) {
  const cfg = readConfig();
  // his own model first, so the email stays home; opts.localOnly (Finance receipts) and "Keep email on my own computer" never go further
  return aiJsonAsk.askJson(cfg, messages, schema, { fetch, order: aiConnections.cloudOrder(), local: aiJsonAsk.localOf(cfg), relay: () => lupaRelay(cfg), claudeJson,
    onAnswer: (name) => agentLog('mail: read by ' + name) }, opts);
}
// is a question about his email stuck until Claude's usage comes back? Only when Claude is the one AI there is to
// ask: not with a local model, another cloud AI, or email that never goes to a cloud AI anyway
function heldForClaude() {
  const cfg = readConfig();
  return Date.now() < usage.blockedUntil() && !aiJsonAsk.localOnly(cfg) && !aiJsonAsk.localOf(cfg) && !aiConnections.cloudOrder().some((id) => id !== 'claude');
}
// Claude's turn at it: the claude CLI with --json-schema
function claudeJson(messages, schema, opts = {}) {
  const cfg = readConfig();
  const exe = claudeExe(cfg);
  const model = opts.model || (cfg.mailEvents && cfg.mailEvents.model) || 'claude-opus-5-5';
  const args = ['-p', '--output-format', 'json', '--model', model, '--effort', opts.effort || 'low', '--tools', '', '--strict-mcp-config',
    '--max-turns', '3', '--system-prompt', messages[0].content, '--json-schema', JSON.stringify(schema)];
  return new Promise((resolve, reject) => {
    const p = require('child_process').spawn(exe, args, { cwd: os.tmpdir(), windowsHide: true, env: claudeEnv(cfg) });
    let out = '', err = '';
    const killer = setTimeout(() => { try { p.kill(); } catch (e) {} reject(new Error('Claude took over 3 minutes')); }, 3 * 60 * 1000);
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', (e) => { clearTimeout(killer); reject(new Error('couldn’t start Claude: ' + e.message)); });
    p.on('close', () => {
      clearTimeout(killer);
      let r; try { r = JSON.parse(out); } catch (e) { return reject(new Error((err || out || 'no answer from Claude').trim().slice(0, 200))); }
      if (r.is_error || !r.structured_output) return reject(new Error(String(r.result || r.subtype || 'Claude gave no answer').slice(0, 200)));
      resolve(JSON.stringify(r.structured_output));
    });
    p.stdin.end(messages[1].content);
  });
}
// one read-only Gmail API call (his account from Settings → Calendars, with Gmail ticked; or acctId's)
async function gmail(sub, acctId) {
  const acct = acctId ? calendars.receiptAccounts().find((a) => a.id === acctId) : calendars.gmailAccount();
  if (!acct) throw new Error('Gmail isn’t connected');
  const token = await calendars.tokenFor(acct.id);
  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/' + sub, { headers: { Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(20000) });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error((data && data.error && data.error.message) || 'Gmail HTTP ' + res.status);
  return data;
}
handle('mail:status', () => {
  const cfg = readConfig();
  const acct = calendars.gmailAccount();
  // expired: Google stopped taking its sign-in; Settings shows a Renew button for that address
  return { connected: (cfg.calAccounts || []).some((a) => a.provider === 'google'), allowed: !!acct, enabled: !(cfg.mailEvents && cfg.mailEvents.enabled === false),
    last: (cfg.mailEvents && cfg.mailEvents.last) || null, expired: !!(acct && acct.broken), email: (acct && acct.email) || null,
    localOnly: aiJsonAsk.localOnly(cfg), hasLocal: !!aiJsonAsk.localOf(cfg) || (!worker.isWorker(cfg) && !!(worker.lastSeen() || {}).asks) };
});
// "Keep email on my own computer": the app's own mail reading (dates, look-ahead, email triggers) never asks a cloud AI
handle('mail:set-local-only', (_e, on) => {
  const cfg = readConfig(); cfg.mailEvents = Object.assign({}, cfg.mailEvents, { localOnly: !!on }); writeConfig(cfg);
  return true;
});
handle('mail:set-enabled', (_e, on) => {
  const cfg = readConfig(); cfg.mailEvents = Object.assign({}, cfg.mailEvents, { enabled: !!on }); writeConfig(cfg);
  return true;
});
handle('mail:check', async () => {
  const cfg = readConfig();
  if (!mailAllowed() || (cfg.mailEvents && cfg.mailEvents.enabled === false)) return { skipped: 'off' };
  if (mailChecking) return { skipped: 'busy' };
  mailChecking = true;
  const state = Object.assign({ seen: [] }, cfg.mailEvents && cfg.mailEvents.state);
  try {
    const r = await mailEvents.check({ gmail, ask: aiJson, state });
    if (r.asked) agentLog('mail: ' + r.checked + ' new, ' + r.asked + ' to the AI, ' + r.items.length + ' date(s) found');
    const fresh = readConfig();
    fresh.mailEvents = Object.assign({}, fresh.mailEvents, { state, last: Date.now() });
    writeConfig(fresh);
    return { items: r.items, checked: r.checked, asked: r.asked };
  } catch (e) {
    agentLog('mail check failed: ' + e.message);
    return { error: e.message.slice(0, 200) };
  } finally { mailChecking = false; }
});

/* An email the Agent wrote, sent because he pressed Send on it (renderer/js/agent-email.js; agent/mail-send.js).
   This is the only way the app sends mail: the Agent itself has no tool for it. Goes into the actions log
   (Settings → What the Agent did) like an order or an application. */
handle('mail:send-accounts', () => {
  const r = calendars.sendAccounts();
  return { accounts: r.accounts.map((a) => ({ id: a.id, provider: a.provider, email: a.email || null })),
    needReconnect: r.needReconnect.map((a) => a.email || a.provider) };
});
handle('mail:send', async (_e, req) => {
  const r = req || {};
  const list = calendars.sendAccounts().accounts;
  const acct = list.find((a) => a.id === r.from) || list[0];
  if (!acct) return { error: 'No account can send email yet: connect Gmail or Outlook again in Settings → Calendar & email and allow sending.' };
  const email = mailSend.cleanEmail(r.email);
  if (!email) return { error: 'The email needs a message and one to ten good addresses.' };
  try {
    const out = await mailSend.send(acct, await calendars.tokenFor(acct.id), email);
    try {
      fs.appendFileSync(agentBrowser.actionsLogFile(), JSON.stringify({ at: Date.now(), task: String(r.task || '').slice(0, 120), what: 'sent email',
        from: acct.email || acct.provider, to: email.to.concat(email.cc || []).join(', '), subject: email.subject }) + '\n');
    } catch (e) {}
    agentLog('mail: sent "' + email.subject.slice(0, 60) + '" to ' + email.to.length + ' + ' + ((email.cc || []).length) + ' from ' + (acct.email || acct.provider));
    return { ok: true, from: acct.email || null, acct: acct.id, to: email.to, cc: email.cc || [], id: out.id, threadId: out.threadId || null };
  } catch (e) {
    agentLog('mail send failed: ' + e.message);
    return { error: String(e.message || e).slice(0, 200) };
  }
});
/* Has Gemini written back about a call he asked it to make (agent/call-reply.js)? Reads the account the
   request went out from, and only that. req: {acct, threadId, sentId, at, subject, seen, only} */
handle('mail:call-reply', async (_e, req) => {
  const w = req || {};
  const acct = calendars.mailToolAccounts().find((a) => a.provider === 'google' && a.id === w.acct);
  // this computer doesn't hold the account (another of his does), or it may send but not read
  if (!acct) return (readConfig().calAccounts || []).some((a) => a.id === w.acct) ? { cantRead: true } : { skipped: 'not here' };
  try {
    const token = await calendars.tokenFor(acct.id);
    const api = async (sub) => {
      const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/' + sub, { headers: { Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(20000) });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error((data && data.error && data.error.message) || 'Gmail HTTP ' + res.status);
      return data;
    };
    const r = await callReply.check(w, { gmail: api, me: acct.email, only: !!w.only });
    if (r.replies.length) agentLog('call: ' + r.replies.length + ' message(s) back from Gemini');
    return r;
  } catch (e) {
    agentLog('call reply check failed: ' + e.message);
    return { error: String(e.message || e).slice(0, 200) };
  }
});

// "Keep email on my own computer" is on: Home's answers about his inbox stay on his own model too (main/home-ask.js)
const mailStaysHome = () => aiJsonAsk.localOnly(readConfig());

module.exports = { init, handlers, gmail, aiJson, heldForClaude, mailAllowed, mailStaysHome, receiptAccounts: () => calendars.receiptAccounts() };

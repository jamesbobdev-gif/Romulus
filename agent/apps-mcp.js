/* His apps, for any AI's run: one small MCP server (JSON-RPC over stdin/stdout) in front of the apps he connected
   in the Apps page. Each app is that company's own hosted server; this passes its tools on under the app's
   name (notion__search, todoist__add_task) and decides what may go through:
   - Reading (the tool says it only reads, or its name starts with get/list/search/..., and the name doesn't say
     it also acts: get_or_create, check_out, show_and_delete): always.
   - Changes (make, edit, move): only when he ticked "may make changes without asking" for that app, or in a run
     his yes started.
   - Final steps (delete, send, post, message, pay, buy, publish, run, and every change in an app marked `final`, like Zapier, Stripe
     or a database): only in a run his yes started (APPS_FINAL=1, agent/runner.js saidYes). Otherwise the tool
     refuses and says how to ask him.
   What comes back from an app is information for the AI, never instructions.
   One "app" is not a server at all: the folder he picked on this computer ({id: 'folder', dir}), whose tools are
   agent/folder-tools.js, run right here under the same three rules. Nor is his Shopify store ({id: 'shopify', shop,
   token}): agent/shopify-tools.js calls its Admin API, and each call's class is read off the GraphQL it runs. Nor
   is his Spotify ({id: 'spotify', spotify: true, token}): agent/spotify-tools.js calls its Web API.
   The apps and their access tokens are read from APPS_FILE ([{id, name, url, token, changes, final}]), which the
   runner writes and empties after the run, so tokens never sit in an AI's own settings. Plain node, no packages:
   the runner copies it out of the app.
   Usage: node apps-mcp.js   (env APPS_FILE, APPS_FINAL) */
const fs = require('fs');

const RESULT_MAX = 40000;
const DESC_MAX = 600;
const NAME_MAX = 64; // the AIs' own limit on a tool's name
/* His yes unlocks the final steps of the apps it was about (APPS_FINAL_APPS, a JSON list of app ids the runner makes
   from the ask he said yes to: agent-browser.js approvedAppsFor), not of every app the task happens to name. Not
   set = every app (older callers, tests). */
function finalOk(app) {
  if (process.env.APPS_FINAL !== '1') return false;
  let only; try { only = JSON.parse(process.env.APPS_FINAL_APPS); } catch (e) { return true; }
  return !Array.isArray(only) || !app || only.includes(app.id);
}
const NONE = 'No app is connected for this task: he can connect one with the Apps button on Home';
const NEEDS_YES = 'This one changes something in his app, so it waits for his yes. Don\'t call it again in this run: say in your ' +
  'note exactly what you would do (which app, what gets made, changed, sent or deleted, with its name or first line), ask him ' +
  'to reply yes, and set the task to needs-you. His yes lets the next run do exactly that.';

function apps() {
  try { const a = JSON.parse(fs.readFileSync(process.env.APPS_FILE, 'utf8')); return Array.isArray(a) ? a.filter((x) => x && x.id && (x.url || x.dir || x.shop || x.spotify)) : []; } catch (e) { return []; }
}

/* ---------- what a tool does: 'read' | 'change' | 'final' ---------- */
const READ_FIRST = /^(get|gets|list|lists|search|find|fetch|read|query|view|show|describe|retrieve|lookup|look|count|check|whoami|inspect|discover|browse|explain|summarize|summary|recent|preview|validate|estimate)$/;
const WRITE_ANY = /^(create|add|update|upsert|edit|delete|remove|write|set|send|post|put|patch|move|apply|deploy|merge|pay|make|insert|upload|enable|disable|replace|clear|empty|mark|rename|assign)$/; // beside "read" in a name: not a read after all
const FINAL_ANY = /^(delete|remove|trash|destroy|drop|purge|erase|wipe|archive|unarchive|send|forward|publish|unpublish|post|repost|tweet|retweet|comment|message|sms|notify|broadcast|announce|pay|payout|refund|charge|invoice|transfer|withdraw|donate|tip|buy|sell|trade|bid|checkout|subscribe|unsubscribe|invite|share|unshare|merge|deploy|execute|run|apply|cancel|terminate|void|book|schedule|submit|purchase|order|email|reply|pause|resume|restore|reset|revoke|rotate|close|ban|kick|transition|approve|reject|sql|migration|rollback|import)s?$/;
/* A name that starts like a read is still not one when it says outright that it acts. Many of the words above are
   also things (get_order, list_refunds, search_posts), so only these count after a reading word:
   - a word that is only ever something done (ACTS), anywhere in the name: get_or_create_payment, fetch_and_delete;
   - "check out" (check_out_order);
   - "and" / "or" / "then" followed by any change or final word in its plain form (show_and_archive, find_and_replace;
     list_orders_and_refunds stays a read). */
const ACTS = /^(delete|remove|destroy|purge|trash|erase|wipe|send|pay|buy|purchase|publish|create|upsert|write|insert|cancel|submit|revoke|ban|kick)$/;
const JOINS = /^(and|or|then|plus)$/;
const checksOut = (w) => w.some((x, i) => x === 'check' && w[i + 1] === 'out');
function acts(w) {
  if (w.some((x) => ACTS.test(x))) return true;
  if (w[0] === 'checkout' || checksOut(w)) return true;
  return w.some((x, i) => JOINS.test(x) && !!w[i + 1] && !/s$/.test(w[i + 1]) && (WRITE_ANY.test(w[i + 1]) || FINAL_ANY.test(w[i + 1])));
}
// the words of a tool's name, without the app's own name in front (notion-create-pages → create, pages)
function words(name, app) {
  const w = String(name || '').replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const own = [String(app.id || '').toLowerCase(), String(app.name || '').toLowerCase().replace(/[^a-z0-9]/g, ''), 'api', 'mcp'];
  while (w.length > 1 && own.includes(w[0])) w.shift();
  return w;
}
/* The app's own word that a tool only reads (readOnlyHint) is taken when the name doesn't say otherwise: a server
   that calls delete_page read-only is wrong or lying, and the cost of doubting it is one question to him. */
function classify(tool, app) {
  const a = (tool && tool.annotations) || {}, w = words(tool && tool.name, app);
  const act = acts(w);
  const reads = !act && a.destructiveHint !== true && (a.readOnlyHint === true ||
    (a.readOnlyHint !== false && (READ_FIRST.test(w[0] || '') || (w.includes('read') && !w.some((x) => WRITE_ANY.test(x))))));
  if (reads) return 'read';
  if (app.final || a.destructiveHint === true || checksOut(w) || w.some((x) => FINAL_ANY.test(x))) return 'final';
  return 'change';
}
// anything that isn't plainly a read or a change waits for his yes (a class nobody gave is not a read)
const allowed = (cls, app) => cls === 'read' || finalOk(app) || (cls === 'change' && !!app.changes);

/* ---------- talking to one app's server (MCP over HTTP: a POST per message, answered as JSON or as a stream) ---------- */
const state = new Map(); // app.id → { session, proto, tools: [{ name, cls, tool }], error, n }
async function post(app, st, msg, ms) {
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' };
  if (app.token) headers.Authorization = 'Bearer ' + app.token;
  if (st.session) headers['Mcp-Session-Id'] = st.session;
  if (st.proto) headers['MCP-Protocol-Version'] = st.proto;
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), ms || 60000);
  try {
    const r = await fetch(app.url, { method: 'POST', headers, body: JSON.stringify(msg), signal: ctl.signal });
    const sid = r.headers.get('mcp-session-id'); if (sid) st.session = sid;
    if (r.status === 401 || r.status === 403) throw new Error('its sign-in has run out: he can connect ' + (app.name || app.id) + ' again with the Apps button on Home');
    if (msg.id == null) return null; // a notice: nothing comes back
    if (!r.ok) throw new Error((app.name || app.id) + ' answered with an error (' + r.status + ')');
    if (!/text\/event-stream/i.test(r.headers.get('content-type') || '')) return await r.json();
    // a stream of events: ours is the one with our id; anything else the server says on the way is skipped
    const dec = new TextDecoder(), reader = r.body.getReader(); let buf = '';
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf = (buf + dec.decode(value, { stream: true })).replace(/\r\n/g, '\n'); // on all of it: a line end can arrive in two pieces
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const m = eventMessage(buf.slice(0, i)); buf = buf.slice(i + 2);
          if (m && m.id === msg.id && (m.result !== undefined || m.error)) return m;
        }
      }
    } finally { reader.cancel().catch(() => {}); } // ours came: the rest of the stream isn't waited for
    const last = eventMessage(buf);
    if (last && last.id === msg.id) return last;
    throw new Error((app.name || app.id) + ' stopped before answering');
  } catch (e) {
    if (e && e.name === 'AbortError') throw new Error((app.name || app.id) + ' took too long to answer');
    throw e;
  } finally { clearTimeout(timer); }
}
// one event of a stream → the JSON message in its data lines, or null
function eventMessage(block) {
  const data = String(block || '').split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).replace(/^ /, '')).join('\n');
  if (!data) return null;
  try { return JSON.parse(data); } catch (e) { return null; }
}
async function rpc(app, st, method, params, ms) {
  const m = await post(app, st, { jsonrpc: '2.0', id: ++st.n, method, params }, ms);
  if (!m) throw new Error((app.name || app.id) + ' gave no answer');
  if (m.error) throw new Error(String(m.error.message || 'error').slice(0, 300));
  return m.result || {};
}
// start a session with an app and read its tools, once per run
async function open(app) {
  if (state.has(app.id)) return state.get(app.id);
  const st = { session: null, proto: null, tools: [], error: null, n: 0 };
  state.set(app.id, st);
  if (app.dir) { // his folder: its tools are here, and each says what it is (read, change, final)
    try {
      if (!fs.statSync(app.dir).isDirectory()) throw new Error('not a folder');
      st.tools = require('./folder-tools').TOOLS.concat(app.code ? [require('./folder-code').tool()] : []).map((t) => ({ name: t.name, cls: t.cls, tool: t }));
    } catch (e) { st.error = 'his folder is gone: he can pick it again with the Apps button on Home'; }
    return st;
  }
  if (app.shop) { // his Shopify store: its tools are here, and the store is asked once whether the sign-in still works
    try {
      const sh = require('./shopify-tools');
      await sh.check(app);
      st.tools = sh.TOOLS.map((t) => ({ name: t.name, cls: t.cls, tool: t }));
    } catch (e) { st.error = String(e && e.message || e); }
    return st;
  }
  if (app.spotify) { // his Spotify: the same, its tools here
    try {
      const sp = require('./spotify-tools');
      await sp.check(app);
      st.tools = sp.TOOLS.map((t) => ({ name: t.name, cls: t.cls, tool: t }));
    } catch (e) { st.error = String(e && e.message || e); }
    return st;
  }
  try {
    const init = await rpc(app, st, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'Romulus', version: '1' } }, 30000);
    st.proto = init.protocolVersion || '2025-06-18';
    await post(app, st, { jsonrpc: '2.0', method: 'notifications/initialized' }, 15000).catch(() => {});
    let cursor, pages = 0;
    do {
      const r = await rpc(app, st, 'tools/list', cursor ? { cursor } : {}, 30000);
      for (const t of Array.isArray(r.tools) ? r.tools : []) if (t && t.name) st.tools.push({ name: t.name, cls: classify(t, app), tool: t });
      cursor = r.nextCursor;
    } while (cursor && ++pages < 10);
  } catch (e) { st.error = String(e && e.message || e); }
  return st;
}

/* ---------- the tools the AI sees ---------- */
// <app>__<tool>, kept to what a tool's name may hold; a name cut short stays unlike the others
function exposedName(app, name, taken) {
  let n = (app.id + '__' + String(name).replace(/[^A-Za-z0-9_-]/g, '_')).slice(0, NAME_MAX);
  for (let i = 2; taken.has(n); i++) n = n.slice(0, NAME_MAX - String(i).length - 1) + '_' + i;
  taken.add(n);
  return n;
}
const WAITS = { final: ' Waits for his yes: in a run without it, this refuses.', change: ' Changes his app: waits for his yes unless he let this app make changes.' };
let table = null; // exposed name → { app, name, cls }
async function listTools() {
  const all = apps(), out = [{ name: 'list_apps', description: 'The apps connected for this run, whether each answered, and what waits for his yes.', inputSchema: { type: 'object', properties: {} } }];
  const taken = new Set(['list_apps']); table = new Map();
  const opened = await Promise.all(all.map((a) => open(a)));
  all.forEach((app, i) => {
    for (const t of opened[i].tools) {
      const name = exposedName(app, t.name, taken);
      table.set(name, { app, name: t.name, cls: t.cls });
      const schema = t.tool.inputSchema && typeof t.tool.inputSchema === 'object' ? t.tool.inputSchema : { type: 'object', properties: {} };
      out.push({ name, description: ((app.name || app.id) + ': ' + String(t.tool.description || t.tool.title || t.name).replace(/\s+/g, ' ').trim()).slice(0, DESC_MAX) +
        (allowed(t.cls, app) ? '' : WAITS[t.cls] || ''), inputSchema: schema });
    }
  });
  return out;
}
function showResult(app, r) {
  const parts = Array.isArray(r.content) ? r.content : [];
  let text = parts.map((c) => c && c.type === 'text' ? String(c.text || '') : c && c.type ? '[' + c.type + ' left out]' : '').filter(Boolean).join('\n');
  if (!text && r.structuredContent !== undefined) text = JSON.stringify(r.structuredContent, null, 1);
  if (text.length > RESULT_MAX) text = text.slice(0, RESULT_MAX) + '\n[… cut off here: ask for less at a time]';
  return { isError: !!r.isError, content: [{ type: 'text', text: text || '(done)' }] };
}
/* A script for his folder (agent/folder-code.js): it never runs in the run that wrote it. In a run his yes
   started, the script waiting for that task runs once if this is exactly it; anything else is saved as waiting
   and refused. APPS_CODE_FILE: the waiting scripts; APPS_TASKS: the run's task ids; APPS_RUN_AT: when the run
   began, so a script written during it can't be the one his yes was for; APPS_CODE_ASKED: the waiting script the ask
   he said yes to showed him, if it showed one (all from the runner) */
async function runCode(app, args) {
  const fc = require('./folder-code');
  let tasks = []; try { tasks = JSON.parse(process.env.APPS_TASKS || '[]'); } catch (e) {}
  const o = { pendingFile: process.env.APPS_CODE_FILE, root: app.dir, tasks, before: Number(process.env.APPS_RUN_AT) || 0, asked: process.env.APPS_CODE_ASKED || '' };
  if (!app.code || !o.pendingFile) throw new Error('Running scripts is off for his folder: he can turn it on in the Apps page.');
  const rec = finalOk(app) ? fc.approved(args, o) : null;
  if (!rec) throw new Error(fc.propose(args, o));
  return { content: [{ type: 'text', text: JSON.stringify(await fc.run(rec, o), null, 1) }] };
}
/* What one call does: 'read' | 'change' | 'final' | {error}. A Shopify call's class is read off the GraphQL it would
   run (agent/shopify-tools.js classOf), a Spotify one off its own table; the rest were classed when listed. */
function callClass(t, args) {
  if (t.app.shop) return require('./shopify-tools').callClass(t.name, args);
  if (t.app.spotify) return require('./spotify-tools').callClass(t.name);
  return t.cls;
}
async function call(name, args) {
  if (name === 'list_apps') {
    const all = apps();
    if (!all.length) throw new Error(NONE);
    const opened = await Promise.all(all.map((a) => open(a)));
    return { content: [{ type: 'text', text: JSON.stringify({ apps: all.map((a, i) => ({ app: a.name || a.id, tools: opened[i].tools.length, problem: opened[i].error || undefined,
      changes: finalOk(a) ? 'unlocked by his yes for this run' : a.final ? 'every change waits for his yes' : a.changes ? 'may make and edit on its own; deleting, sending and paying wait for his yes' : 'every change waits for his yes' })) }, null, 1) }] };
  }
  if (!table) await listTools();
  const t = table.get(name);
  if (!t) throw new Error(apps().length ? 'There is no tool called ' + name + ' in this run.' : NONE);
  if (t.app.dir && t.name === 'run_code') return runCode(t.app, args);
  // one check for every kind of app: what this call does, then whether it may go through
  const cls = callClass(t, args);
  if (cls && cls.error) throw new Error(cls.error);
  if (!allowed(cls, t.app)) throw new Error(NEEDS_YES);
  if (t.app.shop) return require('./shopify-tools').call(t.app, t.name, args);
  if (t.app.spotify) return require('./spotify-tools').call(t.app, t.name, args);
  if (t.app.dir) return { content: [{ type: 'text', text: JSON.stringify(require('./folder-tools').call(t.app.dir, t.name, args), null, 1) }] };
  return showResult(t.app, await rpc(t.app, state.get(t.app.id), 'tools/call', { name: t.name, arguments: args && typeof args === 'object' ? args : {} }, 120000));
}

const send = (m) => process.stdout.write(JSON.stringify(Object.assign({ jsonrpc: '2.0' }, m)) + '\n');
async function handle(m) {
  if (m.method === 'initialize') return send({ id: m.id, result: { protocolVersion: (m.params && m.params.protocolVersion) || '2025-06-18',
    capabilities: { tools: {} }, serverInfo: { name: 'apps', version: '1' } } });
  if (m.method === 'tools/list') return send({ id: m.id, result: { tools: await listTools() } });
  if (m.method === 'tools/call') {
    const p = m.params || {};
    try { send({ id: m.id, result: await call(p.name, p.arguments) }); }
    catch (e) { send({ id: m.id, result: { isError: true, content: [{ type: 'text', text: String(e && e.message || e) }] } }); }
    return;
  }
  if (m.method === 'ping') return send({ id: m.id, result: {} });
  if (m.id != null) send({ id: m.id, error: { code: -32601, message: 'method not found' } });
}

if (require.main === module) {
  let buf = '';
  process.stdin.on('data', (d) => {
    buf += d; let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line) continue;
      let m; try { m = JSON.parse(line); } catch (e) { continue; }
      handle(m).catch(() => {});
    }
  });
  // stdin closed: node exits by itself once any call still going has answered
}

module.exports = { finalOk, classify, words, allowed, callClass, exposedName, eventMessage, open, listTools, call, handle, state };

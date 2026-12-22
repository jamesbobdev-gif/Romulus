/* Local lane, talking to the model server: his own model through Ollama, on this computer or another.
   The address and model in Settings (local:get / local:probe / local:save), whether it is answering
   (localStatus, also through the worker's heartbeat), and the calls themselves: one streamed chat
   (ollamaChat), a short question with a forced JSON answer (localAsk), one prompt to one answer
   (lupaThink, localThink). */
const worker = require('./worker');
const base = require('./local-lane-base');
const { handle, readConfig, agentLog, localCfg } = base;

let localHeardAt = 0; // last time the mini PC streamed part of an answer
// the mini PC didn't answer: for a couple of minutes, tasks go straight on to the cloud AIs without trying it again
const LOCAL_DOWN_MS = 2 * 60 * 1000, UNREACHABLE = /fetch failed|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH/i;
handle('local:status', () => localStatus());
/* Local model: any Ollama, on this computer (http://localhost:11434, the default) or another machine.
   local:probe asks one for its models; local:save keeps {url, model, enabled} (the rest of localModel,
   like the browser's ssh host, is left as it is). */
const OLLAMA_DEFAULT = 'http://localhost:11434';
const cleanUrl = (u) => { u = String(u || OLLAMA_DEFAULT).trim().replace(/\/+$/, ''); if (!/^https?:\/\//i.test(u)) u = 'http://' + u; return /^https?:\/\/[a-z0-9._-]+(:\d+)?$/i.test(u) ? u : null; };
/* Ollama speaks plain HTTP with no password. That is fine on this computer and inside Tailscale (which
   encrypts between machines: 100.64.0.0/10 and *.ts.net); to any other machine, what the model reads crosses
   the network in the clear, and Settings says so. */
function plainHttpRisk(url) {
  const m = /^http:\/\/([a-z0-9._-]+)(:\d+)?$/i.exec(String(url || '').trim().replace(/\/+$/, ''));
  if (!m) return false;
  const h = m[1].toLowerCase();
  if (h === 'localhost' || h.endsWith('.localhost') || /^127\.\d+\.\d+\.\d+$/.test(h)) return false;
  if (h.endsWith('.ts.net')) return false;
  const ip = /^100\.(\d+)\.\d+\.\d+$/.exec(h);
  return !(ip && +ip[1] >= 64 && +ip[1] <= 127);
}
handle('local:get', () => { const c = readConfig().localModel || {}; return { url: c.url || '', model: c.model || '', enabled: c.enabled !== false, configured: !!localCfg(), defaultUrl: OLLAMA_DEFAULT, open: plainHttpRisk(c.url),
  worker: !!c.worker, synced: !!require('./supabase').channel(readConfig()) }; });
handle('local:probe', async (_e, url) => {
  const u = cleanUrl(url);
  if (!u) return { ok: false, error: 'use an address like http://localhost:11434' };
  try {
    const [tags, ps] = await Promise.all(['tags', 'ps'].map((p) => fetch(u + '/api/' + p, { signal: AbortSignal.timeout(5000) }).then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })));
    const models = (tags.models || []).map((m) => m.name).sort();
    return { ok: true, url: u, models, running: (ps.models || []).map((m) => m.name), open: plainHttpRisk(u) };
  } catch (e) { return { ok: false, url: u, error: /abort|timeout/i.test(e.message) ? 'nothing answered at ' + u : e.message }; }
});
// → {url, model, enabled} merged into localModel (pure, for tests)
function mergeLocalModel(cfg, change) {
  const l = Object.assign({}, (cfg && cfg.localModel) || {});
  if (change.enabled === false) { l.enabled = false; return l; }
  const u = cleanUrl(change.url); if (!u) throw new Error('use an address like http://localhost:11434');
  const m = String(change.model || '').trim(); if (!m) throw new Error('pick a model');
  l.url = u; l.model = m; delete l.enabled;
  return l;
}
handle('local:save', async (_e, change) => {
  const c = readConfig();
  try { c.localModel = mergeLocalModel(c, change || {}); } catch (e) { return { ok: false, error: e.message }; }
  base.ctx.writeConfig(c);
  if (c.localModel.enabled !== false) base.ctx.scheduleLocalRun && base.ctx.scheduleLocalRun();
  return { ok: true, status: await localStatus() };
});
async function localStatus({ direct = false } = {}) {
  const c = localCfg();
  // another computer: the local model's own one says it's there (agent/worker.js), so it's answering, whether
  // or not this one could reach it directly
  const w = direct || worker.isWorker(readConfig()) ? null : await worker.present(require('./supabase').channel(readConfig())).catch(() => null);
  if (w) return { configured: true, online: true, via: 'worker', name: w.name, model: w.model || (c && c.model) || '', installed: true, loaded: true, busy: w.busy, doing: w.doing };
  // it went quiet a few minutes ago: most likely restarting, so it still counts as answering (its tasks wait for it)
  const back = () => {
    const r = direct || worker.isWorker(readConfig()) ? null : worker.returningWorker(worker.lastDoc());
    return r && { configured: true, online: true, via: 'worker', quiet: true, at: r.at, name: r.name, model: r.model || (c && c.model) || '', installed: true, loaded: true, busy: false };
  };
  if (!c) return back() || { configured: false };
  try {
    // with every core busy on a task its replies can take a few seconds: 3 s showed "isn't reachable"
    // in the middle of a run that was going fine
    const [tags, ps] = await Promise.all(['tags', 'ps'].map((p) => fetch(c.url + '/api/' + p, { signal: AbortSignal.timeout(10000) }).then((r) => r.json())));
    return { configured: true, online: true, model: c.model, installed: (tags.models || []).some((m) => m.name === c.model), loaded: (ps.models || []).some((m) => m.name === c.model) };
  } catch (e) {
    if (Date.now() - localHeardAt < 3 * 60 * 1000) return { configured: true, online: true, model: c.model, installed: true, loaded: true };
    return back() || { configured: true, online: false, model: c.model, address: c.url.replace(/^https?:\/\//, '').replace(/:\d+$/, '') };
  }
}
/* one streamed /api/chat call to the mini PC's Ollama. Not fetch: fetch gives up when no answer has
   started after 5 minutes, and on the mini PC's processor reading a long page-heavy prompt can take
   longer than that before the first word. Only our own 10-minute limit applies. onMessage gets each
   streamed {message} as it arrives. */
async function ollamaChat(c, body, onMessage, ms) {
  // on its own computer: a processor that is too hot cools first, rather than switching the computer off (agent/heat.js)
  if (worker.isWorker(readConfig()) && (readConfig().localModel || {}).heatGuard !== false) await require('./heat').waitCool({ log: agentLog }).catch(() => {});
  return ollamaChatNow(c, body, onMessage, ms);
}
function ollamaChatNow(c, body, onMessage, ms = 10 * 60 * 1000) {
  return new Promise((resolve, reject) => {
    const u = new URL(c.url + '/api/chat');
    let settled = false, req = null;
    // ends the call once, whatever happens first; an error left unhandled here would crash the app
    const finish = (err) => {
      if (settled) return; settled = true; clearTimeout(killer);
      if (err) { try { req.destroy(); } catch (e) {} reject(err); } else resolve();
    };
    req = require(u.protocol === 'https:' ? 'https' : 'http').request(u, { method: 'POST', headers: { 'Content-Type': 'application/json' } }, (res) => {
      res.on('error', (e) => finish(e));
      if (res.statusCode !== 200) { res.resume(); return finish(new Error('the model answered HTTP ' + res.statusCode)); }
      let buf = '';
      res.setEncoding('utf8');
      res.on('data', (d) => {
        if (settled) return;
        localHeardAt = Date.now(); // it's answering: the status check mustn't call it unreachable
        buf += d; let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
          if (!line) continue;
          let m; try { m = JSON.parse(line); } catch (e) { continue; }
          if (m.error) return finish(new Error('the model said: ' + String(m.error).slice(0, 150)));
          if (m.message) onMessage(m.message);
        }
      });
      res.on('end', () => finish());
    });
    const killer = setTimeout(() => finish(new Error('the model took over ' + Math.round(ms / 60000) + ' minutes on one step (timed out)')), ms);
    // network failures keep the words startLocalRun's note looks for ("fetch failed": not reachable)
    req.on('error', (e) => finish(new Error(/^E[A-Z]+$/.test(e.code || '') ? 'fetch failed (' + e.code + ')' : e.message)));
    req.end(JSON.stringify(body));
  });
}
// one short question with a forced JSON answer (form mode)
async function localAsk(c, messages, schema) {
  let out = '';
  await ollamaChat(c, { model: c.model, stream: true, think: false, messages, format: schema, options: { temperature: 0, num_predict: 2000 } }, (m) => { if (m.content) out += m.content; });
  return out;
}
// one prompt to Lupa's model → its whole answer (JSON when a schema is given)
function lupaThink(c, prompt, { schema, ms } = {}) {
  let out = '';
  return ollamaChat(c, { model: c.model, stream: true, think: false, messages: [{ role: 'user', content: prompt }], ...(schema ? { format: schema } : {}),
    options: { temperature: 0.2, num_predict: 4000 } }, (m) => { if (m.content) out += m.content; }, ms)
    .then(() => { if (!out.trim()) throw new Error('the model gave no answer'); return out; });
}
// one prompt to his own model, set up or not → its answer (agent/task-compress.js); throws when there's none
function localThink(prompt, opts) { const c = localCfg(); return c ? lupaThink(c, prompt, opts) : Promise.reject(new Error('no local model is set up')); }
module.exports = { OLLAMA_DEFAULT, cleanUrl, plainHttpRisk, mergeLocalModel, localStatus, LOCAL_DOWN_MS, UNREACHABLE, ollamaChat, ollamaChatNow, localAsk, lupaThink, localThink };

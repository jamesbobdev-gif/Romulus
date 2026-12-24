/* the Apps page: the apps he connected for the Agent, and what a run gets of them.
   Each app's sign-in is kept in config.json under `apps` (this computer only, never synced; main/store.js encrypts
   the tokens and the client secret):
     apps[id] = { url, name?, custom?, open?, changes?, broken?, clientId, clientSecret, authMethod, redirectPort,
                  registeredAt, tokenEndpoint, resource, access_token, refresh_token, expiresAt }
   The list of apps is agent/apps-catalog.js, the browser sign-in agent/apps-auth.js, and the tools a run gets
   agent/apps-mcp.js (agent/runner.js hands them over: forRun). The page only ever hears whether an app is
   connected, never a token.
   One entry is no company's app: the folder on this computer he picked for the Agent
   (apps.folder = { dir, open: true, changes? }; the tools are agent/folder-tools.js). Another is his Shopify store
   (apps.shopify = { shop, storeName, clientId, clientSecret, access_token, expiresAt, changes? }; the tools are
   agent/shopify-tools.js, the token bought again from the client ID and secret when it runs out). Another is his
   Spotify (apps.spotify = { clientId, account, access_token, refresh_token, expiresAt, changes? }; the tools are
   agent/spotify-tools.js, the sign-in agent/spotify-auth.js). */
const catalog = require('./apps-catalog');
const auth = require('./apps-auth');
const mcp = require('./apps-mcp');
const folderTools = require('./folder-tools');
const shopify = require('./shopify-tools');
const spotify = require('./spotify-tools');
const spotifyAuth = require('./spotify-auth');
const fs = require('fs');
const path = require('path');
const os = require('os');

let ctx = null; // { readConfig, writeConfig, agentLog, openExternal, scheduleAgentRun }
function init(c) { ctx = c; }
const readConfig = () => ctx.readConfig();
const agentLog = (m) => ctx.agentLog(m);
const handlers = {};
const handle = (ch, fn) => { handlers[ch] = fn; };

const saved = (c) => { const a = (c || readConfig()).apps; return a && typeof a === 'object' && !Array.isArray(a) ? a : {}; };
const isOn = (s) => !!(s && (s.access_token || s.open) && !s.broken);
// one app's entry changed (null: forgotten)
function save(id, change) {
  const c = readConfig(), all = Object.assign({}, saved(c));
  if (change === null) delete all[id]; else all[id] = Object.assign({}, all[id], change);
  c.apps = all; ctx.writeConfig(c);
  return all[id];
}
// the catalog's entry, or one he added by its address
const appOf = (id, c) => { const s = saved(c)[id]; return catalog.byId(id) || (s && s.custom && s.url ? { id, name: s.name || id, url: s.url, custom: true } : null); };
const connected = (c) => Object.fromEntries(Object.entries(saved(c)).filter(([id, s]) => isOn(s) && appOf(id, c)));

function status() {
  const c = readConfig(), all = saved(c);
  const row = (a) => { const s = all[a.id] || {}; return { id: a.id, name: a.name, group: a.group || 'Yours', about: a.about || '', final: !!a.final, auth: a.auth || (a.custom ? 'either' : 'browser'),
    tokenHint: a.tokenHint || '', custom: !!a.custom, connected: isOn(s), changes: !!s.changes, problem: s.broken ? 'Its sign-in ran out. Connect it again.' : '',
    local: !!a.local, dir: a.local && isOn(s) ? String(s.dir || '') : '', code: !!(a.local && s.code),
    store: !!a.store, shop: a.store && isOn(s) ? String(s.shop || '') : '', storeName: a.store && isOn(s) ? String(s.storeName || '') : '',
    music: !!a.music, account: a.music && isOn(s) ? String(s.account || '') : '', redirect: a.music ? spotify.REDIRECT : '' }; };
  const mine = Object.keys(all).filter((id) => !catalog.byId(id) && all[id].custom).map((id) => row(appOf(id, c)));
  return { apps: [catalog.FOLDER].concat(catalog.APPS, [catalog.SHOP, catalog.SPOTIFY]).map(row).concat(mine), viaZapier: catalog.VIA_ZAPIER.map((v) => v.name), zapier: isOn(all.zapier) };
}
const answer = (r) => Object.assign({}, r, { status: status() });

// does it answer with this sign-in? → { ok, tools } | { ok: false, error }
async function tryOpen(app, token) {
  mcp.state.delete(app.id);
  const st = await mcp.open({ id: app.id, name: app.name, url: app.url, token, dir: app.local ? (saved()[app.id] || {}).dir : undefined,
    shop: app.store ? (saved()[app.id] || {}).shop : undefined, spotify: app.music || undefined });
  mcp.state.delete(app.id);
  return st.error ? { ok: false, error: st.error } : { ok: true, tools: st.tools.length };
}

async function connectApp(app) {
  const before = saved()[app.id];
  agentLog('apps: connecting ' + app.name + ' in the browser');
  const r = await auth.connect({ url: app.url, name: app.name, saved: before, openExternal: (u) => ctx.openExternal(u) });
  if (!r.ok) {
    agentLog('apps: ' + app.name + ' not connected: ' + r.error);
    if (r.reused) save(app.id, { clientId: '', clientSecret: '', redirectPort: 0 }); // the next try registers afresh
    return { ok: false, error: r.error };
  }
  const keep = before && before.changes ? { changes: true } : {};
  save(app.id, r.open ? Object.assign({ url: app.url, open: true, broken: false }, keep) : Object.assign({}, r.app, { open: false, broken: false }, keep));
  agentLog('apps: ' + app.name + ' connected');
  ctx.scheduleAgentRun && ctx.scheduleAgentRun();
  return { ok: true };
}

/* His folder: he picks it in the system's own folder window; one that is a whole drive, his whole home folder,
   hidden, or that holds this app's data, other apps' settings or Windows is refused (folder-tools.js folderProblem) */
const closedDirs = () => [ctx.userData && ctx.userData(), process.env.APPDATA, process.env.LOCALAPPDATA, process.env.windir, process.env.ProgramFiles,
  process.env['ProgramFiles(x86)'], process.env.ProgramData, path.join(os.homedir(), 'Library'), path.join(os.homedir(), 'AppData')];
async function pickFolder(app) {
  const dir = ctx.pickFolder ? await ctx.pickFolder('Pick a folder for the Agent') : null;
  if (!dir) return { ok: false, error: 'no folder picked' };
  const why = folderTools.folderProblem(dir, { home: os.homedir(), closed: closedDirs() });
  if (why) return { ok: false, error: why };
  const before = saved()[app.id];
  save(app.id, { dir, open: true, broken: false, changes: !!(before && before.changes), code: !!(before && before.code && before.dir === dir) }); // another folder: scripts are off again until he turns them on
  agentLog('apps: the folder for the Agent is ' + path.basename(dir));
  ctx.scheduleAgentRun && ctx.scheduleAgentRun();
  return { ok: true };
}

/* His Shopify store: its address, and the client ID and secret of the app he made for it at dev.shopify.com (or,
   with no client ID, the token of an older admin-made app). Kept only when the store answers with them. */
async function connectShop(app, rawShop, rawId, rawSecret) {
  const shop = shopify.shopDomain(rawShop), clientId = String(rawId || '').trim(), secret = String(rawSecret || '').trim();
  if (!shop) return { ok: false, error: 'paste the store’s address, like your-store.myshopify.com' };
  if (!secret || secret.length > 4000 || /\s/.test(secret) || clientId.length > 200 || /\s/.test(clientId)) return { ok: false, error: 'paste the client ID and the secret, each on its own' };
  let tok;
  if (clientId) {
    try { tok = await shopify.clientToken(shop, clientId, secret); } catch (e) { return { ok: false, error: e.message }; }
  } else tok = { access_token: secret, expiresAt: 0 }; // an older app's own token: it doesn't run out
  let storeName;
  try { storeName = await shopify.check({ shop, token: tok.access_token }); } catch (e) { return { ok: false, error: 'the store did not take it: ' + e.message }; }
  const before = saved()[app.id];
  save(app.id, { shop, storeName, clientId, clientSecret: clientId ? secret : '', access_token: tok.access_token, expiresAt: tok.expiresAt, refresh_token: '',
    open: false, broken: false, changes: !!(before && before.changes && before.shop === shop) }); // another store: it asks first again
  agentLog('apps: Shopify connected (' + shop + ')');
  ctx.scheduleAgentRun && ctx.scheduleAgentRun();
  return { ok: true, storeName };
}

/* His Spotify: the Client ID of the app he made at developer.spotify.com, then Spotify's own sign-in in his browser.
   Kept only when Spotify answers with the token. */
async function connectSpotify(app, rawId) {
  const clientId = spotify.clientIdOf(rawId);
  if (!clientId) return { ok: false, error: 'paste the Client ID from your app at developer.spotify.com (32 letters and numbers)' };
  agentLog('apps: connecting Spotify in the browser');
  const r = await spotifyAuth.signIn({ clientId, openExternal: (u) => ctx.openExternal(u) });
  if (!r.ok) { agentLog('apps: Spotify not connected: ' + r.error); return { ok: false, error: r.error }; }
  let account;
  try { account = await spotify.check({ token: r.app.access_token }); } catch (e) { return { ok: false, error: 'Spotify did not take it: ' + e.message }; }
  const before = saved()[app.id];
  save(app.id, Object.assign({}, r.app, { account, open: false, broken: false, changes: !!(before && before.changes) }));
  agentLog('apps: Spotify connected');
  ctx.scheduleAgentRun && ctx.scheduleAgentRun();
  return { ok: true, account };
}

handle('apps:status', () => status());
handle('apps:shopify', async (_e, shop, clientId, secret) => answer(await connectShop(catalog.SHOP, shop, clientId, secret)));
handle('apps:spotify', async (_e, clientId) => answer(await connectSpotify(catalog.SPOTIFY, clientId)));
handle('apps:connect', async (_e, id) => {
  const app = appOf(String(id || ''));
  if (!app) return answer({ ok: false, error: 'no such app' });
  if (app.local) return answer(await pickFolder(app));
  if (app.store) return answer({ ok: false, error: 'fill in the store and its app below' });
  if (app.music) return answer({ ok: false, error: 'paste your Spotify app’s Client ID below' });
  if (app.auth === 'token') return answer({ ok: false, error: app.name + ' takes a token: paste one below' });
  return answer(await connectApp(app));
});
// one he adds by its address: it has to answer as an app server before it is kept
handle('apps:add', async (_e, url, name, token) => {
  const app = catalog.customApp(url, name), t = String(token || '').trim();
  if (app.error) return answer({ ok: false, error: app.error });
  if (Object.keys(saved()).filter((id) => !catalog.byId(id)).length >= 20 && !saved()[app.id]) return answer({ ok: false, error: 'that is a lot of apps: remove one first' });
  if (t) { // it takes a token instead of a browser sign-in
    if (t.length > 4000 || /\s/.test(t)) return answer({ ok: false, error: 'paste the token on its own' });
    const r = await tryOpen(app, t);
    if (!r.ok) return answer({ ok: false, error: 'that address and token did not work' });
    save(app.id, { url: app.url, name: app.name, custom: true, access_token: t, refresh_token: '', expiresAt: 0, open: false, broken: false });
    agentLog('apps: ' + app.name + ' connected with a token');
    return answer({ ok: true });
  }
  save(app.id, { url: app.url, name: app.name, custom: true });
  const r = await connectApp(Object.assign({ custom: true }, app));
  if (!r.ok && !isOn(saved()[app.id])) save(app.id, null);
  return answer(r);
});
// a token he made in the app itself (GitHub, or one of his own): kept only when the app answers with it
handle('apps:token', async (_e, id, token) => {
  const app = appOf(String(id || '')), t = String(token || '').trim();
  if (!app || app.local || !(app.auth === 'token' || app.custom)) return answer({ ok: false, error: 'this app signs in from the browser' });
  if (!t || t.length > 4000 || /\s/.test(t)) return answer({ ok: false, error: 'paste the token on its own' });
  const r = await tryOpen(app, t);
  if (!r.ok) return answer({ ok: false, error: 'that token did not work' });
  save(app.id, { url: app.url, access_token: t, refresh_token: '', expiresAt: 0, open: false, broken: false });
  agentLog('apps: ' + app.name + ' connected with a token');
  return answer({ ok: true, tools: r.tools });
});
handle('apps:disconnect', (_e, id) => {
  const app = appOf(String(id || ''));
  if (app) { save(app.id, null); agentLog('apps: ' + app.name + ' disconnected'); }
  return answer({ ok: !!app });
});
// may the Agent make and edit things in this app without asking each time? (never the final steps)
handle('apps:changes', (_e, id, on) => {
  const app = appOf(String(id || ''));
  if (!app || app.final || !saved()[app.id]) return answer({ ok: false });
  save(app.id, { changes: !!on });
  return answer({ ok: true });
});
// may the Agent run scripts it writes in his folder? (each one still waits for his yes: agent/folder-code.js)
handle('apps:code', (_e, id, on) => {
  const app = appOf(String(id || ''));
  if (!app || !app.local || !isOn(saved()[app.id])) return answer({ ok: false });
  save(app.id, { code: !!on });
  agentLog('apps: scripts in his folder ' + (on ? 'on' : 'off'));
  return answer({ ok: true });
});
handle('apps:test', async (_e, id) => {
  const app = appOf(String(id || ''));
  if (!app) return { ok: false, error: 'no such app' };
  const [one] = await forRun([app.id]);
  if (!one) return answer({ ok: false, error: 'its sign-in ran out: connect it again' });
  return answer(await tryOpen(app, one.token));
});

/* For a run: the connected apps a task names (their ids), and those apps with a token that works now.
   A sign-in that can't be renewed is marked broken (Settings says to connect it again) and left out. */
const wanted = (t) => catalog.wanted(t, connected());
async function forRun(ids) {
  const out = [];
  for (const id of ids) {
    const c = readConfig(), app = appOf(id, c);
    let s = saved(c)[id];
    if (!app || !isOn(s)) continue;
    if (app.local) { // his folder: no sign-in, only where it is
      if (s.dir && !folderTools.folderProblem(s.dir, { home: os.homedir(), closed: closedDirs() })) out.push({ id, name: app.name + ' ("' + path.basename(s.dir) + '")', dir: s.dir, changes: !!s.changes, code: !!s.code, final: false });
      else agentLog('apps: his folder is gone or no longer allowed');
      continue;
    }
    if (app.store) { // his Shopify store: a token bought again from the client ID and secret when it is about to run out
      if (!s.shop) continue;
      if (s.clientId && s.clientSecret && auth.stale(s)) {
        try { s = save(id, await shopify.clientToken(s.shop, s.clientId, s.clientSecret)); }
        catch (e) {
          agentLog('apps: Shopify: could not renew its sign-in: ' + e.message);
          if (/did not take|another Shopify organization/.test(e.message)) { save(id, { broken: true }); continue; }
          if (s.expiresAt && s.expiresAt < Date.now()) continue;
        }
      }
      out.push({ id, name: app.name + (s.storeName ? ' ("' + s.storeName + '")' : ''), shop: s.shop, token: s.access_token || '', changes: !!s.changes, final: false });
      continue;
    }
    if (app.music) { // his Spotify: its tokens last an hour, renewed from the refresh token
      if (auth.stale(s)) {
        try { s = save(id, await spotifyAuth.refresh(s)); }
        catch (e) {
          agentLog('apps: Spotify: could not renew its sign-in: ' + e.message);
          if (e.gone) { save(id, { broken: true }); continue; }
          if (s.expiresAt && s.expiresAt < Date.now()) continue;
        }
      }
      out.push({ id, name: app.name, spotify: true, token: s.access_token || '', changes: !!s.changes, final: false });
      continue;
    }
    if (auth.stale(s) && s.refresh_token) {
      try { s = save(id, await auth.refresh(Object.assign({ url: app.url }, s))); }
      catch (e) {
        agentLog('apps: ' + app.name + ': could not renew its sign-in: ' + e.message);
        if (e.gone) { save(id, { broken: true }); continue; }
        if (s.expiresAt && s.expiresAt < Date.now()) continue; // no way through this time; tried again next run
      }
    }
    out.push({ id, name: app.name, url: app.url, token: s.access_token || '', changes: !!s.changes && !app.final, final: !!app.final });
  }
  return out;
}
const names = (ids) => ids.map((id) => (appOf(id) || {}).name).filter(Boolean);

/* The app tools' script and the files it requires, copied out for a run (agent/runner.js prepareAppTools). A file here
   may only require another one on this list (test/launcher-files.test.js): nothing else of the app is beside it there. */
const TOOL_FILES = ['util.js', 'folder-tools.js', 'office-text.js', 'folder-code.js', 'shopify-tools.js', 'spotify-tools.js', 'apps-mcp.js'];
function copyTools(dir) { for (const f of TOOL_FILES) fs.writeFileSync(path.join(dir, f), fs.readFileSync(path.join(__dirname, f))); }

module.exports = { TOOL_FILES, copyTools, init, handlers, status, wanted, forRun, names, connected };

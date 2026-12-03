/* Signing in to an app's server (the Apps page), the way the MCP sign-in rules lay it out:
     1. ask the server with no sign-in: its refusal says where its sign-in lives (protected resource metadata)
     2. read that sign-in server's own description (authorization server metadata)
     3. register this app there as a client, for the local address the answer comes back to
     4. open the sign-in page in his browser, with a one-time PKCE challenge
     5. the browser comes back to a local port with a code; swap it for an access token (and a refresh token)
   The app listens on this computer only, for five minutes. What is kept (agent/apps.js saves it in config.json,
   where main/store.js encrypts the tokens and the client secret) is enough to get a fresh token later without
   his browser (refresh).
   No Electron here, so it can be tested on its own: fetch and the browser opener are passed in. */
const http = require('http');
const crypto = require('crypto');
const { pkce } = require('./openrouter-connect');

const NAME = 'Romulus';
const httpsOnly = (u) => { try { return new URL(u).protocol === 'https:'; } catch (e) { return false; } };
const TIMEOUT = () => AbortSignal.timeout(20000);

async function getJson(url, f) {
  if (!httpsOnly(url)) return null;
  try { const r = await f(url, { headers: { Accept: 'application/json' }, signal: TIMEOUT() }); return r.ok ? await r.json() : null; } catch (e) { return null; }
}
// where a sign-in server's description may sit, for an issuer with or without a path
function metadataUrls(issuer) {
  const u = new URL(issuer), p = u.pathname.replace(/\/+$/, '');
  return p ? [u.origin + '/.well-known/oauth-authorization-server' + p, u.origin + '/.well-known/openid-configuration' + p, u.origin + p + '/.well-known/openid-configuration',
    u.origin + p + '/.well-known/oauth-authorization-server']
    : [u.origin + '/.well-known/oauth-authorization-server', u.origin + '/.well-known/openid-configuration'];
}

/* → { open: true } (it answers without a sign-in), or
     { resource, authorizationEndpoint, tokenEndpoint, registrationEndpoint, scope } , or throws with what is missing */
async function discover(url, f = fetch) {
  if (!httpsOnly(url)) throw new Error('the address has to start with https://');
  let r;
  try {
    r = await f(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' }, signal: TIMEOUT(),
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: NAME, version: '1' } } }) });
  } catch (e) { throw new Error('it could not be reached'); }
  if (r.ok) return { open: true };
  if (r.status !== 401 && r.status !== 403) throw new Error('it answered with an error (' + r.status + ')');
  const www = String((r.headers && r.headers.get('www-authenticate')) || '');
  const u = new URL(url), path = u.pathname.replace(/\/+$/, '');
  const fromHeader = (/resource_metadata="?([^",\s]+)/i.exec(www) || [])[1];
  const prm = (fromHeader && await getJson(fromHeader, f)) || (path && await getJson(u.origin + '/.well-known/oauth-protected-resource' + path, f)) ||
    await getJson(u.origin + '/.well-known/oauth-protected-resource', f) || {};
  const issuer = (Array.isArray(prm.authorization_servers) && prm.authorization_servers[0]) || u.origin;
  if (!httpsOnly(issuer)) throw new Error('its sign-in address is not https');
  let meta = null;
  for (const m of metadataUrls(issuer)) { meta = await getJson(m, f); if (meta && meta.authorization_endpoint && meta.token_endpoint) break; meta = null; }
  if (!meta) throw new Error('it has no sign-in this app can use');
  if (!httpsOnly(meta.authorization_endpoint) || !httpsOnly(meta.token_endpoint)) throw new Error('its sign-in address is not https');
  if (Array.isArray(meta.code_challenge_methods_supported) && !meta.code_challenge_methods_supported.includes('S256')) throw new Error('its sign-in is too old for this app');
  // which rights to ask for: what the refusal named, else what the server lists; plus staying signed in, where offered
  const asked = (/\bscope="([^"]+)"/i.exec(www) || [])[1];
  const scopes = asked ? asked.split(/\s+/) : Array.isArray(prm.scopes_supported) ? prm.scopes_supported.slice() : [];
  if (Array.isArray(meta.scopes_supported) && meta.scopes_supported.includes('offline_access') && !scopes.includes('offline_access')) scopes.push('offline_access');
  return { resource: typeof prm.resource === 'string' && httpsOnly(prm.resource) ? prm.resource : url, authorizationEndpoint: meta.authorization_endpoint, tokenEndpoint: meta.token_endpoint,
    registrationEndpoint: httpsOnly(meta.registration_endpoint) ? meta.registration_endpoint : null, scope: scopes.filter(Boolean).join(' ') };
}

// this app, as a client of that sign-in server, for one local return address → { clientId, clientSecret, authMethod }
async function register(endpoint, redirectUri, f = fetch) {
  if (!endpoint) throw new Error('it does not let a new app sign in on its own yet');
  const r = await f(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, signal: TIMEOUT(),
    body: JSON.stringify({ client_name: NAME, redirect_uris: [redirectUri], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none' }) });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j || !j.client_id) throw new Error('it would not let this app sign in' + (j && (j.error_description || j.error) ? ': ' + String(j.error_description || j.error).slice(0, 200) : ''));
  return { clientId: String(j.client_id), clientSecret: j.client_secret ? String(j.client_secret) : '', authMethod: j.client_secret ? (j.token_endpoint_auth_method || 'client_secret_basic') : 'none' };
}

function authorizeUrl(d, client, { redirectUri, state, challenge }) {
  const q = { response_type: 'code', client_id: client.clientId, redirect_uri: redirectUri, state, code_challenge: challenge, code_challenge_method: 'S256', resource: d.resource };
  if (d.scope) q.scope = d.scope;
  return d.authorizationEndpoint + (d.authorizationEndpoint.includes('?') ? '&' : '?') + new URLSearchParams(q);
}

// a POST to the token address → { access_token, refresh_token, expiresAt }
async function tokenRequest(tokenEndpoint, client, params, f = fetch) {
  if (!httpsOnly(tokenEndpoint)) throw new Error('its sign-in address is not https');
  const body = new URLSearchParams(params), headers = { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' };
  if (client.clientSecret && client.authMethod === 'client_secret_post') { body.set('client_id', client.clientId); body.set('client_secret', client.clientSecret); }
  else if (client.clientSecret) headers.Authorization = 'Basic ' + Buffer.from(encodeURIComponent(client.clientId) + ':' + encodeURIComponent(client.clientSecret)).toString('base64');
  else body.set('client_id', client.clientId);
  const r = await f(tokenEndpoint, { method: 'POST', headers, body: body.toString(), signal: TIMEOUT() });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j || !j.access_token) {
    const e = new Error((j && String(j.error_description || j.error || '').slice(0, 200)) || 'HTTP ' + r.status);
    e.gone = !!(j && j.error === 'invalid_grant') || r.status === 401; // the sign-in is over: he has to connect again
    throw e;
  }
  const secs = Number(j.expires_in);
  return { access_token: String(j.access_token), refresh_token: j.refresh_token ? String(j.refresh_token) : '', expiresAt: secs > 0 ? Date.now() + secs * 1000 : 0 };
}
const exchange = (d, client, { code, verifier, redirectUri }, f) =>
  tokenRequest(d.tokenEndpoint, client, { grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: redirectUri, resource: d.resource }, f);

const client = (s) => ({ clientId: s.clientId, clientSecret: s.clientSecret || '', authMethod: s.authMethod || 'none' });
// does a saved sign-in need a fresh token before a run? (no expiry given: used until the server says no)
const stale = (s, now = Date.now()) => !!(s && s.expiresAt && s.expiresAt - now < 5 * 60 * 1000);
/* A fresh access token from the saved refresh token → the fields to save over the old ones. Throws (e.gone when
   he has to connect again). A server may hand back a new refresh token: the old one is then dead. */
async function refresh(s, f = fetch) {
  if (!s || !s.refresh_token || !s.tokenEndpoint || !s.clientId) { const e = new Error('no way to renew this sign-in'); e.gone = true; throw e; }
  const t = await tokenRequest(s.tokenEndpoint, client(s), { grant_type: 'refresh_token', refresh_token: s.refresh_token, resource: s.resource || s.url }, f);
  return { access_token: t.access_token, refresh_token: t.refresh_token || s.refresh_token, expiresAt: t.expiresAt };
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const PAGE = (title, text) => '<!doctype html><meta charset="utf-8"><title>' + esc(title) + '</title><body style="font:16px system-ui;margin:48px auto;max-width:420px;color:#222">' +
  '<h2 style="margin:0 0 8px">' + esc(title) + '</h2><p>' + esc(text) + '</p></body>';

// listens on this computer only, on `port` (0: any free one) → { port, close }, or null when that port is taken
function listen(port, onRequest) {
  return new Promise((resolve) => {
    const server = http.createServer(onRequest);
    server.once('error', () => resolve(null));
    server.listen(port, '127.0.0.1', () => {
      const p = server.address().port;
      // a browser may look up "localhost" as ::1 first: answer there too when this computer has it
      const six = http.createServer(onRequest);
      six.once('error', () => {});
      six.listen(p, '::1');
      resolve({ port: p, close() { try { server.close(); } catch (e) {} try { six.close(); } catch (e) {} } });
    });
  });
}

/* The whole sign-in, once. saved: what an earlier sign-in to this app kept (its client is used again when the
   same local port is free, so the app is not registered anew each time).
   → { ok: true, app: {...the fields to save} } | { ok: true, open: true } | { ok: false, error } */
const running = new Map();
function connect({ url, name, saved, openExternal, fetch: f = fetch, timeoutMs = 5 * 60 * 1000 }) {
  if (running.has(url)) return running.get(url);
  const p = (async () => {
    let d;
    try { d = await discover(url, f); } catch (e) { return { ok: false, error: e.message }; }
    if (d.open) return { ok: true, open: true };
    const { verifier, challenge } = pkce(), state = crypto.randomBytes(16).toString('hex');
    let finish, timer;
    const answer = new Promise((resolve) => { finish = resolve; });
    const onRequest = (req, res) => {
      const u = new URL(req.url, 'http://localhost');
      if (u.pathname !== '/callback') { res.writeHead(404); res.end(); return; }
      const html = (code, title, text) => { res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(PAGE(title, text)); };
      if (u.searchParams.get('state') !== state) return html(400, 'Not this sign-in', 'This page is from another sign-in. Go back to Romulus and try again.');
      if (u.searchParams.get('error')) { html(200, 'Not connected', (name || 'The app') + ' was not connected. You can close this tab.'); return finish({ error: u.searchParams.get('error') === 'access_denied' ? 'you chose not to allow it' : String(u.searchParams.get('error_description') || u.searchParams.get('error')).slice(0, 200) }); }
      const code = u.searchParams.get('code');
      if (!code) return html(400, 'No code', 'The sign-in sent nothing back. Go back to Romulus and try again.');
      html(200, 'Connected', (name || 'The app') + ' is connected to Romulus. You can close this tab.');
      finish({ code });
    };
    // the port the saved client was registered for, else any free one (and then a new client)
    const had = saved && saved.clientId && saved.redirectPort && saved.registeredAt === d.registrationEndpoint ? saved : null;
    let port = had ? await listen(had.redirectPort, onRequest) : null;
    let cl = port ? client(had) : null;
    if (!port) port = await listen(0, onRequest);
    if (!port) return { ok: false, error: 'this computer would not open a local port for the sign-in' };
    const reused = !!cl; // a failure with the old client: agent/apps.js forgets it, so the next try registers afresh
    try {
      const redirectUri = 'http://localhost:' + port.port + '/callback';
      if (!cl) cl = await register(d.registrationEndpoint, redirectUri, f);
      timer = setTimeout(() => finish({ error: 'no answer from the browser in 5 minutes' }), timeoutMs);
      await openExternal(authorizeUrl(d, cl, { redirectUri, state, challenge }));
      const a = await answer;
      if (a.error) return { ok: false, error: a.error, reused };
      const t = await exchange(d, cl, { code: a.code, verifier, redirectUri }, f);
      return { ok: true, app: Object.assign({ url, clientId: cl.clientId, clientSecret: cl.clientSecret, authMethod: cl.authMethod, redirectPort: port.port,
        registeredAt: d.registrationEndpoint, tokenEndpoint: d.tokenEndpoint, resource: d.resource }, t) };
    } catch (e) { return { ok: false, error: e.message, reused }; }
    finally { clearTimeout(timer); setTimeout(() => port.close(), 500); } // after the "Connected" page has gone out
  })().finally(() => running.delete(url));
  running.set(url, p);
  return p;
}

module.exports = { discover, register, authorizeUrl, tokenRequest, exchange, refresh, stale, connect, metadataUrls, listen, PAGE };

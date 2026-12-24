/* Signing in to Spotify (the Apps page → Spotify). Spotify lets no new app register itself, so he makes one at
   developer.spotify.com with the redirect URI agent/spotify-tools.js names (REDIRECT) and pastes its Client ID.
   With that: PKCE (no secret), his browser opens Spotify's own sign-in, and the answer comes back to this computer
   only, on that one port, for five minutes. What is kept (agent/apps.js saves it in config.json, where
   main/store.js encrypts the tokens) is enough to get a fresh token later without his browser (refresh).
   No Electron here, so it can be tested on its own: fetch and the browser opener are passed in. */
const crypto = require('crypto');
const auth = require('./apps-auth');
const { pkce } = require('./openrouter-connect');
const sp = require('./spotify-tools');

const client = (clientId) => ({ clientId, clientSecret: '', authMethod: 'none' });

let running = null;
/* → { ok: true, app: { clientId, tokenEndpoint, access_token, refresh_token, expiresAt } } | { ok: false, error } */
function signIn({ clientId, openExternal, fetch: f = fetch, timeoutMs = 5 * 60 * 1000 }) {
  if (running) return running;
  running = (async () => {
    const { verifier, challenge } = pkce(), state = crypto.randomBytes(16).toString('hex');
    let finish, timer;
    const answer = new Promise((resolve) => { finish = resolve; });
    const onRequest = (req, res) => {
      const u = new URL(req.url, 'http://127.0.0.1');
      if (u.pathname !== '/callback') { res.writeHead(404); res.end(); return; }
      const html = (code, title, text) => { res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(auth.PAGE(title, text)); };
      if (u.searchParams.get('state') !== state) return html(400, 'Not this sign-in', 'This page is from another sign-in. Go back to Romulus and try again.');
      if (u.searchParams.get('error')) { html(200, 'Not connected', 'Spotify was not connected. You can close this tab.'); return finish({ error: u.searchParams.get('error') === 'access_denied' ? 'you chose not to allow it' : String(u.searchParams.get('error')).slice(0, 200) }); }
      const code = u.searchParams.get('code');
      if (!code) return html(400, 'No code', 'The sign-in sent nothing back. Go back to Romulus and try again.');
      html(200, 'Connected', 'Spotify is connected to Romulus. You can close this tab.');
      finish({ code });
    };
    const port = await auth.listen(sp.PORT, onRequest);
    if (!port) return { ok: false, error: 'port ' + sp.PORT + ' on this computer is in use: close what is using it and try again' };
    try {
      timer = setTimeout(() => finish({ error: 'no answer from the browser in 5 minutes' }), timeoutMs);
      await openExternal(sp.authorizeUrl(clientId, state, challenge));
      const a = await answer;
      if (a.error) return { ok: false, error: /redirect/i.test(a.error) ? 'Spotify did not take the redirect URI: add ' + sp.REDIRECT + ' to your app exactly' : a.error };
      const t = await auth.tokenRequest(sp.TOKEN, client(clientId), { grant_type: 'authorization_code', code: a.code, code_verifier: verifier, redirect_uri: sp.REDIRECT }, f);
      return { ok: true, app: Object.assign({ clientId, tokenEndpoint: sp.TOKEN }, t) };
    } catch (e) {
      return { ok: false, error: /invalid_client|INVALID_CLIENT/i.test(e.message) ? 'Spotify did not know that Client ID' : e.message };
    } finally { clearTimeout(timer); setTimeout(() => port.close(), 500); }
  })().finally(() => { running = null; });
  return running;
}

// a fresh token from the saved refresh token → the fields to save (throws; e.gone when he has to connect again)
async function refresh(s, f = fetch) {
  if (!s || !s.refresh_token || !s.clientId) { const e = new Error('no way to renew this sign-in'); e.gone = true; throw e; }
  const t = await auth.tokenRequest(sp.TOKEN, client(s.clientId), { grant_type: 'refresh_token', refresh_token: s.refresh_token }, f);
  return { access_token: t.access_token, refresh_token: t.refresh_token || s.refresh_token, expiresAt: t.expiresAt }; // a new refresh token makes the old one dead
}

module.exports = { signIn, refresh };

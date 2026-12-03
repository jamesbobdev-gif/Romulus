/* His Spotify, for the Agent (the Apps page → Spotify). Not a company MCP server: these tools call Spotify's own
   Web API with his token, from inside agent/apps-mcp.js, under the same three rules:
   - read: what is playing, his devices, search, his playlists, recently played, his top songs. Playback (play,
     pause, skip, queue, volume, shuffle) counts as reading too: it changes nothing he keeps, and it is what he
     connected it for.
   - change: making a playlist, adding songs to one (when he let Spotify make changes, or his yes started the run).
   - final: taking songs out of a playlist (only after his yes).
   Signing in: Spotify lets no new app register itself, so he makes one at developer.spotify.com with REDIRECT as
   its redirect URI and pastes its Client ID; agent/spotify-auth.js signs in with that (PKCE, no secret).
   Controlling playback needs Spotify Premium and Spotify open on some device.
   Plain node, no packages: the runner copies it out next to apps-mcp.js. */

const API = 'https://api.spotify.com/v1';
const AUTHORIZE = 'https://accounts.spotify.com/authorize';
const TOKEN = 'https://accounts.spotify.com/api/token';
const PORT = 43821; // Spotify takes only the exact redirect URI he registered, so the port is fixed
const REDIRECT = 'http://127.0.0.1:' + PORT + '/callback'; // Spotify refuses "localhost": a loopback address it must be
const SCOPES = ['user-read-playback-state', 'user-modify-playback-state', 'user-read-currently-playing', 'user-read-recently-played',
  'user-top-read', 'playlist-read-private', 'playlist-read-collaborative', 'playlist-modify-private', 'playlist-modify-public', 'user-read-private'];
const RESULT_MAX = 40000;

// what he pastes → the Client ID (32 letters and digits) or ''
function clientIdOf(raw) {
  const s = String(raw || '').trim();
  return /^[0-9a-f]{32}$/i.test(s) ? s : '';
}
function authorizeUrl(clientId, state, challenge) {
  return AUTHORIZE + '?' + new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: REDIRECT, state,
    code_challenge_method: 'S256', code_challenge: challenge, scope: SCOPES.join(' ') });
}

/* ---------- the tools ---------- */
const LIMIT = { type: 'integer', minimum: 1, maximum: 50, description: 'How many (default 10)' };
const DEVICE = { type: 'string', description: 'A device id from devices (leave out: the one playing now)' };
const TOOLS = [
  { name: 'now_playing', cls: 'read', description: 'What is playing on his Spotify now, on which device, and whether it is paused.', inputSchema: { type: 'object', properties: {} } },
  { name: 'devices', cls: 'read', description: 'His devices with Spotify open (phone, computer, speaker), and which is active.', inputSchema: { type: 'object', properties: {} } },
  { name: 'search', cls: 'read', description: 'Search Spotify for songs, albums, artists or playlists. Gives each one\'s uri for play, queue and add_to_playlist.',
    inputSchema: { type: 'object', properties: { query: { type: 'string' }, type: { type: 'string', enum: ['track', 'album', 'artist', 'playlist'], description: 'Default track' }, limit: LIMIT }, required: ['query'] } },
  { name: 'my_playlists', cls: 'read', description: 'His own and followed playlists.', inputSchema: { type: 'object', properties: { limit: LIMIT, offset: { type: 'integer', minimum: 0 } } } },
  { name: 'playlist_songs', cls: 'read', description: 'The songs in one playlist.',
    inputSchema: { type: 'object', properties: { playlist_id: { type: 'string' }, limit: LIMIT, offset: { type: 'integer', minimum: 0 } }, required: ['playlist_id'] } },
  { name: 'recently_played', cls: 'read', description: 'The songs he played last.', inputSchema: { type: 'object', properties: { limit: LIMIT } } },
  { name: 'top', cls: 'read', description: 'His most played songs or artists.',
    inputSchema: { type: 'object', properties: { type: { type: 'string', enum: ['tracks', 'artists'] }, time_range: { type: 'string', enum: ['short_term', 'medium_term', 'long_term'], description: 'About 4 weeks, 6 months, or a year (default medium_term)' }, limit: LIMIT } } },
  { name: 'play', cls: 'read', description: 'Play on his Spotify. Give uris (songs, played in order), or context_uri (an album, artist or playlist), or a query (the first song found plays). With none of them, carries on where it paused.',
    inputSchema: { type: 'object', properties: { uris: { type: 'array', items: { type: 'string' } }, context_uri: { type: 'string' }, query: { type: 'string' }, device_id: DEVICE } } },
  { name: 'pause', cls: 'read', description: 'Pause his Spotify.', inputSchema: { type: 'object', properties: { device_id: DEVICE } } },
  { name: 'next', cls: 'read', description: 'Skip to the next song.', inputSchema: { type: 'object', properties: { device_id: DEVICE } } },
  { name: 'previous', cls: 'read', description: 'Go back to the song before.', inputSchema: { type: 'object', properties: { device_id: DEVICE } } },
  { name: 'queue', cls: 'read', description: 'Put a song next in his queue (its uri, from search).', inputSchema: { type: 'object', properties: { uri: { type: 'string' }, device_id: DEVICE }, required: ['uri'] } },
  { name: 'volume', cls: 'read', description: 'Set the volume, 0 to 100.', inputSchema: { type: 'object', properties: { percent: { type: 'integer', minimum: 0, maximum: 100 }, device_id: DEVICE }, required: ['percent'] } },
  { name: 'shuffle', cls: 'read', description: 'Turn shuffle on or off.', inputSchema: { type: 'object', properties: { on: { type: 'boolean' }, device_id: DEVICE }, required: ['on'] } },
  { name: 'create_playlist', cls: 'change', description: 'Make a new playlist of his (private unless he asked for public). Then add_to_playlist fills it.',
    inputSchema: { type: 'object', properties: { name: { type: 'string' }, description: { type: 'string' }, public: { type: 'boolean' } }, required: ['name'] } },
  { name: 'add_to_playlist', cls: 'change', description: 'Add songs (their uris) to one of his playlists.',
    inputSchema: { type: 'object', properties: { playlist_id: { type: 'string' }, uris: { type: 'array', items: { type: 'string' } } }, required: ['playlist_id', 'uris'] } },
  { name: 'remove_from_playlist', cls: 'final', description: 'Take songs (their uris) out of one of his playlists.',
    inputSchema: { type: 'object', properties: { playlist_id: { type: 'string' }, uris: { type: 'array', items: { type: 'string' } } }, required: ['playlist_id', 'uris'] } },
];
const callClass = (name) => (TOOLS.find((t) => t.name === name) || {}).cls || { error: 'There is no Spotify tool called ' + name + '.' };

/* ---------- talking to Spotify ---------- */
const URI = /^spotify:(track|episode|album|artist|playlist|show):[A-Za-z0-9]{1,40}$/;
const ID = /^[A-Za-z0-9]{1,40}$/;
// a playlist's id, a spotify:playlist: uri, or its open.spotify.com link → the id, or ''
const idOf = (s) => { const m = String(s || '').trim().match(/^(?:spotify:playlist:|https:\/\/open\.spotify\.com\/(?:[a-z-]+\/)?playlist\/)?([A-Za-z0-9]{1,40})(?:\?.*)?$/); return m ? m[1] : ''; };
const num = (v, d, lo, hi) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };

async function api(app, method, path, { query, body } = {}, f = fetch) {
  const q = query ? '?' + new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, String(v)])) : '';
  let r;
  try {
    r = await f(API + path + (q === '?' ? '' : q), { method, signal: AbortSignal.timeout(30000),
      headers: Object.assign({ Authorization: 'Bearer ' + (app.token || ''), Accept: 'application/json' }, body ? { 'Content-Type': 'application/json' } : {}),
      body: body ? JSON.stringify(body) : undefined });
  } catch (e) { throw new Error('Spotify could not be reached'); }
  if (r.status === 204 || r.status === 202) return null;
  let j = null; try { j = await r.json(); } catch (e) {}
  if (r.ok) return j;
  const why = String((j && j.error && (j.error.reason || j.error.message)) || '');
  if (r.status === 401) throw new Error('Spotify turned the sign-in down: he can connect Spotify again in the Apps tab');
  if (/PREMIUM_REQUIRED/i.test(why) || (r.status === 403 && /premium/i.test(why))) throw new Error('Controlling playback needs Spotify Premium');
  if (/NO_ACTIVE_DEVICE/i.test(why) || (r.status === 404 && /device/i.test(why))) throw new Error('Spotify is not open on any of his devices: ask him to open Spotify on his phone or computer, then try again');
  if (r.status === 429) throw new Error('Spotify says too many requests at once: wait a little');
  throw new Error('Spotify answered with an error (' + r.status + (why ? ': ' + why.slice(0, 160) : '') + ')');
}

// the few fields worth reading back
const artists = (a) => (a || []).map((x) => x && x.name).filter(Boolean).join(', ');
const song = (t) => t && { name: t.name, artists: artists(t.artists), album: t.album && t.album.name, uri: t.uri };
const item = (type, x) => !x ? null : type === 'track' ? song(x) : type === 'album' ? { name: x.name, artists: artists(x.artists), year: String(x.release_date || '').slice(0, 4), uri: x.uri }
  : type === 'artist' ? { name: x.name, uri: x.uri } : { name: x.name, by: x.owner && x.owner.display_name, songs: x.tracks && x.tracks.total, id: x.id, uri: x.uri };
const devQuery = (a) => a.device_id ? { device_id: String(a.device_id) } : undefined;

async function run(app, name, a, f) {
  switch (name) {
    case 'now_playing': {
      const p = await api(app, 'GET', '/me/player', {}, f);
      if (!p || !p.item) return { playing: false, note: 'Nothing is playing' + (p && p.device ? ' on ' + p.device.name : '') };
      return { playing: !!p.is_playing, song: song(p.item), device: p.device && p.device.name, volume: p.device && p.device.volume_percent, shuffle: p.shuffle_state, at_seconds: Math.round((p.progress_ms || 0) / 1000) };
    }
    case 'devices': {
      const d = await api(app, 'GET', '/me/player/devices', {}, f);
      return { devices: ((d && d.devices) || []).map((x) => ({ id: x.id, name: x.name, type: x.type, active: x.is_active, volume: x.volume_percent })) };
    }
    case 'search': {
      const type = ['track', 'album', 'artist', 'playlist'].includes(a.type) ? a.type : 'track';
      if (!String(a.query || '').trim()) throw new Error('Say what to search for.');
      const j = await api(app, 'GET', '/search', { query: { q: String(a.query).slice(0, 200), type, limit: num(a.limit, 10, 1, 50) } }, f);
      return { results: (((j || {})[type + 's'] || {}).items || []).filter(Boolean).map((x) => item(type, x)) };
    }
    case 'my_playlists': {
      const j = await api(app, 'GET', '/me/playlists', { query: { limit: num(a.limit, 20, 1, 50), offset: num(a.offset, 0, 0, 10000) } }, f);
      return { total: j && j.total, playlists: ((j && j.items) || []).filter(Boolean).map((x) => item('playlist', x)) };
    }
    case 'playlist_songs': {
      const id = idOf(a.playlist_id); if (!id) throw new Error('Give the playlist\'s id (from my_playlists).');
      const j = await api(app, 'GET', '/playlists/' + id + '/tracks', { query: { limit: num(a.limit, 50, 1, 50), offset: num(a.offset, 0, 0, 10000) } }, f);
      return { total: j && j.total, songs: ((j && j.items) || []).map((x) => song(x && (x.track || x.item))).filter(Boolean) };
    }
    case 'recently_played': {
      const j = await api(app, 'GET', '/me/player/recently-played', { query: { limit: num(a.limit, 20, 1, 50) } }, f);
      return { songs: ((j && j.items) || []).map((x) => Object.assign(song(x.track) || {}, { played_at: x.played_at })) };
    }
    case 'top': {
      const type = a.type === 'artists' ? 'artists' : 'tracks';
      const range = ['short_term', 'medium_term', 'long_term'].includes(a.time_range) ? a.time_range : 'medium_term';
      const j = await api(app, 'GET', '/me/top/' + type, { query: { time_range: range, limit: num(a.limit, 10, 1, 50) } }, f);
      return { [type]: ((j && j.items) || []).map((x) => item(type === 'artists' ? 'artist' : 'track', x)) };
    }
    case 'play': {
      let uris = Array.isArray(a.uris) ? a.uris.map(String).filter((u) => URI.test(u) && /^spotify:(track|episode):/.test(u)).slice(0, 100) : [];
      const ctx = URI.test(String(a.context_uri || '')) && /^spotify:(album|artist|playlist|show):/.test(a.context_uri) ? a.context_uri : '';
      let picked = null;
      if (!uris.length && !ctx && String(a.query || '').trim()) {
        const j = await api(app, 'GET', '/search', { query: { q: String(a.query).slice(0, 200), type: 'track', limit: 1 } }, f);
        const t = ((j && j.tracks && j.tracks.items) || [])[0];
        if (!t) throw new Error('Nothing on Spotify matched "' + String(a.query).slice(0, 80) + '".');
        uris = [t.uri]; picked = song(t);
      }
      const body = uris.length ? { uris } : ctx ? { context_uri: ctx } : null;
      await api(app, 'PUT', '/me/player/play', { query: devQuery(a), body }, f);
      return { done: true, playing: picked || (uris.length ? uris.length + ' song(s)' : ctx || 'where it paused') };
    }
    case 'pause': await api(app, 'PUT', '/me/player/pause', { query: devQuery(a) }, f); return { done: true };
    case 'next': await api(app, 'POST', '/me/player/next', { query: devQuery(a) }, f); return { done: true };
    case 'previous': await api(app, 'POST', '/me/player/previous', { query: devQuery(a) }, f); return { done: true };
    case 'queue': {
      if (!URI.test(String(a.uri || '')) || !/^spotify:(track|episode):/.test(a.uri)) throw new Error('Give a song\'s uri (spotify:track:...), from search.');
      await api(app, 'POST', '/me/player/queue', { query: Object.assign({ uri: a.uri }, devQuery(a)) }, f); return { done: true };
    }
    case 'volume': await api(app, 'PUT', '/me/player/volume', { query: Object.assign({ volume_percent: num(a.percent, 50, 0, 100) }, devQuery(a)) }, f); return { done: true };
    case 'shuffle': await api(app, 'PUT', '/me/player/shuffle', { query: Object.assign({ state: !!a.on }, devQuery(a)) }, f); return { done: true };
    case 'create_playlist': {
      const n = String(a.name || '').trim().slice(0, 100); if (!n) throw new Error('Give the playlist a name.');
      const j = await api(app, 'POST', '/me/playlists', { body: { name: n, description: String(a.description || '').slice(0, 300), public: a.public === true } }, f);
      return { made: item('playlist', j) };
    }
    case 'add_to_playlist': case 'remove_from_playlist': {
      const id = idOf(a.playlist_id); if (!id) throw new Error('Give the playlist\'s id (from my_playlists).');
      const uris = (Array.isArray(a.uris) ? a.uris : []).map(String).filter((u) => URI.test(u) && /^spotify:(track|episode):/.test(u)).slice(0, 100);
      if (!uris.length) throw new Error('Give the songs\' uris (spotify:track:...), from search.');
      if (name === 'add_to_playlist') await api(app, 'POST', '/playlists/' + id + '/tracks', { body: { uris } }, f);
      else await api(app, 'DELETE', '/playlists/' + id + '/tracks', { body: { tracks: uris.map((uri) => ({ uri })) } }, f);
      return { done: true, songs: uris.length };
    }
    default: throw new Error('There is no Spotify tool called ' + name + '.');
  }
}
// one call → an MCP tool result
async function call(app, name, args, f = fetch) {
  const a = args && typeof args === 'object' ? args : {};
  let text = JSON.stringify(await run(app, name, a, f), null, 1);
  if (text.length > RESULT_MAX) text = text.slice(0, RESULT_MAX) + '\n[… cut off here: ask for fewer]';
  return { content: [{ type: 'text', text }] };
}
// does this token work? → his Spotify name, or throws
async function check(app, f = fetch) {
  const me = await api(app, 'GET', '/me', {}, f);
  return String((me && (me.display_name || me.id)) || 'Spotify');
}

module.exports = { API, TOKEN, PORT, REDIRECT, SCOPES, clientIdOf, authorizeUrl, TOOLS, callClass, call, check, api, idOf };

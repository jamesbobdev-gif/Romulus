const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const sp = require('../agent/spotify-tools');
const catalog = require('../agent/apps-catalog');
const mcp = require('../agent/apps-mcp');

test('the Client ID and the sign-in address', () => {
  assert.strictEqual(sp.clientIdOf(' 0123456789abcdef0123456789ABCDEF '), '0123456789abcdef0123456789ABCDEF');
  assert.strictEqual(sp.clientIdOf('not-an-id'), '');
  const u = new URL(sp.authorizeUrl('a'.repeat(32), 'st', 'ch'));
  assert.strictEqual(u.origin, 'https://accounts.spotify.com');
  assert.strictEqual(u.searchParams.get('redirect_uri'), sp.REDIRECT);
  assert.match(sp.REDIRECT, /^http:\/\/127\.0\.0\.1:\d+\/callback$/, 'Spotify refuses localhost');
  assert.strictEqual(u.searchParams.get('code_challenge_method'), 'S256');
  assert.match(u.searchParams.get('scope'), /user-modify-playback-state/);
});

test('which tasks name Spotify', () => {
  const on = { spotify: {} };
  const w = (title) => catalog.wanted({ title }, on);
  assert.deepStrictEqual(w('play some jazz music'), ['spotify']);
  assert.deepStrictEqual(w('skip this song'), ['spotify']);
  assert.deepStrictEqual(w('make me a Spotify playlist for the gym'), ['spotify']);
  assert.deepStrictEqual(w('play soccer at 5'), []);
  assert.deepStrictEqual(w('buy milk'), []);
  // connected on its own: not through Zapier as well
  assert.deepStrictEqual(catalog.wanted({ title: 'spotify: pause' }, { spotify: {}, zapier: {} }), ['spotify']);
  assert.deepStrictEqual(catalog.wanted({ title: 'spotify: pause' }, { zapier: {} }), ['zapier']);
});

test('playback goes through; playlists follow his setting; removing waits for his yes', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spot-'));
  const file = path.join(dir, 'apps.json');
  const write = (changes) => fs.writeFileSync(file, JSON.stringify([{ id: 'spotify', name: 'Spotify', spotify: true, token: 'tok', changes, final: false }]));
  const realFetch = global.fetch, sent = [];
  global.fetch = async (url, o) => {
    assert.strictEqual(o.headers.Authorization, 'Bearer tok');
    const u = new URL(url); sent.push(o.method + ' ' + u.pathname);
    if (u.pathname === '/v1/me') return { ok: true, status: 200, json: async () => ({ display_name: 'Sam' }) };
    if (u.pathname === '/v1/search') return { ok: true, status: 200, json: async () => ({ tracks: { items: [{ name: 'So What', uri: 'spotify:track:abc123', artists: [{ name: 'Miles Davis' }], album: { name: 'Kind of Blue' } }] } }) };
    if (u.pathname === '/v1/me/player/play') { assert.deepStrictEqual(JSON.parse(o.body), { uris: ['spotify:track:abc123'] }); return { ok: true, status: 204 }; }
    if (u.pathname === '/v1/me/player/pause') return { ok: false, status: 404, json: async () => ({ error: { status: 404, message: 'Player command failed: No active device found', reason: 'NO_ACTIVE_DEVICE' } }) };
    return { ok: true, status: 201, json: async () => ({ snapshot_id: 'x' }) };
  };
  process.env.APPS_FILE = file; process.env.APPS_FINAL = '0';
  const add = { playlist_id: 'pl1', uris: ['spotify:track:abc123'] };
  try {
    write(false); mcp.state.clear();
    const names = (await mcp.listTools()).map((t) => t.name);
    assert.ok(names.includes('spotify__play') && names.includes('spotify__search') && names.includes('spotify__remove_from_playlist'));
    const played = await mcp.call('spotify__play', { query: 'so what miles davis' });
    assert.match(played.content[0].text, /So What/);
    await assert.rejects(mcp.call('spotify__pause', {}), /not open on any of his devices/);
    await assert.rejects(mcp.call('spotify__add_to_playlist', add), /waits for his yes/);
    write(true); mcp.state.clear(); await mcp.listTools();
    await mcp.call('spotify__add_to_playlist', add);
    await assert.rejects(mcp.call('spotify__remove_from_playlist', add), /waits for his yes/);
    process.env.APPS_FINAL = '1'; write(false); mcp.state.clear(); await mcp.listTools();
    await mcp.call('spotify__remove_from_playlist', add);
    assert.strictEqual(sent.filter((s) => s === 'DELETE /v1/playlists/pl1/tracks').length, 1, 'refused calls never reach Spotify');
    assert.strictEqual(sent.filter((s) => s === 'POST /v1/playlists/pl1/tracks').length, 1);
  } finally { global.fetch = realFetch; delete process.env.APPS_FILE; delete process.env.APPS_FINAL; mcp.state.clear(); }
});

test('playlist ids from a link or uri', () => {
  assert.strictEqual(sp.idOf('https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M?si=abc'), '37i9dQZF1DXcBWIGoYBM5M');
  assert.strictEqual(sp.idOf('spotify:playlist:37i9dQZF1DXcBWIGoYBM5M'), '37i9dQZF1DXcBWIGoYBM5M');
  assert.strictEqual(sp.idOf('a/b c'), '');
});

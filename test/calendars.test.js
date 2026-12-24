// Calendar accounts (agent/calendars.js): what Google is sent when an event changes, and signing in again.
const test = require('node:test');
const assert = require('node:assert');
const calendars = require('../agent/calendars');

const soon = () => Date.now() + 3600 * 1000;
// a config kept in memory, and fetch answered by `answer(url, init)`
async function withAccounts(cfg, answer, fn) {
  const real = global.fetch, seen = [];
  let opened;
  const io = { readConfig: () => JSON.parse(JSON.stringify(cfg)), writeConfig: (c) => { Object.keys(cfg).forEach((k) => delete cfg[k]); Object.assign(cfg, c); },
    clients: () => ({ google: { clientId: 'built-in', clientSecret: 's' } }), openExternal: async (u) => { opened(u); } };
  calendars.init(io);
  global.fetch = async (url, init) => {
    if (/^http:\/\/127\.0\.0\.1/.test(url)) return real(url, init);
    seen.push({ url: String(url), method: init.method, body: init.body });
    const a = answer(String(url), init);
    return { ok: true, status: 200, json: async () => a };
  };
  try { return await fn(seen, () => new Promise((r) => { opened = r; })); } finally { global.fetch = real; }
}

test('Google: an event switched between all day and a time drops the one it had', async () => {
  const cfg = { calAccounts: [{ id: 'g-1', provider: 'google', email: 'me@example.com', tokens: { access_token: 't', refresh_token: 'r', expiry_date: soon() } }] };
  await withAccounts(cfg, () => ({ id: 'e1' }), async (seen) => {
    const sent = () => JSON.parse(seen[seen.length - 1].body);
    await calendars.editViewEvent('g-1|primary', 'e1', { when: { allDay: true, date: '2026-12-24', endDate: '2026-12-25' } });
    assert.deepStrictEqual(sent(), { start: { date: '2026-12-24', dateTime: null, timeZone: null }, end: { date: '2026-12-25', dateTime: null, timeZone: null } });
    await calendars.putEvent('g-1|primary', 'e1', { summary: 'Call', allDay: false, start: '2026-12-24T15:00:00', end: '2026-12-24T15:30:00', tz: 'UTC' });
    assert.deepStrictEqual(sent().start, { dateTime: '2026-12-24T15:00:00', timeZone: 'UTC', date: null });
    await calendars.putEvent('g-1|primary', null, { summary: 'Call', allDay: true, date: '2026-12-24', endDate: '2026-12-25' });
    assert.strictEqual(seen[seen.length - 1].method, 'POST');
    assert.deepStrictEqual(sent().start, { date: '2026-12-24' }); // a new one has nothing to drop
  });
});

test('signing in again keeps the sign-in it was made with, not an older one of his own', async () => {
  const cfg = { calAccounts: [{ id: 'g-1', provider: 'google', email: 'me@example.com', clientId: 'his-own', clientSecret: 'x', tokens: {} }] };
  const idToken = 'h.' + Buffer.from(JSON.stringify({ email: 'me@example.com' })).toString('base64url') + '.s';
  await withAccounts(cfg, () => ({ access_token: 'a', refresh_token: 'r', expires_in: 0, id_token: idToken, scope: '' }), async (seen, page) => {
    const real = global.setTimeout; // sign-in gives up after three minutes: that wait must not hold the test run open
    global.setTimeout = (f, ms, ...a) => { const t = real(f, ms, ...a); if (ms > 60000) t.unref(); return t; };
    const url = page(), done = calendars.connect('google');
    global.setTimeout = real;
    const u = new URL(await url);
    await fetch(u.searchParams.get('redirect_uri') + '?code=c&state=' + u.searchParams.get('state'));
    assert.strictEqual((await done).ok, true);
    assert.strictEqual(cfg.calAccounts.length, 1);
    await calendars.tokenFor('g-1'); // the token has run out: renewed with the client that got it
    assert.match(String(seen[seen.length - 1].body), /client_id=built-in&/);
  });
});

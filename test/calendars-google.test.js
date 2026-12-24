// Reading a Google calendar's events (agent/calendars.js): every page of them, not only the first.
const test = require('node:test');
const assert = require('node:assert');
const { google } = require('../agent/calendars');
const { googlePages } = require('../agent/google-pages');

const ev = (n) => ({ id: 'e' + n, summary: 'Event ' + n, start: { dateTime: '2026-12-03T15:00:00Z' }, end: { dateTime: '2026-12-03T16:00:00Z' } });

test('a calendar with more events than one page holds is read to the end', async () => {
  const asked = [];
  const g = Object.assign({}, google, {
    async api(token, method, url) {
      asked.push(url);
      if (!/pageToken=/.test(url)) return { items: [ev(1), ev(2)], nextPageToken: 'p 2' };
      return { items: [ev(3), { id: 'x', status: 'cancelled', start: {}, end: {} }] };
    },
  });
  const got = await g.events('tok', 'primary', new Date('2026-12-01T00:00:00Z'), new Date('2027-03-01T00:00:00Z'));
  assert.deepStrictEqual(got.map((e) => e.id), ['e1', 'e2', 'e3']);
  assert.strictEqual(asked.length, 2);
  assert.ok(asked[1].endsWith('&pageToken=p%202'));
});

test('it stops after four pages however many more there are', async () => {
  let calls = 0;
  const g = Object.assign({}, google, { async api() { calls++; return { items: [ev(calls)], nextPageToken: 'more' }; } });
  assert.strictEqual((await g.events('tok', 'primary', new Date(), new Date())).length, 4);
  assert.strictEqual(calls, 4);
});

test('googlePages joins the pages and passes the token on, escaped', async () => {
  const asked = [];
  const got = await googlePages(async (url) => { asked.push(url); return asked.length === 1 ? { items: [1], nextPageToken: 'a/b' } : { items: [2] }; }, 'x?y=1');
  assert.deepStrictEqual(got, [1, 2]);
  assert.deepStrictEqual(asked, ['x?y=1', 'x?y=1&pageToken=a%2Fb']);
  assert.deepStrictEqual(await googlePages(async () => null, 'x?y=1'), []);
});

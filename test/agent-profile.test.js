// The Agent's profile: which Settings section sits on which row, and the list of tasks that run by themselves
// (renderer/js/agent-profile.js).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { AP_PAGES, apPageOf, apScheduled, apStatusLine } = require('../renderer/js/agent-profile.js');

const html = fs.readFileSync(path.join(__dirname, '../renderer/index.html'), 'utf8');

test('every section a row names is on the page, and on one row only', () => {
  const seen = {};
  AP_PAGES.forEach((p) => (p.secs || []).forEach((id) => {
    assert.ok(html.includes('id="' + id + '"'), id + ' is in index.html');
    assert.ok(!seen[id], id + ' is on one row');
    seen[id] = 1;
    assert.strictEqual(apPageOf(id), p.id);
  }));
  assert.strictEqual(apPageOf('syncSection'), '');
});

test('every setting in the Agent and About you groups has a row, so none is left with no way in', () => {
  ['agentGroup', 'aboutGroup'].forEach((g) => {
    const from = html.indexOf('id="' + g + '"');
    const body = html.slice(from, html.indexOf('\n    </details>', from));
    const ids = [...body.matchAll(/^ {6}<(?:div|details) class="settings-sub[^"]*" id="([^"]+)"/gm)].map((m) => m[1]);
    assert.ok(ids.length > 2, g + ' has its sections');
    ids.forEach((id) => assert.ok(apPageOf(id), id + ' has a row on the profile'));
  });
});

test('Scheduled lists the Agent tasks that repeat, soonest first, then the ones waiting on something', () => {
  const tasks = [
    { id: 'a', ws: 'agent', title: 'Weekly news', repeat: { every: 'week' }, nextRun: 300 },
    { id: 'b', ws: 'agent', title: 'Morning brief', repeat: { every: 'day' }, nextRun: 100, done: true }, // done since its last run, still repeats
    { id: 'c', ws: 'personal', title: 'Pay rent', recur: { every: 'month' } },
    { id: 'd', ws: 'agent', title: 'Tell me when the bill comes', trigger: { kind: 'mail', what: 'bill' } },
    { id: 'e', ws: 'agent', title: 'Old watch', trigger: { kind: 'page' }, done: true },
    { id: 'f', ws: 'agent', title: 'One-off' },
  ];
  assert.deepStrictEqual(apScheduled(tasks).map((t) => t.id), ['b', 'a', 'd']);
  assert.deepStrictEqual(apScheduled(null), []);
});

test('the line under his name says what he is doing', () => {
  assert.strictEqual(apStatusLine([]), 'Nothing running');
  assert.strictEqual(apStatusLine([{ ws: 'agent', status: 'working' }, { ws: 'agent', status: 'needs-you' }, { ws: 'agent', status: 'needs-you' }, { ws: 'personal', status: 'working' }]),
    'Working on 1 task · 2 tasks are waiting on you');
});

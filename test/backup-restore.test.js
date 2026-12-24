const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

/* A restore as the Settings page runs it: backup.js with its buttons, the real merge from sync.js and
   history-trim.js, and a page with nothing else on it. */
const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'renderer', 'js', f), 'utf8');
const sync = read('sync.js');
const from = sync.indexOf('function canonTasks('), end = sync.indexOf('return {changedLocal:changedLocal,changedRemote:changedRemote};', from);
assert.ok(from > 0 && end > from, 'mergeRemoteWs is where this test expects it');
const mergeSrc = sync.slice(from, sync.indexOf('\n}', end) + 2);
const DAY = 86400000, NOW = Date.now();

function device() {
  const els = {};
  const $ = (id) => els[id] || (els[id] = { style: {}, on: {}, addEventListener(k, fn) { this.on[k] = fn; }, click() {} });
  const box = { state: { tasks: [], tombstones: [] }, $, document: {}, console, buzz() {}, taskWs: (t) => t.ws || 'personal',
    stableJson: (v) => JSON.stringify(v), fmRescue: (w) => w, rebuildSnap() {}, persist() {}, renderActive() {} };
  vm.createContext(box);
  vm.runInContext(read('history-trim.js') + '\n' + mergeSrc + '\n' + read('backup.js') +
    '\nthis.wsDoc=wsDoc; this.mergeRemoteWs=mergeRemoteWs; this.backupMake=backupMake;', box);
  box.restore = async (text) => {
    els.backupFile.files = [{ text: async () => text }];
    await els.backupFile.on.change();
    els.backupRestoreBtn.on.click();
    return els.backupStatus.textContent;
  };
  return box;
}
const plain = (x) => JSON.parse(JSON.stringify(x));
const said = (who, at) => ({ who, text: who + ' at ' + at, at });
// finished long ago: what was said before histFrom is no longer uploaded, one message since then is
const old = () => ({ id: 'a', title: 'Compare phone plans', ws: 'agent', done: true, status: 'done', subs: [], histFrom: NOW - 9 * DAY, updatedAt: NOW - 8 * DAY,
  history: [said('you', NOW - 30 * DAY), said('claude', NOW - 29 * DAY), said('you', NOW - 8 * DAY)] });

test('restoring a backup brings back a long-finished task with its whole conversation', async () => {
  const d = device();
  const file = JSON.stringify(d.backupMake({ tasks: [old()] }, NOW));
  assert.match(await d.restore(file), /1 task came back/);
  assert.deepStrictEqual(plain(d.state.tasks[0].history), old().history);
  assert.strictEqual(d.state.tasks[0].ws, 'agent');
});

test('the restored conversation still stays off the server, and the next sync neither loses it nor uploads again', async () => {
  const d = device();
  await d.restore(JSON.stringify(d.backupMake({ tasks: [old()] }, NOW)));
  const up = plain(d.wsDoc('agent'));
  assert.deepStrictEqual(up.tasks[0].history, [old().history[2]]);
  assert.ok(!('ws' in up.tasks[0]));
  const r = d.mergeRemoteWs(up, 'agent');
  assert.deepStrictEqual([r.changedLocal, r.changedRemote], [false, false]);
  assert.strictEqual(d.state.tasks[0].history.length, 3);
});

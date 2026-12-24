// The local lane while the app's own files have been replaced under it (main/app-files.js): it starts nothing.
const test = require('node:test');
const assert = require('node:assert');
const localLane = require('../agent/local-lane');
const routing = require('../agent/routing');

test('no local run starts between the app\'s files being replaced and its restart', async () => {
  const cfg = { localModel: { url: 'http://localhost:11434', model: 'm' } };
  const tasks = [{ id: 't1', ws: 'agent', title: 'Summarize my notes #local', status: 'queued', agent: 'local', history: [] }];
  let stale = true, started = 0;
  const ctx = { readConfig: () => cfg, writeConfig() {}, agentLog() {}, sendToRenderer() {}, userData: () => require('os').tmpdir(), readTasks: () => JSON.stringify({ tasks }),
    appFilesStale: () => stale, powerSaveBlocker: { start() { started++; throw new Error('far enough'); }, stop() {} }, powerMonitor: { on() {}, removeListener() {} } };
  routing.init(ctx); localLane.init(ctx);
  await localLane.startLocalRun();
  assert.strictEqual(started, 0);
  stale = false;
  await assert.rejects(localLane.startLocalRun(), /far enough/); // the same task does start when nothing is wrong
  assert.strictEqual(started, 1);
});

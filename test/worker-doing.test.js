const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const worker = require('../agent/worker');

// renderer/js/init.js claimIsMine on its own (the rest of init.js starts the whole page)
function claimIsMine() {
  const src = fs.readFileSync(path.join(__dirname, '../renderer/js/init.js'), 'utf8');
  const fn = src.match(/function claimIsMine\(t,host\)\{[\s\S]*?\r?\n\}/);
  assert.ok(fn, 'init.js has claimIsMine');
  const ctx = {}; vm.createContext(ctx); vm.runInContext(fn[0] + ';this.claimIsMine=claimIsMine;', ctx);
  return ctx.claimIsMine;
}

test('opening the app on one computer leaves the mini PC\'s running tasks alone', () => {
  const mine = claimIsMine(), now = Date.now();
  assert.strictEqual(mine({ claimedBy: 'relay@lupa-BYNUC13PG', claimedAt: now - 60000 }, 'DESKTOP-82R42T6'), false, 'Lupa is on it');
  assert.strictEqual(mine({ claimedBy: 'relay@DESKTOP-82R42T6', claimedAt: now - 60000 }, 'DESKTOP-82R42T6'), true, 'its own run, cut off by the restart');
  assert.strictEqual(mine({ claimedBy: 'claude@DESKTOP-82R42T6' }, 'DESKTOP-82R42T6'), true);
  assert.strictEqual(mine({}, 'DESKTOP-82R42T6'), true, 'nobody claimed it');
  assert.strictEqual(mine({ claimedBy: 'relay@lupa-BYNUC13PG', claimedAt: now - 4 * 3600e3 }, 'DESKTOP-82R42T6'), true, 'left for hours: back in the queue');
  assert.strictEqual(mine({ claimedBy: 'relay@lupa-BYNUC13PG', claimedAt: now }, null), true, 'no name to compare: as before');
});

// requeueCutOff with claimIsMine, the same way
function requeueCutOff() {
  const src = fs.readFileSync(path.join(__dirname, '../renderer/js/init.js'), 'utf8');
  const fns = ['claimIsMine\\(t,host\\)', 'requeueCutOff\\(t,host,now\\)'].map((sig) => src.match(new RegExp('function ' + sig + '\\{[\\s\\S]*?\\r?\\n\\}')));
  assert.ok(fns[1], 'init.js has requeueCutOff');
  const ctx = {}; vm.createContext(ctx); vm.runInContext(fns[0][0] + ';' + fns[1][0] + ';this.requeueCutOff=requeueCutOff;', ctx);
  return ctx.requeueCutOff;
}

test('a run cut off by a restart goes back in the queue without its claim, as the newest copy', () => {
  const requeue = requeueCutOff(), now = Date.now();
  const t = { status: 'working', lane: 'claude', claimedBy: 'claude@DESKTOP-82R42T6', claimedAt: now - 7 * 60000, updatedAt: now - 7 * 60000 };
  assert.strictEqual(requeue(t, 'DESKTOP-82R42T6', now), true);
  assert.strictEqual(t.status, 'queued');
  assert.ok(!('claimedBy' in t) && !('claimedAt' in t), 'the old claim is gone, so the runner can claim it again');
  assert.strictEqual(t.updatedAt, now, 'newer than the online copy that still says working');
  // the mini PC's run is left alone, and so is anything not running
  const lupa = { status: 'working', lane: 'local', claimedBy: 'relay@lupa-BYNUC13PG', claimedAt: now - 60000, updatedAt: 5 };
  assert.strictEqual(requeue(lupa, 'DESKTOP-82R42T6', now), false);
  assert.deepStrictEqual(lupa, { status: 'working', lane: 'local', claimedBy: 'relay@lupa-BYNUC13PG', claimedAt: now - 60000, updatedAt: 5 });
  const waiting = { status: 'needs-you', updatedAt: 5 };
  assert.strictEqual(requeue(waiting, 'DESKTOP-82R42T6', now), false);
  assert.strictEqual(waiting.updatedAt, 5);
});

test('the heartbeat says what it is doing and which version it runs', () => {
  const doing = { what: 'task', id: 'x', title: 'Homework: Gas Giants', step: 7, of: 40, on: 'browser_click', since: 1, stepAt: 2 };
  const hb = worker.heartbeat({ name: 'Lupa', model: 'holo4', busy: true, doing, version: '1.0.25' }, 5);
  assert.deepStrictEqual(hb.doing, doing);
  assert.strictEqual(hb.version, '1.0.25');
  const idle = worker.heartbeat({ name: 'Lupa', busy: false }, 5);
  assert.ok(!('doing' in idle) && !('version' in idle));
  // the other computers still read it the same way
  assert.strictEqual(worker.freshWorker(hb, 5).busy, true);
});

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const updater = require('../main/updater');
const { shouldInstallNow, mode, onAvailable } = updater;

test('installs only after 15 idle minutes with no agent work running', () => {
  assert.strictEqual(shouldInstallNow({ idleSec: 20 * 60, busy: false }), true);
  assert.strictEqual(shouldInstallNow({ idleSec: 20 * 60, busy: true }), false);
  assert.strictEqual(shouldInstallNow({ idleSec: 5 * 60, busy: false }), false);
});

test('does not install in the few seconds a sleeping computer is awake', () => {
  const t = Date.parse('2026-12-14T13:00:44Z'), min = 60 * 1000;
  // asleep since midnight, awake for 4 seconds: hours of idle, but no install
  const blip = updater.awakeFor({ from: t - 5 * 60 * min, last: t - 4 * 60 * min, now: t });
  assert.strictEqual(blip, 0);
  assert.strictEqual(shouldInstallNow({ idleSec: 8 * 3600, busy: false, awakeMs: blip }), false);
  // awake two minutes after that: still too soon
  assert.strictEqual(shouldInstallNow({ idleSec: 8 * 3600, busy: false, awakeMs: updater.awakeFor({ from: t, last: t + 2 * min - 30000, now: t + 2 * min }) }), false);
  // left on and untouched for twenty minutes: install
  const on = updater.awakeFor({ from: t, last: t + 20 * min - 30000, now: t + 20 * min });
  assert.strictEqual(on, 20 * min);
  assert.strictEqual(shouldInstallNow({ idleSec: 20 * 60, busy: false, awakeMs: on }), true);
});

test('asks before updating unless Settings says automatically', () => {
  assert.strictEqual(mode({}), 'ask');
  assert.strictEqual(mode(null), 'ask');
  assert.strictEqual(mode({ updates: 'auto' }), 'auto');
  assert.strictEqual(onAvailable('1.0.9', {}), 'offer');
  assert.strictEqual(onAvailable('1.0.9', { updates: 'auto' }), 'download');
});

test('a computer that runs the local model with nobody at it updates by itself', () => {
  const worker = { localModel: { worker: true } };
  assert.strictEqual(mode(worker, 'linux'), 'auto');
  assert.strictEqual(mode(Object.assign({ updates: 'ask' }, worker), 'linux'), 'auto');
  assert.strictEqual(mode(worker, 'win32'), 'ask'); // someone sits at that one
  assert.strictEqual(mode({ localModel: { worker: false } }, 'linux'), 'ask');
  assert.strictEqual(mode({}, 'linux'), 'ask');
});

test('Not now skips that version only', () => {
  assert.strictEqual(onAvailable('1.0.9', { updateSkip: '1.0.9' }), 'skip');
  assert.strictEqual(onAvailable('1.0.10', { updateSkip: '1.0.9' }), 'offer');
  assert.strictEqual(onAvailable('1.0.9', { updates: 'auto', updateSkip: '1.0.9' }), 'download');
});

test('an Update said on any device covers that version and older ones', () => {
  assert.strictEqual(onAvailable('1.0.9', { updateYes: '1.0.9' }), 'download');
  assert.strictEqual(onAvailable('1.0.8', { updateYes: '1.0.10' }), 'offer'); // a yes names one version: a shared yes of "999" can't approve every release
  assert.strictEqual(onAvailable('1.0.10', { updateYes: '1.0.9' }), 'offer');
  assert.strictEqual(onAvailable('1.0.9', { updateYes: '1.0.9', updateSkip: '1.0.9' }), 'download');
});

test('the answer from another device is remembered here', () => {
  let cfg = { updateYes: '1.0.9' };
  updater.init({ readConfig: () => Object.assign({}, cfg), writeConfig: (c) => { cfg = c; }, version: '1.0.8', agentLog: () => {} });
  updater.shared({ yes: '1.0.8', no: '1.0.11' });
  assert.deepStrictEqual(cfg, { updateYes: '1.0.9', updateSkip: '1.0.11' }); // an older yes doesn't replace a newer one
  updater.shared({ yes: '1.0.10' });
  assert.strictEqual(cfg.updateYes, '1.0.10');
  assert.strictEqual(updater.shared(null).state, 'none');
});

test('early access is a setting of its own, off until turned on', () => {
  let cfg = { updates: 'auto' };
  updater.init({ readConfig: () => Object.assign({}, cfg), writeConfig: (c) => { cfg = c; }, version: '1.0.8', agentLog: () => {} });
  assert.strictEqual(updater.handlers['update:get-early'](), false);
  assert.strictEqual(updater.handlers['update:set-early'](null, true), true);
  assert.deepStrictEqual(cfg, { updates: 'auto', earlyAccess: true });
  assert.strictEqual(updater.handlers['update:set-early'](null, 0), false);
  assert.strictEqual(updater.handlers['update:get-early'](), false);
});

// renderer/js/update-sync.js, with the sync functions it uses stood in for
function loadShared(row) {
  const src = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'js', 'update-sync.js'), 'utf8');
  const box = { row, pushes: 0 };
  const sandbox = {
    syncState: { cfg: { personal: { url: 'u', key: 'k', syncKey: 'tk_abc' } } },
    validProfile: (p) => !!(p && p.url && p.key && p.syncKey),
    syncPullRow: async (p) => { box.key = p.syncKey; return { doc: box.row, updatedAt: 't' }; },
    syncPushCas: async (_p, doc) => { box.row = doc; box.pushes++; return true; },
  };
  // the real one sync loop from sync.js, over the stand-ins above
  const syncSrc = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'js', 'sync.js'), 'utf8');
  const rowEdit = syncSrc.slice(syncSrc.indexOf('async function syncRowEdit('), syncSrc.indexOf('// a database that doesn\'t take this row'));
  vm.runInNewContext(rowEdit + src + '\nthis.api={versionNewer,updateAnswer,updateChoiceRead,updateChoiceWrite};', sandbox);
  return Object.assign(sandbox.api, { box });
}

test('the shared answer: a yes covers older versions, a Not now only its own', () => {
  const { updateAnswer, versionNewer } = loadShared(null);
  assert.strictEqual(versionNewer('1.0.10', '1.0.9'), true);
  assert.strictEqual(updateAnswer({ yes: '1.0.9' }, '1.0.9'), 'yes');
  assert.strictEqual(updateAnswer({ yes: '1.0.9' }, '1.0.10'), null);
  assert.strictEqual(updateAnswer({ no: '1.0.9' }, '1.0.9'), 'no');
  assert.strictEqual(updateAnswer({ no: '1.0.9' }, '1.0.10'), null);
  assert.strictEqual(updateAnswer({ yes: '1.0.9', no: '1.0.9' }, '1.0.9'), 'yes');
  assert.strictEqual(updateAnswer(null, '1.0.9'), null);
});

test('saying Update or Not now writes the shared row next to the personal list', async () => {
  const s = loadShared(null);
  assert.strictEqual(await s.updateChoiceWrite('no', '1.0.9'), true);
  assert.strictEqual(s.box.key, 'tk_abc:updates');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(s.box.row)), { v: 1, yes: null, no: '1.0.9' });
  await s.updateChoiceWrite('yes', '1.0.9'); // a yes after a Not now (here or elsewhere) wins
  assert.strictEqual(s.box.row.yes, '1.0.9');
  const pushes = s.box.pushes;
  await s.updateChoiceWrite('no', '1.0.9'); // and a later Not now doesn't take it back
  await s.updateChoiceWrite('yes', '1.0.8'); // nor an older yes
  assert.strictEqual(s.box.pushes, pushes);
  assert.strictEqual(s.box.row.yes, '1.0.9');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(await s.updateChoiceRead())), { v: 1, yes: '1.0.9', no: '1.0.9' });
});

test('an AppImage update is swapped in one step, and a bad download leaves the old app alone', () => {
  const os = require('os'), crypto = require('crypto');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'romulus-upd-'));
  const app = path.join(dir, 'Romulus.AppImage'), next = path.join(dir, 'Romulus-9.9.9.AppImage');
  fs.writeFileSync(app, 'old'); fs.writeFileSync(next, 'new version');
  const sum = crypto.createHash('sha512').update('new version').digest('base64');
  // the wrong checksum: nothing changes, and no half-made file is left behind
  const bad = updater.placeAppImage(next, app, 'not-the-sum');
  assert.strictEqual(bad.ok, false);
  assert.strictEqual(fs.readFileSync(app, 'utf8'), 'old');
  assert.deepStrictEqual(fs.readdirSync(dir).sort(), ['Romulus-9.9.9.AppImage', 'Romulus.AppImage']);
  // no download at all: the same
  assert.strictEqual(updater.placeAppImage(path.join(dir, 'missing'), app, sum).ok, false);
  assert.strictEqual(fs.readFileSync(app, 'utf8'), 'old');
  // the right one: the app's file is the new version, under its own name
  assert.deepStrictEqual(updater.placeAppImage(next, app, sum), { ok: true });
  assert.strictEqual(fs.readFileSync(app, 'utf8'), 'new version');
  assert.ok(!fs.existsSync(app + '.new'));
  if (process.platform !== 'win32') assert.ok(fs.statSync(app).mode & 0o100, 'it can be run');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a copy run by the mini PC service only quits to update, so the service does not start a second one', () => {
  assert.strictEqual(updater.runByService({ ROMULUS_SERVICE: '1' }), true);
  assert.strictEqual(updater.runByService({}), false); // opened by hand: it opens the new version itself
  assert.strictEqual(updater.runByService(undefined), false);
  // the service file the mini PC uses is the one that says so
  const unit = fs.readFileSync(path.join(__dirname, '..', 'minipc', 'romulus.service'), 'utf8');
  assert.match(unit, /^Environment=ROMULUS_SERVICE=1\r?$/m);
  assert.match(unit, /^Restart=always\r?$/m);
});

test('a build with a version tag of its own never asks for pre-releases, so it can still update', () => {
  assert.strictEqual(updater.wantsPrerelease({ earlyAccess: true }, '1.3.54'), true);
  assert.strictEqual(updater.wantsPrerelease({ earlyAccess: true }, '1.3.32-local.1'), false);
  assert.strictEqual(updater.wantsPrerelease({ earlyAccess: false }, '1.3.54'), false);
  assert.strictEqual(updater.wantsPrerelease({}, undefined), false);
});

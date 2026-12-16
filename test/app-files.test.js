// The app's own files swapped while it runs (main/app-files.js), and the runner's check that its instructions are
// really its instructions (agent/helpers.js looksLikeInstructions). On 2026-12-16 a hand-copied app.asar made the
// running app send Claude 28 KB of minified code in place of agent/instant-prompt.md.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { stampOf, replaced, shouldRestart, IDLE_ENOUGH_SEC } = require('../main/app-files');
const { looksLikeInstructions } = require('../agent/helpers');

test('the real instructions pass the check', () => {
  const text = fs.readFileSync(path.join(__dirname, '..', 'agent', 'instant-prompt.md'), 'utf8');
  assert.strictEqual(looksLikeInstructions(text), true);
});

test('another file read from the wrong place does not', () => {
  // the start of what was actually sent: a source map's mappings, then bundled code
  assert.strictEqual(looksLikeInstructions('AAY,WAAW,WAAW,IAAI,WAAW,cAAc,CAAC;AAAA,QACrE;AAAA,MACN;'), false);
  assert.strictEqual(looksLikeInstructions('var YAMLException = require("./exception");\n## HARD RULE'), false);
  assert.strictEqual(looksLikeInstructions(''), false);
  assert.strictEqual(looksLikeInstructions(null), false);
  // the right start but binary further in (a read that ran into the next file)
  assert.strictEqual(looksLikeInstructions('You are the assistant.\n## HARD RULE\n\u0000\u0001'), false);
});

test('a swapped file is noticed, by size, time or its start', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'app-files-'));
  const f = path.join(dir, 'app.asar');
  try {
    fs.writeFileSync(f, 'header-one' + 'x'.repeat(100));
    const before = stampOf(f, fs);
    assert.ok(before && before.size === 110);
    assert.strictEqual(replaced(before, stampOf(f, fs)), false); // looked at again, unchanged

    // same size and the old time kept (a copy that keeps file times): the start still differs
    const t = fs.statSync(f).mtime;
    fs.writeFileSync(f, 'header-two' + 'x'.repeat(100));
    fs.utimesSync(f, t, t);
    const now = stampOf(f, fs);
    assert.strictEqual(now.size, before.size);
    assert.strictEqual(replaced(before, now), true);

    fs.writeFileSync(f, 'header-one' + 'x'.repeat(101));
    assert.strictEqual(replaced(before, stampOf(f, fs)), true);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a file missing for a moment (mid-copy) is not yet a swap', () => {
  assert.strictEqual(stampOf(path.join(os.tmpdir(), 'no-such-dir-xyz', 'app.asar'), fs), null);
  assert.strictEqual(replaced({ size: 1, mtimeMs: 1, head: 'a' }, null), false);
  assert.strictEqual(replaced(null, { size: 1, mtimeMs: 1, head: 'a' }), false);
});

test('it restarts only once nothing runs and nobody is at the computer', () => {
  assert.strictEqual(shouldRestart({ stale: true, busy: false, idleSec: IDLE_ENOUGH_SEC }), true);
  assert.strictEqual(shouldRestart({ stale: true, busy: true, idleSec: 3600 }), false); // an agent run is going
  assert.strictEqual(shouldRestart({ stale: true, busy: false, idleSec: 5 }), false); // he's using it
  assert.strictEqual(shouldRestart({ stale: false, busy: false, idleSec: 3600 }), false);
});

test('the runner checks before claiming any task, and waits while the app is stale', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'agent', 'runner.js'), 'utf8');
  const body = src.slice(src.indexOf('async function runQueuedTasks()'));
  const check = body.indexOf('looksLikeInstructions(rules)'), stale = body.indexOf('ctx.appFilesStale()'), claim = body.indexOf('claimAgentTasks(queued)');
  assert.ok(stale > 0 && check > stale && claim > check);
  assert.match(body.slice(check, claim), /ctx\.appFilesDamaged\(/);
});

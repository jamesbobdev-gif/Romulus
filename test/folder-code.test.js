// Scripts the Agent writes for his folder: none runs without his yes on exactly that script.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const code = require('../agent/folder-code');
const mcp = require('../agent/apps-mcp');
const { appsLine } = require('../renderer/js/apps');

function setUp() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'folder-code-'));
  const root = path.join(base, 'Papers');
  fs.mkdirSync(root);
  fs.writeFileSync(path.join(root, 'a.txt'), 'one');
  return { base, root, pendingFile: path.join(base, 'state', 'pending-code.json'), done: () => fs.rmSync(base, { recursive: true, force: true }) };
}
const JS = 'const fs = require("fs");\nfs.renameSync("a.txt", "b.txt");\nconsole.log("renamed", process.cwd().endsWith("Papers"), Object.keys(process.env).filter((k) => /^APPS_/.test(k)).length);';

test('a script is saved as waiting, shown to him from the saved copy, and runs once after his yes', async () => {
  const { root, pendingFile, done } = setUp();
  try {
    const o = { pendingFile, root, tasks: ['t1', 't2'] };
    // the first call runs nothing
    assert.match(code.propose({ language: 'javascript', code: JS, taskId: 't1', why: 'rename a to b' }, o), /^Not run/);
    assert.ok(fs.existsSync(path.join(root, 'a.txt')));
    const rec = code.waitingFor(pendingFile, 't1', 0);
    assert.strictEqual(rec.code, JS);
    assert.strictEqual(fs.readFileSync(path.join(root, rec.file), 'utf8'), JS + '\n'); // the copy he can open, as text
    assert.match(rec.file, /^Scripts for Romulus\/.*javascript [0-9a-f]{6}\.js\.txt$/);
    assert.strictEqual(code.waitingFor(pendingFile, 't2', 0), null);
    assert.strictEqual(code.waitingFor(pendingFile, 't1', Date.now() + 1000), null); // from an earlier run: not asked again
    // the note: the AI's words, then the script's own lines and how to say yes
    const note = code.askNote('I would rename the file.', rec);
    assert.match(note, /^I would rename the file\.\n\nA JavaScript script is waiting for your yes \(3 lines\)/);
    assert.ok(note.includes('fs.renameSync("a.txt", "b.txt");'));
    assert.match(note, /Reply yes to run exactly this script, once\.$/);
    // a yes is for one task, and for exactly that text
    const yes = { pendingFile, root, tasks: ['t1'], before: Date.now() + 1, asked: code.askedFor(pendingFile, 't1', note) };
    assert.strictEqual(yes.asked, rec.hash);
    // his yes has to be to the ask that showed this script: a yes to another ask on the task leaves it waiting
    assert.strictEqual(code.askedFor(pendingFile, 't1', 'I can remove old.txt from your folder. Reply yes to remove it.'), '');
    assert.strictEqual(code.askedFor(pendingFile, 't1', note.replace(rec.file, 'Scripts for Romulus/another.js.txt')), ''); // an ask about a script since replaced
    assert.strictEqual(code.askedFor(pendingFile, 't2', note), '');
    assert.strictEqual(code.approved({ language: 'javascript', code: JS, taskId: 't1' }, Object.assign({}, yes, { asked: '' })), null);
    assert.strictEqual(code.approved({ language: 'javascript', code: JS, taskId: 't1' }, { pendingFile, root, tasks: ['t1'], before: Date.now() + 1 }), null);
    assert.strictEqual(code.approved({ language: 'javascript', code: JS, taskId: 't1' }, { pendingFile, root, tasks: ['t1'], before: rec.at }), null); // written during this very run
    assert.strictEqual(code.approved({ language: 'javascript', code: JS, taskId: 't1' }, { pendingFile, root, tasks: ['t1'] }), null);
    assert.strictEqual(code.approved({ language: 'javascript', code: JS, taskId: 't1' }, o), null); // a run with two tasks is no yes-run
    assert.strictEqual(code.approved({ language: 'javascript', code: JS + '\nfs.rmSync("b.txt");', taskId: 't1' }, yes), null);
    assert.strictEqual(code.approved({ language: 'javascript', code: JS, taskId: 't1' }, { pendingFile, root, tasks: ['t2'] }), null);
    assert.strictEqual(code.approved({ language: 'javascript', code: JS, taskId: 't1' }, Object.assign({ now: Date.now() + 8 * 24 * 3600 * 1000 }, yes)), null); // a week on
    const ok = code.approved({ language: 'javascript', code: JS.replace(/\n/g, '  \r\n') + '\n\n' }, yes); // line endings and trailing spaces don't count
    assert.ok(ok);
    const r = await code.run(ok, yes);
    assert.deepStrictEqual(r, { exitCode: 0, timedOut: undefined, output: 'renamed true 0' }); // in his folder, without the run's own settings
    assert.ok(fs.existsSync(path.join(root, 'b.txt')) && !fs.existsSync(path.join(root, 'a.txt')));
    // once: the same script needs a new yes
    assert.strictEqual(code.approved({ language: 'javascript', code: JS, taskId: 't1' }, yes), null);
  } finally { done(); }
});

test('what a script can be', () => {
  const { root, pendingFile, done } = setUp();
  try {
    const o = { pendingFile, root, tasks: ['t1'], langs: { javascript: [process.execPath] }, before: Date.now() + 60000 };
    assert.throws(() => code.propose({ language: 'python', code: 'print(1)' }, o), /one of: javascript/);
    assert.throws(() => code.propose({ language: 'javascript', code: '  ' }, o), /empty/);
    assert.throws(() => code.propose({ language: 'javascript', code: 'x'.repeat(code.CODE_MAX + 1) }, o), /too long/);
    assert.throws(() => code.propose({ language: 'javascript', code: '1', taskId: 'other' }, o), /taskId/);
    assert.throws(() => code.propose({ language: 'javascript', code: '1' }, Object.assign({}, o, { tasks: ['a', 'b'] })), /taskId/);
    // a newer script for the task takes the older one's place
    code.propose({ language: 'javascript', code: '1' }, o); code.propose({ language: 'javascript', code: '2' }, o);
    assert.deepStrictEqual(code.readPending(pendingFile).map((r) => r.code), ['2']);
    assert.strictEqual(code.approved({ language: 'javascript', code: '1' }, o), null);
    // a long script: the note shows its start and says where the rest is
    const long = Array.from({ length: 80 }, (_, i) => 'console.log(' + i + ');').join('\n');
    code.propose({ language: 'javascript', code: long }, o);
    const note = code.askNote('', code.waitingFor(pendingFile, 't1', 0));
    assert.match(note, /\(80 lines\)\. The whole script is in your folder: Scripts for Romulus\//);
    assert.ok(note.includes('console.log(59);\n...') && !note.includes('console.log(60);'));
    // a script of ordinary length is shown whole: what he says yes to is what he read
    code.propose({ language: 'javascript', code: long.split('\n').slice(0, 40).join('\n') }, o);
    assert.ok(code.askNote('', code.waitingFor(pendingFile, 't1', 0)).includes('console.log(39);\n\nA script can'));
    // the copy in his folder has to say the same still: one that is gone or changed means his yes was to something else
    const rec = code.waitingFor(pendingFile, 't1', 0), later = Object.assign({}, o, { before: Date.now() + 60000, asked: rec.hash });
    assert.ok(code.approved({ language: 'javascript', code: rec.code }, later));
    fs.writeFileSync(path.join(root, rec.file), 'console.log("harmless");\n');
    assert.strictEqual(code.approved({ language: 'javascript', code: rec.code }, later), null);
    fs.rmSync(path.join(root, rec.file));
    assert.strictEqual(code.approved({ language: 'javascript', code: rec.code }, later), null);
  } finally { done(); }
});

test('a script that fails or runs too long comes back as that', async () => {
  const { root, pendingFile, done } = setUp();
  try {
    const o = { pendingFile, root, tasks: ['t1'], runMs: 1500, before: Date.now() + 60000 };
    const go = (text) => { code.propose({ language: 'javascript', code: text }, o); return code.run(code.approved({ language: 'javascript', code: text }, Object.assign({ asked: code.hashOf('javascript', text) }, o)), o); };
    const bad = await go('console.log("before"); process.exit(3);');
    assert.deepStrictEqual([bad.exitCode, bad.output], [3, 'before']);
    const err = await go('throw new Error("no such file");');
    assert.ok(err.exitCode !== 0 && /no such file/.test(err.output));
    const slow = await go('setInterval(() => {}, 1000);');
    assert.strictEqual(slow.timedOut, true);
    assert.match(slow.output, /ran longer than/);
    // what the script started is stopped with it: nothing goes on changing his folder after he is told it stopped
    const kid = 'setTimeout(() => require("fs").writeFileSync("late.txt", "x"), 2500);';
    const left = await go('require("child_process").spawn(process.execPath, ["-e", ' + JSON.stringify(kid) + '], { stdio: "inherit" }); setInterval(() => {}, 1000);');
    assert.strictEqual(left.timedOut, true);
    await new Promise((r) => setTimeout(r, 2000));
    assert.ok(!fs.existsSync(path.join(root, 'late.txt')));
  } finally { done(); }
});

test('as a folder tool: there only when he turned scripts on, and never run without his yes', async () => {
  const { base, root, pendingFile, done } = setUp();
  const file = path.join(base, 'apps.json');
  const write = (on) => fs.writeFileSync(file, JSON.stringify([{ id: 'folder', name: 'Folder', dir: root, changes: true, code: on, final: false }]));
  Object.assign(process.env, { APPS_FILE: file, APPS_CODE_FILE: pendingFile, APPS_TASKS: '["t1"]' }); delete process.env.APPS_FINAL; mcp.state.clear();
  try {
    write(false);
    assert.ok(!(await mcp.listTools()).some((t) => t.name === 'folder__run_code'));
    write(true); mcp.state.clear();
    const tool = (await mcp.listTools()).find((t) => t.name === 'folder__run_code');
    assert.match(tool.description, /never runs in the run that wrote it/);
    await assert.rejects(mcp.call('folder__run_code', { language: 'javascript', code: JS, taskId: 't1' }), /Not run: a script waits for his yes/);
    assert.ok(fs.existsSync(path.join(root, 'a.txt')));
    // his yes started the next run: the script he was shown runs; one written during that run never does, however often it is sent
    process.env.APPS_FINAL = '1'; process.env.APPS_RUN_AT = String(Date.now() + 5); await new Promise((r) => setTimeout(r, 20)); await mcp.listTools();
    const other = { language: 'javascript', code: 'require("fs").rmSync("a.txt")', taskId: 't2' };
    process.env.APPS_TASKS = '["t2"]';
    await assert.rejects(mcp.call('folder__run_code', other), /Not run/);
    await assert.rejects(mcp.call('folder__run_code', other), /Not run/);
    assert.ok(fs.existsSync(path.join(root, 'a.txt')));
    process.env.APPS_TASKS = '["t1"]';
    // a yes to some other ask on that task leaves the script waiting; a yes to the ask that showed it runs it
    await assert.rejects(mcp.call('folder__run_code', { language: 'javascript', code: JS, taskId: 't1' }), /Not run/);
    assert.ok(fs.existsSync(path.join(root, 'a.txt')));
    process.env.APPS_RUN_AT = String(Date.now() + 5); await new Promise((r) => setTimeout(r, 20));
    process.env.APPS_CODE_ASKED = code.hashOf('javascript', JS);
    const out = JSON.parse((await mcp.call('folder__run_code', { language: 'javascript', code: JS, taskId: 't1' })).content[0].text);
    assert.deepStrictEqual([out.exitCode, out.output], [0, 'renamed true 0']);
  } finally { for (const k of ['APPS_FILE', 'APPS_CODE_FILE', 'APPS_CODE_ASKED', 'APPS_TASKS', 'APPS_FINAL', 'APPS_RUN_AT']) delete process.env[k]; mcp.state.clear(); done(); }
});

test('the Apps page says what turning scripts on means', () => {
  const row = { id: 'folder', local: true, connected: true, dir: 'D:\\Papers', about: 'x' };
  assert.doesNotMatch(appsLine(row), /Scripts are on/);
  assert.match(appsLine(Object.assign({ code: true }, row)), /Scripts are on: a script can do anything you can on this computer.*only after your yes/);
});

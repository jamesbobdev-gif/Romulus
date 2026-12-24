// The written rules as checks (scripts/repo-checks.js): the repository as it is passes, and each check
// fails on a planted violation with a message that says what to do. The plants are made in a temporary
// folder and in copies of the measurements, never in the real files.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const checks = require('../scripts/repo-checks');

const EMPTY_BASE = { bigFiles: {}, mixedEndings: [], crlfFiles: [], untestedModules: [], patterns: {} };
const say = (problems) => problems.map((p) => `[${p.check}] ${p.text}`).join('\n\n');
const of = (problems, check, kind) => problems.filter((p) => p.check === check && (!kind || p.kind === kind));

let measured = null;
const repo = async () => (measured = measured || await checks.measure());
const copy = (x) => JSON.parse(JSON.stringify(x));

test('the repository passes every check against its baseline', async () => {
  const problems = checks.compare(await repo(), checks.readBaseline());
  assert.strictEqual(say(problems), '');
});

test('the baseline holds nothing that is not there: it can be written again as it is', async () => {
  const base = checks.readBaseline(), now = checks.baselineFrom(await repo());
  for (const name of checks.PATTERNS) assert.ok(now.patterns[name].total <= base.patterns[name].total, name);
  assert.deepStrictEqual(Object.keys(now.bigFiles).sort(), Object.keys(base.bigFiles).sort());
  assert.deepStrictEqual(now.untestedModules, base.untestedModules);
  assert.deepStrictEqual(now.mixedEndings, base.mixedEndings);
});

test('lineCount, endingOf, hasHeader, testedIn', () => {
  assert.strictEqual(checks.lineCount(''), 0);
  assert.strictEqual(checks.lineCount('a\nb\n'), 2);
  assert.strictEqual(checks.lineCount('a\r\nb'), 2);
  assert.strictEqual(checks.endingOf('a\r\nb\r\n'), 'crlf');
  assert.strictEqual(checks.endingOf('a\nb\n'), 'lf');
  assert.strictEqual(checks.endingOf('a\r\nb\n'), 'mixed');
  assert.strictEqual(checks.endingOf('a'), 'none');
  assert.ok(checks.hasHeader('// Reads the saved lists and hands them to the page.\nconst a = 1;'));
  assert.ok(checks.hasHeader("'use strict';\n/* The tray icon and its menu. */\nconst a = 1;"));
  assert.ok(checks.hasHeader('#!/usr/bin/env node\n// Builds the release notes from the commits.\n'));
  assert.ok(!checks.hasHeader("const fs = require('fs');\n// reads things\n"));
  assert.ok(!checks.hasHeader('// TODO\nconst a = 1;'));
  // made-up module names: a real one written here would count as this test loading it
  assert.ok(checks.testedIn('agent/widget.js', "const w = require('../agent/widget');"));
  assert.ok(checks.testedIn('main/gadget.js', "require(path.join(__dirname, '..', 'main', 'gadget.js'))"));
  assert.ok(!checks.testedIn('agent/widget.js', "require('../agent/widget-list')"));
});

test('untestedModules: a module a tested module requires counts as loaded', () => {
  const src = { 'agent/lane.js': "const p = require('./lane-part'); const u = require('../main/tool.js');", 'agent/lane-part.js': '', 'main/tool.js': '', 'agent/alone.js': "require('./lane')" };
  const out = checks.untestedModules(Object.keys(src), "require('../agent/lane')", (f) => src[f]);
  assert.deepStrictEqual(out, ['agent/alone.js']);
});

test('file size: a new long file fails, a listed one may not grow, and one that shrank under the line must leave the list', async () => {
  const m = copy(await repo()), base = checks.readBaseline();
  const [listed, ceiling] = Object.entries(base.bigFiles)[0];

  m.sizes['renderer/js/new-feature.js'] = checks.MAX_LINES + 1;
  let p = of(checks.compare(m, base), 'file-size');
  assert.strictEqual(p.length, 1);
  assert.match(p[0].text, /renderer\/js\/new-feature\.js is 601 lines.*its own file/);
  delete m.sizes['renderer/js/new-feature.js'];

  m.sizes[listed] = ceiling + 1;
  p = of(checks.compare(m, base), 'file-size');
  assert.strictEqual(p.length, 1);
  assert.match(p[0].text, /grew from \d+ to \d+ lines.*may shrink but not grow/);

  m.sizes[listed] = ceiling - 100; // shrinking is fine
  assert.strictEqual(of(checks.compare(m, base), 'file-size').length, 0);

  m.sizes[listed] = checks.MAX_LINES;
  p = of(checks.compare(m, base), 'file-size');
  assert.strictEqual(p.length, 1);
  assert.strictEqual(p[0].kind, 'stale');
  assert.match(p[0].text, /no longer over 600 lines.*Take its line out/);
});

test('line endings: a file with both fails, and so does a CRLF file rewritten with LF', async () => {
  const m = copy(await repo()), base = checks.readBaseline();
  const crlf = base.crlfFiles[0];
  const lf = Object.keys(m.endings).find((f) => m.endings[f] === 'lf');

  m.endings[lf] = 'mixed';
  let p = of(checks.compare(m, base), 'line-endings');
  assert.strictEqual(p.length, 1);
  assert.match(p[0].text, /has both CRLF and LF/);
  m.endings[lf] = 'lf';

  m.endings[crlf] = 'lf';
  p = of(checks.compare(m, base), 'line-endings');
  assert.strictEqual(p.length, 1);
  assert.match(p[0].text, /had CRLF line endings and now has LF.*put CRLF back/);
  m.endings[crlf] = 'crlf';

  m.endings[base.mixedEndings[0]] = 'crlf';
  p = of(checks.compare(m, base), 'line-endings');
  assert.strictEqual(p[0].kind, 'stale');
});

test('tests for logic: a new module no test loads fails, and one that got a test must leave the list', async () => {
  const m = copy(await repo()), base = checks.readBaseline();
  m.untested.push('agent/new-thing.js');
  let p = of(checks.compare(m, base), 'tests-for-logic');
  assert.strictEqual(p.length, 1);
  assert.match(p[0].text, /agent\/new-thing\.js is not loaded by any test\. Add test\/new-thing\.test\.js/);
  m.untested.pop();

  m.untested = m.untested.filter((f) => f !== base.untestedModules[0]);
  p = of(checks.compare(m, base), 'tests-for-logic');
  assert.strictEqual(p.length, 1);
  assert.strictEqual(p[0].kind, 'stale');
});

test('copied workarounds: one more than the baseline fails and names the file; moving them between files does not', async () => {
  const base = checks.readBaseline();
  for (const name of checks.PATTERNS) {
    const m = copy(await repo());
    const files = Object.keys(m.patterns[name]);
    // moved: everything from one file now sits in a new one
    m.patterns[name]['renderer/js/split-off.js'] = m.patterns[name][files[0]];
    delete m.patterns[name][files[0]];
    assert.strictEqual(of(checks.compare(m, base), name).length, 0, name + ': a move is not a new case');
    // one more
    m.patterns[name]['renderer/js/split-off.js'] = m.patterns[name]['renderer/js/split-off.js'].concat({ line: 7, message: 'planted' });
    // (the baseline's count may be above what is there, if cases were fixed since; bring it level first)
    const level = copy(base); level.patterns[name].total = checks.total(m.patterns[name]) - 1;
    const p = of(checks.compare(m, level), name);
    assert.strictEqual(p.length, 1, name);
    assert.match(p[0].text, /the number may not rise/);
    assert.match(p[0].text, /renderer\/js\/split-off\.js has \d+ \(was 0\)/);
  }
});

// a small pretend repository with one of every mistake in it, measured the way the real one is
test('a planted violation of every kind is found in real files', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'romulus-checks-'));
  const put = (file, text) => { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), text); };
  try {
    put('agent/good.js', "// Adds two numbers, for the test beside it.\nmodule.exports = (a, b) => a + b;\n");
    put('test/good.test.js', "const good = require('../agent/good');\n");
    put('agent/bad.js', [
      "const fs = require('fs');",
      "const today = () => { const d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); };",
      'const host = (u) => new URL(u).hostname;',
      'function read(f) { try { return fs.readFileSync(f); } catch (e) {} }',
      'module.exports = { today, host, read };',
      '',
    ].join('\n'));
    put('renderer/js/page.js', "// Draws the page.\r\nfunction draw(){ setTimeout(paint, 0); }\nfunction paint(){}\r\n");
    put('renderer/js/long.js', '// A long file.\n' + 'x();\n'.repeat(checks.MAX_LINES));
    put('renderer/index.html', '<button>Done ' + String.fromCodePoint(0x2705) + '</button>\n');
    put('agent/skills/shop.md', 'Find the cart.\nSay ' + String.fromCodePoint(0x1F6D2) + ' when it is full.\n');

    const m = await checks.measure(root);
    const problems = checks.compare(m, EMPTY_BASE);
    const text = say(problems);
    assert.match(text, /\[file-size\] renderer\/js\/long\.js is 601 lines/);
    assert.match(text, /\[line-endings\] renderer\/js\/page\.js has both CRLF and LF/);
    assert.match(text, /\[header-comment\] agent\/bad\.js does not start with a comment/);
    assert.match(text, /\[tests-for-logic\] agent\/bad\.js is not loaded by any test/);
    assert.match(text, /\[no-emoji\] renderer\/index\.html:1 has an emoji \(U\+2705\)/);
    assert.match(text, /\[no-emoji\] agent\/skills\/shop\.md:2 has an emoji \(U\+1F6D2\)/);
    assert.match(text, /\[zero-delay-timer\] 1 zero-delay timers[\s\S]*renderer\/js\/page\.js has 1 \(was 0\), at line 2/);
    assert.match(text, /\[empty-catch\] 1 empty catch blocks[\s\S]*agent\/bad\.js has 1 \(was 0\), at line 4/);
    assert.match(text, /\[use-shared-helpers\] 2 hand-written[\s\S]*agent\/bad\.js has 2 \(was 0\), at line 2, 3/);
    // and nothing is said about the file that does it right
    assert.doesNotMatch(text, /agent\/good\.js/);
    assert.ok(problems.every((p) => p.kind === 'new'));

    // once those are the baseline, the same folder passes, and one more of anything fails again
    const base = checks.baselineFrom(m);
    assert.strictEqual(say(checks.compare(m, base).filter((p) => p.check !== 'header-comment' && p.check !== 'no-emoji')), '');
    put('agent/good.js', "// Adds two numbers, for the test beside it.\nmodule.exports = (a, b) => { try { return a + b; } catch (e) {} };\n");
    assert.match(say(checks.compare(await checks.measure(root), base)), /\[empty-catch\] 2 empty catch blocks in the app; there were 1[\s\S]*agent\/good\.js has 1 \(was 0\)/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// The written rules in CLAUDE.md, as checks. measure() reads the repository (file sizes, line endings,
// header comments, emoji, which agent/ and main/ modules a test loads, and how often a few copied
// workarounds appear); compare() sets that beside scripts/repo-checks-baseline.json and returns one
// line per problem, each saying what to do. test/repo-checks.test.js runs both, so `npm test` and CI
// fail on anything new. Old cases stay on the baseline, which may only shrink:
//
//   npm run ratchet     writes the baseline again after you fixed something or moved code between
//                       files. It refuses while there is a new problem, so it cannot be used to let one in.
//
// A real exception (say, a file that has to be long) is a hand edit to the baseline, where a reviewer sees it.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const BASELINE_FILE = path.join(__dirname, 'repo-checks-baseline.json');
const MAX_LINES = 600;

// what counts as a source file for the size limit (not the HTML pages: every new page script adds a tag to index.html)
const CODE = /\.(js|mjs|ts|css|java|swift|py|sh)$/;
// folders whose text reaches a screen or an AI: no emoji in any of their files
const NO_EMOJI_IN = /^(renderer|agent|main|site|supabase|minipc)\/|^mobile\/[^/]+$|^(main|preload)\.js$/;
// files that must start with a comment saying what they do
const NEEDS_HEADER = /^(renderer\/js|agent|main)\/.*\.js$/;
// modules a test should load
const NEEDS_TEST = /^(agent|main)\/.*\.js$/;

// Which copied patterns are counted, and in which files. The helper rule needs to know whether a file
// runs in Node (agent/util.js) or on the page (renderer/js/util.js, fewer helpers).
const APP_JS = ['main.js', 'preload.js', 'main/**/*.js', 'agent/**/*.js', 'renderer/**/*.js', 'mobile/*.js'];
const PATTERN_CONFIG = [
  { files: APP_JS, rules: { 'romulus/zero-delay-timer': 'error', 'romulus/empty-catch': 'error' } },
  { files: ['main.js', 'main/**/*.js', 'agent/**/*.js'], ignores: ['agent/util.js'], rules: { 'romulus/use-shared-helpers': ['error', { where: 'node' }] } },
  { files: ['renderer/js/**/*.js', 'mobile/*-phone.js'], ignores: ['renderer/js/util.js'], rules: { 'romulus/use-shared-helpers': ['error', { where: 'page' }] } },
];
const PATTERNS = ['zero-delay-timer', 'empty-catch', 'use-shared-helpers'];

// ---- one file ----

// lines as an editor counts them: a last line with no newline after it still counts
function lineCount(text) {
  if (!text) return 0;
  const n = text.split('\n').length;
  return text.endsWith('\n') ? n - 1 : n;
}

// 'crlf', 'lf', 'mixed' (both in one file) or 'none' (a single line)
function endingOf(text) {
  const crlf = (text.match(/\r\n/g) || []).length;
  const lf = (text.match(/\n/g) || []).length - crlf;
  return crlf && lf ? 'mixed' : crlf ? 'crlf' : lf ? 'lf' : 'none';
}

// does the file open with a comment of a few words (after a #! line or 'use strict')?
function hasHeader(text) {
  const t = text.replace(/^\uFEFF/, '').replace(/^#!.*\r?\n/, '').replace(/^\s*(['"])use strict\1;?/, '').trimStart();
  const m = /^\/\/(.*)/.exec(t) || /^\/\*([\s\S]*?)\*\//.exec(t);
  return !!m && (m[1].match(/[A-Za-z]{2,}/g) || []).length >= 3;
}

// is this module loaded (or read by its path) in the tests' text?
function testedIn(file, testsText) {
  const parts = file.replace(/\.js$/, '').split('/').map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const asPath = new RegExp('[\'"`/\\\\]' + parts.join('[/\\\\]') + '(\\.js)?[\'"`]');
  const asJoin = new RegExp('[\'"`]' + parts.slice(0, -1).join('[\'"`],\\s*[\'"`]') + '[\'"`],\\s*[\'"`]' + parts[parts.length - 1] + '(\\.js)?[\'"`]');
  return asPath.test(testsText) || asJoin.test(testsText);
}

// The modules no test loads. A test loads a module by requiring it, or by requiring one that requires it
// (local-lane.js brings in its local-lane-*.js parts), so follow the requires from the ones the tests name.
function untestedModules(modules, testsText, read) {
  const known = new Set(modules);
  const loaded = new Set(modules.filter((f) => testedIn(f, testsText)));
  const queue = [...loaded];
  while (queue.length) {
    const from = queue.pop();
    for (const m of read(from).matchAll(/require\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)/g)) {
      const to = path.posix.normalize(path.posix.join(path.posix.dirname(from), m[1])).replace(/\.js$/, '') + '.js';
      if (known.has(to) && !loaded.has(to)) { loaded.add(to); queue.push(to); }
    }
  }
  return modules.filter((f) => !loaded.has(f)).sort();
}

// ---- the whole repository ----

// every file git tracks or would track (so build output and node_modules are left out the way .gitignore says)
function listFiles(root) {
  try {
    const out = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    return out.split('\0').filter((f) => f && fs.existsSync(path.join(root, f))).sort();
  } catch (e) {
    // no git (the source came as a zip): walk the folders, skipping what is downloaded or built
    const skip = new Set(['.git', 'node_modules', 'dist', 'dist-clean', 'www', 'build', '.gradle']);
    const out = [];
    const walk = (dir) => {
      for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
        if (skip.has(e.name)) continue;
        const rel = dir ? dir + '/' + e.name : e.name;
        if (e.isDirectory()) walk(rel); else out.push(rel);
      }
    };
    walk('');
    return out.sort();
  }
}

async function countPatterns(root) {
  const { ESLint } = require('eslint');
  const eslint = new ESLint({
    cwd: root,
    errorOnUnmatchedPattern: false,
    overrideConfigFile: true,
    overrideConfig: [
      { ignores: ['**/node_modules/**', 'mobile/www/**', 'mobile/android/**', 'mobile/ios/**', 'scripts/demo/build/**'] },
      { files: ['**/*.js'], languageOptions: { ecmaVersion: 2023, sourceType: 'commonjs' }, plugins: { romulus: require('./eslint-rules') }, linterOptions: { reportUnusedDisableDirectives: 'off' } },
      ...PATTERN_CONFIG,
    ],
  });
  const patterns = {};
  for (const name of PATTERNS) patterns[name] = {};
  for (const result of await eslint.lintFiles(APP_JS)) {
    const file = path.relative(root, result.filePath).split(path.sep).join('/');
    for (const m of result.messages) {
      if (m.fatal) throw new Error(file + ' could not be read as JavaScript: ' + m.message);
      const name = String(m.ruleId || '').replace('romulus/', '');
      if (patterns[name]) (patterns[name][file] = patterns[name][file] || []).push({ line: m.line, message: m.message });
    }
  }
  return patterns;
}

async function measure(root = ROOT) {
  const { findEmoji } = require('./eslint-rules/no-emoji');
  const files = listFiles(root);
  const m = { sizes: {}, endings: {}, noHeader: [], emoji: [], untested: [], patterns: {} };
  const testsText = files.filter((f) => /^test\/.*\.js$/.test(f)).map((f) => fs.readFileSync(path.join(root, f), 'utf8')).join('\n');
  for (const file of files) {
    const buf = fs.readFileSync(path.join(root, file));
    if (buf.length > 4 * 1024 * 1024 || buf.subarray(0, 8000).includes(0)) continue; // a picture, a font, a film
    const text = buf.toString('utf8');
    m.endings[file] = endingOf(text);
    if (CODE.test(file)) m.sizes[file] = lineCount(text);
    if (NEEDS_HEADER.test(file) && !hasHeader(text)) m.noHeader.push(file);
    if (NO_EMOJI_IN.test(file)) {
      for (const hit of findEmoji(text)) m.emoji.push({ file, line: text.slice(0, hit.index).split('\n').length, code: 'U+' + hit.text.codePointAt(0).toString(16).toUpperCase() });
    }
  }
  m.untested = untestedModules(files.filter((f) => NEEDS_TEST.test(f)), testsText, (f) => fs.readFileSync(path.join(root, f), 'utf8'));
  m.patterns = await countPatterns(root);
  return m;
}

const total = (byFile) => Object.values(byFile).reduce((n, v) => n + (Array.isArray(v) ? v.length : v), 0);

const PATTERN_TITLE = {
  'zero-delay-timer': 'zero-delay timers (setTimeout with no delay)',
  'empty-catch': 'empty catch blocks',
  'use-shared-helpers': 'hand-written date keys, hostnames and escapers',
};
const RATCHET = ' Then run: npm run ratchet';

// → [{ check, kind: 'new' | 'stale', text }]. 'new' is a rule broken; 'stale' is a baseline line that is no longer needed.
function compare(m, base) {
  const out = [];
  const add = (check, kind, text) => out.push({ check, kind, text });

  for (const [file, lines] of Object.entries(m.sizes)) {
    const ceiling = base.bigFiles[file];
    if (ceiling == null && lines > MAX_LINES) add('file-size', 'new', `${file} is ${lines} lines; a source file stays under ${MAX_LINES}. Put the new code in its own file by feature (CLAUDE.md, "Keeping files workable").`);
    else if (ceiling != null && lines > ceiling) add('file-size', 'new', `${file} grew from ${ceiling} to ${lines} lines. It is already over ${MAX_LINES}, so it may shrink but not grow: put the new code in its own file, or move a feature out first (move code only, in its own commit).`);
  }
  for (const [file, ceiling] of Object.entries(base.bigFiles)) {
    if (!(m.sizes[file] > MAX_LINES)) add('file-size', 'stale', `${file} is no longer over ${MAX_LINES} lines (it was allowed ${ceiling}). Take its line out of "bigFiles" in scripts/repo-checks-baseline.json so it cannot grow back.` + RATCHET);
  }

  const mixedOk = new Set(base.mixedEndings);
  for (const [file, ending] of Object.entries(m.endings)) {
    if (ending === 'mixed' && !mixedOk.has(file)) add('line-endings', 'new', `${file} has both CRLF and LF line endings. An edit wrote its lines with the other ending: redo it keeping the ending the rest of the file has (see "Practical notes" in CLAUDE.md).`);
  }
  for (const file of base.mixedEndings) {
    if (m.endings[file] !== 'mixed') add('line-endings', 'stale', `${file} no longer mixes line endings. Take it out of "mixedEndings" in scripts/repo-checks-baseline.json.` + RATCHET);
  }
  for (const file of base.crlfFiles) {
    if (m.endings[file] === 'lf') add('line-endings', 'new', `${file} had CRLF line endings and now has LF, so every line shows as changed. A scripted rewrite (sed, node, python) did this: put CRLF back (for example: sed -i 's/$/\\r/' ${file}) and check that git diff shows only your change.`);
  }

  for (const file of m.noHeader) add('header-comment', 'new', `${file} does not start with a comment saying what it does. Add two or three plain lines at the top, like the files beside it.`);
  for (const e of m.emoji) add('no-emoji', 'new', `${e.file}:${e.line} has an emoji (${e.code}). The app shows no emoji in UI text, notes or prompts: say it in plain words.`);

  const untestedOk = new Set(base.untestedModules);
  for (const file of m.untested) {
    if (!untestedOk.has(file)) add('tests-for-logic', 'new', `${file} is not loaded by any test. Add test/${path.basename(file, '.js')}.test.js that requires it and checks its logic (agent/ and main/ modules are written without Electron so a test can load them).`);
  }
  for (const file of base.untestedModules) {
    if (!m.untested.includes(file)) add('tests-for-logic', 'stale', `${file} now has a test (or is gone). Take it out of "untestedModules" in scripts/repo-checks-baseline.json.` + RATCHET);
  }

  for (const name of PATTERNS) {
    const now = m.patterns[name] || {};
    const was = (base.patterns[name] || {}).files || {};
    const allowed = (base.patterns[name] || {}).total || 0;
    if (total(now) <= allowed) continue;
    // the count is for the whole app, so moving code between files changes nothing; these are the files with more than before
    const where = Object.keys(now).filter((f) => now[f].length > (was[f] || 0))
      .map((f) => `  ${f} has ${now[f].length} (was ${was[f] || 0}), at line ${now[f].map((h) => h.line).join(', ')}`);
    const how = Object.values(now)[0][0].message;
    add(name, 'new', `${total(now)} ${PATTERN_TITLE[name]} in the app; there were ${allowed} and the number may not rise.\n${where.join('\n')}\n  ${how}`);
  }
  return out;
}

// the baseline that matches what is there now (only ever written when compare() finds nothing new)
function baselineFrom(m) {
  const sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  const big = Object.entries(m.sizes).filter(([, n]) => n > MAX_LINES).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  const patterns = {};
  for (const name of PATTERNS) {
    const files = {};
    for (const [f, hits] of Object.entries(m.patterns[name] || {})) files[f] = hits.length;
    patterns[name] = { total: total(files), files: sorted(files) };
  }
  return {
    about: 'Old cases the checks in scripts/repo-checks.js let stand. This list only shrinks: fix one, then run `npm run ratchet`. Do not add to it to make a failing check pass; fix what the check names.',
    bigFiles: Object.fromEntries(big),
    mixedEndings: Object.keys(m.endings).filter((f) => m.endings[f] === 'mixed').sort(),
    crlfFiles: Object.keys(m.endings).filter((f) => m.endings[f] === 'crlf').sort(),
    untestedModules: m.untested.slice().sort(),
    patterns,
  };
}

const readBaseline = () => JSON.parse(fs.readFileSync(BASELINE_FILE, 'utf8'));

module.exports = { MAX_LINES, PATTERNS, lineCount, endingOf, hasHeader, testedIn, untestedModules, listFiles, measure, compare, baselineFrom, readBaseline, total };

if (require.main === module) {
  (async () => {
    const m = await measure();
    // --first writes the very first baseline; after that there is one, and only `npm run ratchet` (no flag) is used
    const first = process.argv.includes('--first') && !fs.existsSync(BASELINE_FILE);
    const problems = first ? [] : compare(m, readBaseline()).filter((p) => p.kind === 'new');
    if (problems.length) {
      console.error('The baseline was not written: these are new, and the baseline only shrinks.\n\n' + problems.map((p) => `[${p.check}] ${p.text}`).join('\n\n'));
      process.exit(1);
    }
    const next = baselineFrom(m);
    fs.writeFileSync(BASELINE_FILE, JSON.stringify(next, null, 2) + '\n');
    console.log(`scripts/repo-checks-baseline.json written: ${Object.keys(next.bigFiles).length} files over ${MAX_LINES} lines, ${next.mixedEndings.length} with mixed line endings, ${next.untestedModules.length} modules without a test, ` +
      PATTERNS.map((p) => `${next.patterns[p].total} ${p}`).join(', ') + '.');
  })().catch((e) => { console.error(e); process.exit(1); });
}

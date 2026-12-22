// The walls between the parts of Romulus, checked by reading the source: which folder may load which, and what
// the page's scripts may touch. CLAUDE.md describes the layout; these tests are what holds it there. Each failure
// says what to do instead. The page-to-main bridge and where secrets live are in architecture-bridge.test.js and
// architecture-secrets.test.js; test/renderer-globals.test.js covers the page scripts' shared global scope.
//
// Files are found by looking in the folders, never from a list, so splitting a file or adding one needs no change
// here. A list of known exceptions (onlyKnown) can only shrink: an entry that stops being true fails the test
// until it is deleted.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const A = require('./architecture-scan');

const ELECTRON = /^(electron$|electron[-/]|@electron\/)/;
const isRenderer = (name) => A.inDir(name, 'renderer');

// every load in these files as { from, spec, to (a file in the repository, or null), line }
function edges(names) {
  const out = [];
  for (const from of names) {
    for (const l of A.loads(A.read(from))) out.push({ from, spec: l.spec, to: l.spec == null ? null : A.resolve(from, l.spec), line: l.line });
  }
  return out;
}
// everything these files end up loading from the repository, followed require by require
function reach(names) {
  const seen = new Set(names);
  const todo = [...names];
  while (todo.length) {
    const from = todo.pop();
    if (!/\.(js|mjs|ts)$/.test(from) || !fs.existsSync(A.abs(from))) continue;
    for (const l of A.loads(A.read(from))) {
      const to = l.spec == null ? null : A.resolve(from, l.spec);
      if (to && !seen.has(to)) { seen.add(to); todo.push(to); }
    }
  }
  return [...seen].sort();
}

test('the reader the architecture tests rely on: comments and strings are not code, and every kind of load is seen', () => {
  const src = [
    "const a = require('./one'); // require('./in-a-comment')",
    "/* require('./in-a-block') */ const s = \"require('./in-a-string')\";",
    "const t = `${require('./two')} require('./in-a-template')`;",
    "const r = /require\\('.\\/in-a-regex'\\)/;",
    "const web = require(secure ? 'https' : 'http');",
    "const w = require(require('path').join(__dirname, 'three.js'));",
    "const x = require(name);",
    "import four from './four.mjs'; const five = await import('./five.mjs'); export { six } from './six.mjs';",
    "if (typeof require === 'function') obj.require('./not-a-call-to-require');",
  ].join('\n');
  const s = A.scan(src);
  const f = { src, code: s.code, strings: s.strings, stringAt: (pos) => s.strings.find((x) => x.start === pos) || null };
  assert.deepStrictEqual(A.loads(f).map((l) => l.spec),
    ['./one', './two', 'https', 'http', './three.js', 'path', null, './four.mjs', './five.mjs', './six.mjs']);
  assert.strictEqual(s.code.length, src.length);
  assert.ok(!/in-a-/.test(s.code));
});

test('every require in main.js, main/, agent/ and preload.js names its module in plain text', () => {
  const bad = edges([...A.mainSide(), 'preload.js']).filter((e) => e.spec == null).map((e) => `${e.from}:${e.line}`);
  A.none(bad, 'Each of these is a require() whose module name is worked out while the app runs. These tests cannot see what it loads, '
    + "so no boundary can be checked through it. Write the name as plain text: require('./name'), or require(path.join(__dirname, 'name.js')) for a file in the same folder.");
});

/* ── agent/ ── */

test('agent/ loads without Electron: nothing in it requires electron', () => {
  const found = new Map();
  for (const e of edges(A.files('agent', { deep: true }))) {
    if (e.spec != null && ELECTRON.test(e.spec)) {
      found.set(e.from, `${e.from}:${e.line} requires ${e.spec}. Code in agent/ must load without Electron (the tests load it with plain Node); `
        + 'move the Electron part to main/ and hand it in through init(ctx), the way main.js hands in sendToRenderer and openExternal.');
    }
  }
  A.onlyKnown(found, {
    'agent/live-view.js': 'drops the Origin header for the agent browser\'s localhost port with Electron\'s session; the whole file is Electron plumbing and belongs in main/',
  }, 'Nothing else in agent/ may require electron.');
});

test('agent/ never requires anything in main/', () => {
  const bad = edges(A.files('agent', { deep: true })).filter((e) => e.to && (A.inDir(e.to, 'main') || e.to === 'main.js' || e.to === 'preload.js'))
    .map((e) => `${e.from}:${e.line} requires ${e.to}. agent/ is the layer underneath main/: it must not know main/ exists. `
      + 'Take what you need as an argument or through init(ctx) (main.js builds ctx), or move the shared helper into agent/util.js.');
  A.none(bad);
});

// Logic the phone's page and the computer's main process both run (Finance maths, the Home answer, the shared
// settings merge) lives in renderer/js today and is loaded from main/ and agent/ with require. Those loads are
// listed here one by one; a new one is refused.
const SHARED_LOGIC_FIX = 'main/ and agent/ must not depend on the page: a file in renderer/js can start using the page (document, window, another '
  + 'script\'s globals) at any time, and then the main process breaks. If both sides need the same logic, put it in agent/ (agent/util.js for small '
  + 'helpers) and let the renderer file load it from there, or pass the result over the bridge (preload.js).';

function rendererLoads(names) {
  const found = new Map();
  for (const e of edges(names)) {
    if (e.to && isRenderer(e.to)) found.set(`${e.from} -> ${e.to}`, `${e.from}:${e.line} requires ${e.to}.`);
  }
  return found;
}

test('agent/ never requires anything in renderer/ (known shared-logic files aside)', () => {
  A.onlyKnown(rendererLoads(A.files('agent', { deep: true })), {
    'agent/ai-choices-sync.js -> renderer/js/shared-settings.js': 'the merge rule for the synced settings row, the same one the page uses',
    'agent/home-ask.js -> renderer/js/home-ask.js': 'the whole file is a pointer to the page\'s Home answer logic',
    'agent/meal-ideas.js -> renderer/js/meal-ideas.js': 'the whole file is a pointer to the page\'s meal idea logic',
    'agent/grocery.js -> renderer/js/finance-ebt.js': 'the EBT wallet rules, for a grocery run\'s brief',
    'agent/grocery.js -> renderer/js/order-match.js': 'which Agent tasks are grocery orders',
    'agent/task-compress.js -> renderer/js/history-trim.js': 'when a task\'s history is long enough to shorten',
  }, SHARED_LOGIC_FIX);
});

test('main/ never requires anything in renderer/ (known shared-logic files aside)', () => {
  A.onlyKnown(rendererLoads(['main.js', 'preload.js', ...A.files('main')]), {
    'main/finance.js -> renderer/js/finance-bills.js': 'Finance runs the same maths on the phone (in the page) and here',
    'main/finance.js -> renderer/js/finance-core.js': 'Finance runs the same maths on the phone (in the page) and here',
    'main/finance.js -> renderer/js/finance-costs.js': 'Finance runs the same maths on the phone (in the page) and here',
    'main/finance.js -> renderer/js/finance-ebt.js': 'Finance runs the same maths on the phone (in the page) and here',
    'main/finance.js -> renderer/js/finance-insights.js': 'Finance runs the same maths on the phone (in the page) and here',
    'main/finance.js -> renderer/js/finance-statements.js': 'Finance runs the same maths on the phone (in the page) and here',
    'main/finance.js -> renderer/js/finance-sync.js': 'Finance runs the same maths on the phone (in the page) and here',
    'main/finance-stocks.js -> renderer/js/finance-core.js': 'the same download helpers the phone uses',
    'main/home-ask.js -> renderer/js/home-sources.js': 'what a quick answer may read, the same list the page and the phone use',
    'main/kitchen-ai.js -> renderer/js/pantry-photo.js': 'the pantry photo prompt and answer format, shared with the phone',
    'main/phone-ai-code.js -> renderer/js/phone-ai.js': 'the QR code\'s format, packed here and unpacked on the phone',
    'main/screen-time.js -> renderer/js/screen-time.js': 'the kinds and rules the Screen time tab uses',
  }, SHARED_LOGIC_FIX);
});

test('a renderer/js file the main process loads has no page in it at load time, all the way down', () => {
  // The known shared-logic files above, and whatever they load in turn, run inside the main process. Each must
  // be a file written to be loaded by Node: it exports through the module.exports guard, and loads nothing
  // outside renderer/js (checked for every page script below).
  const fromMain = [...rendererLoads(A.mainSide()).keys()].map((k) => k.split(' -> ')[1]);
  const bad = reach(fromMain).filter(isRenderer).filter((name) => !/\bmodule\s*\.\s*exports\b/.test(A.read(name).code))
    .map((name) => `${name} is loaded by the main process (directly or through another renderer file) but exports nothing with module.exports. `
      + 'Put the logic above the DOM code and export it behind `if (typeof module !== \'undefined\' && module.exports)`, as CLAUDE.md describes.');
  A.none(bad);
});

test('nothing the main process loads is outside main.js, main/, agent/ and the known renderer/js files', () => {
  // followed require by require from main.js: catches a reach into mobile/, supabase/, scripts/ or test/
  const bad = reach(['main.js']).filter((name) => /\.(js|mjs|ts)$/.test(name) && name !== 'main.js' && !A.inDir(name, 'main') && !A.inDir(name, 'agent') && !A.inDir(name, 'renderer/js'))
    .map((name) => `main.js ends up loading ${name}. The app ships main.js, main/, agent/, preload.js and renderer/ only (package.json build.files): `
      + 'a file anywhere else is missing from the installed app. Move it into main/ or agent/.');
  A.none(bad);
});

/* ── the page's scripts ── */

test('page scripts load no Node or Electron module: require() only reaches a sibling in renderer/js', () => {
  // The page is sandboxed: there is no require in it. A renderer/js file may still call require('./sibling')
  // on the path only Node takes (a test, or the main process loading shared logic), so that is what is allowed.
  const phone = new Set(A.phonePageScripts());
  const bad = [];
  for (const e of edges(A.pageScripts())) {
    if (phone.has(e.from)) {
      bad.push(`${e.from}:${e.line} calls require(). mobile/prepare-www.js pastes this file into the phone's page, where there is no require: `
        + 'use the Capacitor plugin (window.Capacitor.Plugins) or a function the page already has.');
    } else if (e.spec == null) {
      bad.push(`${e.from}:${e.line} calls require() with a name worked out while it runs. Write it as plain text: require('./name').`);
    } else if (!e.to || !A.inDir(e.to, 'renderer/js') || !fs.existsSync(A.abs(e.to))) {
      bad.push(`${e.from}:${e.line} requires ${e.spec}. The page runs sandboxed in a browser, on a phone too: it has no Node and no Electron. `
        + 'Ask the main process through window.desktop instead (add the call to preload.js and a handler in main/), or use what the browser has '
        + '(crypto.subtle, fetch, localStorage). Only require(\'./another-renderer-js-file\') is allowed, for when Node loads the file.');
    }
  }
  A.none(bad);
});

test('page scripts never touch process, fs, ipcRenderer or __dirname', () => {
  const bad = [];
  for (const name of A.pageScripts()) {
    const f = A.read(name);
    const say = (word, pos) => bad.push(`${name}:${A.lineOf(f, pos)} uses ${word}. The page has no Node: this is undefined there and throws. `
      + 'What the page needs from the computer goes through window.desktop (preload.js, with a handler in main/); on a phone, through a Capacitor plugin.');
    for (const m of f.code.matchAll(/(?<![.\w$])(process|ipcRenderer|__dirname|__filename)\b(?!\s*:)/g)) say(m[1], m.index);
    // fs is also an ordinary short name for a local variable, so it only counts when the file never declares one
    if (!/\b(?:const|let|var)\s+(?:[\w$]+\s*=[^;]*?,\s*)?fs\s*=|[(,]\s*fs\s*[,)]/.test(f.code)) {
      for (const m of f.code.matchAll(/(?<![.\w$])fs\s*\.\s*\w+/g)) say('fs', m.index);
    }
  }
  A.none(bad);
});

test('page scripts export for the tests only behind the module.exports guard', () => {
  // `module` does not exist in the page: an unguarded module.exports = ... stops the script, and every script
  // after it in index.html never runs. The guard is `if (typeof module !== 'undefined' && module.exports)`.
  const bad = [];
  for (const name of A.pageScripts()) {
    const f = A.read(name);
    const guard = f.code.search(/typeof\s+module\s*!==?\s*['"]\s*['"]/);
    for (const m of f.code.matchAll(/(?<![.\w$])module\b(?!\s*\.\s*exports\b)|(?<![.\w$])exports\s*\.\s*\w+\s*=/g)) {
      if (/^typeof\s+$/.test(f.code.slice(Math.max(0, m.index - 7), m.index))) continue;
      bad.push(`${name}:${A.lineOf(f, m.index)} uses ${m[0].trim()} in a way that is not the export guard. A page script may only write `
        + '`if (typeof module !== \'undefined\' && module.exports) module.exports = { ... }`.');
    }
    const first = f.code.search(/(?<![.\w$])module\s*\.\s*exports\s*(=|\.\s*\w+\s*=)/);
    if (first >= 0 && (guard < 0 || guard > first)) {
      bad.push(`${name}:${A.lineOf(f, first)} assigns module.exports with no guard before it. In the page \`module\` is undefined and this line throws; `
        + 'wrap it: `if (typeof module !== \'undefined\' && module.exports) module.exports = { ... }`.');
    }
  }
  A.none(bad);
});

/* ── the phone wrapper and the server ── */

// a path built to point out of the folder and into main/ or agent/: path.join(__dirname, '..', 'agent', ...)
function reachesByPath(f, dirs) {
  const hits = [];
  for (const s of f.strings) {
    if (new RegExp('(^|/)\\.\\./(\\.\\./)*(' + dirs.join('|') + ')(/|$)').test(s.value)) hits.push({ dir: s.value, pos: s.start });
    if (s.value !== '..') continue;
    const next = f.strings.find((x) => x.start >= s.end && /^\s*,\s*$/.test(f.code.slice(s.end, x.start)));
    if (next && dirs.includes(next.value.split('/')[0])) hits.push({ dir: '../' + next.value, pos: s.start });
  }
  return hits;
}

test('mobile/ never reaches into main/ or agent/: the phone gets renderer/ and nothing else', () => {
  // mobile/prepare-www.js copies renderer/ into the phone's page and pastes in the *-phone.js scripts. main/ and
  // agent/ are Node and Electron code; none of it exists on a phone.
  const names = A.files('mobile');
  const bad = [];
  for (const e of edges(names)) {
    if (e.to && !A.inDir(e.to, 'mobile')) {
      bad.push(`${e.from}:${e.line} requires ${e.to}. Scripts in mobile/ may load each other and Node's own modules only. `
        + 'What the phone needs from the app is in renderer/ (copied by mobile/prepare-www.js); what it needs from the device is a Capacitor plugin under mobile/android or mobile/ios.');
    }
  }
  for (const name of names) {
    const f = A.read(name);
    for (const h of reachesByPath(f, ['main', 'agent'])) {
      bad.push(`${name}:${A.lineOf(f, h.pos)} builds a path into ${h.dir}. main/ and agent/ are the computer's main process and never go on a phone. `
        + 'If the phone needs that logic, it belongs in renderer/js (which prepare-www.js copies whole), written without Node.');
    }
  }
  A.none(bad);
});

test('the phone build copies from renderer/ and reads the root package.json and sign-in clients, nothing else outside mobile/', () => {
  // what mobile/prepare-www.js reaches for above its own folder; a new name here means the phone app has started
  // to depend on another part of the repository, which should be a decision and not an accident
  const f = A.read('mobile/prepare-www.js');
  const outside = new Set();
  for (const s of f.strings) {
    if (s.value !== '..') continue;
    const next = f.strings.find((x) => x.start >= s.end && /^\s*,\s*$/.test(f.code.slice(s.end, x.start)));
    outside.add(next ? next.value : '(the whole repository)');
  }
  assert.deepStrictEqual([...outside].sort(), ['oauth-clients.json', 'package.json', 'renderer'],
    'mobile/prepare-www.js reads something new from outside mobile/. The phone app is built from renderer/ only; if it truly needs another file, add its name here on purpose.');
});

test('supabase/functions/ imports nothing from the rest of the repository', () => {
  // An edge function is deployed on its own: only its folder and supabase/functions/_shared go up. Code it shares
  // with the app is a copy kept beside it, and a test holds the copy equal (test/server-browser.test.js for
  // cloud-agent/server-browser.mjs, test/functions-sync-crypto.test.js for _shared/sync-crypto.mjs).
  const names = A.files('supabase/functions', { deep: true, ext: ['.ts', '.mjs', '.js'] });
  assert.ok(names.length > 0, 'no files found under supabase/functions');
  const bad = [];
  for (const e of edges(names)) {
    if (e.spec == null) bad.push(`${e.from}:${e.line} loads a module whose name is worked out while it runs; write it as plain text.`);
    else if (e.to && !A.inDir(e.to, 'supabase/functions')) {
      bad.push(`${e.from}:${e.line} imports ${e.to}. A function is deployed without the rest of the repository, so this import fails on the server. `
        + 'Copy what it needs into the function\'s folder or supabase/functions/_shared as its own file, and add a test that holds the copy equal to the original (see test/server-browser.test.js).');
    }
  }
  for (const name of names) {
    const f = A.read(name);
    for (const h of reachesByPath(f, ['main', 'agent', 'renderer', 'mobile'])) bad.push(`${name}:${A.lineOf(f, h.pos)} points at ${h.dir}, outside supabase/functions. A function is deployed on its own; copy what it needs beside it.`);
  }
  A.none(bad);
});

test('each copy a server function keeps of the app\'s code has a test holding it equal', () => {
  // a .mjs under supabase/functions is plain JavaScript so that a test can load it next to the original
  const tests = A.files('test').filter((n) => n.endsWith('.test.js')).map((n) => A.read(n));
  const bad = A.files('supabase/functions', { deep: true, ext: ['.mjs'] })
    .filter((name) => !tests.some((t) => t.strings.some((s) => s.value.replace(/^(\.\.\/)+/, '').endsWith(name) || s.value === name.split('/').pop())))
    .map((name) => `${name} is not loaded by any test. A .mjs file under supabase/functions is the server's copy of logic the app also has: `
      + 'add a test in test/ that imports it and checks it against the app\'s own version.');
  A.none(bad);
});

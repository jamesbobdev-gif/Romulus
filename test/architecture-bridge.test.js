// The bridge between a page and the main process, checked by reading the source (see architecture.test.js for
// the folders). How the app expresses it:
// - A preload script (preload.js for the app's page, main/overlay-preload.js for the screen helper) is the only
//   thing a page can call. Each of its functions sends one named call: ipcRenderer.invoke('tasks:load').
// - The main process answers a call in a handler. Modules in main/ and agent/ list theirs in an exported
//   `handlers` object, filled in as `'tasks:load': fn` or with a small `handle('tasks:load', fn)` helper, and
//   main.js registers every one with ipcMain.handle.
// - The guard is not a list of names: main/window.js guardIpc wraps ipcMain.handle so that every handler
//   registered after it only answers the app's own page in its top frame. So "allowed by the guard" means
//   "registered through ipcMain.handle, after guardIpc ran", and that is what is checked here.
// - The other way, the main process tells the page things with sendToRenderer('agent:results', ...), and the
//   preload script listens with ipcRenderer.on('agent:results', ...).
const test = require('node:test');
const assert = require('node:assert');
const A = require('./architecture-scan');

// every place in a file where `pattern` (ending just before a first argument) is followed by a plain string:
// → [{ name, line }]; a first argument that is not a plain string comes back with name null
function namedCalls(f, pattern) {
  const out = [];
  for (const m of f.code.matchAll(pattern)) {
    const at = m.index + m[0].length;
    const lead = f.code.slice(at).match(/^\s*/)[0].length;
    const s = f.stringAt(at + lead);
    out.push({ name: s ? s.value : null, line: A.lineOf(f, m.index), arg: f.code.slice(at + lead, at + lead + 30).match(/^[\w$.]*/)[0], pos: m.index });
  }
  return out;
}

// the preload scripts: any file at the top or in main/ that hands a page its functions
const preloads = () => ['preload.js', ...A.files('main')].filter((n) => /contextBridge\s*\.\s*exposeInMainWorld\s*\(/.test(A.read(n).code));
const invokes = (name) => namedCalls(A.read(name), /\bipcRenderer\s*\.\s*invoke\s*\(/g);
const listens = (name) => namedCalls(A.read(name), /\bipcRenderer\s*\.\s*on\s*\(/g);

/* The calls a file answers: [{ name, line, own }].
   own: true when the file registers them itself on one window (`wc.ipc.handle`, the screen helper), false when
   it lists them in `handlers` for main.js to register behind the guard. */
function handlersIn(name) {
  const f = A.read(name);
  const own = /\.\s*ipc\s*\.\s*handle\s*\(/.test(f.code);
  const out = namedCalls(f, /(?<![.\w$])handle\s*\(/g).filter((c) => c.name != null).map((c) => ({ name: c.name, line: c.line, own }));
  // handlers = { 'a:b': fn, ... } and handlers: { ... }
  for (const m of f.code.matchAll(/\bhandlers\s*[:=]\s*\{/g)) {
    const open = m.index + m[0].length - 1, end = A.closeOf(f.code, open);
    let depth = 0;
    for (let k = open; k < end; k++) {
      const c = f.code[k];
      if ('([{'.includes(c)) depth++;
      else if (')]}'.includes(c)) depth--;
      else if (depth === 1 && (c === "'" || c === '"')) {
        const s = f.stringAt(k);
        if (!s) continue;
        if (/^\s*:/.test(f.code.slice(s.end)) && /[{,]\s*$/.test(f.code.slice(open, k))) out.push({ name: s.value, line: A.lineOf(f, k), own: false });
        k = s.end - 1;
      }
    }
  }
  return out;
}
const allHandlers = () => A.mainSide().flatMap((file) => handlersIn(file).map((h) => ({ ...h, file })));
// what the main process sends a page: sendToRenderer('x', ...), sendToWindow('x', ...), webContents.send('x', ...),
// and event.sender.send('x', ...) back to the page that asked
const sends = () => A.mainSide().flatMap((file) => namedCalls(A.read(file), /\b(?:sendToRenderer|sendToWindow|(?:webContents|wc|sender)\s*\.\s*send)\s*\(/g).map((c) => ({ ...c, file })));

test('the reader finds handlers written both ways', () => {
  const src = "const handlers = { 'a:one': () => ({ 'not:this': 1 }), 'a:two': fn, plain: 1 };\nhandle('a:three', () => say('not:this-either'));\nmodule.exports = { init, handlers: { 'a:four': fn } };";
  const s = A.scan(src);
  const f = { src, code: s.code, strings: s.strings, stringAt: (pos) => s.strings.find((x) => x.start === pos) || null };
  assert.deepStrictEqual(namedCalls(f, /(?<![.\w$])handle\s*\(/g).map((c) => c.name), ['a:three']);
  assert.ok(/'\s+'/.test(s.code) && !/a:one/.test(s.code));
});

test('reading the source finds the same handlers the modules really export', () => {
  // the reader above against the real thing, for every module that loads without Electron: if handlers start
  // being written a third way, this fails instead of the tests below quietly missing them. A module split
  // into several files shares one handlers object between them (agent/local-lane*.js), so names are compared
  // across all the files together, not file by file.
  const real = new Set(), read = new Map();
  let checked = 0;
  for (const file of [...new Set(allHandlers().filter((h) => !h.own).map((h) => h.file))]) {
    let mod;
    try { mod = require(A.abs(file)); } catch (e) { continue; } // needs Electron to load: read from the source only
    if (!mod || !mod.handlers || typeof mod.handlers !== 'object') continue;
    checked++;
    for (const k of Object.keys(mod.handlers)) real.add(k);
    for (const h of handlersIn(file)) read.set(h.name, file);
  }
  const everyRead = new Set(allHandlers().map((h) => h.name));
  const bad = [...real].filter((k) => !everyRead.has(k)).map((k) => `'${k}' is a real handler, but reading the source does not find it.`);
  for (const [k, file] of read) if (!real.has(k)) bad.push(`${file}: reading the source finds a handler '${k}' that the module does not really export.`);
  A.none(bad, "Write each handler as 'area:name': fn inside the handlers object, or handle('area:name', fn), so the bridge tests can see it.");
  assert.ok(checked >= 10, 'fewer than ten modules with handlers could be loaded to compare: has the way modules export `handlers` changed? Update this test.');
});

test('there is a preload script for the app page and it is the one the window loads', () => {
  assert.ok(preloads().includes('preload.js'), 'preload.js no longer calls contextBridge.exposeInMainWorld: the page has no bridge');
  const win = A.read('main/window.js');
  assert.ok(win.strings.some((s) => s.value === 'preload.js'), 'main/window.js no longer names preload.js as the window\'s preload script');
  for (const want of ['contextIsolation: true', 'nodeIntegration: false', 'sandbox: true']) {
    assert.ok(win.code.replace(/\s+/g, ' ').includes(want), `main/window.js no longer sets ${want} on the app's window. The page must stay sandboxed with no Node in it: `
      + 'everything it needs from the computer goes through preload.js.');
  }
});

test('a preload script only hands out named calls: invoke and on, never the raw ipcRenderer', () => {
  const bad = [];
  for (const name of preloads()) {
    const f = A.read(name);
    for (const l of A.loads(f)) {
      if (l.spec !== 'electron') bad.push(`${name}:${l.line} requires ${l.spec}. A preload script runs sandboxed and can only require electron; put the logic in main/ behind a handler.`);
    }
    for (const m of f.code.matchAll(/\bipcRenderer\b(\s*\.\s*(\w+))?/g)) {
      const method = m[2];
      if (!method) {
        if (/\{[^}]*$/.test(f.code.slice(Math.max(0, m.index - 80), m.index)) && /^[^{]*\}\s*=\s*require/.test(f.code.slice(m.index))) continue; // const { ipcRenderer } = require('electron')
        bad.push(`${name}:${A.lineOf(f, m.index)} passes ipcRenderer itself along. A page that holds ipcRenderer can call any handler with any name; `
          + 'expose one small function per call instead: name: (arg) => ipcRenderer.invoke(\'area:name\', arg).');
      } else if (!['invoke', 'on', 'removeListener'].includes(method)) {
        bad.push(`${name}:${A.lineOf(f, m.index)} uses ipcRenderer.${method}. Only invoke (ask the main process, answered by a handler behind the guard) and on / removeListener `
          + '(hear from it) are used here. send and sendSync arrive at ipcMain.on, which main/window.js guardIpc does not cover.');
      }
    }
    for (const c of [...invokes(name), ...listens(name), ...namedCalls(f, /\bipcRenderer\s*\.\s*removeListener\s*\(/g)]) {
      if (c.name == null) bad.push(`${name}:${c.line} calls ipcRenderer with a name that is not plain text. Write the call's name as a string, so it can be matched to its handler.`);
    }
  }
  A.none(bad);
});

test('every call a preload script exposes has a handler in main/ or agent/', () => {
  const have = new Set(allHandlers().map((h) => h.name));
  const bad = [];
  for (const name of preloads()) {
    for (const c of invokes(name)) {
      if (c.name != null && !have.has(c.name)) {
        bad.push(`${name}:${c.line} invokes '${c.name}', which nothing answers: the page's call would fail with "No handler registered". `
          + `Add '${c.name}' to the handlers of the module in main/ (or agent/) that owns the feature, or delete this line.`);
      }
    }
  }
  A.none(bad);
});

test('every handler is reachable from a preload script, and each call has one handler', () => {
  const exposed = new Map(); // call → the preload scripts that expose it
  for (const name of preloads()) for (const c of invokes(name)) if (c.name) exposed.set(c.name, [...(exposed.get(c.name) || []), name]);
  const bad = [];
  const seen = new Map();
  for (const h of allHandlers()) {
    if (!exposed.has(h.name)) {
      bad.push(`${h.file}:${h.line} answers '${h.name}', which no preload script exposes, so no page can ever call it. `
        + 'Add it to preload.js (name: (arg) => ipcRenderer.invoke(\'' + h.name + '\', arg)) or delete the handler. '
        + 'Something only the main process uses should be an ordinary exported function, not a handler.');
    }
    if (seen.has(h.name)) bad.push(`'${h.name}' is answered twice: ${seen.get(h.name)} and ${h.file}:${h.line}. The later one silently replaces the earlier; keep one.`);
    else seen.set(h.name, `${h.file}:${h.line}`);
  }
  A.none(bad);
});

test('a module that lists handlers is loaded by main.js, so they are registered', () => {
  const loaded = new Set(A.reach(['main.js'])); // directly, or as one of the files a module is split into
  const files = [...new Set(allHandlers().filter((h) => !h.own).map((h) => h.file))].filter((n) => n !== 'main.js');
  const bad = files.filter((n) => !loaded.has(n))
    .map((n) => `${n} lists handlers but nothing main.js loads requires it, so none of them is registered. Require it in main.js, call its init(ctx) and register its handlers like the others.`);
  A.none(bad);
  assert.ok(/Object\s*\.\s*entries\s*\(/.test(A.read('main.js').code) && /\bipcMain\s*\.\s*handle\s*\(\s*channel\s*,\s*fn\s*\)/.test(A.read('main.js').code),
    'main.js no longer registers the modules\' handlers with ipcMain.handle(channel, fn). If handlers are registered another way now, update this test to read it.');
});

test('the guard is on before any handler is registered, and nothing goes around it', () => {
  const bad = [];
  // 1. main.js turns the guard on first
  const main = A.read('main.js');
  const guardAt = main.code.search(/\bguardIpc\s*\(\s*ipcMain\s*\)/);
  const firstHandle = main.code.search(/\bipcMain\s*\.\s*handle\s*\(/);
  if (guardAt < 0) bad.push('main.js never calls win.guardIpc(ipcMain). Without it any page or frame the window ends up showing could call every handler. Call it before the first ipcMain.handle.');
  else if (firstHandle >= 0 && firstHandle < guardAt) bad.push(`main.js:${A.lineOf(main, firstHandle)} registers a handler before guardIpc(ipcMain) runs, so that handler answers any sender. Move the guardIpc call above it.`);
  // 2. the guard still refuses a sender that is not the app's own page
  const win = A.read('main/window.js');
  const g = win.code.search(/\bfunction\s+guardIpc\s*\(/);
  const body = g < 0 ? '' : win.code.slice(g, A.closeOf(win.code, win.code.indexOf('{', g)));
  if (!/ipcMain\s*\.\s*handle\s*=/.test(body) || !/if\s*\(\s*!\s*trustedSender\s*\(\s*event\s*\)\s*\)\s*throw\b/.test(body)) {
    bad.push('main/window.js guardIpc no longer wraps ipcMain.handle with `if (!trustedSender(event)) throw`. That check is what stops a web page or an iframe from calling the app\'s handlers; put it back.');
  }
  if (!/senderFrame/.test(win.code) || !/isAppPage\s*\(/.test(win.code)) bad.push('main/window.js trustedSender no longer checks the sender\'s frame against the app\'s own page (senderFrame, isAppPage).');
  // 3. nobody else registers on ipcMain, and nothing listens with ipcMain.on (the guard only wraps handle)
  for (const name of A.mainSide()) {
    const f = A.read(name);
    for (const m of f.code.matchAll(/\bipcMain\b(\s*\.\s*(\w+))?/g)) {
      const line = A.lineOf(f, m.index);
      if (m[2] && m[2] !== 'handle') {
        bad.push(`${name}:${line} uses ipcMain.${m[2]}. Only ipcMain.handle is wrapped by the guard (main/window.js guardIpc), so this would answer any sender. `
          + 'Make it a handler (add it to the module\'s `handlers` and call it from preload.js with ipcRenderer.invoke).');
      } else if (name !== 'main.js' && name !== 'main/window.js') {
        bad.push(`${name}:${line} uses ipcMain. Modules do not register their own calls: list them in the exported \`handlers\` object and main.js registers them behind the guard.`);
      }
    }
    // 4. a window's own calls (wc.ipc.handle) check their sender on the spot
    for (const m of f.code.matchAll(/\.\s*ipc\s*\.\s*(\w+)\s*\(/g)) {
      const stmt = f.code.slice(m.index, f.code.indexOf('\n', m.index));
      if (m[1] !== 'handle' || !/throw\b/.test(stmt) || !/senderFrame/.test(f.code)) {
        bad.push(`${name}:${A.lineOf(f, m.index)} registers a call on one window's own ipc without refusing other senders on the same line. `
          + 'guardIpc does not cover webContents.ipc: wrap it the way main/overlay.js does, `(e, ...a) => { if (!own(e)) throw new Error(\'Blocked: untrusted sender\'); return fn(...a); }`, where own() checks e.senderFrame.');
      }
    }
  }
  A.none(bad);
});

test('a window\'s own calls are exposed by that window\'s preload script and no other', () => {
  // the screen helper registers its calls on its own window (main/overlay.js) and has its own preload script;
  // the app's page must not be handed them, and the helper must not be handed the app's
  const bad = [];
  const byFile = new Map();
  for (const h of allHandlers().filter((x) => x.own)) byFile.set(h.file, [...(byFile.get(h.file) || []), h.name]);
  for (const [file, names] of byFile) {
    const mine = A.read(file).strings.map((s) => s.value).filter((v) => /preload\.js$/.test(v)).map((v) => A.resolve(file, './' + v));
    if (mine.length !== 1) { bad.push(`${file} registers calls on its own window but does not name exactly one preload script for that window.`); continue; }
    for (const p of preloads()) {
      const calls = new Set(invokes(p).map((c) => c.name));
      for (const n of names) {
        if (p === mine[0] && !calls.has(n)) bad.push(`${file} answers '${n}' on its own window, but ${p} does not expose it.`);
        if (p !== mine[0] && calls.has(n)) bad.push(`${p} exposes '${n}', which ${file} only answers on its own window (through ${mine[0]}). Give this page a handler of its own in \`handlers\`.`);
      }
    }
    const general = new Set(allHandlers().filter((x) => !x.own).map((x) => x.name));
    for (const c of invokes(mine[0])) {
      if (c.name && general.has(c.name)) bad.push(`${mine[0]}:${c.line} exposes '${c.name}', one of the app page's calls. Handlers registered by main.js only answer the app's own page, so this call is always refused; `
        + `answer it in ${file} on that window instead.`);
    }
  }
  A.none(bad);
});

test('what the main process sends a page and what the preload scripts listen for are the same names', () => {
  const heard = new Map();
  for (const name of preloads()) for (const c of listens(name)) if (c.name) heard.set(c.name, `${name}:${c.line}`);
  const sent = new Map();
  const bad = [];
  for (const s of sends()) {
    if (s.name) { sent.set(s.name, `${s.file}:${s.line}`); continue; }
    // a pass-through like (ch, p) => ctx.sendToRenderer(ch, p), or the function's own definition
    const f = A.read(s.file);
    const def = /function\s+$/.test(f.code.slice(Math.max(0, s.pos - 12), s.pos));
    if (!def && s.arg !== 'ch') bad.push(`${s.file}:${s.line} sends the page a message whose name is not plain text (${s.arg || 'an expression'}). Write the name as a string at the place it is sent, so it can be matched to preload.js.`);
  }
  for (const [name, where] of sent) {
    if (!heard.has(name)) bad.push(`${where} sends '${name}', but no preload script listens for it, so the page never hears it. Add onSomething: (cb) => ipcRenderer.on('${name}', (_event, x) => cb(x)) to preload.js, or stop sending it.`);
  }
  for (const [name, where] of heard) {
    if (!sent.has(name)) bad.push(`${where} listens for '${name}', which nothing in main/ or agent/ ever sends. Delete the line, or send it with ctx.sendToRenderer('${name}', ...).`);
  }
  A.none(bad);
});

test('the page only calls bridge functions that exist', () => {
  // window.desktop.name on the app page, window.helper.name on the screen helper's. Only calls written out as
  // desktop.name are seen: the page also keeps the bridge in a variable (const d = window.desktop), so the other
  // direction, a bridge function nothing uses, cannot be told from here and is not checked.
  const bad = [];
  for (const name of preloads()) {
    const f = A.read(name);
    const m = f.code.match(/exposeInMainWorld\s*\(\s*(?=['"])/);
    const world = m && f.stringAt(m.index + m[0].length);
    if (!world) { bad.push(`${name}: could not read the name it exposes its functions under.`); continue; }
    const open = f.code.indexOf('{', m.index), end = A.closeOf(f.code, open);
    const offered = new Set();
    let depth = 0;
    for (let k = open; k < end; k++) {
      const c = f.code[k];
      if ('([{'.includes(c)) depth++;
      else if (')]}'.includes(c)) depth--;
      else if (depth === 1 && /[A-Za-z_$]/.test(c) && !/[\w$.]/.test(f.code[k - 1])) {
        const word = f.code.slice(k).match(/^[\w$]+/)[0];
        if (/^\s*:/.test(f.code.slice(k + word.length)) && /[{,]\s*$/.test(f.code.slice(open, k))) offered.add(word);
        k += word.length - 1;
      }
    }
    const used = new Map();
    for (const page of A.pageScripts()) {
      const p = A.read(page);
      for (const u of p.code.matchAll(new RegExp('(?<![\\w$])' + world.value + '\\s*\\??\\.\\s*([A-Za-z_$][\\w$]*)', 'g'))) {
        if (!used.has(u[1])) used.set(u[1], `${page}:${A.lineOf(p, u.index)}`);
      }
    }
    for (const [fn, where] of used) {
      if (!offered.has(fn)) bad.push(`${where} calls ${world.value}.${fn}, which ${name} does not expose: on a computer this is undefined and the call throws. Add ${fn} to ${name} with a handler behind it, or fix the name.`);
    }
  }
  A.none(bad);
});

// What the architecture tests (test/architecture*.test.js) share: reading a source file as code (comments and
// the text of strings set aside), the modules a file loads, the folders the app is made of, and a list of
// known exceptions that can only get shorter. Not a test itself: `npm test` runs only test/*.test.js.
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const rel = (file) => path.relative(ROOT, file).split(path.sep).join('/');
const abs = (name) => path.join(ROOT, name);

// Words after which a "/" starts a regex rather than meaning divide.
const REGEX_AFTER_WORD = new Set(['return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else', 'yield', 'await']);

/* A source file → { code, strings }.
   code: the same text, the same length, with every comment, every regex and the inside of every string blanked
   out (line breaks kept), so a word found in it is really code and its position is the position in the file.
   strings: [{ start, end, value }] for each string ('..', "..", and each run of text in a `..` template), where
   start is the position of the opening quote. */
function scan(src) {
  const n = src.length;
  const out = src.split('');
  const strings = [];
  const templates = []; // brace depth at which each open `${` goes back to being template text
  let i = 0, depth = 0, last = '';
  const blank = (from, to) => { for (let k = from; k < to && k < n; k++) if (out[k] !== '\n' && out[k] !== '\r') out[k] = ' '; };
  const isId = (c) => /[A-Za-z0-9_$]/.test(c || '');

  function quoted(q) {
    const start = i;
    i++;
    while (i < n && src[i] !== q && src[i] !== '\n') i += src[i] === '\\' ? 2 : 1;
    strings.push({ start, end: i + 1, value: src.slice(start + 1, i) });
    blank(start + 1, i);
    i++;
  }
  // template text from i, up to the closing ` or the next ${ ; true when it stopped at ${
  function templateText(start) {
    const from = i;
    while (i < n) {
      if (src[i] === '\\') { i += 2; continue; }
      if (src[i] === '`' || (src[i] === '$' && src[i + 1] === '{')) break;
      i++;
    }
    strings.push({ start, end: i + 1, value: src.slice(from, i) });
    blank(from, i);
    if (src[i] === '`') { i++; return false; }
    i += 2;
    return true;
  }
  function regex() {
    const start = i;
    i++;
    let inClass = false;
    while (i < n && src[i] !== '\n') {
      const c = src[i];
      if (c === '\\') { i += 2; continue; }
      if (c === '[') inClass = true;
      else if (c === ']') inClass = false;
      else if (c === '/' && !inClass) { i++; break; }
      i++;
    }
    while (isId(src[i])) i++;
    blank(start, i);
  }

  while (i < n) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === '/' && src[i + 1] === '/') { const s = i; while (i < n && src[i] !== '\n') i++; blank(s, i); continue; }
    if (c === '/' && src[i + 1] === '*') { const s = i; const e = src.indexOf('*/', i + 2); i = e < 0 ? n : e + 2; blank(s, i); continue; }
    if (c === '"' || c === "'") { quoted(c); last = 'str'; continue; }
    if (c === '`') {
      const s = i;
      i++;
      if (templateText(s)) { templates.push(depth); depth++; last = '{'; } else last = 'str';
      continue;
    }
    if (c === '/') {
      if (last === '' || /^[(,=:[!&|?{};+\-*%<>~^]$/.test(last) || REGEX_AFTER_WORD.has(last)) { regex(); last = 'str'; continue; }
      i++; last = '/'; continue;
    }
    if (c === '{' || c === '(' || c === '[') { depth++; i++; last = c; continue; }
    if (c === '}' || c === ')' || c === ']') {
      depth--;
      i++;
      if (c === '}' && templates.length && templates[templates.length - 1] === depth) {
        templates.pop();
        if (templateText(i - 1)) { templates.push(depth); depth++; last = '{'; } else last = 'str';
        continue;
      }
      last = c === '}' ? '}' : ')';
      continue;
    }
    if (isId(c)) { const s = i; while (isId(src[i])) i++; last = src.slice(s, i); continue; }
    last = c;
    i++;
  }
  return { code: out.join(''), strings };
}

const cache = new Map();
// a file by its name from the top of the repository ('agent/util.js') → { name, src, code, strings, stringAt(pos) }
function read(name) {
  if (cache.has(name)) return cache.get(name);
  const src = fs.readFileSync(abs(name), 'utf8');
  const s = scan(src);
  const byStart = new Map(s.strings.map((x) => [x.start, x]));
  const f = { name, src, code: s.code, strings: s.strings, stringAt: (pos) => byStart.get(pos) || null };
  cache.set(name, f);
  return f;
}
const lineOf = (f, pos) => f.src.slice(0, pos).split('\n').length;

// the position just past the bracket that closes the one opening at `open`, in blanked code
function closeOf(code, open) {
  let d = 0;
  for (let k = open; k < code.length; k++) {
    if ('([{'.includes(code[k])) d++;
    else if (')]}'.includes(code[k])) { d--; if (d === 0) return k + 1; }
  }
  return code.length;
}

/* Every module a file loads: [{ spec, line, how }].
   require('x'), require(cond ? 'a' : 'b') and require(path.join(__dirname, 'x.js')) are read; so are
   import ... from 'x', import 'x', import('x') and export ... from 'x'. A require the test cannot read comes back
   with spec null, and the tests fail on it: a boundary nobody can check is not a boundary. */
function loads(f) {
  const found = [];
  for (const m of f.code.matchAll(/(?<![.\w$])require\s*\(/g)) {
    // `typeof require` and a parameter or property called require are not calls; a call always has a (
    const open = m.index + m[0].length - 1, end = closeOf(f.code, open);
    const arg = f.code.slice(open + 1, end - 1);
    const inside = f.strings.filter((s) => s.start > open && s.end < end);
    const line = lineOf(f, m.index);
    const lead = arg.length - arg.trimStart().length;
    const whole = f.stringAt(open + 1 + lead);
    if (whole && whole.end === open + 1 + arg.trimEnd().length) { found.push({ spec: whole.value, line, how: 'require' }); continue; }
    const joined = /^\s*(?:require\s*\(\s*'S'\s*\)|path)\s*\.\s*join\s*\(\s*__dirname\s*,/.test(arg.replace(/(['"])[^'"]*\1/g, "'S'"));
    if (joined) { found.push({ spec: './' + inside.filter((s) => s.value !== 'path').map((s) => s.value).join('/'), line, how: 'require' }); continue; }
    if (inside.length >= 2 && /\?\s*['"]\s*['"]\s*:\s*['"]\s*['"]\s*$/.test(arg.replace(/(['"])[^'"]*\1/g, "''"))) {
      for (const s of inside.slice(-2)) found.push({ spec: s.value, line, how: 'require' });
      continue;
    }
    found.push({ spec: null, line, how: 'require' });
  }
  for (const m of f.code.matchAll(/(?<![.\w$])(?:from|import)\s*\(?\s*(?=['"])/g)) {
    const s = f.stringAt(m.index + m[0].length);
    if (s) found.push({ spec: s.value, line: lineOf(f, m.index), how: 'import' });
  }
  return found;
}

// 'agent/x.js' loading './y' → 'agent/y.js' (a file that exists), or null for a package or one of Node's own modules
function resolve(from, spec) {
  if (!/^\.{1,2}\//.test(spec)) return null;
  const base = path.join(ROOT, path.dirname(from), spec);
  for (const p of [base, base + '.js', base + '.mjs', base + '.ts', base + '.json', path.join(base, 'index.js')]) {
    if (fs.existsSync(p) && fs.statSync(p).isFile()) return rel(p);
  }
  return rel(base); // named but not there: still says which folder it points into
}

// everything these files end up loading from the repository, followed require by require
function reach(names) {
  const seen = new Set(names);
  const todo = [...names];
  while (todo.length) {
    const from = todo.pop();
    if (!/\.(js|mjs|ts)$/.test(from) || !fs.existsSync(abs(from))) continue;
    for (const l of loads(read(from))) {
      const to = l.spec == null ? null : resolve(from, l.spec);
      if (to && !seen.has(to)) { seen.add(to); todo.push(to); }
    }
  }
  return [...seen].sort();
}

// the source files in a folder, found by looking (never a fixed list: files are split and added all the time)
function files(dir, { deep = false, ext = ['.js'], skip = [] } = {}) {
  const out = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(abs(d), { withFileTypes: true })) {
      const name = d + '/' + e.name;
      if (e.isDirectory()) { if (deep && e.name !== 'node_modules' && !skip.includes(name)) walk(name); continue; }
      if (ext.includes(path.extname(e.name))) out.push(name);
    }
  };
  if (fs.existsSync(abs(dir))) walk(dir);
  return out.sort();
}
const inDir = (name, dir) => name === dir || name.startsWith(dir + '/');

// the main process: main.js, main/ and agent/ (everything Electron's main process can end up running)
const mainSide = () => ['main.js', ...files('main'), ...files('agent', { deep: true })];
/* The page's scripts: renderer/js, the screen helper's page script, and the phone's own page scripts, which
   mobile/prepare-www.js writes into the phone's page (found by reading which files it reads from its own folder). */
function phonePageScripts() {
  const f = read('mobile/prepare-www.js');
  const out = new Set();
  for (const m of f.code.matchAll(/readFileSync\s*\(\s*path\s*\.\s*join\s*\(\s*__dirname\s*,\s*(?=['"])/g)) {
    const s = f.stringAt(m.index + m[0].length);
    if (s && /\.js$/.test(s.value)) out.add('mobile/' + s.value);
  }
  return [...out].sort();
}
const pageScripts = () => [...files('renderer'), ...files('renderer/js'), ...phonePageScripts()];

/* A list of known exceptions that can only shrink.
   found: Map of key → what to say about it; known: { key: 'the one-line reason it is still allowed' }.
   Fails on anything found that is not known (with `fix`, what to do instead), and on anything known that is
   no longer found, so a fixed exception is taken off the list and can't come back unnoticed. */
function onlyKnown(found, known, fix) {
  none([...found.keys()].filter((k) => !(k in known)).map((k) => found.get(k)), fix);
  none(Object.keys(known).filter((k) => !found.has(k)),
    'The lines above are on the list of known exceptions in this test but no longer happen. Delete them from the list, so they cannot come back.');
}
// passes when the list is empty; otherwise fails showing one problem a line, then what to do about them
function none(problems, fix) {
  assert.ok(problems.length === 0, '\n' + problems.join('\n') + (fix ? '\n\n' + fix : '') + '\n');
}

module.exports = { ROOT, rel, abs, scan, read, lineOf, closeOf, loads, resolve, reach, files, inDir, mainSide, phonePageScripts, pageScripts, onlyKnown, none };

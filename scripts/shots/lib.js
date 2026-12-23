/* The parts of `npm run shots` that need no app running: the command line, the steps a run may do before a
   picture, the page's tab list read from renderer/index.html, the feature map checked against it, which
   console lines count as a failure, and the rules that keep the run shut in (which folders move, which
   connections the main process may make, what the app's environment holds). test/shots.test.js loads this. */
'use strict';
const path = require('path');

/* ── shut in ── */
// every folder Electron hands the app: all of them move into the run's throwaway folder (electron-main.js).
// appData matters as much as userData: main.js looks there for the old "Tasks" folder to bring over.
const APP_FOLDERS = ['appData', 'userData', 'sessionData', 'documents', 'downloads', 'desktop', 'temp', 'logs', 'crashDumps'];

const isLoopback = (host) => {
  const h = String(host == null ? '' : host).toLowerCase().replace(/^\[|\]$/g, '');
  return h === '' || h === 'localhost' || h === '::1' || /^127(\.\d{1,3}){3}$/.test(h);
};
// where a net.Socket.connect(...) call is going → the host, '' for this computer by default, null for a local pipe
function connectHost(args) {
  let a = args;
  if (Array.isArray(a[0])) a = a[0]; // Node's own callers hand over the arguments already gathered
  const first = a[0];
  if (first && typeof first === 'object') return first.path ? null : String(first.host || '');
  if (typeof first === 'string' && !/^\d+$/.test(first)) return null; // a pipe's path
  return typeof a[1] === 'string' ? a[1] : '';
}
// what the app is started with: a short list of plain variables from this shell, and every home-like folder
// pointed into the throwaway one. No API key, token or NODE_OPTIONS in the shell reaches it.
const ENV_KEEP = ['PATH', 'Path', 'PATHEXT', 'SystemRoot', 'SYSTEMROOT', 'windir', 'ComSpec', 'DISPLAY', 'WAYLAND_DISPLAY', 'XAUTHORITY', 'XDG_RUNTIME_DIR', 'XDG_SESSION_TYPE', 'LANG', 'LC_ALL', 'TZ'];
function childEnv(env, dir) {
  const out = {};
  for (const k of ENV_KEEP) if (env[k] != null) out[k] = env[k];
  const home = path.join(dir, 'home');
  Object.assign(out, { HOME: home, USERPROFILE: home, APPDATA: path.join(home, 'AppData', 'Roaming'), LOCALAPPDATA: path.join(home, 'AppData', 'Local'),
    XDG_CONFIG_HOME: path.join(home, '.config'), XDG_DATA_HOME: path.join(home, '.local', 'share'), XDG_CACHE_HOME: path.join(home, '.cache'),
    TMPDIR: path.join(dir, 'temp'), TEMP: path.join(dir, 'temp'), TMP: path.join(dir, 'temp'),
    ROMULUS_SHOTS_DIR: dir, ELECTRON_DISABLE_SECURITY_WARNINGS: '1', ELECTRON_ENABLE_LOGGING: '1' });
  return out;
}

/* ── the command line ── */
const SIZES = { computer: { width: 1280, height: 860, mobile: false }, phone: { width: 390, height: 844, mobile: true } };
function parseSize(text) {
  const t = String(text || '').toLowerCase();
  if (SIZES[t]) return Object.assign({ name: t }, SIZES[t]);
  const m = /^(\d{3,4})x(\d{3,4})$/.exec(t);
  if (!m) throw new Error('--size is computer, phone or WIDTHxHEIGHT (like 900x700), not "' + text + '"');
  return { name: t, width: +m[1], height: +m[2], mobile: false };
}
const USAGE = [
  'npm run shots                              every tab and screen in the feature map, computer-sized, into shots/',
  'npm run shots -- --tab kitchen             one of them (its id, or the tab\'s name; give --tab again for more)',
  'npm run shots -- --size phone              phone-sized (390x844); also computer (1280x860) or WIDTHxHEIGHT',
  'npm run shots -- --tab list --do "type #input Buy milk" --do "key Enter"',
  '                                           steps before the picture: click, type, key, wait, js, shot (see scripts/shots/README.md)',
  'npm run shots -- --steps my-steps.json     the same steps from a file: a JSON list of those lines',
  'npm run shots -- --empty                   a new install instead of the example data',
  'npm run shots -- --full                    the whole page, not only what fits the window',
  'npm run shots -- --out some/folder         where the pictures go (default shots/)',
  'npm run shots -- --list                    print the feature map and stop',
  'npm run shots -- --scale 2                 sharper pictures (2 or 3 times the dots)',
  'npm run shots -- --motion                  leave the page\'s animations on (off by default, so no picture is taken mid-fade)',
  'npm run shots -- --keep                    leave the app open afterwards and print its DevTools port',
].join('\n');
function parseArgs(argv) {
  const o = { tabs: [], size: parseSize('computer'), steps: [], stepFiles: [], empty: false, full: false, out: 'shots', list: false, keep: false, help: false, scale: 1, motion: false };
  const need = (i, flag) => { if (i >= argv.length) throw new Error(flag + ' needs a value'); return argv[i]; };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--tab') o.tabs.push(need(++i, a));
    else if (a === '--size') o.size = parseSize(need(++i, a));
    else if (a === '--do') o.steps.push(parseStep(need(++i, a)));
    else if (a === '--steps') o.stepFiles.push(need(++i, a));
    else if (a === '--out') o.out = need(++i, a);
    else if (a === '--scale') { o.scale = Number(need(++i, a)); if (!(o.scale >= 1 && o.scale <= 3)) throw new Error('--scale is 1, 2 or 3'); }
    else if (a === '--empty') o.empty = true;
    else if (a === '--full') o.full = true;
    else if (a === '--list') o.list = true;
    else if (a === '--keep') o.keep = true;
    else if (a === '--motion') o.motion = true;
    else if (a === '--help' || a === '-h') o.help = true;
    else throw new Error('unknown option ' + a + '\n\n' + USAGE);
  }
  return o;
}

/* ── steps: what a run does on a tab before its picture ──
   click <selector>          a real mouse click in the middle of the first match
   type <selector> <text>    click it, then type the text
   key <key>                 Enter, Escape, Tab, Backspace, the arrow keys, or one character; Control+k style for chords
   wait <milliseconds>       or: wait <selector>, until it is on the page and showing (10 seconds at most)
   js <expression>           run in the page (the page's own functions and `state` are there)
   shot <name>               an extra picture right now, saved as <tab>-<name>.png */
const STEP_KINDS = ['click', 'type', 'key', 'wait', 'js', 'shot'];
function parseStep(line) {
  const text = String(line || '').trim();
  const m = /^(\S+)(?:\s+([\s\S]*))?$/.exec(text);
  const kind = m && m[1], rest = m && m[2] ? m[2].trim() : '';
  if (!kind || STEP_KINDS.indexOf(kind) === -1) throw new Error('a step starts with ' + STEP_KINDS.join(', ') + ': "' + text + '"');
  if (!rest) throw new Error('"' + kind + '" needs something after it');
  if (kind === 'type') {
    const cut = splitSelector(rest);
    if (!cut.rest) throw new Error('type needs a selector and then the text: "' + text + '"');
    return { kind, selector: cut.selector, text: cut.rest };
  }
  if (kind === 'click') return { kind, selector: rest };
  if (kind === 'key') return { kind, key: rest };
  if (kind === 'wait') return /^\d+$/.test(rest) ? { kind, ms: Math.min(+rest, 60000) } : { kind, selector: rest };
  if (kind === 'js') return { kind, code: rest };
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(rest)) throw new Error('a shot\'s name is letters, digits and dashes: "' + rest + '"');
  return { kind, name: rest };
}
// "#homeInput some text" → the selector and the text; a selector with spaces goes in quotes: "'.row .title' some text"
function splitSelector(rest) {
  const q = /^(["'])(.+?)\1\s*([\s\S]*)$/.exec(rest);
  if (q) return { selector: q[2], rest: q[3] };
  const at = rest.search(/\s/);
  return at === -1 ? { selector: rest, rest: '' } : { selector: rest.slice(0, at), rest: rest.slice(at + 1).trim() };
}
// key name → what Input.dispatchKeyEvent wants
const KEYS = { Enter: ['Enter', 13, '\r'], Escape: ['Escape', 27], Tab: ['Tab', 9], Backspace: ['Backspace', 8], Delete: ['Delete', 46], Space: ['Space', 32, ' '],
  ArrowUp: ['ArrowUp', 38], ArrowDown: ['ArrowDown', 40], ArrowLeft: ['ArrowLeft', 37], ArrowRight: ['ArrowRight', 39] };
const MODS = { Alt: 1, Control: 2, Ctrl: 2, Meta: 4, Shift: 8 };
function keyEvent(spec) {
  const parts = String(spec).split('+');
  const name = parts.pop() || '+';
  let modifiers = 0;
  for (const p of parts) { if (!MODS[p]) throw new Error('unknown key modifier "' + p + '" in "' + spec + '"'); modifiers |= MODS[p]; }
  if (KEYS[name]) { const k = KEYS[name]; return { key: name === 'Space' ? ' ' : name, code: k[0], windowsVirtualKeyCode: k[1], text: modifiers ? undefined : k[2], modifiers }; }
  if (name.length !== 1) throw new Error('unknown key "' + name + '": use ' + Object.keys(KEYS).join(', ') + ' or one character');
  const up = name.toUpperCase();
  return { key: name, code: /[A-Z]/.test(up) ? 'Key' + up : /\d/.test(up) ? 'Digit' + up : '', windowsVirtualKeyCode: up.charCodeAt(0), text: modifiers & ~MODS.Shift ? undefined : name, modifiers };
}

/* ── the page's own tab list ──
   Read from renderer/index.html, so a tab added there shows up here without anyone remembering to.
   → [{button:'tabList', name:'To do'}] in the page's order */
function tabsOfPage(html) {
  const bar = /<div class="tabs"[^>]*>([\s\S]*?)\n\s*<\/div>/.exec(html);
  if (!bar) throw new Error('renderer/index.html has no <div class="tabs">: scripts/shots/lib.js reads the tab list from it');
  const out = [];
  const re = /<button\b([^>]*\bclass="tab(?:\s[^"]*)?"[^>]*)>([\s\S]*?)<\/button>/g;
  let m;
  while ((m = re.exec(bar[1]))) {
    const id = /\bid="([^"]+)"/.exec(m[1]), name = /<span class="tab-name">([^<]*)<\/span>/.exec(m[2]);
    if (id) out.push({ button: id[1], name: name ? name[1].trim() : id[1] });
  }
  if (!out.length) throw new Error('no tab buttons found in renderer/index.html');
  return out;
}

/* ── the feature map (feature-map.json) ──
   What is wrong with it, as sentences; none when it is sound. Every tab button on the page has one entry,
   and every entry says one thing that must be showing. */
function checkMap(map, pageTabs) {
  const bad = [];
  const list = map && Array.isArray(map.features) ? map.features : null;
  if (!list) return ['feature-map.json needs a "features" list'];
  const ids = new Set(), buttons = new Set();
  for (const f of list) {
    const who = 'feature "' + (f && f.id) + '"';
    if (!f || !/^[a-z][a-z0-9-]*$/.test(String(f.id || ''))) { bad.push('a feature needs an id in lower-case letters, digits and dashes: ' + JSON.stringify(f && f.id)); continue; }
    if (ids.has(f.id)) bad.push(who + ' is listed twice');
    ids.add(f.id);
    if (!f.name) bad.push(who + ' needs a name');
    if (typeof f.see !== 'string' || !f.see.trim()) bad.push(who + ' needs "see": a selector for one thing that must be showing there');
    if (f.kind === 'tab') {
      if (!f.button || !f.tab) bad.push(who + ' is a tab: it needs "button" (the button\'s id) and "tab" (the name switchTab takes)');
      if (buttons.has(f.button)) bad.push(who + ' uses a button another feature has');
      buttons.add(f.button);
    } else if (f.kind === 'screen') {
      if (!Array.isArray(f.open) || !f.open.length) bad.push(who + ' is a screen: it needs "open", the steps that get to it');
      else for (const s of f.open) { try { parseStep(s); } catch (e) { bad.push(who + ': ' + e.message); } }
    } else bad.push(who + ' needs "kind": "tab" or "screen"');
    for (const s of (f.before || []).concat(f.close || [], f.openEmpty || [])) { try { parseStep(s); } catch (e) { bad.push(who + ': ' + e.message); } }
  }
  for (const t of pageTabs || []) if (!buttons.has(t.button)) bad.push('the page has a tab "' + t.name + '" (#' + t.button + ') with no entry in scripts/shots/feature-map.json: add one');
  const onPage = new Set((pageTabs || []).map((t) => t.button));
  if (pageTabs) for (const f of list) if (f && f.kind === 'tab' && f.button && !onPage.has(f.button)) bad.push('feature "' + f.id + '" names #' + f.button + ', which is not a tab button on the page any more');
  for (const p of (map.setup || [])) { try { parseStep(p && p.do); } catch (e) { bad.push('setup: ' + e.message); } if (!p || !p.why) bad.push('setup: "' + (p && p.do) + '" needs a "why"'); }
  for (const p of (map.ignore || [])) { try { new RegExp(p.match); } catch (e) { bad.push('ignore: "' + p.match + '" is not a pattern'); } if (!p || !p.why) bad.push('ignore: "' + (p && p.match) + '" needs a "why"'); }
  return bad;
}
// the features a run was asked for: all of them, or the ones named by id, tab name or button id
function pickFeatures(map, wanted) {
  if (!wanted || !wanted.length) return map.features.slice();
  return wanted.map((w) => {
    const low = String(w).toLowerCase();
    const hit = map.features.find((f) => f.id === low || String(f.name).toLowerCase() === low || String(f.button || '').toLowerCase() === low || f.tab === low);
    if (!hit) throw new Error('no "' + w + '" in the feature map. There is: ' + map.features.map((f) => f.id).join(', '));
    return hit;
  });
}
const shotFile = (id, size, extra) => id + (extra ? '-' + extra : '') + (size.name === 'computer' ? '' : '-' + size.name) + '.png';

/* ── what counts as a failure ──
   An error from the page fails the tab it happened on, except the two the run causes itself: an http(s)
   address that would not load (the network is off on purpose), and the lines feature-map.json's "ignore"
   lists with a reason. A file of the app's own that will not load (a script tag pointing nowhere) does count. */
function isOurOwnDoing(err, ignore) {
  const text = String(err.text || ''), url = String(err.url || '');
  if (err.source === 'network' && /^(https?|wss?):/i.test(url)) return true;
  if (/net::ERR_NAME_NOT_RESOLVED|net::ERR_INTERNET_DISCONNECTED/.test(text) && !/^file:/i.test(url)) return true;
  return (ignore || []).some((p) => new RegExp(p.match).test(text));
}

module.exports = { APP_FOLDERS, isLoopback, connectHost, childEnv, ENV_KEEP, SIZES, parseSize, parseArgs, USAGE, STEP_KINDS, parseStep, splitSelector, keyEvent,
  tabsOfPage, checkMap, pickFeatures, shotFile, isOurOwnDoing };

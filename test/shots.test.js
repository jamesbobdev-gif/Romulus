// `npm run shots` (scripts/shots.js): the parts that need no app running. The feature map against the page's own
// tab bar, the steps and options, the example data, and the rules that keep a run away from real data and the network.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const lib = require('../scripts/shots/lib');
const seed = require('../scripts/shots/seed');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'renderer', 'index.html'), 'utf8');
const map = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts', 'shots', 'feature-map.json'), 'utf8'));

test('the tab list is read from the page itself', () => {
  const tabs = lib.tabsOfPage(html);
  assert.ok(tabs.length >= 10);
  assert.deepStrictEqual(tabs.find((t) => t.button === 'tabList'), { button: 'tabList', name: 'To do' });
  assert.strictEqual(new Set(tabs.map((t) => t.button)).size, tabs.length);
  // every one of them is a real button on the page
  for (const t of tabs) assert.ok(html.includes('id="' + t.button + '"'), t.button);
  assert.throws(() => lib.tabsOfPage('<main></main>'), /no <div class="tabs">/);
});

test('the feature map lists every tab on the page, each with something that must be showing', () => {
  assert.deepStrictEqual(lib.checkMap(map, lib.tabsOfPage(html)), []);
  const tabs = map.features.filter((f) => f.kind === 'tab');
  assert.strictEqual(tabs.length, lib.tabsOfPage(html).length);
  assert.ok(map.features.some((f) => f.kind === 'screen' && f.id === 'settings'));
});

test('the map and the page agree on what each tab button opens', () => {
  // renderer/js/calendar-view.js switchTab pairs every button with the name it opens: [['tabHome','home'],...]
  const src = fs.readFileSync(path.join(ROOT, 'renderer', 'js', 'calendar-view.js'), 'utf8');
  const pairs = {};
  for (const m of src.matchAll(/\['(tab[A-Z][A-Za-z]*)','([a-z]+)'\]/g)) pairs[m[1]] = m[2];
  assert.ok(Object.keys(pairs).length >= 10, 'switchTab\'s list of buttons was not found: update this test with where it moved');
  for (const f of map.features.filter((x) => x.kind === 'tab')) assert.strictEqual(pairs[f.button], f.tab, f.id);
});

test('a map that drifts from the page says so', () => {
  const tabs = lib.tabsOfPage(html);
  const fewer = { features: map.features.filter((f) => f.id !== 'kitchen') };
  assert.match(lib.checkMap(fewer, tabs).join('\n'), /tab "Kitchen" \(#tabKitchen\) with no entry/);
  const gone = { features: map.features.concat([{ id: 'old', kind: 'tab', name: 'Old', button: 'tabOld', tab: 'old', see: '#x' }]) };
  assert.match(lib.checkMap(gone, tabs).join('\n'), /#tabOld, which is not a tab button on the page any more/);
  assert.match(lib.checkMap({ features: [{ id: 'a', kind: 'tab', name: 'A', button: 'b', tab: 'a' }] }).join('\n'), /needs "see"/);
  assert.match(lib.checkMap({ features: [{ id: 'a', kind: 'screen', name: 'A', see: '#a', open: ['poke #a'] }] }).join('\n'), /a step starts with/);
  assert.match(lib.checkMap({ features: [], setup: [{ do: 'js 1' }] }).join('\n'), /needs a "why"/);
  assert.deepStrictEqual(lib.checkMap({}), ['feature-map.json needs a "features" list']);
});

test('one tab is picked by id, by the name on its button, or by the button', () => {
  assert.deepStrictEqual(lib.pickFeatures(map, []).map((f) => f.id), map.features.map((f) => f.id));
  assert.strictEqual(lib.pickFeatures(map, ['kitchen'])[0].button, 'tabKitchen');
  assert.strictEqual(lib.pickFeatures(map, ['To do'])[0].id, 'list');
  assert.strictEqual(lib.pickFeatures(map, ['tabCal'])[0].id, 'calendar');
  assert.strictEqual(lib.pickFeatures(map, ['ideas'])[0].id, 'notes');
  assert.throws(() => lib.pickFeatures(map, ['nope']), /no "nope" in the feature map/);
});

test('steps: click, type, key, wait, js and shot', () => {
  assert.deepStrictEqual(lib.parseStep('click #settingsBtn'), { kind: 'click', selector: '#settingsBtn' });
  assert.deepStrictEqual(lib.parseStep('click #openList li.task .check'), { kind: 'click', selector: '#openList li.task .check' });
  assert.deepStrictEqual(lib.parseStep('type #newTitle Buy oat milk tomorrow'), { kind: 'type', selector: '#newTitle', text: 'Buy oat milk tomorrow' });
  assert.deepStrictEqual(lib.parseStep('type ".cmd-box input" dentist'), { kind: 'type', selector: '.cmd-box input', text: 'dentist' });
  assert.deepStrictEqual(lib.parseStep('key Enter'), { kind: 'key', key: 'Enter' });
  assert.deepStrictEqual(lib.parseStep('wait 300'), { kind: 'wait', ms: 300 });
  assert.deepStrictEqual(lib.parseStep('wait #settingsPanel'), { kind: 'wait', selector: '#settingsPanel' });
  assert.deepStrictEqual(lib.parseStep('js switchTab("list")'), { kind: 'js', code: 'switchTab("list")' });
  assert.deepStrictEqual(lib.parseStep('shot after-add'), { kind: 'shot', name: 'after-add' });
  assert.throws(() => lib.parseStep('hover #x'), /a step starts with/);
  assert.throws(() => lib.parseStep('type #x'), /needs a selector and then the text/);
  assert.throws(() => lib.parseStep('shot ../../etc'), /letters, digits and dashes/); // a name, never a path
  assert.throws(() => lib.parseStep('click'), /needs something after it/);
});

test('keys, alone and with Control', () => {
  assert.deepStrictEqual(lib.keyEvent('Enter'), { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r', modifiers: 0 });
  const k = lib.keyEvent('Control+k');
  assert.strictEqual(k.modifiers, 2); assert.strictEqual(k.code, 'KeyK'); assert.strictEqual(k.windowsVirtualKeyCode, 75); assert.strictEqual(k.text, undefined);
  assert.strictEqual(lib.keyEvent('a').text, 'a');
  assert.throws(() => lib.keyEvent('Hyper+k'), /unknown key modifier/);
  assert.throws(() => lib.keyEvent('PageDown'), /unknown key/);
});

test('the command line', () => {
  const o = lib.parseArgs(['--tab', 'kitchen', '--tab', 'list', '--size', 'phone', '--do', 'click #a', '--do', 'key Enter', '--empty', '--out', 'x']);
  assert.deepStrictEqual(o.tabs, ['kitchen', 'list']);
  assert.deepStrictEqual(o.size, { name: 'phone', width: 390, height: 844, mobile: true });
  assert.deepStrictEqual(o.steps.map((s) => s.kind), ['click', 'key']);
  assert.strictEqual(o.empty, true); assert.strictEqual(o.out, 'x');
  const d = lib.parseArgs([]);
  assert.strictEqual(d.size.name, 'computer'); assert.strictEqual(d.out, 'shots'); assert.strictEqual(d.empty, false); assert.strictEqual(d.motion, false);
  assert.deepStrictEqual(lib.parseSize('900x700'), { name: '900x700', width: 900, height: 700, mobile: false });
  assert.throws(() => lib.parseSize('huge'), /--size is computer, phone or WIDTHxHEIGHT/);
  assert.throws(() => lib.parseArgs(['--tab']), /--tab needs a value/);
  assert.throws(() => lib.parseArgs(['--frobnicate']), /unknown option/);
  // every option the usage text shows is one parseArgs takes
  for (const flag of new Set(lib.USAGE.match(/--[a-z]+/g))) assert.doesNotThrow(() => lib.parseArgs([flag, flag === '--size' ? 'phone' : flag === '--do' ? 'wait 1' : flag === '--scale' ? '2' : 'x'].slice(0, /--(tab|size|do|steps|out|scale)$/.test(flag) ? 2 : 1)), flag);
});

test('picture names: the tab, an extra name, and the size when it is not the computer one', () => {
  assert.strictEqual(lib.shotFile('kitchen', lib.parseSize('computer'), ''), 'kitchen.png');
  assert.strictEqual(lib.shotFile('kitchen', lib.parseSize('phone'), ''), 'kitchen-phone.png');
  assert.strictEqual(lib.shotFile('list', lib.parseSize('computer'), 'added'), 'list-added.png');
});

test('which page errors fail a tab', () => {
  // the run turned the network off itself: an address that would not load is its own doing
  assert.strictEqual(lib.isOurOwnDoing({ source: 'network', text: 'Failed to load resource: net::ERR_NAME_NOT_RESOLVED', url: 'https://example.supabase.co/rest/v1/x' }), true);
  // one of the app's own files missing (a script tag pointing nowhere) is not
  assert.strictEqual(lib.isOurOwnDoing({ source: 'network', text: 'Failed to load resource: net::ERR_FILE_NOT_FOUND', url: 'file:///app/renderer/js/gone.js' }), false);
  assert.strictEqual(lib.isOurOwnDoing({ source: 'exception', text: 'ReferenceError: fmtWhen is not defined' }), false);
  assert.strictEqual(lib.isOurOwnDoing({ source: 'console', text: 'boom' }), false);
  assert.strictEqual(lib.isOurOwnDoing({ source: 'console', text: 'known noise 12' }, [{ match: '^known noise \\d+$', why: 'example' }]), true);
});

test('shut in: only this computer can be connected to', () => {
  for (const h of ['', 'localhost', '127.0.0.1', '127.3.2.1', '::1', '[::1]', 'LOCALHOST']) assert.strictEqual(lib.isLoopback(h), true, h);
  for (const h of ['example.com', '10.0.0.5', '192.168.1.2', '0.0.0.0', '1270.0.0.1', '127.0.0.1.example.com', 'localhost.example.com']) assert.strictEqual(lib.isLoopback(h), false, h);
  // every way Node's net.connect is called
  assert.strictEqual(lib.connectHost([{ host: 'example.com', port: 443 }]), 'example.com');
  assert.strictEqual(lib.connectHost([[{ host: 'example.com', port: 443 }, null]]), 'example.com');
  assert.strictEqual(lib.connectHost([443, 'example.com']), 'example.com');
  assert.strictEqual(lib.connectHost([{ port: 9222 }]), ''); // no host: this computer
  assert.strictEqual(lib.connectHost([9222]), '');
  assert.strictEqual(lib.connectHost([{ path: '/tmp/x.sock' }]), null); // a local pipe
  assert.strictEqual(lib.connectHost(['/tmp/x.sock']), null);
});

test('shut in: every app folder moves, and the app\'s environment carries no key and no real home', () => {
  for (const f of ['userData', 'appData', 'documents', 'downloads', 'sessionData']) assert.ok(lib.APP_FOLDERS.includes(f), f);
  const dir = path.join('/tmp', 'romulus-shots-x');
  const env = lib.childEnv({ PATH: '/usr/bin', HOME: '/home/someone', USERPROFILE: 'C:\\Users\\someone', APPDATA: 'C:\\Users\\someone\\AppData\\Roaming',
    ANTHROPIC_API_KEY: 'k', OPENAI_API_KEY: 'k', GEMINI_API_KEY: 'k', SUPABASE_ACCESS_TOKEN: 't', NODE_OPTIONS: '--require x', ELECTRON_RUN_AS_NODE: '1', DISPLAY: ':1' }, dir);
  assert.strictEqual(env.PATH, '/usr/bin'); assert.strictEqual(env.DISPLAY, ':1'); assert.strictEqual(env.ROMULUS_SHOTS_DIR, dir);
  for (const k of ['HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'TMPDIR']) assert.ok(env[k].startsWith(dir), k + ' = ' + env[k]);
  for (const k of Object.keys(env)) assert.ok(!/KEY|TOKEN|SECRET|PASSWORD|NODE_OPTIONS|RUN_AS_NODE/i.test(k), k);
  // the start script moves the folders and turns the network off before the app's own code loads
  const main = fs.readFileSync(path.join(ROOT, 'scripts', 'shots', 'electron-main.js'), 'utf8');
  const at = (s) => { const i = main.indexOf(s); assert.ok(i !== -1, s); return i; };
  const app = at("require('../../main.js')");
  for (const before of ['app.setPath(name, p)', 'net.Socket.prototype.connect =', 'cp.spawn =', "'host-resolver-rules'"]) assert.ok(at(before) < app, before);
});

test('the example data: something on every list, nothing that could start work, nothing synced', () => {
  const now = new Date(2026, 10, 30, 15).getTime();
  const doc = seed.tasksDoc(now);
  assert.strictEqual(new Set(doc.tasks.map((t) => t.id)).size, doc.tasks.length);
  for (const ws of ['personal', 'agent', 'school', 'work']) assert.ok(doc.tasks.some((t) => t.ws === ws && !t.done), ws);
  // no Agent task waits for a run or is in one: the runner has nothing to pick up
  for (const t of doc.tasks.filter((x) => x.ws === 'agent')) assert.ok(['needs-you', 'done'].includes(t.status), t.title + ': ' + t.status);
  assert.ok(doc.tasks.every((t) => !t.repeat && !t.trigger && !t.cloudRun));
  assert.ok(doc.tasks.every((t) => !/^demo-/.test(t.id))); // those are the welcome card's own examples (renderer/js/demo.js)
  assert.strictEqual(doc.tasks.find((t) => t.dueTime === '17:30').due, '2026-11-30');
  assert.ok(doc.ideas.cards.length && doc.hours.entries.length && doc.kitchen.items.length && doc.kitchen.recipes.length);
  assert.strictEqual(Object.keys(doc.health.days).length, 14);
  assert.deepStrictEqual(seed.tasksDoc(now), doc); // the same picture twice
  // the app takes it as a tasks file (main/persistence.js counts the tasks to tell a good file from a damaged one)
  assert.ok(Array.isArray(JSON.parse(JSON.stringify(doc)).tasks));
  // config.json: the runner off, and no sync, key or account in it
  const cfg = seed.config();
  assert.strictEqual(cfg.agentRunner.enabled, false);
  assert.deepStrictEqual(Object.keys(cfg), ['agentRunner']);
  // public repository: example names only, no address, link or phone number in the data
  const text = JSON.stringify(doc);
  assert.ok(!/@|https?:|\d{3}[-. ]\d{3}[-. ]\d{4}/.test(text));
});

test('wired up: one script line, a git-ignored folder for the pictures', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.strictEqual(pkg.scripts.shots, 'node scripts/shots.js');
  assert.match(fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8'), /^\/shots\/$/m);
});

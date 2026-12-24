/* The agent browser's launcher and the app tools' script run from copies outside the app (agent/agent-browser.js
   copyLauncher, agent/apps.js copyTools). Every file they require has to be copied too, or they don't work at all. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { builtinModules } = require('module');
const { copyLauncher, LAUNCHER_FILES, isStore } = require('../agent/agent-browser');
const { copyTools, TOOL_FILES } = require('../agent/apps');

// only ever called inside the app, never by the launcher's copy (the comment on nodeExe there says so)
const APP_ONLY = { 'link-wallet.js': ['./platform'] };
const AGENT = path.join(__dirname, '..', 'agent');

test('a copied file requires only Node\'s own modules and other copied files', () => {
  for (const [list, listName] of [[LAUNCHER_FILES, 'LAUNCHER_FILES'], [TOOL_FILES, 'TOOL_FILES']]) for (const name of list) {
    const src = fs.readFileSync(path.join(AGENT, name), 'utf8');
    for (const [, what] of src.matchAll(/\brequire\(\s*'([^']+)'\s*\)/g)) {
      if (builtinModules.includes(what.replace(/^node:/, ''))) continue;
      if ((APP_ONLY[name] || []).includes(what)) continue;
      const file = path.basename(what).replace(/(\.js)?$/, '.js');
      assert.ok(what.startsWith('./') && list.includes(file), name + ' requires ' + what + ': add it to ' + listName);
    }
  }
});

test('the launcher loads from the copied folder, and its guards still answer there', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'launcher-'));
  try {
    fs.writeFileSync(path.join(dir, 'browser-proxy.js'), 'an older copy');
    copyLauncher(dir);
    assert.deepStrictEqual(fs.readdirSync(dir).sort(), [...LAUNCHER_FILES].sort());
    const code = "const p = require('./browser-proxy.js'); const go = (url) => !!p.schemeRefusal({ params: { name: 'browser_navigate', arguments: { url } } });" +
      "console.log(JSON.stringify([go('http://192.168.1.1/'), go('http://[::1]/'), go('http://LOCALHOST:9333/'), go('https://example.com/')]))";
    const r = spawnSync(process.execPath, ['-e', code], { cwd: dir, encoding: 'utf8' });
    assert.strictEqual(r.status, 0, r.stderr);
    assert.deepStrictEqual(JSON.parse(r.stdout), [true, true, true, false]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the app tools answer for his folder from the copied folder', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apptools-')), his = fs.mkdtempSync(path.join(os.tmpdir(), 'his-'));
  try {
    copyTools(dir);
    const appsFile = path.join(dir, 'apps.json');
    fs.writeFileSync(appsFile, JSON.stringify([{ id: 'folder', name: 'Folder', dir: his, changes: true, code: true }]));
    const r = spawnSync(process.execPath, ['-e', "require('./apps-mcp.js').listTools().then((t) => console.log(t.length))"],
      { cwd: dir, encoding: 'utf8', env: Object.assign({}, process.env, { APPS_FILE: appsFile }) });
    assert.strictEqual(r.status, 0, r.stderr);
    assert.ok(Number(r.stdout) > 3, 'only ' + r.stdout.trim() + ' tools');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(his, { recursive: true, force: true }); }
});

test('isStore: a store and its subdomains, not a look-alike or something that is no link', () => {
  assert.ok(isStore('https://www.Walmart.com/ip/1'));
  assert.ok(!isStore('https://walmart.com.example.net/'));
  assert.ok(!isStore('https://notwalmart.com/'));
  assert.ok(!isStore('not a link'));
});

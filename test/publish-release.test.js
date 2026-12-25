const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { publish, filesFor } = require('../scripts/publish-release.js');

const V = '1.2.3';
const sha = (algorithm, text, as) => crypto.createHash(algorithm).update(text).digest(as);
const feed = (names, version = V, body = (n) => 'body of ' + n) => `version: ${version}\nfiles:\n` + names.map((n) => `  - url: ${n}\n    sha512: ${sha('sha512', body(n), 'base64')}\n    size: 1\n`).join('') + `path: ${names[0]}\n`;

// a folder as the build leaves it
function built(platform, extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'romulus-publish-'));
  const w = filesFor(platform, V);
  for (const f of w.installers.concat(w.extras)) fs.writeFileSync(path.join(dir, f), 'body of ' + f);
  if (w.feed) fs.writeFileSync(path.join(dir, w.feed), feed(w.installers));
  for (const [f, text] of Object.entries(extra)) fs.writeFileSync(path.join(dir, f), text);
  return dir;
}
// a releases page that only exists here; has: {name: content} already on it, or null for no release yet
function page(has = null) {
  const p = { assets: has && new Map(Object.entries(has)), uploads: [], made: 0 };
  p.gh = (args) => {
    if (args[0] === 'api' && args[1].endsWith('/releases/tags/v' + V)) {
      if (!p.assets) throw Object.assign(new Error('Command failed'), { stderr: 'gh: Not Found (HTTP 404)' });
      return '{"id":7}';
    }
    if (args[0] === 'api' && args[1].includes('/releases/7/assets')) return JSON.stringify([...p.assets].map(([name, text]) => ({ name, digest: 'sha256:' + sha('sha256', text, 'hex') })));
    if (args[1] === 'create') { p.assets = new Map(); p.made++; return ''; }
    if (args[1] === 'upload') {
      const files = args.slice(5);
      p.uploads.push(files.map((f) => path.basename(f)));
      for (const f of files) { assert.ok(!p.assets.has(path.basename(f)), 'replaced ' + f); p.assets.set(path.basename(f), fs.readFileSync(f, 'utf8')); }
      return '';
    }
    throw new Error('unexpected: ' + args.join(' '));
  };
  return p;
}
const run = (platform, dir, p, o = {}) => publish(Object.assign({ platform, dir, version: V, repo: 'someone/releases', gh: p.gh, wait: () => {}, log: () => {} }, o));

test('each computer build publishes its own files, with the update feed last', () => {
  for (const platform of ['windows', 'mac', 'linux']) {
    const p = page(), w = filesFor(platform, V);
    assert.equal(run(platform, built(platform), p), 'published');
    assert.equal(p.made, 1);
    assert.deepEqual([...p.assets.keys()].sort(), w.installers.concat(w.extras, w.feed, `SHA256SUMS-${platform}.txt`).sort());
    assert.deepEqual(p.uploads.at(-1), [w.feed]);
    assert.equal(p.assets.get(`SHA256SUMS-${platform}.txt`).split('\n')[0], sha('sha256', 'body of ' + w.installers[0], 'hex') + '  ' + w.installers[0]);
  }
});

test('a build cannot publish files that are not its own', () => {
  const p = page();
  run('linux', built('linux', { 'latest.yml': 'version: 9.9.9', 'Romulus-Setup-1.2.3.exe': 'not from Windows', 'README.md': 'x' }), p);
  assert.deepEqual([...p.assets.keys()].sort(), ['Romulus-1.2.3-amd64.deb', 'Romulus-1.2.3.AppImage', 'SHA256SUMS-linux.txt', 'latest-linux.yml']);
});

test('nothing goes up when a file is missing or the update feed does not match', () => {
  const name = 'Romulus-Setup-1.2.3.exe';
  const cases = [
    [(d) => fs.rmSync(path.join(d, name)), /Not built/],
    [(d) => fs.writeFileSync(path.join(d, name), 'swapped'), /not the file it describes/],
    [(d) => fs.writeFileSync(path.join(d, 'latest.yml'), feed([name], '1.2.4')), /not for 1\.2\.3/],
    [(d) => fs.writeFileSync(path.join(d, 'latest.yml'), feed(['../other.exe'])), /not published/],
    [(d) => fs.writeFileSync(path.join(d, 'latest.yml'), 'version: 1.2.3\n'), /lists no files/]
  ];
  for (const [spoil, says] of cases) {
    const p = page(), dir = built('windows');
    spoil(dir);
    assert.throws(() => run('windows', dir, p), says);
    assert.equal(p.assets, null);
  }
});

test('a re-run adds what is missing and never replaces or mixes builds', () => {
  const exe = 'Romulus-Setup-1.2.3.exe', map = exe + '.blockmap', yml = feed([exe]);
  const half = page({ [exe]: 'body of ' + exe });
  assert.equal(run('windows', built('windows'), half), 'published');
  assert.deepEqual(half.uploads, [[map, 'SHA256SUMS-windows.txt'], ['latest.yml']]);
  assert.equal(run('windows', built('windows'), half), 'already there');

  const mixed = page({ [exe]: 'another build' });
  assert.throws(() => run('windows', built('windows'), mixed), /another windows build/);
  // npm run release put a whole build of its own there: no checksum of this one beside it
  const done = page({ [exe]: 'another build', [map]: 'its map', 'latest.yml': yml });
  assert.equal(run('windows', built('windows'), done), 'already there');
  assert.deepEqual([...mixed.uploads, ...done.uploads], []);
});

test('the phone waits for a computer build to make the release', () => {
  const p = page();
  let waits = 0;
  run('android', built('android'), p, { wait: () => { if (++waits === 3) p.assets = new Map(); } });
  assert.equal(p.made, 0);
  assert.deepEqual([...p.assets.keys()].sort(), ['Romulus-1.2.3.apk', 'Romulus.apk', 'SHA256SUMS-android.txt']);
  assert.throws(() => run('android', built('android'), page(), { tries: 3 }), /never appeared/);
});

test('an error that is not "no such release" is not taken for one', () => {
  const p = page();
  p.gh = () => { throw Object.assign(new Error('Command failed'), { stderr: 'gh: Bad credentials (HTTP 401)' }); };
  assert.throws(() => run('windows', built('windows'), p), /Command failed/);
});

/* The tasks file on disk (main/tasks-file.js): encrypted under a key the operating system seals, plain where
   there is nothing to seal it with, and never read or written while its key won't open. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const tasksFile = require('../main/tasks-file');
const persistence = require('../main/persistence');

// stand-in for main/store.js: "seals" by reversing the text
const rev = (s) => s.split('').reverse().join('');
const store = (o = {}) => ({
  isSealed: (v) => typeof v === 'string' && v.startsWith('enc:v1:'),
  canEncrypt: async () => o.can !== false,
  ownKeyMode: () => false,
  sealText: async (v) => (o.can === false ? v : 'enc:v1:' + rev(v)),
  openText: async (v) => (o.locked ? v : rev(v.slice(7))),
});
const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tasks-file-'));
const doc = (n) => JSON.stringify({ v: 1, tasks: Array.from({ length: n }, (_, i) => ({ id: 't' + i, title: 'buy oat milk ' + i })), tombstones: [] });
const page = (file) => {
  persistence.init({ dataFile: () => file, refreshTrayStatus() {}, scheduleAgentRun() {}, scheduleLocalRun() {}, serverWork: () => false });
  return { load: () => persistence.handlers['tasks:load']({}), save: (text) => persistence.handlers['tasks:save']({}, text) };
};

test('a new key is made, and the file on disk is ciphertext that reads back', async () => {
  const d = dir(), file = path.join(d, 'tasks.json');
  assert.strictEqual(await tasksFile.loadKey(store(), file), 'sealed');
  assert.ok(fs.readFileSync(path.join(d, 'tasks.key'), 'utf8').startsWith('enc:v1:'), 'the key itself is sealed');
  tasksFile.write(file, doc(2));
  const onDisk = fs.readFileSync(file);
  assert.ok(tasksFile.isSealedBuf(onDisk));
  assert.ok(!onDisk.toString('latin1').includes('oat milk'), 'no task text on disk');
  assert.strictEqual(tasksFile.read(file), doc(2));
  // the same key after a restart
  tasksFile.reset();
  assert.strictEqual(await tasksFile.loadKey(store(), file), 'sealed');
  assert.strictEqual(tasksFile.read(file), doc(2));
});

test('a plain file from an older version, its .bak and daily copies are encrypted at startup', async () => {
  const d = dir(), file = path.join(d, 'tasks.json'), day = path.join(d, 'backups', 'tasks-2026-11-01.json');
  fs.mkdirSync(path.dirname(day));
  fs.writeFileSync(file, doc(3)); fs.writeFileSync(file + '.bak', doc(2)); fs.writeFileSync(day, doc(1));
  fs.writeFileSync(path.join(d, 'backups', 'notes.txt'), 'not ours');
  await tasksFile.loadKey(store(), file);
  for (const f of [file, file + '.bak', day]) assert.ok(tasksFile.isSealedBuf(fs.readFileSync(f)), path.basename(f));
  assert.strictEqual(tasksFile.read(file), doc(3));
  assert.strictEqual(tasksFile.read(day), doc(1));
  assert.strictEqual(fs.readFileSync(path.join(d, 'backups', 'notes.txt'), 'utf8'), 'not ours');
});

test('no encryption on this computer: the file stays plain and still works', async () => {
  const d = dir(), file = path.join(d, 'tasks.json');
  assert.strictEqual(await tasksFile.loadKey(store({ can: false }), file), 'plain');
  assert.ok(!fs.existsSync(path.join(d, 'tasks.key')));
  tasksFile.write(file, doc(1));
  assert.strictEqual(fs.readFileSync(file, 'utf8'), doc(1));
});

test('a key that will not open is never replaced, and nothing is read or written', async () => {
  const d = dir(), file = path.join(d, 'tasks.json');
  await tasksFile.loadKey(store(), file);
  tasksFile.write(file, doc(2));
  const keyBefore = fs.readFileSync(path.join(d, 'tasks.key'), 'utf8'), fileBefore = fs.readFileSync(file);
  tasksFile.reset();
  assert.strictEqual(await tasksFile.loadKey(store({ locked: true }), file), 'locked');
  assert.strictEqual(fs.readFileSync(path.join(d, 'tasks.key'), 'utf8'), keyBefore);
  assert.throws(() => tasksFile.read(file), { code: 'ELOCKED' });
  assert.throws(() => tasksFile.write(file, doc(0)), { code: 'ELOCKED' });
  // the page: load says why, save is refused, the file is untouched
  const p = page(file);
  await assert.rejects(p.load, /its key could not be opened/);
  assert.strictEqual(await p.save(doc(5)), false);
  assert.ok(fs.readFileSync(file).equals(fileBefore));
  // a key left in plain text is not trusted either
  fs.writeFileSync(path.join(d, 'tasks.key'), Buffer.alloc(32, 1).toString('base64'));
  tasksFile.reset();
  assert.strictEqual(await tasksFile.loadKey(store(), file), 'locked');
  tasksFile.reset();
});

test('saves and their copies are sealed; a damaged file falls back to the .bak', async () => {
  const d = dir(), file = path.join(d, 'tasks.json');
  await tasksFile.loadKey(store(), file);
  const p = page(file);
  assert.strictEqual(await p.save(doc(1)), true);
  assert.strictEqual(await p.save(doc(2)), true);
  const all = [file, file + '.bak'].concat(tasksFile.copiesOf(file).slice(1));
  assert.strictEqual(all.length, 3, 'the file, its .bak and today\'s copy');
  for (const f of all) assert.ok(tasksFile.isSealedBuf(fs.readFileSync(f)), f);
  assert.strictEqual(JSON.parse(await p.load()).tasks.length, 2);
  const b = fs.readFileSync(file); b[b.length - 1] ^= 1; fs.writeFileSync(file, b); // one flipped bit
  assert.throws(() => tasksFile.read(file), { code: 'EDAMAGED' });
  assert.strictEqual(JSON.parse(await p.load()).tasks.length, 1, 'the .bak');
  assert.strictEqual(await persistence.handlers['tasks:restored']({}), 'tasks.json.bak');
  tasksFile.reset();
});

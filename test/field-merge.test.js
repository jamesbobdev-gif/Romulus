/* Two devices changing one task (renderer/js/field-merge.js), and the page's own merge with it switched on:
   mergeRemoteWs is lifted out of renderer/js/sync.js and run here for two made-up devices and a server. */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const fm = require('../renderer/js/field-merge');

const task = (over) => Object.assign({ id: 't1', title: 'Buy milk', done: false, due: null, dueTime: null, tag: null, pin: null, subs: [], updatedAt: 100 }, over);

test('fmRescue: the older copy\'s own change is put back when the winner left that part alone', () => {
  const base = fm.fmSnapshot([task()]).t1;
  const phone = task({ due: '2026-12-01', updatedAt: 200 }); // set a due date
  const pc = task({ title: 'Buy oat milk', updatedAt: 300 }); // renamed it, later
  const m = fm.fmRescue(pc, phone, base);
  assert.strictEqual(m.title, 'Buy oat milk');
  assert.strictEqual(m.due, '2026-12-01');
  assert.strictEqual(m.updatedAt, 301, 'stamped after both, so every device takes it');
  assert.strictEqual(pc.due, null, 'the winner itself is not touched');
});

test('fmRescue: both changed the same part, nothing agreed, or a copy not stamped since: the winner stays whole', () => {
  const base = fm.fmSnapshot([task()]).t1;
  const a = task({ title: 'A', updatedAt: 200 }), b = task({ title: 'B', updatedAt: 300 });
  assert.strictEqual(fm.fmRescue(b, a, base), b);
  assert.strictEqual(fm.fmRescue(b, task({ due: '2026-12-01', updatedAt: 200 }), undefined), b, 'no agreed state');
  // an old backup: it differs from what was agreed, but it was not changed after it
  assert.strictEqual(fm.fmRescue(b, task({ title: 'Older name', updatedAt: 50 }), base), b);
  assert.strictEqual(fm.fmRescue(b, task({ due: '2026-12-01', updatedAt: 200 }), { at: 100, h: ['x'] }), b, 'a damaged entry');
});

test('fmRescue: parts that belong together move together, and "nothing" reads the same however it was saved', () => {
  const base = fm.fmSnapshot([task()]).t1;
  const ticked = task({ done: true, doneAt: 250, updatedAt: 250 });
  const m = fm.fmRescue(task({ tag: 'home', updatedAt: 300 }), ticked, base);
  assert.deepStrictEqual([m.done, m.doneAt, m.tag], [true, 250, 'home']);
  // missing, null, false and [] are the same nothing: no change is seen, so nothing is put back
  const bare = { id: 't1', title: 'Buy milk', updatedAt: 200 };
  const w = task({ tag: 'home', updatedAt: 300 });
  assert.strictEqual(fm.fmRescue(w, bare, base), w);
  // a time taken off: the due part goes back as the other copy has it, the time included
  const timed = fm.fmSnapshot([task({ due: '2026-12-01', dueTime: '09:00' })]).t1;
  const noTime = { id: 't1', title: 'Buy milk', due: '2026-12-02', updatedAt: 200 };
  const m2 = fm.fmRescue(task({ due: '2026-12-01', dueTime: '09:00', tag: 'x', updatedAt: 300 }), noTime, timed);
  assert.strictEqual(m2.due, '2026-12-02');
  assert.ok(!('dueTime' in m2));
});

test('fmCleanBase and fmCommit: only sound entries, and only for tasks still here', () => {
  const good = fm.fmSnapshot([task()]);
  assert.deepStrictEqual(fm.fmCleanBase(Object.assign({ bad: { at: 'x', h: [] }, worse: null }, good)), good);
  assert.deepStrictEqual(fm.fmCleanBase([1, 2]), {});
  const next = fm.fmCommit(Object.assign({ gone: good.t1 }, good), fm.fmSnapshot([task({ id: 't2' })]), { t1: 1, t2: 1 });
  assert.deepStrictEqual(Object.keys(next).sort(), ['t1', 't2']);
});

/* ---- the real merge, for two devices and a server ---- */
const src = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'js', 'sync.js'), 'utf8');
const from = src.indexOf('function canonTasks('), end = src.indexOf('return {changedLocal:changedLocal,changedRemote:changedRemote};', from);
assert.ok(from > 0 && end > from, 'mergeRemoteWs is where this test expects it');
const mergeSrc = src.slice(from, src.indexOf('\n}', end) + 2); // up to the function's own closing brace
function device() {
  const stable = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.keys(x).sort().reduce((o, key) => { o[key] = x[key]; return o; }, {}) : x));
  const box = Object.assign({ state: { tasks: [], tombstones: [], syncBase: {} }, taskWs: (t) => t.ws || 'personal', stableJson: stable,
    histUpForm: (t) => t, histCarry: (w) => w, buzz() {}, Date, Object, JSON, Array, Math }, fm);
  vm.createContext(box);
  vm.runInContext(mergeSrc + '\nthis.mergeRemoteWs=mergeRemoteWs; this.wsDoc=wsDoc;', box);
  // one round of syncOnce for the personal list: download, merge, upload, then remember what was agreed
  box.sync = (server) => {
    const r = box.mergeRemoteWs(server.doc, 'personal', box.state.syncBase);
    const agreed = fm.fmSnapshot(box.state.tasks);
    if (r.changedRemote || !server.doc) server.doc = JSON.parse(JSON.stringify(box.wsDoc('personal', server.doc)));
    const live = {}; box.state.tasks.forEach((t) => { live[t.id] = 1; });
    box.state.syncBase = fm.fmCommit(box.state.syncBase, agreed, live);
    return r;
  };
  box.edit = (id, change, at) => { box.state.tasks = box.state.tasks.map((t) => (t.id === id ? Object.assign({}, t, change, { updatedAt: at }) : t)); };
  return box;
}

test('two devices change different parts of one task: both changes end up on both', () => {
  const server = { doc: null }, phone = device(), pc = device();
  phone.state.tasks = [task({ ws: 'personal' })];
  phone.sync(server); pc.sync(server);
  assert.strictEqual(pc.state.tasks[0].title, 'Buy milk');
  phone.edit('t1', { due: '2026-12-01' }, 200);
  pc.edit('t1', { title: 'Buy oat milk' }, 300);
  phone.sync(server); pc.sync(server); phone.sync(server);
  for (const d of [phone, pc]) assert.deepStrictEqual([d.state.tasks[0].title, d.state.tasks[0].due], ['Buy oat milk', '2026-12-01']);
  // and it settles: another round changes nothing anywhere
  const before = JSON.stringify(server.doc);
  assert.deepStrictEqual([phone.sync(server).changedRemote, pc.sync(server).changedRemote], [false, false]);
  assert.strictEqual(JSON.stringify(server.doc), before);
});

test('the same part changed on both: the later one wins on both, as before', () => {
  const server = { doc: null }, phone = device(), pc = device();
  phone.state.tasks = [task({ ws: 'personal' })];
  phone.sync(server); pc.sync(server);
  phone.edit('t1', { title: 'From the phone' }, 200);
  pc.edit('t1', { title: 'From the computer' }, 300);
  pc.sync(server); phone.sync(server); pc.sync(server);
  for (const d of [phone, pc]) assert.strictEqual(d.state.tasks[0].title, 'From the computer');
});

test('the newer copy is on this device and the other change is on the server: both are kept', () => {
  const server = { doc: null }, phone = device(), pc = device();
  phone.state.tasks = [task({ ws: 'personal' })];
  phone.sync(server); pc.sync(server);
  pc.edit('t1', { tag: 'home' }, 150); pc.sync(server);
  // the phone edits the title, and it is the newer copy; the server still has the old title
  phone.edit('t1', { title: 'Buy oat milk' }, 400);
  phone.sync(server);
  assert.deepStrictEqual([phone.state.tasks[0].title, phone.state.tasks[0].tag], ['Buy oat milk', 'home']);
  pc.sync(server);
  assert.deepStrictEqual([pc.state.tasks[0].title, pc.state.tasks[0].tag], ['Buy oat milk', 'home']);
});

test('a device with no agreed state (an older version, a fresh install) merges the old way and loses nothing new', () => {
  const server = { doc: null }, phone = device(), old = device();
  phone.state.tasks = [task({ ws: 'personal' })];
  phone.sync(server);
  old.state.tasks = [task({ ws: 'personal', title: 'Typed on the old one', updatedAt: 500 })];
  const r = old.mergeRemoteWs(server.doc, 'personal'); // no base handed in
  assert.strictEqual(r.changedRemote, true);
  assert.strictEqual(old.state.tasks[0].title, 'Typed on the old one');
});

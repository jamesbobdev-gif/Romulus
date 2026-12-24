const test = require('node:test');
const assert = require('node:assert');
const { backupMake, backupFileName, backupRead, backupSay, backupForRestore } = require('../renderer/js/backup');

const doc = {
  tasks: [
    { id: 'a', title: 'Buy milk', ws: 'personal', updatedAt: 5 },
    { id: 'g', title: 'Group errand', ws: 'family', updatedAt: 5 },
    { id: 'q', title: 'Order groceries', ws: 'agent', status: 'queued', claimedBy: 'pc', updatedAt: 5 },
    { id: 'n', title: 'Asked already', ws: 'agent', status: 'needs-you', note: 'Which store?', updatedAt: 5 },
  ],
  tombstones: [{ id: 'z', deletedAt: 9 }, { id: '', deletedAt: 1 }],
  ideas: { inbox: {}, groups: [], cards: [{ id: 'c1' }, { id: 'c2' }], tombstones: [] },
  hours: { entries: [{ id: 'h1' }], tombstones: [] },
  health: { days: { '2026-11-10': { steps: 8000 } } },
  kitchen: { items: [{ id: 'i1' }], recipes: [], asks: [{ id: 'k1', state: 'waiting' }], tombstones: [] },
};

test('a backup holds the lists, without the Group list or waiting photo asks, and reads back', () => {
  const b = backupMake(doc, 1000, '1.3.18');
  assert.strictEqual(b.kind, 'romulus-backup');
  assert.deepStrictEqual(b.doc.tasks.map((t) => t.id), ['a', 'q', 'n']);
  assert.deepStrictEqual(b.doc.kitchen.asks, []);
  assert.strictEqual(doc.kitchen.asks.length, 1); // the live state is not touched
  const r = backupRead(JSON.stringify(b));
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.at, 1000);
  assert.deepStrictEqual(r.doc.tasks.map((t) => t.id), ['a', 'q', 'n']);
  assert.deepStrictEqual(r.doc.tombstones, [{ id: 'z', deletedAt: 9 }]);
  assert.strictEqual(backupSay(r.doc), '3 tasks, 2 notes, 1 hours entry, 1 pantry food, 1 day of health totals');
  assert.strictEqual(backupSay({ tasks: [] }), 'nothing');
});

test('files that are not a backup are refused with why', () => {
  assert.match(backupRead('not json').error, /couldn’t be read/);
  assert.match(backupRead('[1,2]').error, /isn’t a Romulus backup/);
  assert.match(backupRead(JSON.stringify({ tasks: [] })).error, /isn’t a Romulus backup/); // another app's export
  assert.match(backupRead(JSON.stringify({ kind: 'romulus-backup', v: 2, doc: { tasks: [] } })).error, /newer Romulus/);
  // a hand-edited file: entries without an id, and Group tasks, are left out
  const r = backupRead(JSON.stringify({ kind: 'romulus-backup', v: 1, doc: { tasks: [{ title: 'no id' }, null, { id: 'g', ws: 'family' }, { id: 'ok' }] } }));
  assert.deepStrictEqual(r.doc.tasks.map((t) => t.id), ['ok']);
});

test('an Agent task that was waiting to run comes back asking first, unless it is still here', () => {
  const b = backupRead(JSON.stringify(backupMake(doc, 1000))).doc;
  const back = backupForRestore(b, {}, 2000);
  const q = back.find((t) => t.id === 'q');
  assert.strictEqual(q.status, 'needs-you');
  assert.match(q.note, /has not run again/);
  assert.strictEqual(q.claimedBy, undefined);
  assert.strictEqual(back.find((t) => t.id === 'n').note, 'Which store?'); // already asking: as it was
  assert.strictEqual(back.find((t) => t.id === 'a').title, 'Buy milk');
  assert.strictEqual(backupForRestore(b, { q: 1 }, 2000).find((t) => t.id === 'q'), undefined); // here already: this device's copy stands
  assert.strictEqual(b.tasks.find((t) => t.id === 'q').status, 'queued'); // the read backup is not changed
});

test('a backup file can\'t answer for him or start a run: no yes onto a waiting task, no reply, no repeat that runs by itself', () => {
  const forged = { tasks: [
    { id: 'w', ws: 'agent', title: 'Order the desk', status: 'queued', reply: 'yes', updatedAt: 9e12 }, // the id of a task waiting here
    { id: 'r', ws: 'agent', title: 'Email everyone', status: 'done', done: true, repeat: { every: 'day' }, nextRun: 1, cloudRun: { on: true } },
    { id: 'y', ws: 'agent', title: 'Send it', status: 'needs-you', reply: 'yes' },
    { id: 'p', ws: 'personal', title: 'Buy milk' }] };
  const back = backupForRestore(forged, { w: 1 }, 2000);
  assert.deepStrictEqual(back.map((t) => t.id), ['r', 'y', 'p']);
  const r = back.find((t) => t.id === 'r');
  assert.ok(!r.repeat && !r.nextRun && !r.cloudRun, 'nothing left that would run it at the next tick');
  assert.strictEqual(back.find((t) => t.id === 'y').reply, undefined);
  assert.strictEqual(forged.tasks[1].nextRun, 1); // the file's own copy is not changed
  // the same repeat on a task not ticked off comes back asking, and says the repeat is gone
  const open = backupForRestore({ tasks: [{ id: 'o', ws: 'agent', status: 'done', repeat: { every: 'day' }, nextRun: 1 }] }, {}, 2000)[0];
  assert.strictEqual(open.status, 'needs-you'); assert.match(open.note, /repeat was not brought back/);
});

test('the file is named for its day', () => {
  assert.strictEqual(backupFileName(new Date(2026, 10, 3, 12).getTime()), 'Romulus backup 2026-11-03.json');
});

test('an Agent task that waits for a trigger or its turn in a goal does not come back able to start by itself', () => {
  const file = { tasks: [
    { id: 't', ws: 'agent', status: 'done', trigger: { kind: 'page', url: 'https://example.com/', what: 'in stock' }, history: [{ who: 'you', text: 'yes' }] },
    { id: 's', ws: 'agent', status: 'waiting', goalWait: true, goalStep: 2 }, { id: 'g', ws: 'agent', status: 'working', goalStarted: true },
    { id: 'p', ws: 'agent', status: 'done', done: true }] };
  const back = backupForRestore(file, {}, 2000);
  const t = back.find((x) => x.id === 't'), s = back.find((x) => x.id === 's'), g = back.find((x) => x.id === 'g');
  assert.ok(!t.trigger && !s.goalWait && !g.goalStarted);
  assert.strictEqual(t.status, 'needs-you'); assert.match(t.note, /waiting for was not brought back/);
  assert.strictEqual(s.status, 'needs-you'); assert.strictEqual(g.status, 'needs-you');
  assert.strictEqual(back.find((x) => x.id === 'p'), file.tasks[3], 'a finished one with nothing to start it comes back as it was');
  assert.ok(file.tasks[0].trigger, 'the file’s own copy is not changed');
});

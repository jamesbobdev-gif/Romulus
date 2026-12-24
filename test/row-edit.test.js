// The one sync loop: renderer/js/sync.js syncRowEdit (the page) and agent/supabase.js editRow (the computer).
// Both merge onto what another device wrote in between, never over it.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const supabase = require('../agent/supabase');

// a row that another device writes to once, right after this one reads it
function server(start) {
  const box = { doc: start, at: 1, reads: 0, writes: 0, other: null };
  box.read = async () => {
    box.reads++;
    const row = { doc: box.doc, at: box.at };
    if (box.other) { box.doc = box.other(box.doc); box.at++; box.other = null; }
    return row;
  };
  box.write = async (doc, prev) => { if (prev !== box.at) return false; box.doc = doc; box.at++; box.writes++; return true; };
  return box;
}

function pageLoop(box) {
  const src = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'js', 'sync.js'), 'utf8');
  const fn = src.slice(src.indexOf('async function syncRowEdit('), src.indexOf('// a database that doesn\'t take this row'));
  const sandbox = {
    syncPullRow: async () => { const r = await box.read(); return { doc: r.doc, updatedAt: r.at }; },
    syncPushCas: async (_p, doc, prev) => box.write(doc, prev),
  };
  vm.runInNewContext(fn + '\nthis.syncRowEdit=syncRowEdit;', sandbox);
  // what the sandbox builds is from another realm: hand back plain copies
  return async (...args) => JSON.parse(JSON.stringify(await sandbox.syncRowEdit(...args)));
}
function nodeLoop(box) {
  const api = {
    readRow: async () => { const r = await box.read(); return r.doc == null ? null : { doc: r.doc, updated_at: r.at }; },
    writeRow: async (_a, _s, doc, prev) => box.write(doc, prev == null ? box.at : prev),
  };
  return (p, step, o) => supabase.editRow({}, ':x', step, Object.assign({ api }, o));
}

for (const [side, make] of [['page', pageLoop], ['computer', nodeLoop]]) {
  test(side + ': a change made elsewhere meanwhile is merged in, not overwritten', async () => {
    const box = server({ items: ['a'] });
    box.other = (d) => ({ items: d.items.concat('from the phone') });
    const add = (doc) => ({ items: (doc ? doc.items : []).concat('from here') });
    const r = await make(box)({}, add);
    assert.deepStrictEqual(r, { done: true, wrote: true, doc: { items: ['a', 'from the phone', 'from here'] } });
    assert.deepStrictEqual(box.doc.items, ['a', 'from the phone', 'from here']);
    assert.strictEqual(box.reads, 2);
  });

  test(side + ': nothing to send writes nothing', async () => {
    const box = server({ items: ['a'] });
    const r = await make(box)({}, () => null);
    assert.deepStrictEqual(r, { done: true, wrote: false, doc: { items: ['a'] } });
    assert.strictEqual(box.writes, 0);
  });

  test(side + ': a row that keeps changing gives up after its tries', async () => {
    const box = server({ n: 0 });
    box.write = async () => false;
    const r = await make(box)({}, (d) => ({ n: d.n + 1 }), { tries: 3 });
    assert.strictEqual(r.done, false);
    assert.strictEqual(box.reads, 3);
  });
}

test('page: o.what turns giving up into an error, and onRefused can stop it early', async () => {
  const box = server({ n: 0 });
  box.write = async () => false;
  const loop = pageLoop(box);
  await assert.rejects(loop({}, () => ({ n: 1 }), { what: 'notes board' }), (e) => /the notes board kept changing/.test(e.message));
  box.reads = 0;
  const r = await loop({}, () => ({ n: 1 }), { onRefused: async (_row, attempt) => attempt === 0 });
  assert.deepStrictEqual(r, { done: false, stopped: true });
  assert.strictEqual(box.reads, 1);
});

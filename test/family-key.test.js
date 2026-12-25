// Invite makes a new group key only when the server said this account has none (renderer/js/family.js famEnsureKey).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, '../renderer/js/family.js'), 'utf8').replace(/\r\n/g, '\n');
const cut = (name) => { const i = SRC.indexOf('\nasync function ' + name + '('); assert.ok(i >= 0, name); return SRC.slice(i, SRC.indexOf('\n}\n', i) + 3); };

async function invite(syncRpc) {
  const made = [];
  const c = {
    fam: { key: null, keys: null, doc: {} }, syncRpc, crypto: globalThis.crypto,
    famPersonal: () => ({ syncKey: 'k' }), syncRowKey: async () => 'row', hostedAccountId: async () => 'a', famMemberId: async () => 'm',
    famOn: () => false, famForget() {}, famRoster: async () => {}, famShowTab() {}, famSaveCache() {}, schedulePush() {},
    famMerge: (a) => a, uid: () => 'u', syncB64Url: () => 'new', famKeep: async (_p, k) => { made.push(k); },
  };
  vm.createContext(c);
  vm.runInContext(cut('famLoadKey') + cut('famEnsureKey'), c);
  let error = null;
  try { await c.famEnsureKey({ syncKey: 'k' }); } catch (e) { error = e.message; }
  return { made: made.length, error };
}

test('the server answered that there is no key: one is made', async () => {
  assert.deepStrictEqual(await invite(async () => [{}]), { made: 1, error: null });
});
test('the check failed: no key is made', async () => {
  const r = await invite(async () => { throw new Error('Failed to fetch'); });
  assert.strictEqual(r.made, 0);
  assert.match(r.error, /could not be checked/);
});
test('a server without group keys: no key is made, and the 404 reaches the caller, which makes the older kind of code', async () => {
  const r = await invite(async () => { throw new Error('HTTP 404'); });
  assert.strictEqual(r.made, 0);
  assert.match(r.error, /HTTP 404/);
});

/* supabase/functions/_shared/account-proof.mjs: an account's hash names it at the cloud-agent and home-ask
   functions but is known to others (a group's owner, file paths), so a call has to show the row key behind it. */
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { pathToFileURL } = require('url');
const fs = require('fs');
const load = () => import(pathToFileURL(path.join(__dirname, '../supabase/functions/_shared/account-proof.mjs')).href);
const cloud = require('../renderer/js/cloud-agent.js');

const ROW = 'tk_Zm9vYmFyYmF6cXV4MDEyMzQ1Njc4OWFi'; // a lookup id, as an account's device holds it
const OTHER = 'tk_b3RoZXJvdGhlcm90aGVyb3RoZXJvdGhl';

test('the hash alone is refused; the row key behind it is the proof', async () => {
  const { accountProved, accountOf } = await load();
  const acct = 'tk_acct_' + await accountOf(ROW);
  assert.strictEqual(acct, await cloud.cloudAgAccount(ROW), 'the function and the app make the same hash');
  assert.strictEqual(await accountProved(acct, ROW), true);
  assert.strictEqual(await accountProved(acct, 'tk_agent_' + ROW.slice(3)), true, 'the same account\'s other lists');
  // what a group owner or anyone who saw a file path has: the hash, and keys of their own
  assert.strictEqual(await accountProved(acct, undefined), false);
  assert.strictEqual(await accountProved(acct, OTHER), false);
  assert.strictEqual(await accountProved(acct, acct), false, 'the hash is not its own proof');
  assert.strictEqual(await accountProved(acct, 'tk_acct_' + await accountOf(OTHER)), false);
  for (const junk of ['', 'x', 42, null, {}, ROW + ':ideas', 'tk_' + 'a'.repeat(200)]) assert.strictEqual(await accountProved(acct, junk), false, String(junk));
  assert.strictEqual(await accountProved('not a key', ROW), false);
  // an older app that sends its row key as syncKey has proved itself
  assert.strictEqual(await accountProved(ROW, undefined), true);
  // a hash in other capitals is no hash to the database either (cloud_agent_account_of), so it names nobody else's account
  assert.notStrictEqual(await accountOf(acct.toUpperCase().replace('TK_ACCT_', 'tk_acct_')), await accountOf(ROW));
});

test('the switch for older app versions lets a bare hash through, never a wrong proof', async () => {
  const { accountProved, accountOf } = await load();
  const acct = 'tk_acct_' + await accountOf(ROW);
  assert.strictEqual(await accountProved(acct, undefined, true), true);
  assert.strictEqual(await accountProved(acct, OTHER, true), false);
});

test('both functions check it before anything is counted or run, and the app sends it on every call', () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const ca = read('supabase/functions/cloud-agent/index.ts'), ha = read('supabase/functions/home-ask/index.ts');
  assert.ok(ca.indexOf('accountProved(b.syncKey, b.proof') !== -1 && ca.indexOf('accountProved(b.syncKey, b.proof') < ca.indexOf('b.action === "status"'));
  assert.ok(ha.indexOf('accountProved(b.syncKey, b.proof') !== -1 && ha.indexOf('accountProved(b.syncKey, b.proof') < ha.indexOf('rpc("cloud_agent_start"'));
  const app = read('renderer/js/cloud-agent.js');
  for (const fn of ['cloudAgCall', 'cloudAgQuickCall']) assert.match(app.slice(app.indexOf('async function ' + fn)), /^async function \w+\(p,body\)\{\s*body=await cloudAgProved\(p,body\);/, fn);
});

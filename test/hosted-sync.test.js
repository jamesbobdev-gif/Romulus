const test = require('node:test');
const assert = require('node:assert');
// sync.js's rule for the keys made from the personal one (deriveSyncKey), which hosted-sync.js uses as a page global
global.deriveSyncKey = (k, list) => { const id = String(k || '').replace(/^tk_/, ''); return id ? 'tk_' + list + '_' + id : ''; };
const h = require('../renderer/js/hosted-sync');

test('every plain key a list or its side rows could be looked for under gets the encrypted-list marker', () => {
  const keys = h.hostedMarkerKeys('tk_abc');
  assert.deepStrictEqual(keys, [
    'tk_abc', 'tk_abc:ideas', 'tk_abc:hours', 'tk_abc:kitchen', 'tk_abc:devices', 'tk_abc:updates', 'tk_abc:finance', 'tk_abc:settings', 'tk_abc:review',
    'tk_work_abc',
    'tk_agent_abc', 'tk_agent_abc:prefs', 'tk_agent_abc:locked', 'tk_agent_abc:routing', 'tk_agent_abc:standing',
    'tk_agent_abc:worker', 'tk_agent_abc:files', 'tk_agent_abc:files-gone', 'tk_agent_abc:macros', 'tk_agent_abc:learned', 'tk_agent_abc:forms', 'tk_agent_abc:asks',
    'tk_school_abc',
  ]);
  // each one is a key the database's sync_set takes (supabase/setup.sql)
  const fs = require('fs'), path = require('path');
  const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'setup.sql'), 'utf8');
  const shape = new RegExp(sql.match(/p_sync_key !~ '([^']+)'/)[1]);
  for (const k of h.hostedMarkerKeys('tk_26dbc739-a57d-4d40-900d-984640e0415d')) assert.ok(shape.test(k), k);
});

test('no side row is left without a marker: the list here covers every row the app and the database know', () => {
  const fs = require('fs'), path = require('path');
  const marked = h.HOSTED_SIDE_ROWS.personal.concat(h.HOSTED_SIDE_ROWS.agent);
  // every row that moves with the sync key (settings.js)
  const src = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'js', 'settings.js'), 'utf8');
  const rows = src.match(/SYNC_SIDE_ROWS=\{personal:\[([^\]]*)\],agent:\[([^\]]*)\]/);
  const list = (s) => s.split(',').map((x) => x.trim().replace(/'/g, '')).filter(Boolean);
  for (const sfx of list(rows[1])) assert.ok(h.HOSTED_SIDE_ROWS.personal.includes(sfx), 'personal ' + sfx);
  for (const sfx of list(rows[2])) assert.ok(h.HOSTED_SIDE_ROWS.agent.includes(sfx), 'agent ' + sfx);
  // every row the database takes; ':health' and ':screen' are always sealed (health.js, screen-time-view.js), so they need none
  const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'setup.sql'), 'utf8');
  for (const name of sql.match(/\(:\(([a-z|-]+)\)\)\?\$/)[1].split('|')) if (name !== 'health' && name !== 'screen') assert.ok(marked.includes(':' + name), 'the database takes :' + name);
});

test('the markers for newer rows are topped up once, tried again a day later if some did not take', () => {
  const sig = JSON.stringify(h.HOSTED_SIDE_ROWS), now = Date.UTC(2026, 10, 28);
  assert.strictEqual(h.hostedMarkerTodo(null, now), true);
  assert.strictEqual(h.hostedMarkerTodo('not json', now), true);
  assert.strictEqual(h.hostedMarkerTodo(JSON.stringify({ sig, all: true, at: now - 9e9 }), now), false);
  assert.strictEqual(h.hostedMarkerTodo(JSON.stringify({ sig, all: false, at: now - 3600 * 1000 }), now), false);
  assert.strictEqual(h.hostedMarkerTodo(JSON.stringify({ sig, all: false, at: now - 25 * 3600 * 1000 }), now), true);
  assert.strictEqual(h.hostedMarkerTodo(JSON.stringify({ sig: 'an older list of rows', all: true, at: now }), now), true);
});

test('the space line, and the choice once the free space is nearly used', () => {
  const MB = 1024 * 1024;
  const quiet = h.hostedPlanText({ used_bytes: 900 * 1024, quota_bytes: 5 * MB, paid_quota_bytes: 600 * MB }, true);
  assert.strictEqual(quiet.full, false);
  assert.match(quiet.line, /^Using 900 KB of 5 MB free\.$/);
  const near = h.hostedPlanText({ used_bytes: 4.6 * MB, quota_bytes: 5 * MB, paid_quota_bytes: 600 * MB }, true);
  assert.strictEqual(near.full, true);
  assert.match(near.line, /with a plan \(600 MB\)/);
  assert.match(near.line, /Pro at \$25 a month/);
  const refused = h.hostedPlanText({ used_bytes: 1, quota_bytes: 5 * MB, refused: 'full', paid_quota_bytes: 600 * MB }, false);
  assert.strictEqual(refused.full, true);
  assert.doesNotMatch(refused.line, /\$5/); // no payment link in this build: only the move is offered
  const paid = h.hostedPlanText({ used_bytes: 400 * MB, quota_bytes: 600 * MB, paid_until: '2026-12-09T00:00:00Z', paid_quota_bytes: 600 * MB }, true);
  assert.strictEqual(paid.full, false); // paid: no nagging
  assert.match(paid.line, /paid until/);
});

test('the Romulus server is recognised whatever the trailing slash', () => {
  global.window = { ROMULUS_PAIR: { url: 'https://x.supabase.co', key: 'sb_publishable_x' } };
  assert.ok(h.hostedIs('https://x.supabase.co/'));
  assert.ok(!h.hostedIs('https://y.supabase.co'));
  global.window = { ROMULUS_PAIR: null };
  assert.ok(!h.hostedIs('https://x.supabase.co'));
  delete global.window;
});

test('store builds never offer the $5 plan; the releases builds and computers do', () => {
  const saved = global.window;
  try {
    const h2 = { url: 'https://x.supabase.co', key: 'k', pay: 'https://buy.stripe.com/abc' };
    global.window = {};
    assert.strictEqual(h.hostedCanPay(h2), true);
    global.window = { ROMULUS_STORE: 'github' };
    assert.strictEqual(h.hostedCanPay(h2), true);
    global.window = { ROMULUS_STORE: 'play' };
    assert.strictEqual(h.hostedInStore(), true);
    assert.strictEqual(h.hostedCanPay(h2), false);
    global.window = {};
    assert.strictEqual(h.hostedCanPay({ url: 'u', key: 'k' }), false); // no Stripe link in this build
  } finally { global.window = saved; }
});

test('delete sends every key the Romulus server holds these lists under, and the agent key for its files', async () => {
  const saved = global.window;
  try {
    global.window = { ROMULUS_PAIR: { url: 'https://romulus.supabase.co/', key: 'pk' } };
    const cfg = {
      personal: { url: 'https://romulus.supabase.co', key: 'pk', syncKey: 'tk_abc', v2: true },
      work: { url: 'https://romulus.supabase.co', key: 'pk', syncKey: 'tk_work_abc', derived: true, v2: true },
      agent: { url: 'https://romulus.supabase.co', key: 'pk', syncKey: 'tk_agent_abc', derived: true, v2: true },
      school: { url: 'https://own.supabase.co', key: 'o', syncKey: 'tk_school_zzz' }, // his own project: not touched
    };
    const rowKeyOf = async (p) => p.syncKey.replace(/abc$/, 'LOOKUP') + ':prefs'; // side-row suffixes are dropped
    const body = await h.hostedDeleteBody(cfg, rowKeyOf);
    assert.deepStrictEqual(body.keys, ['tk_abc', 'tk_LOOKUP', 'tk_work_abc', 'tk_work_LOOKUP', 'tk_agent_abc', 'tk_agent_LOOKUP']);
    assert.deepStrictEqual(body.agentKeys, ['tk_agent_abc']);
    // plain lists: the sealed health row sits under the personal lookup id, so that goes too
    const plain = { personal: { url: 'https://romulus.supabase.co', key: 'pk', syncKey: 'tk_abc' } };
    const b2 = await h.hostedDeleteBody(plain, async (p) => p.syncKey, async (k) => k.replace(/abc$/, 'LOOKUP'));
    assert.deepStrictEqual(b2.keys, ['tk_abc', 'tk_LOOKUP']);
    assert.deepStrictEqual((await h.hostedDeleteBody(cfg, rowKeyOf, async (k) => k.replace(/abc$/, 'LOOKUP'))).keys, body.keys);
  } finally { global.window = saved; }
});

test('restoring a day brings its tasks back everywhere and removes what came after, in that list only', () => {
  const now = 2000;
  const tasks = [
    { id: 'a', ws: 'personal', text: 'kept, edited since', updatedAt: 1500 },
    { id: 'b', ws: 'personal', text: 'added since', updatedAt: 1600 },
    { id: 'w', ws: 'work', text: 'another list', updatedAt: 1700 },
    { id: 'm', ws: 'work', text: 'moved to work since', updatedAt: 1800 },
  ];
  const tombs = [{ id: 'c', deletedAt: 1400 }, { id: 'old', deletedAt: 900 }];
  const snap = [
    { id: 'a', text: 'kept', updatedAt: 1000 },
    { id: 'c', text: 'deleted since' },
    { id: 'm', text: 'was personal', updatedAt: 1000 },
  ];
  const r = h.hostedRestorePlan(tasks, tombs, 'personal', snap, now);
  const byId = Object.fromEntries(r.tasks.map((t) => [t.id, t]));
  assert.deepStrictEqual(Object.keys(byId).sort(), ['a', 'c', 'm', 'w']);
  assert.strictEqual(byId.a.text, 'kept');
  assert.strictEqual(byId.a.updatedAt, now); // newer than any copy on another device, so it wins there too
  assert.strictEqual(byId.m.ws, 'personal');
  assert.strictEqual(byId.w.text, 'another list'); // other lists aren't touched
  assert.deepStrictEqual(byId.c.subs, []);
  assert.ok(r.tombstones.some((x) => x.id === 'b' && x.deletedAt === now)); // added since: gone on every device
  assert.ok(!r.tombstones.some((x) => x.id === 'c')); // back again: its tombstone goes
  assert.ok(r.tombstones.some((x) => x.id === 'old'));
});

test('a paid plan says how much its history uses', () => {
  const MB = 1024 * 1024;
  const t = h.hostedPlanText({ used_bytes: 2 * MB, quota_bytes: 600 * MB, paid_until: '2026-12-09T00:00:00Z', paid_quota_bytes: 600 * MB, history_bytes: 9 * MB }, true);
  assert.doesNotMatch(t.line, /History/); // kept short: history size isn't shown
  assert.doesNotMatch(h.hostedPlanText({ used_bytes: 1, quota_bytes: 5 * MB, history_bytes: 9 * MB }, true).line, /History/);
});

test('the plan is offered as the Group plan, with a free trial only when the links have one', () => {
  const plain = h.hostedPlanPitch({ pay: 'https://buy.stripe.com/x' });
  assert.strictEqual(plain.button, 'Group plan: $5 a month for up to 5 people');
  assert.match(plain.pitch, /^The Group plan: share lists and send each other to-dos with up to 4 more people/);
  assert.strictEqual(plain.personal, null); // no Personal links: one plan, at what the existing links charge
  assert.ok(plain.pitch.indexOf('30 days of history') < plain.pitch.indexOf('600 MB')); // storage comes last
  assert.doesNotMatch(plain.pitch, /free for|trial/i);
  const trial = h.hostedPlanPitch({ pay: 'https://buy.stripe.com/x', trialDays: 14 });
  assert.strictEqual(trial.button, 'Try the Group plan free for 14 days');
  assert.match(trial.pitch, /Free for 14 days, then \$5 a month\. Cancel before the trial ends and you pay nothing\.$/);
  assert.strictEqual(h.hostedPlanPitch({ trialDays: 'junk' }).button, plain.button);
  assert.strictEqual(h.hostedPlanPitch(null).year, 'Pay yearly: 2 months free');
});

test('with Personal links there are two plans, Group $6 and Personal $4', () => {
  const two = h.hostedPlanPitch({ pay: 'https://buy.stripe.com/g', payPersonal: 'https://buy.stripe.com/p', payPersonalYear: 'https://buy.stripe.com/py' });
  assert.strictEqual(two.button, 'Group plan: $6 a month for up to 5 people');
  assert.strictEqual(two.personal, 'Personal: $4 a month');
  assert.strictEqual(two.personalYear, 'Personal yearly: $40');
  assert.match(two.pitch, /Just you\? The Personal plan is \$4 a month/);
  assert.ok(two.pitch.indexOf('Group plan') < two.pitch.indexOf('Personal plan')); // Group is the one offered first
  assert.strictEqual(h.hostedPlanPitch({ payPersonal: 'x' }).personalYear, null); // no yearly link, no yearly button
  assert.match(h.hostedPlanPitch({ payPersonal: 'x', trialDays: 7 }).pitch, /then \$6 a month/);
});

test('fireworks only when this device saw the free space and now sees the plan', () => {
  assert.equal(h.hostedJustPaid('free', true), true);
  assert.equal(h.hostedJustPaid('paid', true), false); // a restart
  assert.equal(h.hostedJustPaid(null, true), false); // a new device of someone already paying
  assert.equal(h.hostedJustPaid('free', false), false);
});

test('Settings says which plan someone is on', () => {
  const MB = 1024 * 1024;
  assert.equal(h.hostedMyPlanText('payer', { paid_until: '2026-12-01', quota_bytes: 600 * MB, paid_quota_bytes: 600 * MB }).title, 'Group plan');
  assert.match(h.hostedMyPlanText('payer', null).text, /30 days of history, up to 4 more people/);
  assert.match(h.hostedMyPlanText('member', null).text, /Covered by the person who runs your group/);
  assert.equal(h.hostedMyPlanText('personal', null).title, 'Personal plan');
  assert.doesNotMatch(h.hostedMyPlanText('personal', null).text, /more people/);
  assert.match(h.hostedMyPlanText('member-free', { quota_bytes: 5 * MB }).text, /Your own space: 5 MB/);
  assert.doesNotMatch(h.hostedMyPlanText('member', null).text, /4 more people/);
  const free = h.hostedMyPlanText('free', { quota_bytes: 5 * MB, paid_quota_bytes: 600 * MB });
  assert.equal(free.title, 'Free plan');
  assert.match(free.text, /^5 MB of space\.$/);
  assert.equal(h.hostedMyPlanText('own', null).title, 'Your own Supabase');
});

test('a new encrypted setup never sends the plain sync key: no marker goes under it, at the start or later', async () => {
  // the key is what the content key is made from, so a row named by it would let the database open the lists
  const fs = require('fs'), path = require('path');
  assert.doesNotMatch(h.hostedStart.toString(), /syncRpc|sync_set|moved/);
  let calls = 0;
  global.syncRpc = async () => { calls++; return true; };
  global.syncState = { cfg: { personal: { url: 'u', key: 'k', syncKey: 'tk_abc', v2: true } } };
  global.validProfile = () => true; global.syncCryptoOk = () => true;
  try { assert.strictEqual(await h.hostedTopUpMarkers(), 0); assert.strictEqual(calls, 0); }
  finally { delete global.syncRpc; delete global.syncState; delete global.validProfile; delete global.syncCryptoOk; }
  // Save & sync (settings.js) puts nothing under the plain key either, and a device that holds only the key looks
  // under the lookup id before it would ever send the key (sync.js)
  const settings = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'js', 'settings.js'), 'utf8');
  assert.doesNotMatch(settings, /hostedSealMarkers/);
  const sync = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'js', 'sync.js'), 'utf8');
  const pull = sync.slice(sync.indexOf('async function syncPullRow'));
  assert.ok(pull.indexOf('syncProbeV2(p)') !== -1 && pull.indexOf('syncProbeV2(p)') < pull.indexOf('syncRowKey(p)'), 'the lookup id is asked for first');
});

test('deleting the account: a 16-digit number, typed back with or without spaces', () => {
  const code = h.hostedDeleteCode();
  assert.match(code, /^[1-9]\d{15}$/);
  assert.notEqual(h.hostedDeleteCode(), code); // fresh each time (1 in 10^15 to collide)
  assert.equal(h.hostedDeleteCodeShown('1234567890123456'), '1234 5678 9012 3456');
  assert.ok(h.hostedDeleteCodeMatches('1234567890123456', '1234 5678 9012 3456'));
  assert.ok(h.hostedDeleteCodeMatches('1234567890123456', '1234567890123456'));
  assert.ok(!h.hostedDeleteCodeMatches('1234567890123456', '1234 5678 9012 345'));
  assert.ok(!h.hostedDeleteCodeMatches('1234567890123456', '12345678901234567'));
  assert.ok(!h.hostedDeleteCodeMatches('', ''));
  // a leading zero is turned into a 7, so the number never starts with one
  assert.match(h.hostedDeleteCode((b) => b.fill(0)), /^70{15}$/);
});

test('deleting the account takes three clicks: the button says which one is next', () => {
  assert.equal(h.hostedDeleteStepText(0).button, 'Delete my account');
  assert.match(h.hostedDeleteStepText(1).button, /2 of 3/);
  assert.match(h.hostedDeleteStepText(1).text, /can’t be undone/);
  assert.match(h.hostedDeleteStepText(2).button, /3 of 3/);
  assert.match(h.hostedDeleteStepText(2).text, /Type the number/);
});

test('a new list on your own project starts encrypted; one that already holds plain lists is left alone', () => {
  assert.strictEqual(h.syncNewListPlan([], true, false), 'seal');
  assert.strictEqual(h.syncNewListPlan([{ doc: null }], true, false), 'seal');
  assert.strictEqual(h.syncNewListPlan([{ doc: { moved: 'v2' } }], true, false), 'adopt');
  assert.strictEqual(h.syncNewListPlan([{ doc: { v: 1, tasks: [] } }], true, false), 'leave');
  // a device that can't encrypt, or a list on a key of its own
  assert.strictEqual(h.syncNewListPlan([], false, false), 'leave');
  assert.strictEqual(h.syncNewListPlan([], true, true), 'leave');
});

test('an older account on the Romulus server encrypts its lists by itself; one on its own project keeps the button', () => {
  const now = Date.UTC(2026, 10, 29), hosted = (u) => u === 'https://romulus.example';
  const mine = { url: 'https://romulus.example', key: 'anon', syncKey: 'tk_abcdefghijklmnop' };
  const due = (cfg, last, crypto = true) => h.hostedAutoSealDue(cfg, hosted, crypto, last, now);
  assert.strictEqual(due({ personal: mine }, null), true);
  assert.strictEqual(due({ personal: mine, agent: { ...mine, syncKey: 'tk_agent_abcdefghijklmnop', derived: true } }, '0'), true);
  // already encrypted, sync off, or a device that can't encrypt
  assert.strictEqual(due({ personal: { ...mine, v2: true } }, null), false);
  assert.strictEqual(due(null, null), false);
  assert.strictEqual(due({ personal: { url: mine.url, key: 'anon' } }, null), false);
  assert.strictEqual(due({ personal: mine }, null, false), false);
  // his own project, or one list kept on it
  assert.strictEqual(due({ personal: { ...mine, url: 'https://own.example' } }, null), false);
  assert.strictEqual(due({ personal: mine, work: { ...mine, url: 'https://own.example', syncKey: 'tk_work_zzzzzzzzzzzzzzzz' } }, null), false);
  // a try that stopped waits six hours
  assert.strictEqual(due({ personal: mine }, String(now - 3600 * 1000)), false);
  assert.strictEqual(due({ personal: mine }, String(now - h.HOSTED_AUTOSEAL_WAIT - 1)), true);
});

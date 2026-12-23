// Where keys and sign-ins live, checked by reading the source and by trying the functions that build what is
// synced (see architecture.test.js for the folders). The rule (CLAUDE.md): keys go through main/store.js,
// which encrypts them in config.json, and they are never synced.
//
// How the app expresses it: every secret is a field of config.json whose NAME is in main/store.js SECRET_KEYS
// (plus calAccounts[].url); store.js encrypts a field by its name on every write. Everything else reads and
// writes the config through store.readConfig / writeConfig, handed to modules as ctx.readConfig / ctx.writeConfig.
//
// What cannot be checked by reading: that no code ever copies a secret's VALUE somewhere else. A value is just
// a string once read. (agent/runner.js does it on purpose: for one run it writes the mail and app sign-ins into
// files only this user can read, for the helper processes, and empties them when the run ends.) So these tests
// hold the edges that can be held: who touches the file, which names are encrypted, and what the sync builders let
// through.
const test = require('node:test');
const assert = require('node:assert');
const A = require('./architecture-scan');
const store = require('../main/store');

const STORE = 'main/store.js';
const others = () => [...A.mainSide(), 'preload.js'].filter((n) => n !== STORE);
const words = (f) => [...f.code.matchAll(/(?<![\w$])[A-Za-z_$][\w$]*/g)];

test('only main/store.js touches config.json and its key file', () => {
  const bad = [];
  for (const name of others()) {
    const f = A.read(name);
    for (const s of f.strings) {
      if (/(^|[\\/])config\.(json|key)(\.bak|\.tmp)?$/.test(s.value)) {
        bad.push(`${name}:${A.lineOf(f, s.start)} names the file '${s.value}'. config.json holds every key and sign-in, encrypted field by field by main/store.js; `
          + 'reading or writing the file yourself gets sealed text, or saves a key in the clear. Use readConfig() / writeConfig() (ctx.readConfig in a module).');
      }
    }
    for (const m of f.code.matchAll(/\b(configFile|keyFile)\s*\(/g)) {
      bad.push(`${name}:${A.lineOf(f, m.index)} calls ${m[1]}(). Only main/store.js works with the config file's path; use readConfig() / writeConfig().`);
    }
  }
  A.none(bad);
});

test('only main/store.js encrypts: nothing else uses Electron\'s safeStorage', () => {
  const bad = [];
  for (const name of others()) {
    const f = A.read(name);
    for (const m of f.code.matchAll(/\bsafeStorage\b(\s*\.\s*\w+)?/g)) {
      // main.js takes safeStorage from Electron and hands it to store.init, and that is all
      if (name === 'main.js' && !m[1]) continue;
      bad.push(`${name}:${A.lineOf(f, m.index)} uses safeStorage. Encrypting is main/store.js's job: use store.sealText / openText for one value `
        + '(ctx.seal / ctx.unseal in a module), or save the value in config.json under a name listed in SECRET_KEYS.');
    }
  }
  A.none(bad);
});

test('every AI key the app can save is encrypted by name', () => {
  const providers = require('../agent/providers');
  const fields = ['anthropicKey', 'geminiKey', 'openaiKey', 'openrouterKey', ...providers.COMPAT_IDS.map((id) => id + 'Key')];
  const bad = fields.filter((k) => !store.SECRET_KEYS.has(k))
    .map((k) => `config.json → ai.${k} is saved as plain text: '${k}' is not in SECRET_KEYS in main/store.js. Add it there (agent/providers.js COMPAT gained a new AI?).`);
  A.none(bad);
  // and the same for an extra account of any AI: its fields carry the same names
  for (const k of fields) assert.ok(/Key$/.test(k));
});

test('a config field named like a secret is in SECRET_KEYS', () => {
  // Every name in main.js, main/ and agent/ that ends in Secret, Token or Password (or _token, _secret). One that
  // is saved in config.json must be in SECRET_KEYS, or it sits on disk as plain text. One that is never saved is
  // listed here with what it is; the list fails when an entry is no longer used.
  const NOT_SAVED = {
    _token: 'an unused parameter in agent/calendars.js (calendar links need no token)',
    claimUrlFromToken: 'a function in main/finance.js',
    clientToken: 'a function in agent/shopify-tools.js',
    client_secret: 'the name of the field in a sign-in request sent to the provider, not a config field',
    computeSecret: 'Node\'s ECDH method',
    idToken: 'a parameter: the saved field is id_token',
    nextPageToken: 'Gmail\'s paging marker',
    rawSecret: 'a parameter: the saved field is clientSecret',
  };
  const found = new Map();
  for (const name of [...A.mainSide()]) {
    const f = A.read(name);
    for (const m of words(f)) {
      if (!/([a-z](Secret|Token|Password)|_(token|secret|password))$/.test(m[0]) || store.SECRET_KEYS.has(m[0]) || found.has(m[0])) continue;
      found.set(m[0], `${name}:${A.lineOf(f, m.index)} uses the name ${m[0]}.`);
    }
  }
  A.onlyKnown(found, NOT_SAVED, 'A name that ends in Secret, Token or Password is saved encrypted only if it is in SECRET_KEYS in main/store.js (the store encrypts by field name). '
    + 'If this is saved in config.json, add the name to SECRET_KEYS. If it never is (a function, a parameter, a provider\'s own field), add it to NOT_SAVED in this test with what it is.');
});

test('what main/store.js writes to disk has no secret in the clear, whatever the field is nested in', async () => {
  // every name in SECRET_KEYS, at the top, nested and inside a list, written and read back from the file itself
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'romulus-arch-'));
  const fake = {
    isEncryptionAvailable: () => true,
    encryptString: (s) => Buffer.from('sealed:' + Buffer.from(s, 'utf8').toString('hex')),
    decryptString: (b) => Buffer.from(b.toString().slice(7), 'hex').toString('utf8'),
  };
  try {
    store.init({ userData: () => dir, safeStorage: fake, platform: 'win32' });
    const cfg = { plain: 'stays-readable', deep: { list: [{}] }, calAccounts: [{ url: 'CANARY-cal-url' }] };
    for (const k of store.SECRET_KEYS) {
      cfg[k] = 'CANARY-top-' + k;
      cfg.deep[k] = 'CANARY-deep-' + k;
      cfg.deep.list[0][k] = ['CANARY-list-' + k];
    }
    await store.writeConfig(cfg);
    await store.flush();
    const text = fs.readFileSync(path.join(dir, 'config.json'), 'utf8');
    assert.ok(text.includes('stays-readable'));
    assert.ok(!text.includes('CANARY'), 'config.json has a secret in the clear: main/store.js mapSecrets no longer reaches every field named in SECRET_KEYS');
    assert.deepStrictEqual(store.readConfig(), cfg);
  } finally {
    store.init({ userData: () => dir, safeStorage: null });
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

/* ── what is synced ── */

// the names of secret fields, without the two a sync channel is made of: its own key and syncKey are how a
// device signs in to sync and unseals the rows, so the sync code has to hold them
const SYNC_OWN = ['key', 'syncKey'];
const secretNames = () => [...store.SECRET_KEYS].filter((k) => !SYNC_OWN.includes(k));

test('code that writes to the sync server never handles a key or sign-in', () => {
  // The files in main/ and agent/ that write rows or files to the server (agent/supabase.js writeRow / editRow,
  // agent/worker-files.js putObject). None of them may so much as name a secret field: what a file never touches it
  // cannot upload. (`pass` is left out: it is also an ordinary word for a variable.)
  const names = new Set(secretNames().filter((k) => k !== 'pass'));
  const writers = A.mainSide().filter((n) => /\b(writeRow|editRow|putObject)\s*\(/.test(A.read(n).code));
  assert.ok(writers.length >= 3, 'found fewer than three files that write to the sync server: has agent/supabase.js writeRow / editRow been renamed? Update this test to read the new names.');
  const bad = [];
  for (const name of writers) {
    const f = A.read(name);
    for (const m of words(f)) {
      if (names.has(m[0])) {
        bad.push(`${name}:${A.lineOf(f, m.index)} uses ${m[0]} in a file that writes to the sync server. Keys and sign-ins are never synced: `
          + 'keep code that reads a key in a file that does not upload, and pass the uploading code only what may leave this computer.');
      }
    }
  }
  A.none(bad);
});

test('the AI choices that sync carry no key, whatever the config holds', () => {
  // agent/ai-choices-sync.js pick(): the order and models that travel between his computers
  const { pick } = require('../agent/ai-choices-sync');
  const providers = require('../agent/providers');
  const ai = { order: providers.PROVIDERS.map((id) => ({ id, on: true, key: 'CANARY-order' })), accounts: [{ id: 'claude~2', label: 'CANARY-label', anthropicKey: 'CANARY-account' }] };
  for (const k of store.SECRET_KEYS) ai[k] = 'CANARY-' + k;
  for (const id of providers.COMPAT_IDS) { ai[id + 'Key'] = 'CANARY-' + id; ai[id + 'Model'] = 'model-' + id; }
  ai.claudeModel = 'CANARY not a model name'; // a model name is the one free text that travels: it must look like one
  const out = JSON.stringify(pick(ai));
  assert.ok(out.length > 20, 'pick() returned nothing to check');
  assert.ok(!out.includes('CANARY'), 'agent/ai-choices-sync.js pick() let something through that is not an order, a model name or a switch: ' + out.slice(0, 300)
    + '\nOnly the fixed list of names in TEXT and FLAGS may travel. Keys, sign-ins and accounts stay on the computer they were typed into.');
});

test('the page settings that sync are choices, never a key or the sync sign-in', () => {
  // renderer/js/shared-settings.js SHARED_KEYS: the localStorage names copied to every device
  const shared = require('../renderer/js/shared-settings');
  const names = [...shared.SHARED_KEYS, ...shared.sharedHintKeys(Date.now())];
  const PER_DEVICE = {
    'tasks.sync.v1': 'the sync settings themselves, with the sync key in them',
    'tasks.v1': 'the lists, which have their own sync',
    'tasks.deviceId': 'which device this is',
    'tasks.cloudAgent': 'whether Romulus cloud may work his tasks: chosen on each device',
    'home.askMode.v1': 'which AI may read what he writes on Home: chosen on each device',
  };
  const { PHONE_AI_PREFIX } = require('../renderer/js/phone-ai');
  const bad = names.filter((k) => k in PER_DEVICE || k.startsWith(PHONE_AI_PREFIX) || k.startsWith('tasks.sync'))
    .map((k) => `renderer/js/shared-settings.js syncs '${k}' (${PER_DEVICE[k] || 'a sign-in'}). A synced setting can be read and written by every device that holds the sync key, `
      + 'so it must never be a key, a sign-in, or the choice of which AI may read his messages. Take it out of SHARED_KEYS; it stays on the device.');
  A.none(bad);
});

test('the backup file is built from the lists only', () => {
  // renderer/js/backup.js backupMake(): Settings → Backup file, a plain file he keeps. Whatever else is in the
  // document it is handed must not come out the other side.
  const { backupMake } = require('../renderer/js/backup');
  const out = JSON.stringify(backupMake({ tasks: [{ id: 't1', title: 'kept' }], sync: { key: 'CANARY' }, ai: { anthropicKey: 'CANARY' }, config: 'CANARY', finance: 'CANARY', settings: 'CANARY' }, 1));
  assert.ok(out.includes('kept'));
  assert.ok(!out.includes('CANARY'), 'renderer/js/backup.js backupMake() copied something that is not a list into the backup file. It writes the named lists (tasks, notes, hours, health, kitchen) and nothing else: '
    + 'the file is not encrypted, so keys, Finance and settings must never be in it.');
});

/* The tasks file on disk, encrypted. tasks.json, its .bak and the daily copies in backups/ are sealed with
   AES-256-GCM under a key made on this computer. That key sits in tasks.key next to them, itself sealed with
   the operating system's own encryption (main/store.js: DPAPI on Windows, Keychain on macOS, the keyring on
   Linux, the app's own key file on the local model's computer), so the files are useless copied elsewhere.
   The key is opened once at startup (loadKey); after that reading and writing stay synchronous for the many
   places that read the file.
   A computer with nothing to seal the key with (Linux with no keyring) keeps the file plain, as before.
   A key that is there but will not open (a locked keyring) is never replaced: reads and writes throw, so the
   page shows the problem instead of starting empty. No Electron here, so tests can load it. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MAGIC = Buffer.from('ROMULUS-SEALED-1\n', 'latin1');
let key = null; // 32 bytes, once loadKey has opened or made it
let state = 'plain'; // 'sealed' (key in hand) | 'plain' (no encryption on this computer) | 'locked' (a key that won't open)
const keyFileOf = (dir) => path.join(dir, 'tasks.key');
const isSealedBuf = (buf) => Buffer.isBuffer(buf) && buf.length >= MAGIC.length + 28 && buf.subarray(0, MAGIC.length).equals(MAGIC);
const fail = (code, message) => Object.assign(new Error(message), { code });

// text → what goes on disk
function seal(text) {
  if (state === 'locked') throw fail('ELOCKED', 'the key to the tasks file could not be opened');
  if (!key) return Buffer.from(String(text), 'utf8');
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
  return Buffer.concat([MAGIC, iv, c.getAuthTag(), ct]);
}
// what is on disk → text; a plain file (an older version's, or a computer with no encryption) reads as it is
function open(buf) {
  if (!isSealedBuf(buf)) return buf.toString('utf8');
  if (!key) throw fail('ELOCKED', 'the key to the tasks file could not be opened');
  try {
    const at = MAGIC.length;
    const d = crypto.createDecipheriv('aes-256-gcm', key, buf.subarray(at, at + 12));
    d.setAuthTag(buf.subarray(at + 12, at + 28));
    return Buffer.concat([d.update(buf.subarray(at + 28)), d.final()]).toString('utf8');
  } catch (e) { throw fail('EDAMAGED', 'the tasks file was sealed with another key, or is damaged'); }
}
const read = (file) => open(fs.readFileSync(file));
// whole, or not there: a temp file renamed into place
function write(file, text) {
  const out = seal(text);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file + '.tmp', out);
  fs.renameSync(file + '.tmp', file);
}

// the copies kept next to the tasks file (main/persistence.js)
function copiesOf(file) {
  const dir = path.join(path.dirname(file), 'backups');
  let daily = [];
  try { daily = fs.readdirSync(dir).filter((n) => /^tasks-\d{4}-\d{2}-\d{2}\.json$/.test(n)).map((n) => path.join(dir, n)); } catch (e) {}
  return [file + '.bak'].concat(daily);
}
// a plain tasks document left by an older version is sealed where it lies; anything else is left alone
function sealPlain(file) {
  if (!key) return false;
  try {
    const buf = fs.readFileSync(file);
    if (isSealedBuf(buf)) return false;
    const d = JSON.parse(buf.toString('utf8'));
    if (!d || !Array.isArray(d.tasks)) return false;
    write(file, buf.toString('utf8'));
    return true;
  } catch (e) { return false; }
}

/* At startup, after store.load(): open the key, or make one where this computer can seal it, then seal what
   older versions left plain. store = main/store.js ({ sealText, openText, isSealed, canEncrypt, ownKeyMode });
   dataFile = the tasks file. → 'sealed' | 'plain' | 'locked' */
async function loadKey(store, dataFile) {
  key = null; state = 'plain';
  const kf = keyFileOf(path.dirname(dataFile));
  const fromFile = async () => {
    let sealed;
    try { sealed = fs.readFileSync(kf, 'utf8').trim(); } catch (e) { return e.code === 'ENOENT' ? 'none' : 'locked'; }
    if (!store.isSealed(sealed)) return 'locked'; // never trust a key someone left in plain text
    const plain = await store.openText(sealed, false);
    const k = store.isSealed(plain) ? null : Buffer.from(String(plain), 'base64');
    if (!k || k.length !== 32) return 'locked';
    key = k;
    return 'sealed';
  };
  try {
    let got = await fromFile();
    if (got === 'none') {
      const own = store.ownKeyMode();
      if (own || (await store.canEncrypt())) {
        const fresh = crypto.randomBytes(32).toString('base64');
        const sealed = await store.sealText(fresh, false, own);
        // only a key that opens again is used: a tasks file under a key nobody can read back is lost
        if (store.isSealed(sealed) && (await store.openText(sealed, false)) === fresh) {
          fs.mkdirSync(path.dirname(kf), { recursive: true });
          try { fs.writeFileSync(kf, sealed, { mode: 0o600, flag: 'wx' }); } catch (e) {} // never over a key that's there
          got = await fromFile();
        } else got = 'plain';
      } else got = 'plain';
    }
    state = got === 'sealed' ? 'sealed' : got === 'locked' ? 'locked' : 'plain';
  } catch (e) { key = null; state = fs.existsSync(kf) ? 'locked' : 'plain'; }
  if (state === 'sealed') [dataFile].concat(copiesOf(dataFile)).forEach(sealPlain);
  return state;
}
// tests: start again with no key
function reset() { key = null; state = 'plain'; }

module.exports = { loadKey, read, write, seal, open, isSealedBuf, copiesOf, sealPlain, reset, state: () => state, MAGIC };

/* Files that go through the two public buckets, encrypted before they leave this computer.
   A public bucket serves a file to anyone who has its exact address, and the addresses end up in task history
   and in the ':files' row. So the photos on Agent tasks, the "I'm stuck" screenshots (agent-attachments) and the
   local model's downloads (agent-files) go up as ciphertext: AES-256-GCM under a key made from the agent sync
   key (HKDF-SHA256, the purpose as salt and info), laid out as iv (12 bytes) + ciphertext + tag (16 bytes).
   Whoever holds the agent key (his devices) opens them; the server and anyone who finds an address cannot.
   renderer/js/att-seal.js does the same with WebCrypto for the page; test/file-seal.test.js holds the two together.
   A sealed photo is told from an older plain one by its name: it starts with 'e1_'. No Electron here. */
const crypto = require('crypto');

const ATT_INFO = 'romulus-attachments-v1';     // photos and screenshots
const FILES_INFO = 'romulus-worker-files-v1';  // the local model's downloads
const ATT_MARK = 'e1_';
const keys = new Map(); // purpose|sync key → key

function keyFor(syncKey, info) {
  const id = info + '|' + syncKey;
  if (!keys.has(id)) {
    const s = Buffer.from(info, 'utf8');
    keys.set(id, Buffer.from(crypto.hkdfSync('sha256', Buffer.from(String(syncKey), 'utf8'), s, s, 32)));
  }
  return keys.get(id);
}
function seal(syncKey, buf, info) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', keyFor(syncKey, info), iv);
  return Buffer.concat([iv, c.update(buf), c.final(), c.getAuthTag()]);
}
function open(syncKey, sealed, info) {
  if (!Buffer.isBuffer(sealed) || sealed.length < 28) throw new Error('not a sealed file');
  const d = crypto.createDecipheriv('aes-256-gcm', keyFor(syncKey, info), sealed.subarray(0, 12));
  d.setAuthTag(sealed.subarray(sealed.length - 16));
  return Buffer.concat([d.update(sealed.subarray(12, sealed.length - 16)), d.final()]);
}
// is this photo address a sealed one (by its file name)
function attSealed(url) {
  try { return new URL(String(url)).pathname.split('/').pop().startsWith(ATT_MARK); } catch (e) { return false; }
}

module.exports = { ATT_INFO, FILES_INFO, ATT_MARK, seal, open, attSealed };

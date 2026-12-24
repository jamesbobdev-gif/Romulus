const test = require('node:test');
const assert = require('node:assert');
const crypto = require('crypto');
const fileSeal = require('../agent/file-seal');
const page = require('../renderer/js/att-seal');

const KEY = 'tk_agent_abcdefghijklmnopqrstuvwxyz012345';

test('a photo sealed on the page opens in Node, and the other way round', async () => {
  const pic = crypto.randomBytes(5000);
  const fromPage = Buffer.from(await page.attSealBytes(KEY, new Uint8Array(pic)));
  assert.ok(!fromPage.includes(pic.subarray(0, 32)));
  assert.equal(fromPage.length, pic.length + 28);
  assert.deepEqual(fileSeal.open(KEY, fromPage, fileSeal.ATT_INFO), pic);
  const fromNode = fileSeal.seal(KEY, pic, fileSeal.ATT_INFO);
  assert.deepEqual(Buffer.from(await page.attOpenBytes(KEY, new Uint8Array(fromNode))), pic);
  assert.equal(page.ATT_INFO, fileSeal.ATT_INFO);
  assert.equal(page.ATT_MARK, fileSeal.ATT_MARK);
});

test('another key, another purpose or a changed byte does not open it', async () => {
  const sealed = fileSeal.seal(KEY, Buffer.from('a receipt'), fileSeal.ATT_INFO);
  assert.throws(() => fileSeal.open(KEY + 'x', sealed, fileSeal.ATT_INFO));
  assert.throws(() => fileSeal.open(KEY, sealed, fileSeal.FILES_INFO));
  const bent = Buffer.from(sealed); bent[20] ^= 1;
  assert.throws(() => fileSeal.open(KEY, bent, fileSeal.ATT_INFO));
  assert.throws(() => fileSeal.open(KEY, Buffer.from('short'), fileSeal.ATT_INFO), /not a sealed file/);
  await assert.rejects(page.attOpenBytes(KEY + 'x', new Uint8Array(sealed)));
  await assert.rejects(page.attOpenBytes(KEY, new Uint8Array(5)), /not a sealed photo/);
  // the same bytes sealed twice differ (a fresh iv each time)
  assert.notDeepEqual(fileSeal.seal(KEY, Buffer.from('x'), fileSeal.ATT_INFO), fileSeal.seal(KEY, Buffer.from('x'), fileSeal.ATT_INFO));
});

test('a sealed photo is known by its name; an older plain one is not', () => {
  const base = 'https://x.supabase.co/storage/v1/object/public/agent-attachments/tk_agent_att_' + 'a'.repeat(40) + '/';
  for (const f of [fileSeal.attSealed, page.attSealed]) {
    assert.equal(f(base + 'e1_abc123.jpg'), true);
    assert.equal(f(base + 'e1_stuck-lx2.jpg'), true);
    assert.equal(f(base + 'abc123.jpg'), false);
    assert.equal(f(base + 'stuck-lx2.jpg'), false);
    assert.equal(f('https://example.com/pictures/e1_/cat.jpg'), false);
    assert.equal(f('not an address'), false);
    assert.equal(f(null), false);
  }
});

test('the name a sealed photo goes up under is one the bucket takes', () => {
  // supabase/setup.sql attachment_upload_allowed
  const rule = /^tk_agent_att_[0-9a-f]{40}\/[A-Za-z0-9_-]{1,64}\.(jpg|jpeg|png|webp)$/;
  const folder = 'tk_agent_att_' + 'a'.repeat(40) + '/';
  assert.match(folder + fileSeal.ATT_MARK + 'm3x9k2ab' + '.jpg', rule);
  assert.match(folder + fileSeal.ATT_MARK + 'stuck-' + Date.now().toString(36) + '.jpg', rule);
});

const test = require('node:test');
const assert = require('node:assert');
const api = require('../agent/chat-apps');
const page = require('../renderer/js/chat-apps');
const store = require('../main/store');

const NOW = 1800000000000;
const agentTask = (o) => Object.assign({ id: 't1', ws: 'agent', title: 'Book the dentist', status: 'needs-you', note: 'Tuesday 3pm or Thursday 10am?',
  chat: { app: 'telegram' }, created: NOW - 60000, history: [{ who: 'claude', text: 'Tuesday 3pm or Thursday 10am?', at: NOW - 1000 }] }, o);
// a fetch that answers from a list and remembers what it was asked
function fakeFetch(answers) {
  const calls = [];
  const f = async (url, opts) => {
    calls.push({ url, body: opts && opts.body ? JSON.parse(opts.body) : null, headers: (opts && opts.headers) || {} });
    const a = answers.shift() || { status: 200, body: {} };
    return { ok: a.status >= 200 && a.status < 300, status: a.status, json: async () => a.body };
  };
  f.calls = calls; return f;
}

// the same for Slack, which is sent a form and may answer with a Retry-After header
function fakeFetchForm(answers) {
  const calls = [];
  const f = async (url, opts) => {
    calls.push({ url, form: new URLSearchParams(opts.body), headers: opts.headers });
    const a = answers.shift();
    return { ok: a.status >= 200 && a.status < 300, status: a.status, json: async () => a.body, headers: { get: (h) => (h === 'retry-after' ? a.retryAfter || null : null) } };
  };
  f.calls = calls; return f;
}

test('a bot token is kept encrypted like the other keys', () => {
  assert.ok(store.SECRET_KEYS.has('botToken'));
});

test('the pairing code is six digits, zeros in front included', () => {
  assert.strictEqual(api.pairCode(() => 42), '000042');
  assert.match(api.pairCode(), /^\d{6}$/);
});

test('a long answer is cut where a paragraph, a line or a word ends', () => {
  assert.deepStrictEqual(api.chunks('short', 10), ['short']);
  assert.deepStrictEqual(api.chunks('', 10), []);
  const parts = api.chunks('first paragraph here\n\nsecond paragraph here\nwith a line', 30);
  assert.deepStrictEqual(parts, ['first paragraph here', 'second paragraph here', 'with a line']);
  api.chunks('x'.repeat(95) + ' ' + 'y'.repeat(300), 100).forEach((p) => assert.ok(p.length <= 100));
});

test('Telegram: only words from a person in a private chat count', () => {
  const r = api.tgRead([
    { update_id: 7, message: { message_id: 1, chat: { id: 5, type: 'private' }, from: { id: 5, first_name: 'Sam', last_name: 'Lee' }, text: ' find a plumber ' } },
    { update_id: 8, message: { message_id: 2, chat: { id: -9, type: 'group' }, from: { id: 6, first_name: 'Other' }, text: 'hello' } },
    { update_id: 9, message: { message_id: 3, chat: { id: 5, type: 'private' }, from: { id: 5, first_name: 'Sam' }, photo: [{}], reply_to_message: { message_id: 44 } } },
    { update_id: 10, message: { message_id: 4, chat: { id: 8, type: 'private' }, from: { id: 8, is_bot: true, first_name: 'Bot' }, text: 'spam' } },
    { update_id: 11, edited_message: { message_id: 1 } },
  ]);
  assert.strictEqual(r.next, 12);
  assert.deepStrictEqual(r.messages, [
    { chat: 5, from: 'Sam Lee', text: 'find a plumber', mid: 1, replyTo: null, other: false },
    { chat: 5, from: 'Sam', text: '', mid: 3, replyTo: 44, other: true },
  ]);
  assert.deepStrictEqual(api.tgRead([]), { next: 0, messages: [] });
});

test('Telegram: an answer goes to the chat, a long one in pieces, as a reply to his message', async () => {
  const f = fakeFetch([{ status: 200, body: { ok: true, result: { message_id: 10 } } }, { status: 200, body: { ok: true, result: { message_id: 11 } } }]);
  const ids = await api.tgSend('123456:TOKEN', 5, 'a'.repeat(4000) + ' ' + 'b'.repeat(500), 3, { fetch: f });
  assert.deepStrictEqual(ids, [10, 11]);
  assert.match(f.calls[0].url, /^https:\/\/api\.telegram\.org\/bot123456:TOKEN\/sendMessage$/);
  assert.strictEqual(f.calls[0].body.chat_id, 5);
  assert.strictEqual(f.calls[0].body.reply_to_message_id, 3);
  assert.strictEqual(f.calls[1].body.reply_to_message_id, undefined);
  await assert.rejects(api.tgSend('123456:TOKEN', 5, 'hi', null, { fetch: fakeFetch([{ status: 401, body: { ok: false, description: 'Unauthorized' } }]) }), (e) => e.status === 401);
});

test('Discord: only what he wrote after the last message read, oldest first', () => {
  const r = api.dcRead([
    { id: '1000000000000000003', author: { id: '77' }, content: 'second', message_reference: { message_id: '1000000000000000002' } },
    { id: '1000000000000000002', author: { id: '99', bot: true }, content: 'the bot' },
    { id: '1000000000000000001', author: { id: '77' }, content: 'old' },
    { id: '999999999999999999', author: { id: '77' }, content: 'older, a shorter id' },
    { id: '1000000000000000004', author: { id: '55' }, content: 'someone else' },
    { id: '1000000000000000005', author: { id: '77' }, content: '' },
  ], '77', '1000000000000000001');
  assert.strictEqual(r.last, '1000000000000000005');
  assert.deepStrictEqual(r.messages, [
    { text: 'second', mid: '1000000000000000003', replyTo: '1000000000000000002', other: false },
    { text: '', mid: '1000000000000000005', replyTo: null, other: true },
  ]);
  assert.deepStrictEqual(api.dcRead([], '77', '5'), { last: '5', messages: [] });
});

test('Discord: the direct-message channel is opened and written to with the bot token', async () => {
  const f = fakeFetch([{ status: 200, body: { id: 'chan1' } }, { status: 200, body: { id: 'm1' } }]);
  assert.strictEqual(await api.dcDm('TOKEN', '80351110224678912', { fetch: f }), 'chan1');
  assert.deepStrictEqual(await api.dcSend('TOKEN', 'chan1', 'hello @everyone', null, { fetch: f }), ['m1']);
  assert.strictEqual(f.calls[0].headers.Authorization, 'Bot TOKEN');
  assert.deepStrictEqual(f.calls[0].body, { recipient_id: '80351110224678912' });
  assert.match(f.calls[1].url, /\/channels\/chan1\/messages$/);
  assert.deepStrictEqual(f.calls[1].body.allowed_mentions, { parse: [] });
  await assert.rejects(api.dcSend('TOKEN', 'chan1', 'hi', null, { fetch: fakeFetch([{ status: 403, body: { code: 50007, message: 'Cannot send messages to this user' } }]) }), (e) => e.code === 50007);
});

test('Slack: only what he wrote after the last message read, with links and codes as he typed them', () => {
  const r = api.slRead([
    { type: 'message', user: 'U012AB3CD', ts: '1800000003.000200', text: 'in a thread', thread_ts: '1800000001.000100' },
    { type: 'message', user: 'U012AB3CD', ts: '1800000002.000100', text: 'see <https://example.com/a|the site> &amp; tell me if 2 &lt; 3' },
    { type: 'message', bot_id: 'B1', user: 'U0BOT', ts: '1800000001.000100', text: 'the bot' },
    { type: 'message', user: 'U012AB3CD', ts: '1800000000.000100', text: 'old' },
    { type: 'message', user: 'U0OTHER', ts: '1800000004.000100', text: 'someone else' },
    { type: 'message', user: 'U012AB3CD', ts: '1800000005.000100', text: '', subtype: 'file_share' },
    { type: 'message', user: 'U012AB3CD', ts: '1800000006.000100', text: 'joined', subtype: 'channel_join' },
  ], 'U012AB3CD', '1800000000.000100');
  assert.strictEqual(r.last, '1800000006.000100');
  assert.deepStrictEqual(r.messages, [
    { text: 'see https://example.com/a & tell me if 2 < 3', mid: '1800000002.000100', replyTo: null, other: false },
    { text: 'in a thread', mid: '1800000003.000200', replyTo: '1800000001.000100', other: false },
    { text: '', mid: '1800000005.000100', replyTo: null, other: true },
  ]);
  assert.deepStrictEqual(api.slRead(undefined, 'U012AB3CD', '5'), { last: '5', messages: [] });
});

test('Slack: the direct message is opened and written to with the bot token, as plain text', async () => {
  const f = fakeFetchForm([{ status: 200, body: { ok: true, channel: { id: 'D1' } } }, { status: 200, body: { ok: true, ts: '1800000009.000100' } }]);
  assert.strictEqual(await api.slDm('xoxb-TOKEN', 'U012AB3CD', { fetch: f }), 'D1');
  assert.deepStrictEqual(await api.slSend('xoxb-TOKEN', 'D1', 'if a < b & c', null, { fetch: f }), ['1800000009.000100']);
  assert.strictEqual(f.calls[0].url, 'https://slack.com/api/conversations.open');
  assert.strictEqual(f.calls[0].headers.Authorization, 'Bearer xoxb-TOKEN');
  assert.strictEqual(f.calls[0].form.get('users'), 'U012AB3CD');
  assert.strictEqual(f.calls[1].form.get('text'), 'if a &lt; b &amp; c');
  assert.strictEqual(f.calls[1].form.get('mrkdwn'), 'false');
  // Slack answers 200 with ok:false: a dead token reads as one, a missing permission keeps its name
  await assert.rejects(api.slMe('xoxb-TOKEN', { fetch: fakeFetchForm([{ status: 200, body: { ok: false, error: 'invalid_auth' } }]) }), (e) => e.status === 401);
  await assert.rejects(api.slDm('xoxb-TOKEN', 'U012AB3CD', { fetch: fakeFetchForm([{ status: 200, body: { ok: false, error: 'missing_scope' } }]) }), (e) => e.code === 'missing_scope' && e.status !== 401);
  await assert.rejects(api.slMe('xoxb-TOKEN', { fetch: fakeFetchForm([{ status: 429, body: { ok: false, error: 'ratelimited' }, retryAfter: '7' }]) }), (e) => e.status === 429 && e.retryAfter === '7');
});

test('Slack: the setup text asks only for what a bot he messages needs', () => {
  const m = JSON.parse(api.SLACK_MANIFEST);
  assert.deepStrictEqual(m.oauth_config.scopes.bot.slice().sort(), ['chat:write', 'im:history', 'im:write']);
  assert.strictEqual(m.features.app_home.messages_tab_enabled, true);
  assert.strictEqual(m.features.app_home.messages_tab_read_only_enabled, false);
  const made = 'EXAMPLE-not-a-real-token-0000'; // put together here so no line looks like a real token
  assert.ok(api.SL_TOKEN.test('xoxb-' + made) && !api.SL_TOKEN.test('xoxp-' + made));
  assert.ok(api.SL_ID.test('U012AB3CD') && !api.SL_ID.test('u012ab3cd') && !api.SL_ID.test('C012AB3CD'));
});

// what supabase/functions/whatsapp does to a message as it arrives, with the same WebCrypto calls
async function waSeal(pubkey, obj) {
  const subtle = require('crypto').webcrypto.subtle, enc = new TextEncoder();
  const theirs = await subtle.importKey('raw', Buffer.from(pubkey, 'base64'), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const mine = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const shared = await subtle.deriveBits({ name: 'ECDH', public: theirs }, mine.privateKey, 256);
  const hk = await subtle.importKey('raw', shared, 'HKDF', false, ['deriveKey']);
  const aes = await subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: enc.encode('romulus-wa-v1'), info: enc.encode('wa') }, hk, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
  const iv = require('crypto').randomBytes(12);
  const ct = Buffer.from(await subtle.encrypt({ name: 'AES-GCM', iv }, aes, enc.encode(JSON.stringify(obj))));
  return { epk: Buffer.from(await subtle.exportKey('raw', mine.publicKey)).toString('base64'), iv: iv.toString('base64'), ct: ct.toString('base64') };
}

test('WhatsApp: a message sealed on the server opens only with this computer’s key', async () => {
  const mine = api.waKeys(), other = api.waKeys();
  assert.match(mine.pub, /^[A-Za-z0-9+/=]{80,100}$/, 'what wa_register accepts as a public key');
  const msg = { from: '15551234567', id: 'wamid.A1', text: 'find a plumber', ctx: null, at: 1800000000 };
  const env = await waSeal(mine.pub, msg);
  assert.deepStrictEqual(Object.keys(env).sort(), ['ct', 'epk', 'iv']);
  assert.ok(!JSON.stringify(env).includes('plumber'));
  assert.deepStrictEqual(api.waOpen(mine.key, env), msg);
  assert.throws(() => api.waOpen(other.key, env));
  assert.throws(() => api.waOpen(mine.key, Object.assign({}, env, { ct: Buffer.from('tampered with, and long enough').toString('base64') })));
  // the function file seals with the same salt and curve this opens with
  const fn = require('fs').readFileSync(require('path').join(__dirname, '../supabase/functions/whatsapp/index.ts'), 'utf8');
  assert.ok(fn.includes('"' + api.WA_SALT + '"') && fn.includes('"P-256"') && fn.includes('enc.encode("wa")'));
});

test('WhatsApp: the server is given hashes, never the tokens; a new address has a new secret', () => {
  const a = api.waHookNew(), b = api.waHookNew();
  assert.match(a.hook, /^[A-Za-z0-9_-]{20,64}$/, 'what wa_register accepts as a hook id');
  assert.notStrictEqual(a.hook, b.hook); assert.notStrictEqual(a.hookSecret, b.hookSecret);
  const t = api.waTokens(a.hookSecret);
  assert.notStrictEqual(t.verify, t.take);
  assert.match(t.verifyHash, /^[0-9a-f]{64}$/); assert.match(t.takeHash, /^[0-9a-f]{64}$/);
  assert.strictEqual(t.takeHash, require('crypto').createHash('sha256').update(t.take).digest('hex'));
  assert.deepStrictEqual(api.waTokens(a.hookSecret), t);
  assert.notStrictEqual(api.waTokens(b.hookSecret).take, t.take);
  assert.ok(store.SECRET_KEYS.has('hookSecret') && store.SECRET_KEYS.has('key'), 'the secret and the private key are kept encrypted');
});

test('WhatsApp: only his own number counts, and a message Meta sends twice is taken once', () => {
  const rows = [
    { from: '15551234567', id: 'wamid.A1', text: ' find a plumber ', ctx: null },
    { from: '15559999999', id: 'wamid.B1', text: 'a stranger', ctx: null },
    { from: '15551234567', id: 'wamid.A1', text: 'find a plumber', ctx: null },
    { from: '15551234567', id: 'wamid.A2', text: '', ctx: 'wamid.BOT' },
    { from: '15551234567', id: 'wamid.OLD', text: 'seen before', ctx: null },
    null,
  ];
  const r = api.waRead(rows, '+1 (555) 123-4567', ['wamid.OLD']);
  assert.deepStrictEqual(r.messages, [
    { text: 'find a plumber', mid: 'wamid.A1', replyTo: null, other: false },
    { text: '', mid: 'wamid.A2', replyTo: 'wamid.BOT', other: true },
  ]);
  assert.deepStrictEqual(r.seen, ['wamid.OLD', 'wamid.A1', 'wamid.A2']);
  assert.ok(api.waRead(rows, '15551234567', Array.from({ length: 80 }, (_x, i) => 'w' + i)).seen.length <= 50);
});

test('WhatsApp: an answer goes to his number through Meta; a closed 24-hour window is told apart', async () => {
  const f = fakeFetch([{ status: 200, body: { messages: [{ id: 'wamid.OUT1' }] } }]);
  assert.deepStrictEqual(await api.waSend('TOKEN', '106540352242922', '+1 555 123 4567', 'Booked.', 'wamid.A1', { fetch: f }), ['wamid.OUT1']);
  assert.match(f.calls[0].url, /^https:\/\/graph\.facebook\.com\/v\d+\.\d\/106540352242922\/messages$/);
  assert.strictEqual(f.calls[0].headers.Authorization, 'Bearer TOKEN');
  assert.deepStrictEqual(f.calls[0].body, { messaging_product: 'whatsapp', recipient_type: 'individual', to: '15551234567', type: 'text', text: { body: 'Booked.', preview_url: false }, context: { message_id: 'wamid.A1' } });
  await assert.rejects(api.waSend('TOKEN', '1065403522', '15551234567', 'hi', null, { fetch: fakeFetch([{ status: 400, body: { error: { code: 131047, message: 'Re-engagement message' } } }]) }), (e) => e.closed === true);
  await assert.rejects(api.waSend('TOKEN', '1065403522', '15551234567', 'hi', null, { fetch: fakeFetch([{ status: 401, body: { error: { code: 190, message: 'expired' } } }]) }), (e) => e.status === 401 && !e.closed);
});

test('WhatsApp: the database part is in the migration and in setup.sql alike', () => {
  const read = (f) => require('fs').readFileSync(require('path').join(__dirname, '../supabase', f), 'utf8').replace(/\r\n/g, '\n');
  const mig = read('migrations/20261201_whatsapp.sql'), body = mig.slice(mig.indexOf('create table if not exists public.wa_hooks'));
  assert.ok(read('setup.sql').includes(body.trim()));
  assert.ok(/grant execute on function public\.wa_hook\(text\), public\.wa_put\(text, jsonb\) to service_role;/.test(mig), 'only the function may put a message in');
});

// a message's attributedBody the way newer versions of macOS store it, around the given words
function imBody(words, lenBytes) {
  const head = Buffer.from('040b73747265616d747970656481e803840140848484124e5341747472696275746564537472696e67008484084e534f626a656374008592848484084e53537472696e67019484012b', 'hex');
  return Buffer.concat([head, Buffer.from(lenBytes), Buffer.from(words), Buffer.from('8684026949', 'hex')]).toString('hex').toUpperCase();
}

test('iMessage: the address is a number with its country code or an email, and numbers match on their last ten digits', () => {
  assert.strictEqual(api.imAddress(' +1 (555) 123-4567 '), '+15551234567');
  assert.strictEqual(api.imAddress('Sam@Example.com'), 'sam@example.com');
  assert.strictEqual(api.imAddress('12345'), '');
  assert.strictEqual(api.imAddress('call me maybe 5551234567'), '');
  assert.strictEqual(api.imAddress(''), '');
  assert.ok(api.imSame('+15551234567', '5551234567') && api.imSame('+15551234567', '+1 555 123 4567'));
  assert.ok(!api.imSame('+15551234567', '+15551234568') && !api.imSame('sam@example.com', 'pat@example.com') && !api.imSame('sam@example.com', '+15551234567'));
  assert.ok(api.imSame('Sam@Example.com', 'sam@example.com'));
  // the same last ten digits under another country's code is someone else; a number typed the way it is dialled at home is still him
  assert.ok(!api.imSame('+17555123456', '+447555123456') && !api.imSame('+4925551234567', '+15551234567'));
  assert.ok(api.imSame('07555 123456', '+447555123456') && api.imSame('+8613812345678', '138 1234 5678') && !api.imSame('+15551234567', '1234567'));
});

test('iMessage: the words are found in attributedBody when the text column is empty', () => {
  assert.strictEqual(api.imBodyText(imBody('find a plumber', [14])), 'find a plumber');
  const long = 'word '.repeat(60).trim(); // over 127 bytes: the length takes two more bytes
  assert.strictEqual(api.imBodyText(imBody(long, [0x81, long.length & 255, long.length >> 8])), long);
  assert.strictEqual(api.imBodyText(imBody('café, naïve', [Buffer.byteLength('café, naïve')])), 'café, naïve');
  assert.strictEqual(api.imBodyText(''), '');
  assert.strictEqual(api.imBodyText(Buffer.from('no string in here').toString('hex')), '');
  assert.strictEqual(api.imBodyText(imBody('cut', [200])), '', 'a length past the end');
});

test('iMessage: only his address counts, and this Mac’s own answers coming back are skipped once each', () => {
  const rows = [
    { id: 11, handle: '+15551234567', text: 'find a plumber', body: '' },
    { id: 12, handle: '+15559999999', text: 'a stranger', body: '' },
    { id: 13, handle: '5551234567', text: null, body: imBody('from the body', [13]) },
    { id: 14, handle: '+15551234567', text: 'On it. I’ll  answer here.', body: '' },
    { id: 15, handle: '+15551234567', text: 'On it. I’ll answer here.', body: '' },
    { id: 16, handle: '+15551234567', text: '￼', body: '' },
    { id: 9, handle: '+15551234567', text: 'older than where it starts', body: '' },
  ];
  const r = api.imRead(rows, '+15551234567', 10, ['On it. I’ll answer here.']);
  assert.deepStrictEqual(r.messages, [
    { text: 'find a plumber', mid: '11', replyTo: null, other: false },
    { text: 'from the body', mid: '13', replyTo: null, other: false },
    { text: 'On it. I’ll answer here.', mid: '15', replyTo: null, other: false }, // he typed the same words himself: the second one is his
    { text: '', mid: '16', replyTo: null, other: true }, // a photo
  ]);
  assert.strictEqual(r.last, 16);
  assert.deepStrictEqual(r.sent, []);
  assert.deepStrictEqual(api.imRead([], '+15551234567', 10, ['x']), { last: 10, messages: [], sent: ['x'] });
});

test('iMessage: nothing he or anyone wrote goes into the query or the script', async () => {
  assert.match(api.imSql(42), /m\.ROWID > 42 and m\.is_from_me = 0 and m\.associated_message_type = 0/);
  assert.match(api.imSql('42; drop table message'), /m\.ROWID > 0 and/);
  assert.match(api.imSql(undefined), /m\.ROWID > 0 and/);
  assert.match(api.imSql(1), /and m\.service = 'iMessage' /, 'a forwarded text message is not read as his');
  const args = api.imSendArgs('+15551234567', 'he said "hi" & left\n`rm -rf`');
  assert.deepStrictEqual(args.slice(-2), ['+15551234567', 'he said "hi" & left\n`rm -rf`']);
  assert.ok(!args.slice(0, -2).join(' ').includes('hi'), 'the script itself is the same for every message');
  // read and sent through the programs that come with macOS, the words as arguments
  const calls = [];
  const execFile = (file, a, _o, cb) => { calls.push([file, a]); cb(null, file.includes('sqlite3') ? JSON.stringify([{ id: 7, handle: '+15551234567', text: 'hello', body: '' }]) : '', ''); };
  const got = await api.imMessages('+15551234567', 5, [], { execFile, home: '/Users/sam' });
  assert.deepStrictEqual(got.messages.map((m) => m.text), ['hello']);
  assert.strictEqual(calls[0][0], '/usr/bin/sqlite3');
  assert.deepStrictEqual(calls[0][1].slice(0, 2), ['-readonly', '-json']);
  assert.match(calls[0][1][2].replace(/\\/g, '/'), /\/Users\/sam\/Library\/Messages\/chat\.db$/);
  const sent = [];
  let known; // what was on the list while the message was going out
  await api.imSend('+15551234567', 'Booked  for\nTuesday.', sent, { execFile: (...a) => { known = sent.slice(); return execFile(...a); } });
  assert.deepStrictEqual([known, sent], [['Booked for Tuesday.'], ['Booked for Tuesday.']]);
  await assert.rejects(api.imSend('+15551234567', 'Not sent', sent, { execFile: (_f, _a, _o, cb) => cb(new Error('exit 1'), '', 'no') }));
  assert.deepStrictEqual(sent, ['Booked for Tuesday.']);
  assert.strictEqual(calls[1][0], '/usr/bin/osascript');
  // no Full Disk Access reads as that, so Settings can say what to switch on
  const denied = (_f, _a, _o, cb) => cb(new Error('exit 1'), '', 'Error: unable to open database "chat.db": authorization denied');
  await assert.rejects(api.imNewest({ execFile: denied }), (e) => e.denied === true);
});

test('an answer is sent as plain text: lines and links stay, the marks go', () => {
  assert.strictEqual(page.chatAppsPlain('## Options\n\n* **Tuesday** 3pm\n* `Thursday` 10am\n\nSee [the site](https://example.com/a).'),
    'Options\n\n- Tuesday 3pm\n- Thursday 10am\n\nSee the site (https://example.com/a).');
  assert.strictEqual(page.chatAppsPlain('[https://example.com](https://example.com)'), 'https://example.com');
  assert.ok(page.chatAppsPlain('word '.repeat(3000)).length <= 6000);
  assert.strictEqual(page.chatAppsAnswer(agentTask({ title: '#legion Book the dentist' }), true), 'Book the dentist\n\nTuesday 3pm or Thursday 10am?');
  assert.strictEqual(page.chatAppsAnswer(agentTask(), false), 'Tuesday 3pm or Thursday 10am?');
});

test('a message answers the task it replies to, or the one from that app waiting on him', () => {
  const tasks = [agentTask(), agentTask({ id: 't2', status: 'working', history: [] }), agentTask({ id: 't3', chat: { app: 'discord' } }),
    agentTask({ id: 't4', history: [{ who: 'claude', text: 'x', at: NOW - 10 }] }), agentTask({ id: 't5', done: true }), { id: 't6', ws: 'personal', title: 'Milk' }];
  const tg = (o) => Object.assign({ app: 'telegram', text: 'Tuesday', replyTo: null }, o);
  const sent = Object.fromEntries(tasks.map((t) => [t.id, page.chatAppsKeyOf(t)])); // every question has reached the chat
  assert.strictEqual(page.chatAppsTarget(tasks, tg({ replyTo: 900 }), { sent, msgs: { 900: 't2' } }).id, 't2', 'a reply to that message');
  assert.strictEqual(page.chatAppsTarget(tasks, tg({ replyTo: 901 }), { sent, msgs: { 901: 't5' } }), null, 'that task is ticked off: not an answer to another one');
  assert.strictEqual(page.chatAppsRepliedTo(tasks, tg({ replyTo: 901 }), { msgs: { 901: 't5' } }).id, 't5');
  assert.strictEqual(page.chatAppsTarget(tasks, tg(), { sent: Object.assign({}, sent, { t4: 'needs-you|an older question' }), msgs: {} }).id, 't1', 'a question that has not reached the chat yet is not what he answers');
  assert.strictEqual(page.chatAppsTarget(tasks, tg(), { sent, msgs: {} }).id, 't4');
  assert.strictEqual(page.chatAppsTarget(tasks, tg({ app: 'discord' }), { sent, msgs: {} }).id, 't3');
  assert.strictEqual(page.chatAppsTarget([tasks[1], tasks[4], tasks[5]], tg(), { sent, msgs: {} }), null, 'nothing waiting: said the way it would be on Home');
  assert.strictEqual(page.chatAppsTarget([agentTask({ parked: true }), agentTask({ id: 'x', chat: undefined })], tg(), null), null);
});

test('only a fresh answer to a task asked in a linked chat is sent, and only once', () => {
  const linked = { telegram: true, discord: false };
  const due = (t, sent) => page.chatAppsDue([t], sent || {}, linked, NOW);
  assert.deepStrictEqual(due(agentTask()).map((d) => [d.t.id, d.app, d.key]), [['t1', 'telegram', 'needs-you|Tuesday 3pm or Thursday 10am?']]);
  assert.strictEqual(due(agentTask({ status: 'done', note: 'Booked.' })).length, 1);
  assert.strictEqual(due(agentTask(), { t1: page.chatAppsKeyOf(agentTask()) }).length, 0, 'already sent');
  assert.strictEqual(due(agentTask(), { t1: 'needs-you|an older question' }).length, 1, 'a new answer');
  assert.strictEqual(due(agentTask({ chat: undefined })).length, 0, 'not asked in a chat');
  assert.strictEqual(due(agentTask({ chat: { app: 'discord' } })).length, 0, 'that app is not linked here');
  assert.strictEqual(due(agentTask({ status: 'queued' })).length, 0);
  assert.strictEqual(due(agentTask({ status: 'working' })).length, 0);
  assert.strictEqual(due(agentTask({ note: '' })).length, 0);
  assert.strictEqual(due(agentTask({ parked: true })).length, 0);
  assert.strictEqual(due(agentTask({ ws: 'personal' })).length, 0);
  assert.strictEqual(due(agentTask({ history: [{ who: 'claude', text: 'x', at: NOW - page.CHAT_APPS_FRESH - 1 }], created: 0 })).length, 0, 'an old answer');
});

test('what is remembered stays small and drops tasks that are gone', () => {
  const msgs = {}; for (let i = 0; i < 260; i++) msgs[String(1000 + i)] = i % 2 ? 't1' : 'gone';
  const out = page.chatAppsTrim({ sent: { t1: 'a', gone: 'b' }, msgs: { telegram: msgs }, last: { telegram: 't1' } }, [{ id: 't1' }]);
  assert.deepStrictEqual(out.sent, { t1: 'a' });
  assert.strictEqual(Object.keys(out.msgs.telegram).length, 100);
  assert.ok(Object.values(out.msgs.telegram).every((id) => id === 't1'));
  assert.deepStrictEqual(out.last, { telegram: 't1' });
  assert.deepStrictEqual(page.chatAppsTrim(null, []), { sent: {}, msgs: {}, last: {} });
});

test('WhatsApp: with the app secret saved, only a message Meta signed is taken as his', () => {
  const crypto = require('crypto'), secret = 'a'.repeat(32);
  const raw = JSON.stringify({ entry: [{ changes: [{ field: 'messages', value: { messages: [{ id: 'wamid.S1', from: '15551234567', type: 'text', text: { body: 'find a plumber' } }] } }] }] });
  const sig = 'sha256=' + crypto.createHmac('sha256', secret).update(raw).digest('hex');
  const m = { from: '15551234567', id: 'wamid.S1', text: 'find a plumber', ctx: null, sig, raw };
  assert.strictEqual(api.waSigned(secret, m), true);
  assert.strictEqual(api.waSigned('b'.repeat(32), m), false);
  assert.strictEqual(api.waSigned(secret, Object.assign({}, m, { text: 'buy 10 gift cards' })), false, 'a real signature can\'t vouch for other words');
  assert.strictEqual(api.waSigned(secret, { from: '15551234567', id: 'wamid.F', text: 'forged', ctx: null }), false);
  const forged = { from: '15551234567', id: 'wamid.F', text: 'forged', ctx: null };
  assert.deepStrictEqual(api.waRead([forged, m], '15551234567', [], secret).messages.map((x) => x.mid), ['wamid.S1']);
  assert.deepStrictEqual(api.waRead([forged, m], '15551234567', [], '').messages.map((x) => x.mid), ['wamid.F', 'wamid.S1']); // no secret saved: as before
});

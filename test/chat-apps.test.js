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
  assert.strictEqual(page.chatAppsTarget(tasks, tg({ replyTo: 900 }), { msgs: { 900: 't2' } }).id, 't2', 'a reply to that message');
  assert.strictEqual(page.chatAppsTarget(tasks, tg({ replyTo: 901 }), { msgs: { 901: 't5' } }).id, 't4', 'that task is ticked off: the newest one waiting');
  assert.strictEqual(page.chatAppsTarget(tasks, tg(), { msgs: {} }).id, 't4');
  assert.strictEqual(page.chatAppsTarget(tasks, tg({ app: 'discord' }), { msgs: {} }).id, 't3');
  assert.strictEqual(page.chatAppsTarget([tasks[1], tasks[4], tasks[5]], tg(), { msgs: {} }), null, 'nothing waiting: said the way it would be on Home');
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

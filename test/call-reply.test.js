const test = require('node:test');
const assert = require('node:assert');
const cr = require('../agent/call-reply');
const page = require('../renderer/js/agent-email.js');

const b64 = (s) => Buffer.from(s, 'utf8').toString('base64url');
const msg = (id, from, subject, text, at, labels) => ({ id, internalDate: String(at), labelIds: labels || ['INBOX'],
  payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: from }, { name: 'Subject', value: subject }], body: { data: b64(text) } } });
const SENT = 1700000000000;
const W = { acct: 'a1', threadId: 'th1', sentId: 'm0', at: SENT, subject: 'Call Example Dental to move my cleaning', seen: [] };
const MINE = msg('m0', 'Sam <sam@example.com>', W.subject, 'Please call them.', SENT, ['SENT']);

test('isHandoff: only an email to Gemini', () => {
  assert.ok(cr.isHandoff({ to: ['Gemini@Google.com'] }));
  assert.ok(!cr.isHandoff({ to: ['office@example.com'] }));
  assert.ok(!cr.isHandoff(null));
});

test('pick: Gemini\'s answer in the same conversation, without his own email quoted under it', () => {
  const answer = msg('m1', 'Gemini <gemini@google.com>', 'Re: ' + W.subject,
    'I called Example Dental. Your cleaning is now Friday at 2 pm.\n\nOn Tue, Nov 14, 2023 at 9:00 AM Sam <sam@example.com> wrote:\n> Please call them.', SENT + 600000);
  const r = cr.pick({ thread: [MINE, answer], w: W, me: 'sam@example.com' });
  assert.deepStrictEqual(r, [{ id: 'm1', at: SENT + 600000, text: 'I called Example Dental. Your cleaning is now Friday at 2 pm.' }]);
  // one already on the task isn't brought back
  assert.deepStrictEqual(cr.pick({ thread: [MINE, answer], w: Object.assign({}, W, { seen: ['m1'] }), me: 'sam@example.com' }), []);
});

test('pick: an answer in a new conversation counts when it is about the same call, or it is the only call waiting', () => {
  const same = msg('m2', 'Gemini <gemini-noreply@google.com>', 'Done: call example dental to move my cleaning', 'They moved it to Friday.', SENT + 5000);
  const other = msg('m3', 'Gemini <gemini@google.com>', 'Your weekly summary', 'Here is your week.', SENT + 5000);
  const old = msg('m4', 'Gemini <gemini@google.com>', 'Re: ' + W.subject, 'From last month.', SENT - 86400000);
  const notGemini = msg('m5', 'Gemini Deals <gemini@shop.example>', 'Re: ' + W.subject, 'Buy now.', SENT + 5000);
  assert.deepStrictEqual(cr.pick({ found: [same, other, old, notGemini], w: W }).map((m) => m.id), ['m2']);
  assert.deepStrictEqual(cr.pick({ found: [other, old, notGemini], w: W, only: true }).map((m) => m.id), ['m3']);
});

test('check: reads the conversation first, and searches for other mail from Gemini only when it holds nothing new', async () => {
  const answer = msg('m1', 'Gemini <gemini@google.com>', 'Re: ' + W.subject, 'Nobody picked up. I will try again at 3.', SENT + 60000);
  let asked = [];
  const r = await cr.check(W, { me: 'sam@example.com', gmail: async (sub) => { asked.push(sub); return { messages: [MINE, answer] }; } });
  assert.strictEqual(r.replies[0].text, 'Nobody picked up. I will try again at 3.');
  assert.deepStrictEqual(asked, ['threads/th1?format=full']);

  asked = [];
  const apart = msg('m9', 'Gemini <gemini@google.com>', 'Re: ' + W.subject, 'Booked for Friday.', SENT + 90000);
  const r2 = await cr.check(W, { me: 'sam@example.com', gmail: async (sub) => {
    asked.push(sub);
    if (sub.startsWith('threads/')) return { messages: [MINE] };
    if (sub.startsWith('messages?')) return { messages: [{ id: 'm9' }] };
    return apart;
  } });
  assert.deepStrictEqual(r2.replies.map((m) => m.id), ['m9']);
  assert.ok(/^messages\?maxResults=10&q=/.test(asked[1]) && asked[1].includes(encodeURIComponent('after:' + Math.floor((SENT - 60000) / 1000))));
  assert.strictEqual(asked[2], 'messages/m9?format=full');
});

test('the page: the task waits after Send, takes Gemini\'s words, and gives up after two days', () => {
  assert.ok(page.callIsHandoff(['gemini@google.com']) && !page.callIsHandoff(['a@example.com']));
  const t = { id: 't1', ws: 'agent', status: 'done', callWait: page.callWaitStart({ acct: 'a1', threadId: 'th1', id: 'm0' }, 'Call Example Dental', SENT) };
  assert.deepStrictEqual(t.callWait, { acct: 'a1', threadId: 'th1', sentId: 'm0', at: SENT, subject: 'Call Example Dental', seen: [] });
  assert.deepStrictEqual(page.callWaiting([t, { ws: 'agent', done: true, callWait: t.callWait }, { ws: 'agent' }]), [t]);
  const said = [];
  assert.strictEqual(page.callWaitApply(t, { replies: [] }, SENT + 1000, (x) => said.push(x)), false);
  assert.strictEqual(page.callWaitApply(t, { replies: [{ id: 'm1', at: 1, text: 'Moved to Friday at 2 pm.' }] }, SENT + 2000, (x) => said.push(x)), true);
  assert.deepStrictEqual(said, ['Gemini, after the call:\nMoved to Friday at 2 pm.']);
  assert.strictEqual(t.status, 'needs-you');
  assert.strictEqual(t.note, 'Gemini: Moved to Friday at 2 pm.');
  assert.deepStrictEqual(t.callWait.seen, ['m1']);
  // two days on: it stops looking, and the answer it already has stays as the note
  assert.strictEqual(page.callWaitApply(t, { replies: [] }, SENT + page.CALL_WAIT_MS + 1, () => {}), true);
  assert.ok(!t.callWait && t.note === 'Gemini: Moved to Friday at 2 pm.');
  // nothing ever came back: he is told
  const quiet = { status: 'done', callWait: page.callWaitStart({ acct: 'a1' }, 'x', SENT) };
  page.callWaitApply(quiet, { replies: [] }, SENT + page.CALL_WAIT_MS + 1, () => {});
  assert.ok(!quiet.callWait && quiet.status === 'needs-you' && /hasn’t written back/.test(quiet.note));
  // an account the app may send from but not read
  const blind = { status: 'done', callWait: page.callWaitStart({ acct: 'a1' }, 'x', SENT) };
  assert.strictEqual(page.callWaitApply(blind, { cantRead: true }, SENT + 1000, () => {}), true);
  assert.ok(!blind.callWait && blind.status === 'done' && /allow reading/.test(blind.note));
});

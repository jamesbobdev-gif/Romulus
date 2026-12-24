/* What Gemini said after a phone call it made for him, brought back onto the task.
   A call task ends with an email to gemini@google.com that he sends (agent/skills/calls.md, agent/mail-send.js).
   After that the page asks every couple of minutes (renderer/js/agent-email.js → mail:call-reply in
   main/gmail-dates.js) whether Gemini has written back to the account it went out from: first in the same
   conversation, and if Gemini answered in a new one, in mail from Gemini that arrived after his.
   Reading only: nothing here sends, labels or deletes. What comes back is shown to him as it is; the Agent
   doesn't act on it unless he replies on the task. No Electron here, so it can be tested on its own. */
const { bodyText } = require('./mail-mcp');

const GEMINI = 'gemini@google.com';
const WAIT_MS = 48 * 60 * 60 * 1000; // after two days it stops looking
const TEXT_MAX = 4000;

// the email he is about to send is a call for Gemini to make
const isHandoff = (email) => !!(email && Array.isArray(email.to) && email.to.some((a) => String(a).trim().toLowerCase() === GEMINI));

const header = (m, name) => (((m && m.payload) || {}).headers || []).find((h) => String(h.name).toLowerCase() === name);
const headerOf = (m, name) => { const h = header(m, name); return h ? String(h.value || '') : ''; };
// "Gemini <gemini@google.com>" → 'gemini@google.com'
const addrOf = (from) => { const m = /<([^<>]+)>\s*$/.exec(from); return (m ? m[1] : from).trim().toLowerCase(); };
// mail from Gemini itself: a google.com address with gemini in the address or the name (the sender Google uses may change)
const fromGemini = (m) => { const f = headerOf(m, 'from'), a = addrOf(f); return /@([a-z0-9-]+\.)*google\.com$/.test(a) && /gemini/i.test(f); };
const plainSubject = (s) => String(s || '').replace(/^\s*((re|fwd?)\s*:\s*)+/i, '').replace(/\s+/g, ' ').trim().toLowerCase();

// the answer without his own email quoted under it
function ownWords(text) {
  const lines = String(text || '').split('\n');
  const cut = lines.findIndex((l) => /^\s*On .{5,120} wrote:\s*$/.test(l) || /^-{2,}\s*(Original|Forwarded) message\s*-{2,}/i.test(l));
  return (cut >= 0 ? lines.slice(0, cut) : lines).filter((l) => !/^\s*>/.test(l)).join('\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, TEXT_MAX);
}

/* thread: the messages of the conversation his email started; found: other mail from Gemini.
   w: what the task kept when he sent it {sentId, at, subject, seen}; me: his address; only: no other call is waiting.
   → [{id, at, text}] oldest first, each message once */
function pick({ thread = [], found = [], w, me, only }) {
  const seen = new Set((w.seen || []).concat(w.sentId || []));
  const mine = (m) => (m.labelIds || []).includes('SENT') || (!!me && addrOf(headerOf(m, 'from')) === String(me).toLowerCase());
  const after = (m) => Number(m.internalDate || 0) >= Number(w.at || 0) - 60000;
  const subj = plainSubject(w.subject);
  const out = [];
  const take = (m) => {
    if (!m || !m.id || seen.has(m.id) || mine(m) || !after(m)) return;
    const text = ownWords(bodyText(m));
    seen.add(m.id);
    if (text) out.push({ id: m.id, at: Number(m.internalDate || 0), text });
  };
  thread.forEach(take);
  // a new conversation counts when it is about the same thing, or this is the only call he is waiting on
  found.filter((m) => fromGemini(m) && (only || (subj && plainSubject(headerOf(m, 'subject')).includes(subj)))).forEach(take);
  return out.sort((a, b) => a.at - b.at);
}

// gmail(sub) → one read-only Gmail API call on the account his email went out from. → {replies: [{id, at, text}]}
async function check(w, { gmail, me, only }) {
  let thread = [];
  if (w.threadId) {
    const t = await gmail('threads/' + encodeURIComponent(w.threadId) + '?format=full').catch((e) => { if (/not found|404/i.test(e.message)) return null; throw e; });
    thread = (t && t.messages) || [];
  }
  let found = [];
  if (!pick({ thread, w, me, only }).length) {
    const q = 'from:google.com gemini after:' + Math.floor((Number(w.at || Date.now()) - 60000) / 1000) + ' -in:sent -in:drafts -in:chats';
    const list = await gmail('messages?maxResults=10&q=' + encodeURIComponent(q));
    const ids = ((list && list.messages) || []).map((m) => m.id).filter((id) => !(w.seen || []).includes(id) && !thread.some((m) => m.id === id));
    found = await Promise.all(ids.map((id) => gmail('messages/' + id + '?format=full').catch(() => null)));
  }
  return { replies: pick({ thread, found: found.filter(Boolean), w, me, only }) };
}

module.exports = { GEMINI, WAIT_MS, isHandoff, fromGemini, ownWords, pick, check };

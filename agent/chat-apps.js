/* Message Romulus from Telegram or Discord: the calls to each service's bot API and what comes back, with no
   Electron in it (main/chat-apps.js keeps the tokens and does the polling; renderer/js/chat-apps.js turns a
   message into a task and sends the answer).
   - Telegram: a bot he makes with @BotFather. getUpdates is long-polled; only a private chat counts, and only
     the one chat that sent the pairing code is ever listened or written to.
   - Discord: a bot he makes on Discord's developer page. Its direct-message channel with his user id is read
     over plain HTTPS every few seconds (no gateway connection, so no extra library).
   Both run from this computer straight to the service: the Romulus server is not involved. */
'use strict';

const TG_MAX = 4096;   // Telegram's longest message
const DC_MAX = 2000;   // Discord's
const TG_TOKEN = /^\d{5,}:[A-Za-z0-9_-]{30,}$/;
const DC_ID = /^\d{15,22}$/;

// a 6-digit code he sends to the bot so only his chat is linked
function pairCode(rand) {
  const n = rand ? rand() : require('crypto').randomInt(0, 1000000);
  return String(n).padStart(6, '0');
}

// an answer cut into pieces a service will take, at a paragraph, line or word where one is near
function chunks(text, max) {
  const out = []; let s = String(text == null ? '' : text).trim();
  while (s.length > max) {
    let i = s.lastIndexOf('\n\n', max); if (i < max * 0.5) i = s.lastIndexOf('\n', max);
    if (i < max * 0.5) i = s.lastIndexOf(' ', max);
    if (i < max * 0.5) i = max;
    out.push(s.slice(0, i).trim()); s = s.slice(i).trim();
  }
  if (s) out.push(s);
  return out;
}

async function call(fetchFn, url, opts, timeoutMs) {
  const res = await fetchFn(url, Object.assign({ signal: AbortSignal.timeout(timeoutMs || 20000) }, opts));
  let body = null; try { body = await res.json(); } catch (e) {}
  return { ok: res.ok, status: res.status, body };
}

/* ── Telegram ── */
const tgUrl = (token, method) => 'https://api.telegram.org/bot' + token + '/' + method;
async function tgCall(token, method, params, o) {
  const r = await call((o && o.fetch) || fetch, tgUrl(token, method),
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(params || {}) }, o && o.timeout);
  if (!r.ok || !r.body || !r.body.ok) {
    const e = new Error((r.body && r.body.description) || 'Telegram answered ' + r.status); e.status = r.status; throw e;
  }
  return r.body.result;
}
// → {id, username, name}
async function tgMe(token, o) { const m = await tgCall(token, 'getMe', {}, o); return { id: m.id, username: m.username || '', name: m.first_name || '' }; }
// updates → {next, messages:[{chat, from, text, mid, replyTo, other}]}: private chats only; `other` is a photo,
// a file or a sticker (something that is not words)
function tgRead(updates) {
  let next = 0; const messages = [];
  (updates || []).forEach((u) => {
    if (u && typeof u.update_id === 'number' && u.update_id >= next) next = u.update_id + 1;
    const m = u && u.message;
    if (!m || !m.chat || m.chat.type !== 'private' || !m.from || m.from.is_bot) return;
    const text = typeof m.text === 'string' ? m.text.trim() : '';
    messages.push({ chat: m.chat.id, from: [m.from.first_name, m.from.last_name].filter(Boolean).join(' ') || m.from.username || '',
      text, mid: m.message_id, replyTo: (m.reply_to_message && m.reply_to_message.message_id) || null, other: !text });
  });
  return { next, messages };
}
async function tgUpdates(token, offset, waitSec, o) {
  const p = { timeout: waitSec, allowed_updates: ['message'] }; if (offset) p.offset = offset;
  return tgRead(await tgCall(token, 'getUpdates', p, Object.assign({}, o, { timeout: (waitSec + 10) * 1000 })));
}
// → the ids of the messages sent (a long answer goes out as several)
async function tgSend(token, chat, text, replyTo, o) {
  const ids = [];
  for (const part of chunks(text, TG_MAX)) {
    const p = { chat_id: chat, text: part, disable_web_page_preview: true };
    if (replyTo && !ids.length) p.reply_to_message_id = replyTo, p.allow_sending_without_reply = true;
    ids.push((await tgCall(token, 'sendMessage', p, o)).message_id);
  }
  return ids;
}

/* ── Discord ── */
async function dcCall(token, method, path, body, o) {
  const r = await call((o && o.fetch) || fetch, 'https://discord.com/api/v10' + path,
    { method, headers: { Authorization: 'Bot ' + token, 'Content-Type': 'application/json', 'User-Agent': 'DiscordBot (romulus, 1)' },
      body: body ? JSON.stringify(body) : undefined }, o && o.timeout);
  if (!r.ok) {
    const e = new Error((r.body && r.body.message) || 'Discord answered ' + r.status);
    e.status = r.status; e.code = r.body && r.body.code; e.retryAfter = r.body && r.body.retry_after; throw e;
  }
  return r.body;
}
async function dcMe(token, o) { const m = await dcCall(token, 'GET', '/users/@me', null, o); return { id: m.id, username: m.username || '' }; }
// his direct-message channel with the bot → its id
async function dcDm(token, userId, o) { return (await dcCall(token, 'POST', '/users/@me/channels', { recipient_id: String(userId) }, o)).id; }
// newer than `after` (a message id), oldest first, only what he wrote → {last, messages}
function dcRead(list, userId, after) {
  const big = (a, b) => (a.length !== b.length ? a.length - b.length : a < b ? -1 : a > b ? 1 : 0); // ids are numbers too long for a Number
  const rows = (Array.isArray(list) ? list : []).filter((m) => m && typeof m.id === 'string' && (!after || big(m.id, String(after)) > 0)).sort((a, b) => big(a.id, b.id));
  const messages = [];
  rows.forEach((m) => {
    if (!m.author || m.author.bot || String(m.author.id) !== String(userId)) return;
    const text = typeof m.content === 'string' ? m.content.trim() : '';
    messages.push({ text, mid: m.id, replyTo: (m.message_reference && m.message_reference.message_id) || null, other: !text });
  });
  return { last: rows.length ? rows[rows.length - 1].id : (after || null), messages };
}
async function dcMessages(token, channel, userId, after, o) {
  return dcRead(await dcCall(token, 'GET', '/channels/' + channel + '/messages?limit=50' + (after ? '&after=' + after : ''), null, o), userId, after);
}
async function dcSend(token, channel, text, replyTo, o) {
  const ids = [];
  for (const part of chunks(text, DC_MAX)) {
    const p = { content: part, allowed_mentions: { parse: [] }, flags: 4 }; // 4: no link previews
    if (replyTo && !ids.length) p.message_reference = { message_id: String(replyTo), fail_if_not_exists: false };
    ids.push((await dcCall(token, 'POST', '/channels/' + channel + '/messages', p, o)).id);
  }
  return ids;
}
// the page where he adds his bot to a server (a bot can only message someone it shares a server with)
const dcInvite = (botId) => 'https://discord.com/oauth2/authorize?client_id=' + botId + '&scope=bot&permissions=0';

module.exports = { TG_MAX, DC_MAX, TG_TOKEN, DC_ID, pairCode, chunks, tgMe, tgRead, tgUpdates, tgSend, dcMe, dcDm, dcRead, dcMessages, dcSend, dcInvite };

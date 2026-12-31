/* Message Romulus from Telegram, Discord or Slack: the calls to each service's bot API and what comes back, with no
   Electron in it (main/chat-apps.js keeps the tokens and does the polling; renderer/js/chat-apps.js turns a
   message into a task and sends the answer).
   - Telegram: a bot he makes with @BotFather. getUpdates is long-polled; only a private chat counts, and only
     the one chat that sent the pairing code is ever listened or written to.
   - Discord: a bot he makes on Discord's developer page. Its direct-message channel with his user id is read
     over plain HTTPS every few seconds (no gateway connection, so no extra library).
   - Slack: an app he makes in his own workspace from the setup text Settings copies for him (SLACK_MANIFEST).
     Its direct messages with his member id are read the same way.
   Both run from this computer straight to the service: the Romulus server is not involved. */
'use strict';

const TG_MAX = 4096;   // Telegram's longest message
const DC_MAX = 2000;   // Discord's
const TG_TOKEN = /^\d{5,}:[A-Za-z0-9_-]{30,}$/;
const DC_ID = /^\d{15,22}$/;
const SL_MAX = 3500;   // Slack takes far more, but shows long messages cut off
const SL_TOKEN = /^xoxb-[A-Za-z0-9-]{20,}$/;
const SL_ID = /^[UW][A-Z0-9]{6,14}$/;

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
  return { ok: res.ok, status: res.status, body, retryAfter: res.headers && res.headers.get ? res.headers.get('retry-after') : null };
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

/* ── Slack ── */
// what he pastes on api.slack.com/apps → Create New App → From a manifest: a bot he can message, and only that
const SLACK_MANIFEST = JSON.stringify({
  display_information: { name: 'Romulus' },
  features: { app_home: { messages_tab_enabled: true, messages_tab_read_only_enabled: false }, bot_user: { display_name: 'Romulus', always_online: true } },
  oauth_config: { scopes: { bot: ['chat:write', 'im:history', 'im:write'] } },
  settings: { org_deploy_enabled: false, socket_mode_enabled: false, token_rotation_enabled: false },
}, null, 2);
const SL_DEAD = ['invalid_auth', 'not_authed', 'token_revoked', 'token_expired', 'account_inactive'];
async function slCall(token, method, params, o) {
  const r = await call((o && o.fetch) || fetch, 'https://slack.com/api/' + method,
    { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8' },
      body: new URLSearchParams(params || {}).toString() }, o && o.timeout);
  if (!r.ok || !r.body || !r.body.ok) {
    const code = (r.body && r.body.error) || '';
    const e = new Error(code || 'Slack answered ' + r.status);
    e.code = code; e.status = SL_DEAD.indexOf(code) >= 0 ? 401 : r.status === 429 || code === 'ratelimited' ? 429 : r.status; e.retryAfter = r.retryAfter; throw e;
  }
  return r.body;
}
// Slack sends &, < and > as codes and wraps links in <...>, and wants the codes back
const slIn = (s) => String(s || '').replace(/<(?:mailto:)?((?:https?:)?[^|>\s]+)(?:\|[^>]*)?>/g, '$1')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
// not escapeHtml: Slack knows these three codes only, so a &quot; would show as typed
const slOut = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// → {bot, team}
async function slMe(token, o) { const m = await slCall(token, 'auth.test', {}, o); return { bot: m.user || '', team: m.team || '' }; }
// his direct-message channel with the bot → its id
async function slDm(token, userId, o) { return (await slCall(token, 'conversations.open', { users: String(userId) }, o)).channel.id; }
// newer than `after` (a message's ts), oldest first, only what he wrote → {last, messages}
function slRead(list, userId, after) {
  const rows = (Array.isArray(list) ? list : []).filter((m) => m && typeof m.ts === 'string' && (!after || m.ts > String(after))).sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0));
  const messages = [];
  rows.forEach((m) => {
    if (m.bot_id || m.user !== userId || (m.subtype && m.subtype !== 'file_share')) return;
    const text = slIn(m.text).trim();
    messages.push({ text, mid: m.ts, replyTo: m.thread_ts && m.thread_ts !== m.ts ? m.thread_ts : null, other: !text });
  });
  return { last: rows.length ? rows[rows.length - 1].ts : (after || null), messages };
}
async function slMessages(token, channel, userId, after, o) {
  const p = { channel, limit: '50' }; if (after) p.oldest = String(after);
  return slRead((await slCall(token, 'conversations.history', p, o)).messages, userId, after);
}
// (no reply-to: in a direct message that would start a thread he has to open)
async function slSend(token, channel, text, _replyTo, o) {
  const ids = [];
  for (const part of chunks(text, SL_MAX)) ids.push((await slCall(token, 'chat.postMessage', { channel, text: slOut(part), mrkdwn: 'false', unfurl_links: 'false', unfurl_media: 'false' }, o)).ts);
  return ids;
}

/* ── WhatsApp (Meta's Cloud API) ──
   Sending is a call from this computer straight to Meta, like the others. Receiving is not: Meta only delivers
   to a public web address, so his messages arrive at the sync server's `whatsapp` function
   (supabase/functions/whatsapp), which seals each one to this computer's public key before it is stored. The
   page takes the sealed rows (wa_take) and they are opened here with the private key, which never leaves
   config.json. Sealing: an ECDH P-256 key made for that one message, HKDF-SHA256 (salt 'romulus-wa-v1',
   info 'wa') over the shared secret, AES-256-GCM; {epk, iv, ct} in base64, the tag at the end of ct. */
const WA_MAX = 4096;
const WA_SALT = 'romulus-wa-v1';
const WA_GRAPH = 'https://graph.facebook.com/v23.0/';
const waDigits = (s) => String(s || '').replace(/\D/g, '');
// a new key pair for this computer → {pub, key} in base64 (pub: the 65-byte point; key: the private number)
function waKeys() {
  const e = require('crypto').createECDH('prime256v1'); e.generateKeys();
  return { pub: e.getPublicKey('base64'), key: e.getPrivateKey('base64') };
}
// one sealed row from the server → what was sealed (throws when it was sealed to another key)
function waOpen(key, env) {
  const crypto = require('crypto');
  const e = crypto.createECDH('prime256v1'); e.setPrivateKey(Buffer.from(key, 'base64'));
  const shared = e.computeSecret(Buffer.from(String(env.epk), 'base64'));
  const aes = Buffer.from(crypto.hkdfSync('sha256', shared, Buffer.from(WA_SALT), Buffer.from('wa'), 32));
  const ct = Buffer.from(String(env.ct), 'base64');
  const d = crypto.createDecipheriv('aes-256-gcm', aes, Buffer.from(String(env.iv), 'base64'));
  d.setAuthTag(ct.subarray(ct.length - 16));
  return JSON.parse(Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]).toString('utf8'));
}
// From one secret kept here: the token Meta is given to prove the address is his (verify), the one this
// computer shows to take its messages (take), and the hashes of both, which are all the server keeps.
function waTokens(secret) {
  const crypto = require('crypto');
  const mac = (what) => crypto.createHmac('sha256', String(secret)).update(what).digest('hex').slice(0, 40);
  const hash = (s) => crypto.createHash('sha256').update(s).digest('hex');
  const verify = mac('verify'), take = mac('take');
  return { verify, take, verifyHash: hash(verify), takeHash: hash(take) };
}
// the id his address on the server goes by (in the web address Meta calls), and the secret behind the tokens
function waHookNew() { const crypto = require('crypto'); return { hook: crypto.randomBytes(18).toString('base64url'), hookSecret: crypto.randomBytes(32).toString('base64url') }; }
// opened rows → messages, only from his own number, each once. seen: ids already taken (Meta sends some twice)
/* Did Meta send this message? secret: his Meta app's secret, kept on this computer only. Meta signs every delivery
   with it; the server passes the signature and the signed words along inside the seal (m.sig, m.raw). True only
   when the signature is right and the signed words hold this very message, so a signed delivery can't vouch for a
   message that was not in it. */
function waSigned(secret, m) {
  const crypto = require('crypto');
  if (!secret || !m || typeof m.sig !== 'string' || typeof m.raw !== 'string') return false;
  const want = Buffer.from('sha256=' + crypto.createHmac('sha256', String(secret)).update(m.raw, 'utf8').digest('hex')), got = Buffer.from(m.sig);
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return false;
  let body; try { body = JSON.parse(m.raw); } catch (e) { return false; }
  for (const entry of (body && Array.isArray(body.entry) ? body.entry : []))
    for (const change of (entry && Array.isArray(entry.changes) ? entry.changes : []))
      for (const x of (change && change.field === 'messages' && change.value && Array.isArray(change.value.messages) ? change.value.messages : [])) {
        const words = x && x.type === 'text' && x.text && typeof x.text.body === 'string' ? x.text.body.slice(0, 4000) : '';
        if (x && x.id === m.id && x.from === m.from && words === (typeof m.text === 'string' ? m.text : '')) return true;
      }
  return false;
}
// secret: when he has saved his Meta app's secret, only messages Meta signed count (waSigned)
function waRead(rows, number, seen, secret) {
  const mine = waDigits(number), messages = [], ids = (seen || []).slice();
  (rows || []).forEach((m) => {
    if (!m || typeof m.id !== 'string' || waDigits(m.from) !== mine || ids.indexOf(m.id) >= 0) return;
    if (secret && !waSigned(secret, m)) return;
    ids.push(m.id);
    const text = typeof m.text === 'string' ? m.text.trim() : '';
    messages.push({ text, mid: m.id, replyTo: m.ctx || null, other: !text });
  });
  return { messages, seen: ids.slice(-50) };
}
async function waCall(token, method, path, body, o) {
  const r = await call((o && o.fetch) || fetch, WA_GRAPH + path,
    { method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }, o && o.timeout);
  if (!r.ok || !r.body || r.body.error) {
    const err = (r.body && r.body.error) || {};
    const e = new Error(err.message || 'WhatsApp answered ' + r.status);
    e.code = err.code; e.status = err.code === 190 ? 401 : r.status; // 190: the access token is no longer good
    // 131047: more than 24 hours since his last message; 131026/131030: that number can't be written to
    e.closed = err.code === 131047 || (err.error_data && /24 hours|re-engage/i.test(String(err.error_data.details || '')));
    throw e;
  }
  return r.body;
}
// the business number this token writes from → {number, name}
async function waMe(token, phoneId, o) {
  const m = await waCall(token, 'GET', encodeURIComponent(phoneId) + '?fields=display_phone_number,verified_name', null, o);
  return { number: m.display_phone_number || '', name: m.verified_name || '' };
}
async function waSend(token, phoneId, to, text, replyTo, o) {
  const ids = [];
  for (const part of chunks(text, WA_MAX)) {
    const p = { messaging_product: 'whatsapp', recipient_type: 'individual', to: waDigits(to), type: 'text', text: { body: part, preview_url: false } };
    if (replyTo && !ids.length) p.context = { message_id: String(replyTo) };
    const out = await waCall(token, 'POST', encodeURIComponent(phoneId) + '/messages', p, o);
    ids.push((out.messages && out.messages[0] && out.messages[0].id) || '');
  }
  return ids.filter(Boolean);
}

/* ── iMessage (a Mac only) ──
   Apple has no bot API: only a Mac signed in to iMessage can read and send it. So on a Mac, Romulus reads the
   Messages app's own database (~/Library/Messages/chat.db, through the sqlite3 that comes with macOS; it needs
   Full Disk Access) and sends through the Messages app (osascript). Nothing leaves the Mac but the iMessage itself.
   He names one address (the number or email he texts from) and only messages from it count. Texting yourself
   works too: the Mac then sees its own answers come back as messages from that address, so what was just sent
   is remembered and skipped (imRead's `sent`). */
const IM_MAX = 3000;
const IM_SQLITE = '/usr/bin/sqlite3', IM_OSASCRIPT = '/usr/bin/osascript';
// a phone number or an email, as Messages names people: '+15551234567' or 'sam@example.com'; '' when it is neither
function imAddress(s) {
  s = String(s || '').trim();
  if (/^[^@\s<>",;]+@[^@\s<>",;]+\.[a-z]{2,}$/i.test(s)) return s.toLowerCase();
  const d = s.replace(/\D/g, '');
  return /^[+\d\s().-]+$/.test(s) && d.length >= 8 && d.length <= 15 ? '+' + d : '';
}
// the same person? One number may be the end of the other (a database may hold one with or without the country
// code, or with the 0 a country puts in front), from eight digits up: two whole numbers of different countries never match
function imSame(a, b) {
  a = String(a || '').trim().toLowerCase(); b = String(b || '').trim().toLowerCase();
  if (a.indexOf('@') >= 0 || b.indexOf('@') >= 0) return a === b;
  const x = a.replace(/\D/g, '').replace(/^0+/, ''), y = b.replace(/\D/g, '').replace(/^0+/, '');
  return x.length >= 8 && y.length >= 8 && (x.length > y.length ? x.endsWith(y) : y.endsWith(x));
}
/* Newer versions of macOS leave message.text empty and keep the words in attributedBody, an archived
   NSAttributedString. Its first NSString is the text: after the class name come a few marker bytes ending in
   '+', then the length (one byte, or 0x81 and two bytes, or 0x82 and four, low byte first), then UTF-8. */
function imBodyText(hexBody) {
  const b = Buffer.from(String(hexBody || ''), 'hex');
  let i = b.indexOf('NSString'); if (i < 0) return '';
  i = b.indexOf(0x2b, i + 8); if (i < 0 || i - (b.indexOf('NSString') + 8) > 8) return '';
  i++;
  let len = b[i++];
  if (len === 0x81) { len = b.readUInt16LE(i); i += 2; } else if (len === 0x82) { len = b.readUInt32LE(i); i += 4; }
  if (!(len > 0) || i + len > b.length) return '';
  return b.subarray(i, i + len).toString('utf8');
}
const imSquash = (s) => String(s || '').replace(/\s+/g, ' ').trim();
// the rows after `after` (a row id). No word of his goes into the query: only that number.
function imSql(after) {
  return 'select m.ROWID as id, h.id as handle, m.text as text, hex(m.attributedBody) as body from message m ' +
    'join handle h on h.ROWID = m.handle_id where m.ROWID > ' + (Math.floor(Number(after)) || 0) +
    ' and m.is_from_me = 0 and m.associated_message_type = 0 and m.service = \'iMessage\' order by m.ROWID limit 100'; // a text message's sender is whatever it says: only iMessage counts as him
}
// rows → {last, messages, sent}: only from his address, without the answers this Mac just sent itself
function imRead(rows, address, after, sent) {
  const left = (sent || []).slice(), messages = []; let last = Number(after) || 0;
  (Array.isArray(rows) ? rows : []).forEach((r) => {
    if (!r || !(Number(r.id) > last)) return; last = Number(r.id);
    if (!imSame(r.handle, address)) return;
    const text = String(r.text || '').trim() || imBodyText(r.body).trim();
    const echo = left.indexOf(imSquash(text));
    if (text && echo >= 0) { left.splice(echo, 1); return; } // his own Mac's answer, come back in a chat with himself
    messages.push({ text: text.replace(/￼/g, '').trim(), mid: String(r.id), replyTo: null, other: !text.replace(/￼/g, '').trim() });
  });
  return { last, messages, sent: left };
}
function imRun(file, args, o) {
  const run = (o && o.execFile) || require('child_process').execFile;
  return new Promise((resolve, reject) => run(file, args, { timeout: 20000, maxBuffer: 8 * 1024 * 1024 },
    (err, stdout, stderr) => (err ? reject(Object.assign(new Error(String(stderr || err.message).trim().slice(0, 300)), { denied: /authorization denied|unable to open database|operation not permitted/i.test(String(stderr || err.message)) })) : resolve(String(stdout || '')))));
}
const imDb = (home) => require('path').join(home || require('os').homedir(), 'Library', 'Messages', 'chat.db');
async function imQuery(sql, o) {
  const out = await imRun(IM_SQLITE, ['-readonly', '-json', imDb(o && o.home), sql], o);
  return out.trim() ? JSON.parse(out) : [];
}
// the newest row there is now: listening starts after it
async function imNewest(o) { const r = await imQuery('select coalesce(max(ROWID), 0) as id from message', o); return Number(r[0] && r[0].id) || 0; }
async function imMessages(address, after, sent, o) { return imRead(await imQuery(imSql(after), o), address, after, sent); }
// what osascript is run with: the address and the words go in as arguments, never into the script's text
function imSendArgs(address, text) {
  return ['-e', 'on run argv', '-e', 'tell application "Messages"', '-e', 'set acct to 1st account whose service type = iMessage',
    '-e', 'send (item 2 of argv) to participant (item 1 of argv) of acct', '-e', 'end tell', '-e', 'end run', String(address), String(text)];
}
// each piece is put on `sent` (squashed) before it goes out, to tell his own Mac's answers apart when they come back:
// the database is read every few seconds, also while a long answer is still going. One that didn't go comes off again
async function imSend(address, text, sent, o) {
  for (const part of chunks(text, IM_MAX)) {
    const piece = imSquash(part);
    sent.push(piece);
    try { await imRun(IM_OSASCRIPT, imSendArgs(address, part), o); }
    catch (e) { const i = sent.lastIndexOf(piece); if (i >= 0) sent.splice(i, 1); throw e; }
  }
}

module.exports = { IM_MAX, imAddress, imSame, imBodyText, imSql, imRead, imNewest, imMessages, imSendArgs, imSend, WA_MAX, WA_SALT, waDigits, waKeys, waOpen, waTokens, waHookNew, waRead, waSigned,waMe, waSend, TG_MAX, DC_MAX, SL_MAX, TG_TOKEN, DC_ID, SL_TOKEN, SL_ID, SLACK_MANIFEST, pairCode, chunks, tgMe, tgRead, tgUpdates, tgSend, dcMe, dcDm, dcRead, dcMessages, dcSend, dcInvite,
  slIn, slOut, slMe, slDm, slRead, slMessages, slSend };
